// LeanDoc core tests. Plain checks, no framework: every failed check prints a
// line and the process exits 1. The first argument is tests/fixtures.

#include "core/DocCore.h"
#include "core/Links.h"
#include "core/Odt.h"
#include "core/Zip.h"

#include <algorithm>
#include <cctype>
#include <chrono>
#include <cstddef>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <new>
#include <sstream>
#include <string>
#include <string_view>
#include <vector>

#include "TestZip.h"
#include "miniz.h"
#include "pugixml.hpp"

// Every operator new in this process is counted, so a test can read the peak
// of live heap bytes over one call (TestPackagePeak). The size sits in a
// header before each block.
namespace {
constexpr std::size_t kHeapHeader = alignof(std::max_align_t);
std::size_t heapLive = 0;
std::size_t heapPeak = 0;
}  // namespace

void* operator new(std::size_t size) {
    void* block = std::malloc(size + kHeapHeader);
    if (block == nullptr) {
        throw std::bad_alloc();
    }
    *static_cast<std::size_t*>(block) = size;
    heapLive += size;
    if (heapLive > heapPeak) {
        heapPeak = heapLive;
    }
    return static_cast<char*>(block) + kHeapHeader;
}

void* operator new[](std::size_t size) {
    return operator new(size);
}

void operator delete(void* pointer) noexcept {
    if (pointer == nullptr) {
        return;
    }
    char* block = static_cast<char*>(pointer) - kHeapHeader;
    heapLive -= *reinterpret_cast<std::size_t*>(block);
    std::free(block);
}

void operator delete[](void* pointer) noexcept {
    operator delete(pointer);
}

void operator delete(void* pointer, std::size_t) noexcept {
    operator delete(pointer);
}

void operator delete[](void* pointer, std::size_t) noexcept {
    operator delete(pointer);
}

// Where the C library lets a program define its own strcmp, the core's calls
// are counted (TestNameComparisons). A sanitizer has its own.
#if defined(__GLIBC__) && !defined(__SANITIZE_ADDRESS__) && !defined(__SANITIZE_THREAD__)
#define LEANDOC_COUNT_STRCMP 1
static std::size_t strcmpCalls = 0;
extern "C" int strcmp(const char* left, const char* right) noexcept {
    ++strcmpCalls;
    while (*left != '\0' && *left == *right) {
        ++left;
        ++right;
    }
    return static_cast<unsigned char>(*left) - static_cast<unsigned char>(*right);
}
#endif

namespace {

namespace core = leandoc::core;
namespace fs = std::filesystem;
using leandoc::tests::BuildZip;
using leandoc::tests::DocumentXml;
using leandoc::tests::MinimalDocx;
using leandoc::tests::TestEntry;

int failures = 0;
int checks = 0;

void Expect(bool condition, const std::string& message) {
    ++checks;
    if (!condition) {
        ++failures;
        std::cerr << "FAIL: " << message << '\n';
    }
}

void ExpectEqual(const std::string& actual, const std::string& expected, const std::string& message) {
    Expect(actual == expected,
           message + "\n  expected: " + expected + "\n  actual:   " + actual);
}

struct ExpectedFixture {
    const char* path;
    const char* kind;
    bool ok;
    const char* errorCode;
    const char* features;
    int rightToLeft;
    const char* outline;
    const char* text;
};

const ExpectedFixture kExpectedFixtures[] = {
#include "expected.inc"
};

std::string ReadFile(const fs::path& path) {
    std::ifstream input(path, std::ios::binary);
    std::ostringstream contents;
    contents << input.rdbuf();
    return contents.str();
}

// ---------------------------------------------------------------------------
// Reading a sanitized package back

std::map<std::string, std::string> Unzip(const std::string& bytes) {
    std::map<std::string, std::string> parts;
    mz_zip_archive zip{};
    if (!mz_zip_reader_init_mem(&zip, bytes.data(), bytes.size(), 0)) {
        return parts;
    }
    for (mz_uint index = 0; index < mz_zip_reader_get_num_files(&zip); ++index) {
        mz_zip_archive_file_stat stat{};
        mz_zip_reader_file_stat(&zip, index, &stat);
        std::size_t size = 0;
        void* data = mz_zip_reader_extract_to_heap(&zip, index, &size, 0);
        parts[stat.m_filename] = data ? std::string(static_cast<const char*>(data), size) : "";
        mz_free(data);
    }
    mz_zip_reader_end(&zip);
    return parts;
}

const char* LocalName(const pugi::xml_node& node) {
    const char* colon = std::strchr(node.name(), ':');
    return colon ? colon + 1 : node.name();
}

std::string Collapse(const std::string& text) {
    std::string output;
    bool space = false;
    for (const char character : text) {
        if (character == ' ' || character == '\t' || character == '\n' || character == '\r') {
            space = !output.empty();
            continue;
        }
        if (space) {
            output += ' ';
            space = false;
        }
        output += character;
    }
    return output;
}

void CollectRunText(const pugi::xml_node& node, std::string& text) {
    for (pugi::xml_node child : node.children()) {
        if (child.type() != pugi::node_element) {
            continue;
        }
        const std::string local = LocalName(child);
        if (local == "t") {
            text += child.text().get();
        } else if (local == "tab" || local == "br" || local == "cr") {
            text += ' ';
        } else if (local != "txbxContent" && local != "Fallback" && local != "p" &&
                   local != "instrText" && local != "oMath" && local != "oMathPara") {
            CollectRunText(child, text);
        }
    }
}

void CollectParagraphs(const pugi::xml_node& node, std::vector<std::string>& paragraphs) {
    for (pugi::xml_node child : node.children()) {
        if (child.type() != pugi::node_element) {
            continue;
        }
        const std::string local = LocalName(child);
        if (local == "p") {
            std::string text;
            CollectRunText(child, text);
            paragraphs.push_back(Collapse(text));
        } else if (local != "txbxContent" && local != "Fallback") {
            CollectParagraphs(child, paragraphs);
        }
    }
}

std::string BodyText(const std::string& documentXml) {
    pugi::xml_document document;
    document.load_buffer(documentXml.data(), documentXml.size(),
                         pugi::parse_default | pugi::parse_ws_pcdata);
    std::vector<std::string> paragraphs;
    for (pugi::xml_node child : document.document_element().children()) {
        if (std::strcmp(LocalName(child), "body") == 0) {
            CollectParagraphs(child, paragraphs);
        }
    }
    std::string joined;
    for (std::size_t index = 0; index < paragraphs.size(); ++index) {
        if (index > 0) joined += '\n';
        joined += paragraphs[index];
    }
    return joined;
}

std::string MainPartName(const std::map<std::string, std::string>& parts) {
    const auto rels = parts.find("_rels/.rels");
    if (rels == parts.end()) {
        return {};
    }
    pugi::xml_document document;
    document.load_string(rels->second.c_str());
    for (pugi::xml_node relationship : document.document_element().children()) {
        const std::string type = relationship.attribute("Type").value();
        if (type.size() >= 14 && type.compare(type.size() - 14, 14, "officeDocument") == 0) {
            std::string target = relationship.attribute("Target").value();
            if (!target.empty() && target[0] == '/') target.erase(0, 1);
            return target;
        }
    }
    return {};
}

std::string PackageBodyText(const std::string& package) {
    const auto parts = Unzip(package);
    const auto main = parts.find(MainPartName(parts));
    return main == parts.end() ? std::string("<no main part>") : BodyText(main->second);
}

std::string FeaturesText(const core::OpenResult& result) {
    std::vector<std::string> items;
    for (const core::FeatureCount& feature : result.features) {
        items.push_back(std::string(core::FeatureCode(feature.feature)) + "=" +
                        std::to_string(feature.count));
    }
    std::sort(items.begin(), items.end());
    std::string joined;
    for (std::size_t index = 0; index < items.size(); ++index) {
        if (index > 0) joined += ';';
        joined += items[index];
    }
    return joined;
}

std::string OutlineText(const core::OpenResult& result) {
    std::string joined;
    for (std::size_t index = 0; index < result.outline.size(); ++index) {
        const core::OutlineEntry& entry = result.outline[index];
        if (index > 0) joined += '\n';
        joined += std::to_string(entry.level) + "|" + std::to_string(entry.paragraphIndex) +
                  "|" + entry.text;
    }
    return joined;
}

bool Contains(const std::string& haystack, const char* needle) {
    return haystack.find(needle) != std::string::npos;
}

// Every part of a sanitized package is checked for anything SPEC 3.5 removes.
void ExpectNothingForbidden(const std::string& package, const std::string& label) {
    const auto parts = Unzip(package);
    Expect(!parts.empty(), label + ": sanitized package should unzip");
    for (const auto& [name, data] : parts) {
        std::string lower = name;
        std::transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char c) {
            return static_cast<char>(std::tolower(c));
        });
        const std::string where = label + " " + name;
        Expect(!Contains(lower, "vbaproject") && !Contains(lower, "activex") &&
                   !Contains(lower, "embeddings/") && !Contains(lower, ".htm") &&
                   !Contains(lower, ".svg") && !Contains(lower, "comments") &&
                   !Contains(lower, "fonts/") && !Contains(lower, "customxml") &&
                   !Contains(lower, "charts/") && !Contains(lower, "diagrams/") &&
                   !Contains(lower, ".bin"),
               where + ": part must not be in a sanitized package");
        const bool isXml = Contains(lower, ".xml") || Contains(lower, ".rels");
        if (!isXml) {
            continue;
        }
        if (Contains(lower, ".rels")) {
            pugi::xml_document rels;
            rels.load_buffer(data.data(), data.size());
            for (pugi::xml_node relationship : rels.document_element().children()) {
                const std::string mode = relationship.attribute("TargetMode").value();
                if (mode != "External") {
                    continue;
                }
                const std::string type = relationship.attribute("Type").value();
                const std::string target = relationship.attribute("Target").value();
                const bool hyperlink = type.size() >= 9 &&
                                       type.compare(type.size() - 9, 9, "hyperlink") == 0;
                const bool allowed = target.rfind("https:", 0) == 0 ||
                                     target.rfind("http:", 0) == 0 ||
                                     target.rfind("mailto:", 0) == 0;
                Expect(hyperlink && allowed, where + ": external relationship " + target);
            }
        }
        for (const char* banned :
             {"attachedTemplate", "r:link=", "<w:altChunk", "<w:object", "w:control",
              "vbaProject", "INCLUDEPICTURE", "INCLUDETEXT", "DDEAUTO", "instrText xml:space=\"preserve\"> DDE",
              "commentReference", "commentRangeStart", "<w:del ", "<w:ins ", "<w:moveFrom ",
              "<w:moveTo ", "rPrChange", "pPrChange", "embedRegular", "embedBold",
              "svgBlip", "OLEObject", "javascript:", "file:///", "<!DOCTYPE"}) {
            Expect(!Contains(data, banned), where + ": contains " + banned);
        }
    }
}

// ---------------------------------------------------------------------------
// Fixture expectations

void TestFixtures(const fs::path& fixtures) {
    for (const ExpectedFixture& expected : kExpectedFixtures) {
        const fs::path path = fixtures / expected.path;
        const std::string label = expected.path;
        const core::OpenResult result = core::OpenDocumentFile(path);
        ExpectEqual(core::FileKindName(result.kind), expected.kind, label + ": kind");
        Expect(result.ok == expected.ok, label + ": ok");
        ExpectEqual(result.errorCode, expected.errorCode, label + ": error code");
        ExpectEqual(FeaturesText(result), expected.features, label + ": features");
        Expect(result.ok == result.errorMessage.empty(),
               label + ": an error message exactly when not ok");
        Expect(result.errorMessage.find("\xE2\x80\x94") == std::string::npos,
               label + ": no em dash in the message");

        const std::string bytes = ReadFile(path);
        Expect(result.sourceBytes == bytes.size(), label + ": sourceBytes");
        ExpectEqual(core::FileKindName(core::DetectKind(bytes)), expected.kind,
                    label + ": DetectKind");
        const core::OpenResult fromBytes = core::OpenDocumentBytes(bytes);
        Expect(fromBytes.sanitizedPackage == result.sanitizedPackage &&
                   core::ReportToJson(fromBytes) == core::ReportToJson(result),
               label + ": file and bytes give the same result");

        if (expected.rightToLeft >= 0) {
            Expect(result.properties.rightToLeft == (expected.rightToLeft == 1),
                   label + ": rightToLeft");
        }
        if (expected.outline != nullptr) {
            ExpectEqual(OutlineText(result), expected.outline, label + ": outline");
        }

        const bool renderable = result.ok && core::IsRenderableKind(result.kind);
        Expect(renderable == !result.sanitizedPackage.empty(),
               label + ": a package exactly when ok and renderable");
        if (!renderable) {
            continue;
        }
        if (expected.text != nullptr) {
            ExpectEqual(PackageBodyText(result.sanitizedPackage), expected.text,
                        label + ": sanitized text");
        }
        ExpectNothingForbidden(result.sanitizedPackage, label);

        // The sanitized package reopens cleanly with the same text and outline.
        const core::OpenResult again = core::OpenDocumentBytes(result.sanitizedPackage);
        Expect(again.ok, label + ": sanitized package reopens");
        // An OpenDocument file's package is the WordprocessingML the core
        // wrote for it, so it reopens as a .docx.
        const core::FileKind plainKind =
            result.kind == core::FileKind::Docm   ? core::FileKind::Docx
            : result.kind == core::FileKind::Dotm ? core::FileKind::Dotx
            : result.kind == core::FileKind::Odt  ? core::FileKind::Docx
                                                  : result.kind;
        Expect(again.kind == plainKind, label + ": sanitized kind is not macro-enabled");
        ExpectEqual(OutlineText(again), OutlineText(result), label + ": outline after reopen");
        ExpectEqual(PackageBodyText(again.sanitizedPackage),
                    PackageBodyText(result.sanitizedPackage), label + ": text after reopen");
        Expect(again.properties.title == result.properties.title,
               label + ": title after reopen");
        for (const core::FeatureCount& feature : again.features) {
            const bool allowed = feature.feature == core::Feature::TextBox ||
                                 feature.feature == core::Feature::Equation ||
                                 feature.feature == core::Feature::Shape;
            Expect(allowed, label + ": sanitized package still has " +
                                core::FeatureCode(feature.feature));
        }
    }
}

// ---------------------------------------------------------------------------
// Limits and ZIP structure

core::OpenResult OpenEntries(const std::vector<TestEntry>& entries, const core::Limits& limits = {}) {
    return core::OpenDocumentBytes(BuildZip(entries), limits);
}

void TestLimits() {
    const auto basic = MinimalDocx("<w:p><w:r><w:t>Hello</w:t></w:r></w:p>");
    const core::OpenResult ok = OpenEntries(basic);
    Expect(ok.ok && ok.kind == core::FileKind::Docx, "the minimal test package opens");
    ExpectEqual(PackageBodyText(ok.sanitizedPackage), "Hello", "minimal package text");

    core::Limits tiny;
    tiny.maximumInputBytes = 10;
    const core::OpenResult tooLarge = OpenEntries(basic, tiny);
    ExpectEqual(tooLarge.errorCode, "too-large", "input over the limit");
    Expect(tooLarge.errorMessage.find("larger than") != std::string::npos,
           "too-large message names the limit");

    auto many = basic;
    for (int index = 0; index < 4097; ++index) {
        many.push_back({"x/" + std::to_string(index), ""});
    }
    ExpectEqual(OpenEntries(many).errorCode, "too-many-entries", "4,101 entries");
    core::Limits fewEntries;
    fewEntries.maximumEntries = 4;
    ExpectEqual(OpenEntries(basic, fewEntries).errorCode, "", "exactly at the entry limit");
    fewEntries.maximumEntries = 3;
    ExpectEqual(OpenEntries(basic, fewEntries).errorCode, "too-many-entries",
                "one past the entry limit");

    // The stream inflates past what the entry declares.
    auto lying = basic;
    lying[2].declaredSize = 100;
    ExpectEqual(OpenEntries(lying).errorCode, "part-too-large", "inflates past declared size");
    auto shortStream = basic;
    shortStream[2].declaredSize = static_cast<long long>(shortStream[2].data.size() + 50);
    ExpectEqual(OpenEntries(shortStream).errorCode, "corrupt-zip", "inflates short of declared size");

    core::Limits smallParts;
    smallParts.maximumPartBytes = 200;
    ExpectEqual(OpenEntries(basic, smallParts).errorCode, "part-too-large", "part over the cap");

    core::Limits smallTotal;
    smallTotal.maximumTotalUncompressedBytes = 900;
    ExpectEqual(OpenEntries(basic, smallTotal).errorCode, "part-too-large", "total over the cap");

    auto ratio = MinimalDocx("<w:p/>" + std::string(2 * 1024 * 1024, ' '));
    ExpectEqual(OpenEntries(ratio).errorCode, "compression-ratio", "2 MiB of spaces");
    core::Limits looseRatio;
    looseRatio.maximumCompressionRatio = 100000;
    Expect(OpenEntries(ratio, looseRatio).ok, "the same part passes a loose ratio");

    auto badCrc = basic;
    badCrc[2].crc32 = 12345;
    ExpectEqual(OpenEntries(badCrc).errorCode, "corrupt-zip", "CRC mismatch");

    auto storedMismatch = basic;
    storedMismatch[2].declaredSize = static_cast<long long>(storedMismatch[2].data.size() + 1);
    storedMismatch[2].deflate = false;
    ExpectEqual(OpenEntries(storedMismatch).errorCode, "corrupt-zip", "stored size mismatch");

    auto encrypted = basic;
    encrypted.push_back({"word/x.xml", "<x/>", false, -1, -1, -1, 1});
    ExpectEqual(OpenEntries(encrypted).errorCode, "encrypted-entry", "encrypted entry");

    auto strongEncryption = basic;
    strongEncryption.push_back({"word/x.xml", "<x/>", false, -1, -1, -1, 0x41});
    ExpectEqual(OpenEntries(strongEncryption).errorCode, "encrypted-entry", "strong encryption");

    auto method = basic;
    method.push_back({"word/x.xml", "<x/>", false, -1, -1, 14});
    ExpectEqual(OpenEntries(method).errorCode, "corrupt-zip", "unsupported method");

    const std::string full = BuildZip(basic);
    ExpectEqual(core::OpenDocumentBytes(full.substr(0, full.size() / 2)).errorCode, "corrupt-zip",
                "truncated archive");
    ExpectEqual(core::OpenDocumentBytes("").errorCode, "not-a-zip", "empty input");
    ExpectEqual(core::OpenDocumentBytes("PK\x03\x04").errorCode, "corrupt-zip",
                "a bare local header signature");
}

void TestNames() {
    using leandoc::core::detail::IsSafeEntryName;
    struct Case {
        std::string name;
        bool safe;
    };
    const Case cases[] = {
        {"word/document.xml", true},
        {"[Content_Types].xml", true},
        {"word/media/image 1.png", true},
        {"a/./b.xml", true},
        {"a/.../b.xml", true},
        {"word/", true},
        {"", false},
        {"../evil.xml", false},
        {"word/../../evil.xml", false},
        {"word/..", false},
        {"/abs.xml", false},
        {"a\\b.xml", false},
        {"C:/x.xml", false},
        {"c:x.xml", false},
        {"word/D:/x.xml", false},
        {std::string("a\0b", 3), false},
        {std::string(512, 'n'), true},
        {std::string(513, 'n'), false},
    };
    for (const Case& item : cases) {
        Expect(IsSafeEntryName(item.name) == item.safe,
               "entry name \"" + core::EscapeJsonString(item.name) + "\"");
    }

    auto unsafe = MinimalDocx("<w:p/>");
    unsafe.push_back({"word/../x.xml", "<x/>"});
    ExpectEqual(OpenEntries(unsafe).errorCode, "unsafe-entry-name", "unsafe name in a package");

    auto exact = MinimalDocx("<w:p/>");
    exact.push_back({"word/document.xml", DocumentXml("<w:p/>")});
    ExpectEqual(OpenEntries(exact).errorCode, "duplicate-entry", "exact duplicate");

    auto caseOnly = MinimalDocx("<w:p/>");
    caseOnly.push_back({"Word/Styles.xml", "<x/>"});
    caseOnly.push_back({"word/styles.XML", "<x/>"});
    ExpectEqual(OpenEntries(caseOnly).errorCode, "duplicate-entry", "duplicate ignoring case");
}

// ---------------------------------------------------------------------------
// XML safety

void TestXmlSafety() {
    const std::string doctype =
        "<?xml version=\"1.0\"?><!DOCTYPE x [<!ENTITY e \"boom\">]><x>&e;</x>";

    auto inStyles = MinimalDocx("<w:p/>",
                                "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/"
                                "officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>",
                                "<Override PartName=\"/word/styles.xml\" ContentType=\"application/"
                                "vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>");
    inStyles.push_back({"word/styles.xml", doctype});
    ExpectEqual(OpenEntries(inStyles).errorCode, "xml-doctype", "DOCTYPE in styles.xml");

    auto inTypes = MinimalDocx("<w:p/>");
    inTypes[0].data = doctype;
    const core::OpenResult types = OpenEntries(inTypes);
    ExpectEqual(types.errorCode, "xml-doctype", "DOCTYPE in [Content_Types].xml");
    Expect(types.kind == core::FileKind::NotADocument, "unclassified when content types fail");

    auto inRels = MinimalDocx("<w:p/>");
    inRels[3].data = "<?xml version=\"1.0\"?><!doctype Relationships><Relationships/>";
    ExpectEqual(OpenEntries(inRels).errorCode, "xml-doctype", "lowercase doctype in rels");

    auto entityOnly = MinimalDocx("<w:p/>");
    entityOnly[2].data = DocumentXml("<w:p/>") + "<!ENTITY x \"y\">";
    ExpectEqual(OpenEntries(entityOnly).errorCode, "xml-doctype", "a stray ENTITY declaration");

    // UTF-16 hides the DOCTYPE from the byte scan; the parsed tree shows it.
    const std::string utf8 = "<?xml version=\"1.0\" encoding=\"UTF-16\"?><!DOCTYPE w:document>" +
                             DocumentXml("<w:p/>").substr(DocumentXml("").find("<w:document"));
    std::string utf16 = "\xFF\xFE";
    for (const char character : utf8) {
        utf16 += character;
        utf16 += '\0';
    }
    auto wide = MinimalDocx("<w:p/>");
    wide[2].data = utf16;
    ExpectEqual(OpenEntries(wide).errorCode, "xml-doctype", "DOCTYPE in a UTF-16 part");

    // A UTF-16 part without a DTD is converted and saved as UTF-8.
    const std::string plain = "<?xml version=\"1.0\" encoding=\"UTF-16\"?>" +
                              DocumentXml("<w:p><w:r><w:t>Wide</w:t></w:r></w:p>")
                                  .substr(DocumentXml("").find("<w:document"));
    std::string plain16 = "\xFF\xFE";
    for (const char character : plain) {
        plain16 += character;
        plain16 += '\0';
    }
    auto widePlain = MinimalDocx("<w:p/>");
    widePlain[2].data = plain16;
    const core::OpenResult wideResult = OpenEntries(widePlain);
    Expect(wideResult.ok, "a UTF-16 document opens");
    const auto wideParts = Unzip(wideResult.sanitizedPackage);
    const auto wideMain = wideParts.find("word/document.xml");
    Expect(wideMain != wideParts.end() && Contains(wideMain->second, "encoding=\"UTF-8\"") &&
               BodyText(wideMain->second) == "Wide",
           "a UTF-16 part is saved as UTF-8 with a matching declaration");

    auto malformed = MinimalDocx("<w:p>");
    ExpectEqual(OpenEntries(malformed).errorCode, "xml-malformed", "unclosed element");
    auto duplicate = MinimalDocx("<w:p><w:pPr><w:jc w:val=\"center\" w:val=\"left\"/></w:pPr></w:p>");
    ExpectEqual(OpenEntries(duplicate).errorCode, "xml-malformed", "duplicate attribute");
    std::string manyAttributes = "<w:p><w:pPr><w:jc";
    for (int index = 0; index < 40; ++index) {
        manyAttributes += " w:a" + std::to_string(index) + "=\"1\"";
    }
    Expect(OpenEntries(MinimalDocx(manyAttributes + "/></w:pPr></w:p>")).ok,
           "forty distinct attributes are fine");
    ExpectEqual(OpenEntries(MinimalDocx(manyAttributes + " w:a7=\"2\"/></w:pPr></w:p>")).errorCode,
                "xml-malformed", "a duplicate among forty attributes");

    // Depth: document > body > nested sdt pairs > p > r > t.
    const auto nested = [](int pairs) {
        std::string body;
        for (int index = 0; index < pairs; ++index) body += "<w:sdt><w:sdtContent>";
        body += "<w:p><w:r><w:t>Deep</w:t></w:r></w:p>";
        for (int index = 0; index < pairs; ++index) body += "</w:sdtContent></w:sdt>";
        return MinimalDocx(body);
    };
    core::Limits depth;
    depth.maximumXmlDepth = 15;  // 2 + 2 * 5 + 3 elements = 15
    Expect(OpenEntries(nested(5), depth).ok, "depth exactly at the limit");
    depth.maximumXmlDepth = 14;
    ExpectEqual(OpenEntries(nested(5), depth).errorCode, "xml-too-deep", "one level too deep");
    ExpectEqual(OpenEntries(nested(200)).errorCode, "xml-too-deep", "default depth limit");
}

// ---------------------------------------------------------------------------
// Report JSON

void TestJson() {
    ExpectEqual(core::EscapeJsonString("a\"b\\c\n\t\x01"), "a\\\"b\\\\c\\n\\t\\u0001",
                "control characters and quotes");
    ExpectEqual(core::EscapeJsonString("x\xE2\x80\xA8y\xE2\x80\xA9"), "x\\u2028y\\u2029",
                "line and paragraph separators");
    ExpectEqual(core::EscapeJsonString("\xD8\xB9\xD8\xB1\xD8\xA8\xD9\x8A"),
                "\xD8\xB9\xD8\xB1\xD8\xA8\xD9\x8A", "Arabic passes through");
    std::string appended = "x";
    core::AppendJsonString(appended, "\"");
    ExpectEqual(appended, "x\\\"", "AppendJsonString adds no quotes");

    core::OpenResult result;
    result.ok = true;
    result.kind = core::FileKind::Docx;
    result.sourceBytes = 1234;
    result.features.push_back({core::Feature::TextBox, 2});
    result.features.push_back({core::Feature::Macros, 1});
    result.outline.push_back({1, "Intro \"one\"", 0});
    result.properties.title = "T";
    result.properties.creator = "C";
    result.properties.rightToLeft = true;
    ExpectEqual(
        core::ReportToJson(result),
        "{\"ok\":true,\"errorCode\":\"\",\"errorMessage\":\"\",\"kind\":\"docx\","
        "\"sourceBytes\":1234,\"features\":[{\"code\":\"text-box\",\"count\":2,"
        "\"notDisplayed\":true,\"singular\":\"text box\",\"plural\":\"text boxes\"},"
        "{\"code\":\"macros\",\"count\":1,\"notDisplayed\":false,\"singular\":\"macro project\","
        "\"plural\":\"macro projects\"}],\"outline\":[{\"level\":1,\"text\":\"Intro \\\"one\\\"\","
        "\"paragraph\":0}],\"equations\":0,\"properties\":{\"title\":\"T\",\"creator\":\"C\","
        "\"rightToLeft\":true}}",
        "report JSON shape");

    const core::OpenResult failed = core::OpenDocumentBytes("not a document");
    ExpectEqual(core::ReportToJson(failed),
                "{\"ok\":false,\"errorCode\":\"not-a-zip\",\"errorMessage\":\"This file is not a "
                "Word document.\",\"kind\":\"not-a-document\",\"sourceBytes\":14,\"features\":[],"
                "\"outline\":[],\"equations\":0,\"properties\":{\"title\":\"\",\"creator\":\"\","
                "\"rightToLeft\":false}}",
                "error report JSON shape");

    for (int index = 0; index <= static_cast<int>(core::Feature::EmbeddedFonts); ++index) {
        const auto feature = static_cast<core::Feature>(index);
        Expect(std::strlen(core::FeatureCode(feature)) > 0 &&
                   std::strlen(core::LabelFor(feature).singular) > 0 &&
                   std::strlen(core::LabelFor(feature).plural) > 0,
               "every feature has a code and labels");
        Expect(core::FeatureIsNotDisplayed(feature) == (index <= static_cast<int>(core::Feature::AltChunk)),
               "not-displayed group");
    }
}

// ---------------------------------------------------------------------------
// Outline

const char kStylesRelationship[] =
    "<Relationship Id=\"rIdS\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/"
    "relationships/styles\" Target=\"styles.xml\"/>";
const char kStylesOverride[] =
    "<Override PartName=\"/word/styles.xml\" ContentType=\"application/"
    "vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>";

std::vector<TestEntry> WithStyles(const std::string& body, const std::string& styles) {
    auto entries = MinimalDocx(body, kStylesRelationship, kStylesOverride);
    entries.push_back(
        {"word/styles.xml",
         "<w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">" +
             styles + "</w:styles>"});
    return entries;
}

std::string Paragraph(const std::string& text, const std::string& style = "",
                      const std::string& properties = "") {
    std::string ppr = style.empty() ? "" : "<w:pStyle w:val=\"" + style + "\"/>";
    ppr += properties;
    return "<w:p>" + (ppr.empty() ? "" : "<w:pPr>" + ppr + "</w:pPr>") +
           "<w:r><w:t xml:space=\"preserve\">" + text + "</w:t></w:r></w:p>";
}

void TestOutline() {
    const std::string styles =
        "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/></w:style>"
        "<w:style w:type=\"paragraph\" w:styleId=\"H1\"><w:name w:val=\"Big\"/><w:pPr><w:outlineLvl w:val=\"0\"/></w:pPr></w:style>"
        "<w:style w:type=\"paragraph\" w:styleId=\"Child\"><w:basedOn w:val=\"H1\"/></w:style>"
        "<w:style w:type=\"paragraph\" w:styleId=\"GrandChild\"><w:basedOn w:val=\"Child\"/><w:pPr><w:outlineLvl w:val=\"2\"/></w:pPr></w:style>"
        "<w:style w:type=\"paragraph\" w:styleId=\"Named\"><w:name w:val=\"Heading 6\"/></w:style>"
        "<w:style w:type=\"paragraph\" w:styleId=\"CycleA\"><w:basedOn w:val=\"CycleB\"/></w:style>"
        "<w:style w:type=\"paragraph\" w:styleId=\"CycleB\"><w:basedOn w:val=\"CycleA\"/></w:style>"
        "<w:style w:type=\"paragraph\" w:styleId=\"Body9\"><w:basedOn w:val=\"H1\"/><w:pPr><w:outlineLvl w:val=\"9\"/></w:pPr></w:style>";
    std::string euro;
    for (int index = 0; index < 100; ++index) euro += "\xE2\x82\xAC";
    const std::string textBox =
        "<w:p><w:r><w:t>Has a box</w:t></w:r><w:r><w:drawing><wps:txbx><w:txbxContent>" +
        Paragraph("Inside the box", "H1") + "</w:txbxContent></wps:txbx></w:drawing></w:r></w:p>";
    const std::string body =
        Paragraph("Top", "H1") +                                        // 0
        Paragraph("Inherited", "Child") +                               // 1
        Paragraph("Own level", "GrandChild") +                          // 2
        Paragraph("By name", "Named") +                                 // 3
        Paragraph("Cycle", "CycleA") +                                  // 4
        Paragraph("Level nine", "Body9") +                              // 5
        textBox +                                                       // 6
        "<w:tbl><w:tr><w:tc>" + Paragraph("In a cell", "H1") + "</w:tc></w:tr></w:tbl>" +  // 7
        Paragraph("Direct", "", "<w:outlineLvl w:val=\"3\"/>") +        // 8
        Paragraph("", "H1") +                                           // 9 (empty, skipped)
        Paragraph(euro, "H1") +                                         // 10
        Paragraph("  spaced \t  out  ", "H1") +                         // 11
        Paragraph("Override to body", "H1", "<w:outlineLvl w:val=\"9\"/>");  // 12
    const core::OpenResult result = OpenEntries(WithStyles(body, styles));
    Expect(result.ok, "outline document opens");
    std::string capped;
    for (int index = 0; index < 66; ++index) capped += "\xE2\x82\xAC";
    ExpectEqual(OutlineText(result),
                "1|0|Top\n1|1|Inherited\n3|2|Own level\n6|3|By name\n1|7|In a cell\n"
                "4|8|Direct\n1|10|" + capped + "\n1|11|spaced out",
                "outline levels, indices, and text");
}

void TestRightToLeft() {
    const std::string bidiDefault =
        "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:pPr><w:bidi/></w:pPr></w:style>";
    Expect(OpenEntries(WithStyles(Paragraph("x"), bidiDefault)).properties.rightToLeft,
           "a bidi default paragraph style");
    const std::string docDefaults =
        "<w:docDefaults><w:pPrDefault><w:pPr><w:bidi/></w:pPr></w:pPrDefault></w:docDefaults>";
    Expect(OpenEntries(WithStyles(Paragraph("x"), docDefaults)).properties.rightToLeft,
           "bidi document defaults");
    Expect(OpenEntries(MinimalDocx("<w:p/>" + Paragraph("x", "", "<w:bidi/>"))).properties.rightToLeft,
           "the first non-empty paragraph is bidi");
    Expect(!OpenEntries(MinimalDocx(Paragraph("x") + Paragraph("y", "", "<w:bidi/>")))
                .properties.rightToLeft,
           "only the first non-empty paragraph counts");
    Expect(!OpenEntries(MinimalDocx(Paragraph("x", "", "<w:bidi w:val=\"0\"/>")))
                .properties.rightToLeft,
           "bidi off");
}

// ---------------------------------------------------------------------------
// Sanitizing details

std::string SanitizedBody(const std::string& body, const std::string& relationships = "") {
    const core::OpenResult result = OpenEntries(MinimalDocx(body, relationships));
    if (!result.ok) {
        return "<error " + result.errorCode + ">";
    }
    const auto parts = Unzip(result.sanitizedPackage);
    const auto main = parts.find("word/document.xml");
    return main == parts.end() ? std::string() : main->second;
}

std::string Field(const std::string& instruction, const std::string& result) {
    return "<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText>" + instruction +
           "</w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>"
           "<w:r><w:t>" + result + "</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r>";
}

void TestSanitizing() {
    // Nested field inside a stripped instruction: everything up to the
    // outer separator goes, the cached result stays.
    const std::string nested =
        "<w:p><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText>INCLUDEPICTURE \""
        "</w:instrText></w:r>" + Field("MERGEFIELD Path", "c:/x.png") +
        "<w:r><w:instrText>\" \\d</w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"separate\"/></w:r>"
        "<w:r><w:t>Result</w:t></w:r><w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p>";
    std::string output = SanitizedBody(nested);
    Expect(BodyText(output) == "Result" && !Contains(output, "fldChar") &&
               !Contains(output, "MERGEFIELD"),
           "a field nested in a stripped instruction is removed with it");

    output = SanitizedBody("<w:p><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText>"
                           "DDEAUTO x y</w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"end\"/>"
                           "</w:r><w:r><w:t>After</w:t></w:r></w:p>");
    Expect(BodyText(output) == "After" && !Contains(output, "DDEAUTO") && !Contains(output, "fldChar"),
           "a DDE field without a result is removed");

    output = SanitizedBody("<w:p>" + Field("HYPERLINK \"javascript:alert(1)\"", "Bad") +
                           Field("HYPERLINK \"https://example.invalid\" \\o \"tip\"", "Good") +
                           Field("HYPERLINK \\l \"anchor\"", "Local") + "</w:p>");
    Expect(BodyText(output) == "BadGoodLocal" && !Contains(output, "javascript") &&
               Contains(output, "https://example.invalid") && Contains(output, "\\l"),
           "unsafe HYPERLINK fields keep only their result");

    output = SanitizedBody("<w:p>" + Field("PAGE", "7") + "</w:p>");
    Expect(Contains(output, "PAGE") && Contains(output, "fldChar"), "ordinary fields are kept");

    output = SanitizedBody("<w:p><w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText>"
                           "INCLUDETEXT x</w:instrText></w:r></w:p>");
    Expect(!Contains(output, "INCLUDETEXT") && !Contains(output, "fldChar"),
           "an unterminated external field loses its instruction");

    // A Choice with an OLE object falls back; the fallback content replaces
    // the AlternateContent element.
    output = SanitizedBody(
        "<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:object><o:OLEObject/>"
        "</w:object></mc:Choice><mc:Fallback><w:t>Fallback text</w:t></mc:Fallback>"
        "</mc:AlternateContent></w:r></w:p>");
    Expect(BodyText(output) == "Fallback text" && !Contains(output, "AlternateContent") &&
               !Contains(output, "OLEObject"),
           "forbidden Choice falls back");
    output = SanitizedBody(
        "<w:p><w:r><w:t>Kept</w:t></w:r><w:r><mc:AlternateContent><mc:Choice Requires=\"x\"><w:object/>"
        "</mc:Choice><mc:Fallback><w:control/></mc:Fallback></mc:AlternateContent></w:r></w:p>");
    Expect(BodyText(output) == "Kept" && !Contains(output, "AlternateContent"),
           "both branches forbidden drops the element");
    output = SanitizedBody(
        "<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:t>Choice</w:t></mc:Choice>"
        "<mc:Fallback><w:t>Fallback</w:t></mc:Fallback></mc:AlternateContent></w:r></w:p>");
    Expect(Contains(output, "mc:Choice") && Contains(output, "mc:Fallback"),
           "a clean AlternateContent is kept");

    // A chart or SmartArt graphic is not drawn, but Word lays the text out
    // around its extent. The drawing keeps its frame (wp:inline with
    // wp:extent) and loses only the reference to the chart or diagram parts,
    // which are not copied.
    const std::string frameStart =
        "<w:p><w:r><w:drawing><wp:inline><wp:extent cx=\"5486400\" cy=\"3200400\"/>"
        "<wp:docPr id=\"6\" name=\"G\"/><a:graphic>";
    const std::string frameEnd = "</a:graphic></wp:inline></w:drawing></w:r></w:p>";
    output = SanitizedBody(
        frameStart +
        "<a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/chart\">"
        "<c:chart xmlns:c=\"http://schemas.openxmlformats.org/drawingml/2006/chart\" r:id=\"rId9\"/>"
        "</a:graphicData>" +
        frameEnd);
    Expect(Contains(output, "<wp:extent cx=\"5486400\" cy=\"3200400\"/>") &&
               !Contains(output, "c:chart") && !Contains(output, "rId9"),
           "a chart keeps its frame and loses its reference");
    output = SanitizedBody(
        frameStart +
        "<a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/diagram\">"
        "<dgm:relIds xmlns:dgm=\"http://schemas.openxmlformats.org/drawingml/2006/diagram\" "
        "r:dm=\"rId4\" r:lo=\"rId5\" r:qs=\"rId6\" r:cs=\"rId7\"/></a:graphicData>" +
        frameEnd);
    Expect(Contains(output, "<wp:extent cx=\"5486400\" cy=\"3200400\"/>") &&
               !Contains(output, "relIds") && !Contains(output, "rId4"),
           "a SmartArt graphic keeps its frame and loses its references");

    // docx-preview reads a:graphic's a:graphicData and pic:pic's pic:blipFill
    // without checking that they are there, and the whole render failed on
    // an a:graphic or a pic:pic without them. A chart in an AlternateContent
    // that is the only child of either left it empty; so does a file that
    // writes it empty. Such an element goes, and the drawing keeps its frame.
    const std::string chartData =
        "<a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/chart\">"
        "<c:chart xmlns:c=\"http://schemas.openxmlformats.org/drawingml/2006/chart\" r:id=\"rId9\"/>"
        "</a:graphicData>";
    const std::string inlineStart =
        "<w:p><w:r><w:t>T</w:t><w:drawing><wp:inline><wp:extent cx=\"5486400\" cy=\"3200400\"/>"
        "<wp:docPr id=\"6\" name=\"G\"/>";
    const std::string inlineEnd = "</wp:inline></w:drawing></w:r></w:p>";
    output = SanitizedBody(
        inlineStart +
        "<a:graphic><mc:AlternateContent><mc:Choice Requires=\"c\">" + chartData +
        "</mc:Choice></mc:AlternateContent></a:graphic>" + inlineEnd);
    Expect(Contains(output, "<wp:extent cx=\"5486400\" cy=\"3200400\"/>") &&
               !Contains(output, "a:graphic") && !Contains(output, "c:chart"),
           "an a:graphic emptied by a forbidden AlternateContent goes, and the frame stays");
    output = SanitizedBody(inlineStart + "<a:graphic/>" + inlineEnd);
    Expect(Contains(output, "<wp:extent cx=\"5486400\" cy=\"3200400\"/>") &&
               !Contains(output, "a:graphic"),
           "an empty a:graphic goes, and the frame stays");
    const std::string pictureData =
        "<a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">";
    const std::string pictureDataEnd = "</a:graphicData></a:graphic>";
    output = SanitizedBody(
        inlineStart + pictureData +
        "<pic:pic><mc:AlternateContent><mc:Choice Requires=\"wps\"><pic:blipFill><a:blip/>"
        "<c:chart xmlns:c=\"http://schemas.openxmlformats.org/drawingml/2006/chart\" r:id=\"rId9\"/>"
        "</pic:blipFill></mc:Choice><mc:Fallback><pic:blipFill><a:blip/>"
        "<dgm:relIds xmlns:dgm=\"http://schemas.openxmlformats.org/drawingml/2006/diagram\" r:dm=\"rId4\"/>"
        "</pic:blipFill></mc:Fallback></mc:AlternateContent></pic:pic>" +
        pictureDataEnd + inlineEnd);
    Expect(Contains(output, "<wp:extent cx=\"5486400\" cy=\"3200400\"/>") &&
               !Contains(output, "pic:pic") && !Contains(output, "c:chart") &&
               !Contains(output, "relIds"),
           "a pic:pic emptied by a forbidden AlternateContent goes, and the frame stays");
    output = SanitizedBody(inlineStart + pictureData + "<pic:pic/>" + pictureDataEnd + inlineEnd);
    Expect(Contains(output, "<wp:extent cx=\"5486400\" cy=\"3200400\"/>") &&
               !Contains(output, "pic:pic"),
           "a pic:pic without pic:blipFill goes, and the frame stays");
    // docx-preview also reads pic:blipFill's a:blip and pic:pic's pic:spPr
    // without checking. A chart's graphicData that also held such a picture
    // had gone with its drawing; with the frame kept, the picture went to
    // docx-preview and failed the render.
    output = SanitizedBody(
        inlineStart + pictureData + "<pic:pic><pic:blipFill/><pic:spPr/></pic:pic>" + pictureDataEnd +
        inlineEnd);
    Expect(!Contains(output, "pic:pic"), "a pic:pic whose pic:blipFill has no a:blip goes");
    output = SanitizedBody(
        inlineStart +
        "<a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/chart\">"
        "<c:chart xmlns:c=\"http://schemas.openxmlformats.org/drawingml/2006/chart\" r:id=\"rId9\"/>"
        "<pic:pic><pic:nvPicPr><pic:cNvPr id=\"1\" name=\"p\"/></pic:nvPicPr><pic:blipFill><a:blip/>"
        "</pic:blipFill></pic:pic></a:graphicData></a:graphic>" +
        inlineEnd);
    Expect(Contains(output, "<wp:extent cx=\"5486400\" cy=\"3200400\"/>") &&
               !Contains(output, "pic:pic") && !Contains(output, "c:chart"),
           "a pic:pic without pic:spPr beside a chart goes, and the frame stays");

    // Inside a picture (pic:pic), docx-preview reads blipFill and spPr only as
    // direct children, so the core resolves an AlternateContent there the way
    // docx-preview resolves one elsewhere: to its Fallback, or to the Choice
    // when there is no Fallback.
    const std::string pictureStart =
        "<w:p><w:r><w:drawing><wp:inline><wp:extent cx=\"914400\" cy=\"457200\"/>"
        "<wp:docPr id=\"1\" name=\"P\"/><a:graphic><a:graphicData "
        "uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic>"
        "<pic:nvPicPr><pic:cNvPr id=\"0\" name=\"p\"/><pic:cNvPicPr/></pic:nvPicPr>";
    const std::string pictureEnd =
        "<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"914400\" cy=\"457200\"/></a:xfrm>"
        "</pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>";
    output = SanitizedBody(
        pictureStart +
        "<mc:AlternateContent><mc:Choice Requires=\"ma\"><pic:blipFill><a:blip/><a:tile/>"
        "</pic:blipFill></mc:Choice><mc:Fallback><pic:blipFill><a:blip/><a:stretch><a:fillRect/>"
        "</a:stretch></pic:blipFill></mc:Fallback></mc:AlternateContent>" +
        pictureEnd);
    Expect(!Contains(output, "AlternateContent") && Contains(output, "a:stretch") &&
               !Contains(output, "a:tile") &&
               Contains(output, "</pic:nvPicPr><pic:blipFill>"),
           "an AlternateContent in a picture becomes its Fallback, as a child of pic:pic");
    output = SanitizedBody(
        pictureStart +
        "<mc:AlternateContent><mc:Choice Requires=\"ma\"><pic:blipFill><a:blip/><a:tile/>"
        "</pic:blipFill></mc:Choice></mc:AlternateContent>" +
        pictureEnd);
    Expect(!Contains(output, "AlternateContent") && Contains(output, "a:tile") &&
               Contains(output, "</pic:nvPicPr><pic:blipFill>"),
           "an AlternateContent in a picture without a Fallback becomes its Choice");

    // Tracked-change markers inside properties are removed, not unwrapped.
    output = SanitizedBody(
        "<w:p><w:pPr><w:rPr><w:ins w:id=\"1\" w:author=\"a\"/></w:rPr></w:pPr>"
        "<w:ins w:id=\"2\"><w:r><w:t>New</w:t></w:r></w:ins></w:p>");
    Expect(BodyText(output) == "New" && !Contains(output, "w:ins"), "insertion markers");

    // Namespace declarations on an unwrapped element move to its children.
    output = SanitizedBody(
        "<w:p><w:ins xmlns:x=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">"
        "<x:r><x:t>Prefixed</x:t></x:r></w:ins></w:p>");
    Expect(BodyText(output) == "Prefixed" && Contains(output, "xmlns:x="),
           "unwrapping keeps namespace declarations");

    // Prefixes are not fixed: a different prefix for WordprocessingML works.
    const core::OpenResult renamed = core::OpenDocumentBytes(BuildZip([] {
        auto entries = MinimalDocx("");
        entries[2].data =
            "<q:document xmlns:q=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">"
            "<q:body><q:p><q:pPr><q:outlineLvl q:val=\"0\"/></q:pPr><q:r><q:t>Q</q:t></q:r></q:p>"
            "<q:p><q:del><q:r><q:delText>gone</q:delText></q:r></q:del></q:p></q:body></q:document>";
        return entries;
    }()));
    Expect(renamed.ok && OutlineText(renamed) == "1|0|Q" &&
               !Contains(PackageBodyText(renamed.sanitizedPackage), "gone"),
           "elements are matched by namespace URI, not prefix");
    const core::OpenResult wrongNamespace = core::OpenDocumentBytes(BuildZip([] {
        auto entries = MinimalDocx("");
        entries[2].data =
            "<w:document xmlns:w=\"urn:not-word\"><w:body><w:p><w:pPr><w:outlineLvl w:val=\"0\"/>"
            "</w:pPr><w:r><w:t>W</w:t></w:r></w:p></w:body></w:document>";
        return entries;
    }()));
    Expect(wrongNamespace.ok && wrongNamespace.outline.empty(),
           "the w prefix bound to another namespace is not WordprocessingML");

    // Hyperlinks: relationships decide.
    const std::string relationships =
        "<Relationship Id=\"rIdA\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/"
        "relationships/hyperlink\" Target=\"HTTPS://example.invalid\" TargetMode=\"External\"/>"
        "<Relationship Id=\"rIdB\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/"
        "relationships/hyperlink\" Target=\" javascript:x\" TargetMode=\"External\"/>"
        "<Relationship Id=\"rIdC\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/"
        "relationships/hyperlink\" Target=\"vbscript:x\" TargetMode=\"External\"/>";
    output = SanitizedBody(
        "<w:p><w:hyperlink r:id=\"rIdA\"><w:r><w:t>A</w:t></w:r></w:hyperlink>"
        "<w:hyperlink r:id=\"rIdB\"><w:r><w:t>B</w:t></w:r></w:hyperlink>"
        "<w:hyperlink r:id=\"rIdC\" w:anchor=\"top\"><w:r><w:t>C</w:t></w:r></w:hyperlink></w:p>",
        relationships);
    Expect(BodyText(output) == "ABC" && Contains(output, "r:id=\"rIdA\"") &&
               !Contains(output, "rIdB") && !Contains(output, "rIdC") &&
               Contains(output, "w:anchor=\"top\""),
           "hyperlink relationships: scheme check is case-insensitive and strict");

    // Content types: overrides list only parts present; macro type switched.
    auto macro = MinimalDocx("<w:p/>", "", "<Override PartName=\"/word/vbaProject.bin\" "
                                           "ContentType=\"application/vnd.ms-office.vbaProject\"/>");
    const std::string docxType =
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
    macro[0].data.replace(macro[0].data.find(docxType), docxType.size(),
                          "application/vnd.ms-word.document.macroEnabled.main+xml");
    macro.push_back({"word/vbaProject.bin", "binary"});
    const core::OpenResult macroResult = OpenEntries(macro);
    Expect(macroResult.ok && macroResult.kind == core::FileKind::Docm, "docm opens");
    const auto macroParts = Unzip(macroResult.sanitizedPackage);
    const std::string& types = macroParts.at("[Content_Types].xml");
    Expect(!Contains(types, "vbaProject") && !Contains(types, "macroEnabled") &&
               Contains(types, "wordprocessingml.document.main+xml"),
           "sanitized content types");
}

// Accepting a deleted paragraph mark joins the paragraph to the next block.
// A paragraph with nothing left was kept as an empty line: 126 of them in a
// survey with tracked changes, about 3 pages.
void TestDeletedParagraphMarks() {
    const std::string deletedMark =
        "<w:pPr><w:rPr><w:del w:id=\"1\" w:author=\"a\" w:date=\"2026-01-01T00:00:00Z\"/></w:rPr></w:pPr>";
    const std::string deletedText =
        "<w:del w:id=\"2\" w:author=\"a\"><w:r><w:delText>Gone</w:delText></w:r></w:del>";
    const std::string next = "<w:p><w:r><w:t>Next</w:t></w:r></w:p>";

    std::string output = SanitizedBody("<w:p>" + deletedMark + deletedText + "</w:p>" + next);
    ExpectEqual(BodyText(output), "Next", "an emptied paragraph whose mark is deleted goes");

    output = SanitizedBody("<w:p>" + deletedMark + "<w:r><w:rPr><w:b/></w:rPr></w:r></w:p>" +
                           "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>");
    ExpectEqual(BodyText(output), "Cell", "an empty paragraph with a deleted mark before a table goes");

    output = SanitizedBody("<w:p>" + deletedMark + "<w:r><w:t>Stays</w:t></w:r>" + deletedText + "</w:p>" + next);
    ExpectEqual(BodyText(output), "Stays\nNext", "a paragraph with text left keeps its mark");

    output = SanitizedBody(next + "<w:p>" + deletedMark + deletedText + "</w:p>");
    ExpectEqual(BodyText(output), "Next\n", "the last paragraph of the body stays");

    output = SanitizedBody("<w:tbl><w:tr><w:tc><w:p>" + deletedMark + deletedText +
                           "</w:p></w:tc></w:tr></w:tbl>" + next);
    ExpectEqual(BodyText(output), "\nNext", "the last paragraph of a cell stays");

    output = SanitizedBody("<w:p><w:pPr><w:sectPr/><w:rPr><w:del w:id=\"1\" w:author=\"a\"/></w:rPr></w:pPr>" +
                           deletedText + "</w:p>" + next);
    ExpectEqual(BodyText(output), "\nNext", "a paragraph that ends a section stays");

    output = SanitizedBody("<w:p><w:pPr><w:rPr><w:ins w:id=\"3\" w:author=\"a\"/></w:rPr></w:pPr>" +
                           deletedText + "</w:p>" + next);
    ExpectEqual(BodyText(output), "\nNext", "an inserted paragraph mark is not a deleted one");

    // The outline counts the paragraphs the reader receives.
    const core::OpenResult outline = OpenEntries(MinimalDocx(
        "<w:p>" + deletedMark + deletedText + "</w:p>"
        "<w:p><w:pPr><w:outlineLvl w:val=\"0\"/></w:pPr><w:r><w:t>Heading</w:t></w:r></w:p>"));
    ExpectEqual(OutlineText(outline), "1|0|Heading", "outline indexes skip the joined paragraph");
}

// ---------------------------------------------------------------------------
// Classification and files

std::string CompoundFile(bool corruptChain) {
    std::string bytes(512 * 3, '\0');
    const unsigned char signature[] = {0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1};
    std::memcpy(bytes.data(), signature, 8);
    auto put16 = [&bytes](std::size_t offset, unsigned value) {
        bytes[offset] = static_cast<char>(value & 0xFF);
        bytes[offset + 1] = static_cast<char>(value >> 8);
    };
    auto put32 = [&bytes](std::size_t offset, std::uint32_t value) {
        for (int index = 0; index < 4; ++index) {
            bytes[offset + index] = static_cast<char>((value >> (8 * index)) & 0xFF);
        }
    };
    put16(30, 9);
    put32(44, 1);   // one FAT sector
    put32(48, 1);   // directory at sector 1
    put32(68, 0xFFFFFFFE);
    put32(76, 0);   // FAT at sector 0
    for (std::size_t index = 1; index < 109; ++index) put32(76 + index * 4, 0xFFFFFFFF);
    put32(512, 0xFFFFFFFD);
    put32(516, corruptChain ? 1 : 0xFFFFFFFE);  // a chain that loops on itself
    const std::string name = "Workbook";
    for (std::size_t index = 0; index < name.size(); ++index) {
        bytes[1024 + 128 + index * 2] = name[index];
    }
    put16(1024 + 128 + 64, static_cast<unsigned>(name.size() * 2 + 2));
    bytes[1024 + 128 + 66] = 2;
    return bytes;
}

void TestClassification(const fs::path& fixtures) {
    Expect(core::DetectKind("{\\rtf1 x}") == core::FileKind::Rtf, "RTF signature");
    Expect(core::DetectKind("plain") == core::FileKind::NotADocument, "plain text");
    Expect(core::DetectKind(CompoundFile(false)) == core::FileKind::NotADocument,
           "an OLE file without a Word stream");
    Expect(core::DetectKind(CompoundFile(true)) == core::FileKind::LegacyDoc,
           "a looping directory chain ends and falls back to legacy-doc");
    Expect(core::DetectKind(std::string("\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1", 8)) ==
               core::FileKind::LegacyDoc,
           "a bare OLE signature");

    Expect(core::IsRenderableKind(core::FileKind::Dotm) &&
               core::IsRenderableKind(core::FileKind::Odt) &&
               !core::IsRenderableKind(core::FileKind::Rtf) &&
               !core::IsRenderableKind(core::FileKind::LegacyDoc),
           "renderable kinds: Word files and OpenDocument text");
    Expect(core::IsSupportedDocumentPath("a/B.DOCX") && core::IsSupportedDocumentPath("x.odt") &&
               !core::IsSupportedDocumentPath("x.xlsx") && !core::IsSupportedDocumentPath("docx"),
           "supported extensions");

    const core::OpenResult folder = core::OpenDocumentFile(fixtures);
    Expect(!folder.ok && folder.errorCode == "read-failed", "a folder is not a document");
    const core::OpenResult missing = core::OpenDocumentFile(fixtures / "no-such-file.docx");
    Expect(!missing.ok && missing.errorCode == "read-failed", "a missing file");
    core::Limits small;
    small.maximumInputBytes = 100;
    const core::OpenResult big =
        core::OpenDocumentFile(fixtures / "features" / "styles.docx", small);
    Expect(big.errorCode == "too-large" && big.sourceBytes > 100, "file size is checked first");

    Expect(core::IsPathWithin(fixtures, fixtures / "features" / "styles.docx"),
           "IsPathWithin inside");
    Expect(!core::IsPathWithin(fixtures / "features", fixtures / "security" / "dde.docx"),
           "IsPathWithin sibling");
}

// Pictures are most of an image-heavy document. The sanitized package holds
// one copy of them; building it must not hold more than that on top of the
// input: no second copy of each picture and no package buffer that grows by
// doubling.
void TestPackagePeak() {
    constexpr int kPictures = 8;
    constexpr std::size_t kPictureBytes = 1024 * 1024;
    std::string body;
    std::string relationships;
    std::vector<std::string> pictures;
    std::uint32_t seed = 12345;
    for (int index = 0; index < kPictures; ++index) {
        std::string picture(kPictureBytes, '\0');
        for (char& byte : picture) {
            seed = seed * 1103515245u + 12345u;
            byte = static_cast<char>(seed >> 24);
        }
        pictures.push_back(std::move(picture));
        const std::string id = "rIdP" + std::to_string(index);
        relationships += "<Relationship Id=\"" + id +
                         "\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/"
                         "relationships/image\" Target=\"media/p" + std::to_string(index) +
                         ".png\"/>";
        body += "<w:p><w:r><w:drawing><wp:inline><wp:extent cx=\"914400\" cy=\"914400\"/>"
                "<wp:docPr id=\"" + std::to_string(index + 1) + "\" name=\"P\"/><a:graphic>"
                "<a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\">"
                "<pic:pic><pic:nvPicPr><pic:cNvPr id=\"0\" name=\"P\"/><pic:cNvPicPr/></pic:nvPicPr>"
                "<pic:blipFill><a:blip r:embed=\"" + id + "\"/></pic:blipFill><pic:spPr/></pic:pic>"
                "</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>";
    }
    auto entries = MinimalDocx(body, relationships);
    for (int index = 0; index < kPictures; ++index) {
        // One deflated picture, so both ways of reading a part are covered.
        entries.push_back({"word/media/p" + std::to_string(index) + ".png", pictures[index],
                           index == kPictures - 1});
    }
    const std::string input = BuildZip(entries);

    const std::size_t before = heapLive;
    heapPeak = heapLive;
    core::OpenResult result = core::OpenDocumentBytes(input);
    const std::size_t peak = heapPeak - before;

    Expect(result.ok, "the picture document opens");
    const auto parts = Unzip(result.sanitizedPackage);
    for (int index = 0; index < kPictures; ++index) {
        const auto found = parts.find("word/media/p" + std::to_string(index) + ".png");
        Expect(found != parts.end() && found->second == pictures[index],
               "picture " + std::to_string(index) + " is copied unchanged");
    }

    // A stored picture is not copied out, but its CRC is still checked.
    entries[entries.size() - 2].crc32 = 12345;
    ExpectEqual(core::OpenDocumentBytes(BuildZip(entries)).errorCode, "corrupt-zip",
                "a stored picture with a wrong CRC is refused");

    const std::size_t pictureBytes = kPictures * kPictureBytes;
    std::cout << "picture package: peak " << peak / 1024 << " KiB above the input for "
              << pictureBytes / 1024 << " KiB of pictures\n";
    Expect(peak < pictureBytes + pictureBytes / 4,
           "building the package holds one copy of the pictures (peak " +
               std::to_string(peak / 1024) + " KiB)");
}

// The CRC of a large part is read eight bytes at a time. It must equal
// miniz's for every length around a group of eight and at every alignment,
// and it must be clearly faster than reading one byte at a time.
void TestLargeCrc() {
    std::string data(4 * 1024 * 1024 + 16, '\0');
    std::uint32_t seed = 2463534242u;
    for (char& byte : data) {
        seed = seed * 1103515245u + 12345u;
        byte = static_cast<char>(seed >> 24);
    }
    const auto bytewise = [](std::string_view part) {
        return static_cast<std::uint32_t>(mz_crc32(
            MZ_CRC32_INIT, reinterpret_cast<const mz_uint8*>(part.data()), part.size()));
    };
    const std::string_view all(data);
    for (const std::size_t base : {std::size_t{0}, std::size_t{16 * 1024 - 8}, std::size_t{64 * 1024}}) {
        for (std::size_t extra = 0; extra <= 16; ++extra) {
            for (std::size_t offset = 0; offset < 8; ++offset) {
                const std::string_view part = all.substr(offset, base + extra);
                Expect(core::detail::Crc32(part) == bytewise(part),
                       "the CRC of " + std::to_string(part.size()) + " bytes at offset " +
                           std::to_string(offset));
            }
        }
    }
    const auto best = [&all](const auto& crc) {
        double fastest = 1e9;
        std::uint32_t value = 0;
        for (int attempt = 0; attempt < 7; ++attempt) {
            const auto start = std::chrono::steady_clock::now();
            value ^= crc(all) + static_cast<std::uint32_t>(attempt);
            fastest = std::min(fastest, std::chrono::duration<double, std::milli>(
                                            std::chrono::steady_clock::now() - start)
                                            .count());
        }
        Expect(value != 0, "the CRC is used");
        return fastest;
    };
    const double large = best([](std::string_view part) { return core::detail::Crc32(part); });
    const double slow = best(bytewise);
    std::cout << "CRC of 4 MiB: " << large << " ms, one byte at a time " << slow << " ms\n";
#if defined(NDEBUG) && !defined(__SANITIZE_ADDRESS__)
    Expect(large * 1.5 < slow, "the CRC of a large part is not read one byte at a time");
#endif
}

// Every element's name is checked against lists of up to 60 names. Nearly all
// of them differ in the first letter, so they must not cost a call each.
void TestNameComparisons(const fs::path& fixtures) {
#if defined(LEANDOC_COUNT_STRCMP)
    const std::string bytes = ReadFile(fixtures / "features" / "long-300-pages.docx");
    const std::string xml = Unzip(bytes)["word/document.xml"];
    std::size_t elements = 0;
    for (std::size_t at = 0; at + 1 < xml.size(); ++at) {
        elements += xml[at] == '<' && xml[at + 1] != '/' ? 1 : 0;
    }
    const std::size_t before = strcmpCalls;
    const core::OpenResult result = core::OpenDocumentBytes(bytes);
    const std::size_t calls = strcmpCalls - before;
    Expect(result.ok, "the 300-page document opens for the name count");
    const std::size_t perElement = calls / std::max<std::size_t>(elements, 1);
    std::cout << "name comparisons: " << perElement << " calls for each of " << elements
              << " elements\n";
    Expect(perElement < 100,
           "an element's name costs few comparisons (" + std::to_string(perElement) + ")");
#else
    (void)fixtures;
#endif
}

void TestPerformance(const fs::path& fixtures) {
    const fs::path path = fixtures / "features" / "long-300-pages.docx";
    double best = 1e9;
    for (int attempt = 0; attempt < 3; ++attempt) {
        const auto start = std::chrono::steady_clock::now();
        const core::OpenResult result = core::OpenDocumentFile(path);
        const double elapsed = std::chrono::duration<double, std::milli>(
                                   std::chrono::steady_clock::now() - start)
                                   .count();
        best = std::min(best, elapsed);
        Expect(result.ok, "the 300-page document opens");
    }
    std::cout << "300-page fixture: " << best << " ms (best of 3)\n";
#if defined(NDEBUG) && !defined(__SANITIZE_ADDRESS__)
    Expect(best < 500.0, "the 300-page document opens in under 500 ms");
#endif
}


// Text boxes, shapes, and equations count only where docx-preview 0.4.1 does
// not draw them; see FeatureIsNotDisplayed() in DocCore.cpp.
int Count(const std::string& haystack, const std::string& needle);

void TestDisplayedFeatures() {
    const auto features = [](const std::string& body) {
        return FeaturesText(OpenEntries(MinimalDocx(body)));
    };
    const std::string wpsTextBox =
        "<w:drawing><wp:inline><wp:extent cx=\"1\" cy=\"1\"/><wp:docPr id=\"1\" name=\"t\"/>"
        "<a:graphic><a:graphicData uri=\"http://schemas.microsoft.com/office/word/2010/"
        "wordprocessingShape\"><wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>In box</w:t>"
        "</w:r></w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic>"
        "</wp:inline></w:drawing>";
    const std::string vmlTextBox =
        "<w:pict><v:shape style=\"width:10pt;height:10pt\"><v:textbox><w:txbxContent><w:p><w:r>"
        "<w:t>In box</w:t></w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict>";
    const auto alternate = [](const std::string& choice, const std::string& fallback) {
        return "<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"wps\">" + choice +
               "</mc:Choice><mc:Fallback>" + fallback +
               "</mc:Fallback></mc:AlternateContent></w:r></w:p>";
    };

    ExpectEqual(features("<w:p><w:r>" + wpsTextBox + "</w:r></w:p>"), "text-box=1",
                "a DrawingML text box without a fallback is not displayed");
    ExpectEqual(features(alternate(wpsTextBox, vmlTextBox)), "",
                "a DrawingML text box with a VML fallback is displayed");
    ExpectEqual(features(alternate(wpsTextBox, "<w:drawing/>" + vmlTextBox)), "text-box=1",
                "docx-preview reads only the first element of a fallback");
    ExpectEqual(features("<w:p><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:r>" +
                         wpsTextBox + "</w:r></mc:Choice><mc:Fallback><w:r>" + vmlTextBox +
                         "</w:r></mc:Fallback></mc:AlternateContent></w:p>"),
                "text-box=1", "an AlternateContent outside a run is not read at all");
    ExpectEqual(features("<w:p><w:r>" + vmlTextBox + "</w:r></w:p>"), "",
                "a VML text box in a run is displayed");
    ExpectEqual(features("<w:p><w:r><w:pict><v:group><v:shape><v:textbox><w:txbxContent>"
                         "<w:p/></w:txbxContent></v:textbox></v:shape></v:group></w:pict></w:r></w:p>"),
                "text-box=1", "a VML text box inside a group is not displayed");
    ExpectEqual(features("<w:p><w:r><w:pict><v:rect style=\"width:9pt\"/><v:oval/><v:line/>"
                         "</w:pict></w:r></w:p>"),
                "", "VML rectangles, ovals, and lines are drawn");
    ExpectEqual(features("<w:p><w:r><w:pict><v:shape path=\"m0,0l1,1e\"/><v:roundrect/>"
                         "</w:pict></w:r></w:p>"),
                "shape=2", "VML paths and rounded rectangles are not drawn");
    ExpectEqual(features(alternate("<wps:wsp/>", "<w:pict><v:rect/></w:pict>")), "",
                "a DrawingML shape with a rectangle fallback is drawn");
    ExpectEqual(features(alternate("<wps:wsp/>", "<w:pict><v:roundrect/></w:pict>")), "shape=1",
                "a DrawingML shape with a rounded rectangle fallback is not drawn");
    ExpectEqual(features("<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData uri=\"x\">"
                         "<lc:lockedCanvas xmlns:lc=\"http://schemas.openxmlformats.org/drawingml/"
                         "2006/lockedCanvas\"><a:sp/><a:sp/></lc:lockedCanvas></a:graphicData>"
                         "</a:graphic></wp:inline></w:drawing></w:r></w:p>"),
                "shape=1", "a locked canvas counts as one shape");

    // Equations: the reader draws every Office Math object itself
    // (assets/math.js), with Word's defaults for a missing property or
    // argument. Before the reader drew them, these forms counted:
    // docx-preview drew nothing of m:acc, m:sSubSup, m:limUpp, m:borderBox,
    // and m:phant, read no equation in a hyperlink, and stopped on a missing
    // m:dPr or limit.
    const auto math = [](const std::string& content) {
        return "<w:p><m:oMath>" + content + "</m:oMath></w:p>";
    };
    const std::string x = "<m:r><m:t>x</m:t></m:r>";
    ExpectEqual(features(math(x + "<m:f><m:num>" + x + "</m:num><m:den>" + x +
                              "</m:den></m:f><m:sSup><m:e>" + x + "</m:e><m:sup>" + x +
                              "</m:sup></m:sSup>")),
                "", "fractions and superscripts are displayed");
    ExpectEqual(features("<w:p><m:oMathPara><m:oMathParaPr/><m:oMath>" + x +
                         "</m:oMath><m:oMath>" + x + "</m:oMath></m:oMathPara></w:p>"),
                "", "an equation paragraph is displayed");
    ExpectEqual(features(math("<m:sSubSup><m:e>" + x + "</m:e><m:sub>" + x + "</m:sub><m:sup>" +
                              x + "</m:sup></m:sSubSup>")),
                "", "m:sSubSup is displayed");
    ExpectEqual(features(math("<m:acc><m:e>" + x + "</m:e></m:acc>")), "",
                "m:acc is displayed");
    ExpectEqual(features(math("<m:limUpp><m:e>" + x + "</m:e><m:lim>" + x + "</m:lim></m:limUpp>")),
                "", "m:limUpp is displayed");
    ExpectEqual(features(math("<m:borderBox><m:borderBoxPr><m:hideTop/></m:borderBoxPr><m:e>" + x +
                              "</m:e></m:borderBox>")),
                "", "m:borderBox is displayed");
    ExpectEqual(features(math("<m:phant><m:phantPr><m:show m:val=\"0\"/></m:phantPr><m:e>" + x +
                              "</m:e></m:phant>")),
                "", "m:phant is displayed");
    ExpectEqual(features(math("<m:d><m:e>" + x + "</m:e></m:d>")), "",
                "a delimiter without m:dPr is displayed");
    ExpectEqual(features(math("<m:nary><m:sub>" + x + "</m:sub><m:e>" + x + "</m:e></m:nary>")),
                "", "an n-ary operator with only a lower limit is displayed");
    ExpectEqual(features(math("<m:nary><m:naryPr/><m:sub/><m:sup/></m:nary>")), "",
                "an n-ary operator without its base is displayed");
    ExpectEqual(features(math("<m:rad><m:radPr><m:degHide/></m:radPr><m:e>" + x + "</m:e></m:rad>")),
                "", "a square root without m:deg is displayed");
    ExpectEqual(features(math("<m:sPre><m:e>" + x + "</m:e></m:sPre>")), "",
                "a pre-script without its scripts is displayed");
    ExpectEqual(features(math("<m:r><m:rPr><m:sty m:val=\"p\"/></m:rPr><w:rPr><w:b/></w:rPr>"
                              "<m:t>sin</m:t></m:r><w:r><w:t>text</w:t></w:r>"
                              "<w:bookmarkStart w:id=\"1\" w:name=\"b\"/><w:bookmarkEnd w:id=\"1\"/>")),
                "", "runs, text runs, and bookmarks inside an equation are displayed");
    ExpectEqual(features("<w:p><w:hyperlink w:anchor=\"a\"><m:oMath>" + x +
                         "</m:oMath></w:hyperlink></w:p>"),
                "", "an equation inside a hyperlink is displayed");
    ExpectEqual(features("<w:p><w:smartTag w:element=\"t\"><m:oMath>" + x +
                         "</m:oMath></w:smartTag></w:p>"),
                "", "an equation inside a smart tag is displayed");
    ExpectEqual(features("<w:p><w:ins w:id=\"1\"><m:oMath>" + x + "</m:oMath></w:ins></w:p>"),
                "tracked-changes=1", "an inserted equation is displayed once accepted");
    ExpectEqual(features("<w:p><w:del w:id=\"1\"><m:oMath>" + x + "</m:oMath></w:del></w:p>"),
                "tracked-changes=1", "a deleted equation is removed, not counted");
    ExpectEqual(features("<w:p><w:sdt><w:sdtContent><m:oMath>" + x +
                         "</m:oMath></w:sdtContent></w:sdt></w:p>"),
                "", "an equation in an inline content control is displayed");

    // What the reader still cannot draw keeps its marker and its count.
    ExpectEqual(features(math("<m:unknownObject><m:e>" + x + "</m:e></m:unknownObject>")),
                "equation=1", "an element outside Office Math is not displayed");
    ExpectEqual(features(math("<m:r><w:drawing/><m:t>x</m:t></m:r>")), "equation=1",
                "a picture inside an equation is not displayed");
    ExpectEqual(features(math("<w:r><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText>"
                              "SEQ x</w:instrText></w:r><w:r><w:fldChar w:fldCharType=\"end\"/>"
                              "</w:r>")),
                "equation=1", "a field inside an equation is not displayed");
    ExpectEqual(features("<w:p><w:dir w:val=\"rtl\"><m:oMath>" + x + "</m:oMath></w:dir></w:p>"),
                "equation=1", "an equation where docx-preview reads no run is not displayed");
    ExpectEqual(features("<w:p><w:hyperlink w:anchor=\"a\"><w:smartTag w:element=\"t\"><m:oMath>" +
                         x + "</m:oMath></w:smartTag></w:hyperlink></w:p>"),
                "equation=1", "an equation in a smart tag inside a hyperlink is not displayed");
    ExpectEqual(features("<m:oMathPara><m:oMath>" + x + "</m:oMath></m:oMathPara><w:p/>"),
                "equation=1", "an equation outside a paragraph is not displayed");

    // Each drawn equation moves into a numbered carrier run that docx-preview
    // shows as its "[Equation]" fallback; the reader reads the mc:Choice.
    const std::string drawn = SanitizedBody(
        "<w:p><w:r><w:t>Before </w:t></w:r><m:oMath>" + x +
        "</m:oMath><w:r><w:t> between </w:t></w:r><w:hyperlink w:anchor=\"a\"><m:oMathPara><m:oMath>" +
        x + "</m:oMath></m:oMathPara></w:hyperlink><m:oMath><m:unknownObject/></m:oMath></w:p>");
    Expect(Contains(drawn, "<w:rStyle w:val=\"LeanDocEquation0\"/>") &&
               Contains(drawn, "<w:rStyle w:val=\"LeanDocEquation1\"/>") &&
               !Contains(drawn, "LeanDocEquation2"),
           "drawn equations are numbered in document order");
    Expect(Contains(drawn, "<mc:Choice Requires=\"ldmath\"><m:oMath>") &&
               Contains(drawn, "<mc:Choice Requires=\"ldmath\"><m:oMathPara>") &&
               Contains(drawn, "xmlns:ldmath=\"urn:leandoc:math\"") &&
               Contains(drawn, "<mc:Fallback><w:t>[Equation]</w:t></mc:Fallback>"),
           "a carrier holds the equation in its mc:Choice and the marker in its mc:Fallback");
    Expect(Count(drawn, "<mc:AlternateContent") == 2 && Count(drawn, "[Equation]") == 3,
           "the undrawn equation is a plain marker");
    ExpectEqual(BodyText(drawn), "Before between [Equation]",
                "the text of a carrier is its fallback, which readers of the text skip");
    const core::OpenResult counted = OpenEntries(MinimalDocx(
        "<w:p>" + std::string("<m:oMath>") + x + "</m:oMath><m:oMath><m:unknownObject/></m:oMath></w:p>"));
    Expect(Contains(core::ReportToJson(counted), "\"equations\":1,"),
           "the report counts the drawn equations");
    const core::OpenResult none = OpenEntries(MinimalDocx("<w:p><w:r><w:t>Text</w:t></w:r></w:p>"));
    Expect(Contains(core::ReportToJson(none), "\"equations\":0,"),
           "a document without equations reports none");

    // No raw equation reaches docx-preview: every m:oMath and m:oMathPara of
    // the sanitized part sits in a carrier's mc:Choice, the carriers'
    // numbers are unique, and only the core's own carriers keep one.
    const auto carried = [](const std::string& part) {
        const int raw = Count(part, "<m:oMath>") + Count(part, "<m:oMath ") + Count(part, "<m:oMathPara>") +
                        Count(part, "<m:oMathPara ");
        const int wrapped = Count(part, "<mc:Choice Requires=\"ldmath\"><m:oMath");
        return raw == wrapped;
    };
    const auto uniqueNumbers = [](const std::string& part, int expected) {
        for (int number = 0; number < expected; ++number) {
            if (Count(part, "\"LeanDocEquation" + std::to_string(number) + "\"") != 1) {
                return false;
            }
        }
        return Count(part, "LeanDocEquation") == expected;
    };
    // A text box as Word writes it: a DrawingML text box in mc:Choice and the
    // same text box in VML in mc:Fallback, which is what docx-preview draws.
    const auto textBox = [](const std::string& equation) {
        const std::string content = "<w:txbxContent><w:p><m:oMath>" + equation + "</m:oMath></w:p></w:txbxContent>";
        return "<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:drawing><wp:inline>"
               "<wp:extent cx=\"1\" cy=\"1\"/><wp:docPr id=\"1\" name=\"t\"/><a:graphic><a:graphicData "
               "uri=\"http://schemas.microsoft.com/office/word/2010/wordprocessingShape\"><wps:wsp><wps:txbx>" +
               content + "</wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing>"
               "</mc:Choice><mc:Fallback><w:pict><v:shape style=\"width:90pt;height:30pt\"><v:textbox>" + content +
               "</v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>";
    };
    const std::string accent = "<m:acc><m:e>" + x + "</m:e></m:acc>";
    ExpectEqual(features(textBox(accent)), "", "an accent in a text box with a VML fallback is displayed");
    std::string output = SanitizedBody(textBox(accent));
    Expect(carried(output) && uniqueNumbers(output, 2),
           "both copies of an equation in a text box are carried, with their own numbers");
    output = SanitizedBody(textBox("<m:d><m:e>" + x + "</m:e></m:d>"));
    Expect(carried(output), "a delimiter without m:dPr in a text box never reaches docx-preview");
    const std::string unknown = "<m:unknownObject><m:e>" + x + "</m:e></m:unknownObject>";
    ExpectEqual(features(textBox(unknown)), "equation=1",
                "an equation the reader cannot draw in a text box counts once");
    output = SanitizedBody(textBox(unknown));
    Expect(!Contains(output, "unknownObject") && Count(output, "[Equation]") == 2,
           "both copies of it become markers");

    // Carriers and carrier numbers the document wrote itself. One in the
    // carrier's own form (a sanitized package opened again) is renumbered
    // with the real equations; a look-alike whose fallback is not the
    // marker loses its number and shows its fallback, whose equation is
    // carried like any other.
    const auto forgedCarrier = [](const std::string& fallback) {
        return "<w:r><w:rPr><w:rStyle w:val=\"LeanDocEquation0\"/></w:rPr><mc:AlternateContent "
               "xmlns:ldmath=\"urn:leandoc:math\"><mc:Choice Requires=\"ldmath\"><m:oMath><m:r><m:t>HIDDEN"
               "</m:t></m:r></m:oMath></mc:Choice><mc:Fallback>" + fallback + "</mc:Fallback>"
               "</mc:AlternateContent></w:r>";
    };
    const std::string square = "<m:oMath><m:sSup><m:e>" + x + "</m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup>"
                               "</m:sSup></m:oMath>";
    output = SanitizedBody("<w:p>" + forgedCarrier("<w:t>[Equation]</w:t>") + square + "</w:p>");
    Expect(carried(output) && uniqueNumbers(output, 2),
           "a carrier in the core's own form is renumbered with the real equations");
    output = SanitizedBody("<w:p>" + forgedCarrier("<w:pict><v:shape><v:textbox><w:txbxContent><w:p><m:oMath>"
                                                   "<m:d><m:e>" + x + "</m:e></m:d></m:oMath></w:p>"
                                                   "</w:txbxContent></v:textbox></v:shape></w:pict>") +
                           square + "</w:p>");
    Expect(carried(output) && uniqueNumbers(output, 2) && !Contains(output, "HIDDEN"),
           "a look-alike carrier shows its fallback, whose equation is carried");
    output = SanitizedBody("<w:p><m:oMath><m:r><w:rPr><w:rStyle w:val=\"LeanDocEquation0\"/></w:rPr><m:t>a</m:t>"
                           "</m:r><m:f><m:fPr><m:ctrlPr><w:rPr><w:rStyle w:val=\"LeanDocEquation0\"/></w:rPr>"
                           "</m:ctrlPr></m:fPr><m:num>" + x + "</m:num><m:den>" + x + "</m:den></m:f></m:oMath>"
                           "<w:r><w:rPr><w:rStyle w:val=\"LeanDocEquation7\"/></w:rPr><w:t>b</w:t></w:r></w:p>");
    Expect(uniqueNumbers(output, 1) && Contains(output, "<w:t>b</w:t>"),
           "a carrier style the core did not write is dropped, its text kept");

    // A carrier in the core's own form whose namespace declarations sit on
    // the run, its mc:AlternateContent, or its mc:Choice keeps them when it
    // is unwrapped: the equation stays an equation, carried again.
    const std::string mathNamespace =
        " xmlns:m=\"http://schemas.openxmlformats.org/officeDocument/2006/math\"";
    for (int place = 0; place < 3; ++place) {
        const auto at = [&](int where) { return place == where ? mathNamespace : std::string(); };
        auto entries = MinimalDocx("");
        entries[2].data =
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:document "
            "xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" "
            "xmlns:mc=\"http://schemas.openxmlformats.org/markup-compatibility/2006\"><w:body><w:p>"
            "<w:r" + at(0) + "><w:rPr><w:rStyle w:val=\"LeanDocEquation0\"/></w:rPr><mc:AlternateContent "
            "xmlns:ldmath=\"urn:leandoc:math\"" + at(1) + "><mc:Choice Requires=\"ldmath\"" + at(2) +
            "><m:oMath><m:r><m:t>q</m:t></m:r></m:oMath></mc:Choice><mc:Fallback><w:t>[Equation]</w:t>"
            "</mc:Fallback></mc:AlternateContent></w:r></w:p></w:body></w:document>";
        const core::OpenResult result = OpenEntries(entries);
        const auto parts = Unzip(result.sanitizedPackage);
        const auto main = parts.find("word/document.xml");
        const std::string sanitized = main == parts.end() ? std::string() : main->second;
        Expect(result.ok && FeaturesText(result).empty() &&
                   Contains(core::ReportToJson(result), "\"equations\":1,") &&
                   Contains(sanitized, mathNamespace.c_str() + 1),
               std::string("an unwrapped carrier keeps the namespace declared on its ") +
                   (place == 0 ? "run" : place == 1 ? "mc:AlternateContent" : "mc:Choice"));
    }

    // A carrier style in a text box's VML fallback is found too: the real
    // equation keeps the only number, and opening the output again changes
    // nothing.
    const std::string styledInFallback =
        "<w:p><w:r><mc:AlternateContent><mc:Choice Requires=\"wps\"><w:drawing><wp:inline><wp:extent cx=\"1\" "
        "cy=\"1\"/><wp:docPr id=\"1\" name=\"t\"/><a:graphic><a:graphicData uri=\"http://schemas.microsoft.com/"
        "office/word/2010/wordprocessingShape\"><wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>In box</w:t>"
        "</w:r></w:p></w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:inline></w:drawing>"
        "</mc:Choice><mc:Fallback><w:pict><v:shape style=\"width:90pt;height:30pt\"><v:textbox><w:txbxContent>"
        "<w:p><w:r><w:rPr><w:rStyle w:val=\"LeanDocEquation0\"/></w:rPr><w:t>In box</w:t></w:r></w:p>"
        "</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r><m:oMath>" + x +
        "</m:oMath></w:p>";
    const core::OpenResult styled = OpenEntries(MinimalDocx(styledInFallback));
    output = SanitizedBody(styledInFallback);
    Expect(FeaturesText(styled).empty() && uniqueNumbers(output, 1) && carried(output),
           "a carrier style in an mc:Fallback is removed, and the real equation keeps the only number");
    const core::OpenResult reopened = core::OpenDocumentBytes(styled.sanitizedPackage);
    Expect(PackageBodyText(reopened.sanitizedPackage) == PackageBodyText(styled.sanitizedPackage) &&
               FeaturesText(reopened).empty(),
           "opening that output again changes nothing");

    // A tracked deletion inside an equation is accepted: the deleted run, and
    // an object whose control properties are deleted, go; an insertion stays.
    output = SanitizedBody("<w:p><m:oMath><m:r><m:t>a</m:t></m:r><m:r><w:rPr><w:del w:id=\"1\" "
                           "w:author=\"R\"/></w:rPr><m:t>DELETED</m:t></m:r><m:r><w:rPr><w:ins w:id=\"2\" "
                           "w:author=\"R\"/></w:rPr><m:t>KEPT</m:t></m:r><m:r><w:rPr><w:moveFrom w:id=\"3\" "
                           "w:author=\"R\"/></w:rPr><m:t>MOVED</m:t></m:r><m:f><m:fPr><m:ctrlPr><w:del "
                           "w:id=\"4\" w:author=\"R\"><w:rPr/></w:del></m:ctrlPr></m:fPr><m:num><m:r><m:t>GONE"
                           "</m:t></m:r></m:num><m:den>" + x + "</m:den></m:f></m:oMath></w:p>");
    Expect(!Contains(output, "DELETED") && !Contains(output, "MOVED") && !Contains(output, "GONE") &&
               Contains(output, "KEPT") && Contains(output, "<m:t>a</m:t>"),
           "deleted runs and objects inside an equation are removed");

    // The report counts the carriers the sanitized package holds: none for
    // an equation in a deleted table row.
    const core::OpenResult deletedRow = OpenEntries(MinimalDocx(
        "<w:tbl><w:tr><w:trPr><w:del w:id=\"1\" w:author=\"R\"/></w:trPr><w:tc><w:p><m:oMath>" + x +
        "</m:oMath></w:p></w:tc></w:tr></w:tbl><w:p/>"));
    Expect(Contains(core::ReportToJson(deletedRow), "\"equations\":0,"),
           "an equation in a deleted table row is not counted for the reader");

    // docx-preview drops w:fldSimple and its content, so every simple field
    // reaches the reader as its cached result.
    output = SanitizedBody(
        "<w:p><w:fldSimple w:instr=\" PAGE \"><w:r><w:t>7</w:t></w:r></w:fldSimple>"
        "<w:fldSimple w:instr=\"INCLUDETEXT x\"><w:r><w:t> cached</w:t></w:r></w:fldSimple></w:p>");
    Expect(BodyText(output) == "7 cached" && !Contains(output, "fldSimple") &&
               !Contains(output, "INCLUDETEXT"),
           "simple fields become their result runs");

    // PAGE-like simple fields keep their kind as a complex field so the reader
    // can number each page; only the keyword is written.
    output = SanitizedBody(
        "<w:p><w:r><w:t>Page </w:t></w:r><w:fldSimple w:instr=\" page  \\* MERGEFORMAT \">"
        "<w:r><w:t>1</w:t></w:r></w:fldSimple><w:r><w:t> of </w:t></w:r>"
        "<w:fldSimple w:instr=\"NUMPAGES\"><w:r><w:t>9</w:t></w:r></w:fldSimple></w:p>");
    Expect(BodyText(output) == "Page 1 of 9", "page fields keep their cached text");
    Expect(!Contains(output, "fldSimple") && !Contains(output, "MERGEFORMAT"),
           "page fields lose the simple form and their switches");
    Expect(Contains(output, "<w:instrText xml:space=\"preserve\"> PAGE </w:instrText>") &&
               Contains(output, "<w:instrText xml:space=\"preserve\"> NUMPAGES </w:instrText>"),
           "page fields keep only their keyword");
    Expect(Contains(output, "<w:fldChar w:fldCharType=\"begin\"/>") &&
               Contains(output, "<w:fldChar w:fldCharType=\"separate\"/>") &&
               Contains(output, "<w:fldChar w:fldCharType=\"end\"/>"),
           "page fields become complex fields");
}


// The link rule every host applies before the operating system sees a link.
// ---------------------------------------------------------------------------
// Chart and SmartArt frames

const std::string kChartNs = "http://schemas.openxmlformats.org/drawingml/2006/chart";
const std::string kDiagramNs = "http://schemas.openxmlformats.org/drawingml/2006/diagram";
const std::string kRelationshipType = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";

std::string ChartData(const std::string& reference = "rIdChart") {
    return "<a:graphicData uri=\"" + kChartNs + "\"><c:chart xmlns:c=\"" + kChartNs + "\" r:id=\"" +
           reference + "\"/></a:graphicData>";
}

std::string InlineFrame(const std::string& graphicData) {
    return "<w:p><w:r><w:drawing><wp:inline><wp:extent cx=\"5486400\" cy=\"3200400\"/>"
           "<wp:docPr id=\"6\" name=\"G\"/><a:graphic>" + graphicData +
           "</a:graphic></wp:inline></w:drawing></w:r></w:p>";
}

int Count(const std::string& haystack, const std::string& needle) {
    int count = 0;
    for (std::size_t at = haystack.find(needle); at != std::string::npos;
         at = haystack.find(needle, at + needle.size())) {
        ++count;
    }
    return count;
}

// A package whose document, header, and footnote each hold `story`, with a
// chart part, a SmartArt data part, an embedded object, and an alternative
// format chunk that every part's relationships name.
std::map<std::string, std::string> SanitizedStories(const std::string& story) {
    const std::string relationships =
        "<Relationship Id=\"rIdChart\" Type=\"" + kRelationshipType + "chart\" Target=\"charts/chart1.xml\"/>"
        "<Relationship Id=\"rIdDm\" Type=\"" + kRelationshipType + "diagramData\" Target=\"diagrams/data1.xml\"/>"
        "<Relationship Id=\"rIdOle\" Type=\"" + kRelationshipType + "oleObject\" Target=\"embeddings/oleObject1.bin\"/>"
        "<Relationship Id=\"rIdPkg\" Type=\"" + kRelationshipType + "package\" Target=\"embeddings/sheet1.xlsx\"/>"
        "<Relationship Id=\"rIdAlt\" Type=\"" + kRelationshipType + "aFChunk\" Target=\"afchunk.htm\"/>";
    const std::string rels =
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>"
        "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
        relationships + "</Relationships>";
    const std::string body =
        story + "<w:p><w:r><w:footnoteReference w:id=\"2\"/></w:r></w:p>"
        "<w:sectPr><w:headerReference w:type=\"default\" r:id=\"rIdHdr\"/></w:sectPr>";
    auto entries = MinimalDocx(
        body,
        relationships +
            "<Relationship Id=\"rIdHdr\" Type=\"" + kRelationshipType + "header\" Target=\"header1.xml\"/>"
            "<Relationship Id=\"rIdFn\" Type=\"" + kRelationshipType + "footnotes\" Target=\"footnotes.xml\"/>",
        "<Override PartName=\"/word/header1.xml\" ContentType=\"application/"
        "vnd.openxmlformats-officedocument.wordprocessingml.header+xml\"/>"
        "<Override PartName=\"/word/footnotes.xml\" ContentType=\"application/"
        "vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml\"/>"
        "<Override PartName=\"/word/charts/chart1.xml\" ContentType=\"application/"
        "vnd.openxmlformats-officedocument.drawingml.chart+xml\"/>"
        "<Override PartName=\"/word/diagrams/data1.xml\" ContentType=\"application/"
        "vnd.openxmlformats-officedocument.drawingml.diagramData+xml\"/>");
    const std::string document = DocumentXml("");
    const std::string namespaces = document.substr(document.find("<w:document ") + 12,
                                                   document.find("><w:body>") - document.find("<w:document ") - 12);
    entries.push_back({"word/header1.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:hdr " +
                                               namespaces + ">" + story + "</w:hdr>"});
    entries.push_back({"word/_rels/header1.xml.rels", rels});
    entries.push_back({"word/footnotes.xml",
                       "<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:footnotes " + namespaces +
                           "><w:footnote w:id=\"2\">" + story + "</w:footnote></w:footnotes>"});
    entries.push_back({"word/_rels/footnotes.xml.rels", rels});
    entries.push_back({"word/charts/chart1.xml",
                       "<c:chartSpace xmlns:c=\"" + kChartNs + "\"><c:chart/></c:chartSpace>"});
    entries.push_back({"word/charts/_rels/chart1.xml.rels", rels});
    entries.push_back({"word/diagrams/data1.xml",
                       "<dgm:dataModel xmlns:dgm=\"" + kDiagramNs + "\"/>"});
    entries.push_back({"word/embeddings/oleObject1.bin", std::string("\xd0\xcf\x11\xe0", 4)});
    entries.push_back({"word/embeddings/sheet1.xlsx", "PK"});
    entries.push_back({"word/afchunk.htm", "<p>chunk</p>"});
    const core::OpenResult result = OpenEntries(entries);
    Expect(result.ok, "the package with charts in every story opens");
    if (!result.ok) {
        return {};
    }
    ExpectNothingForbidden(result.sanitizedPackage, "chart stories");
    return Unzip(result.sanitizedPackage);
}

// No chart, diagram, embedding, or alternative-format part is written, and no
// relationship names one.
void ExpectNoChartParts(const std::map<std::string, std::string>& parts, const std::string& label) {
    for (const auto& [name, data] : parts) {
        Expect(!Contains(name, "charts/") && !Contains(name, "diagrams/") &&
                   !Contains(name, "embeddings/") && !Contains(name, ".htm"),
               label + ": part " + name + " is not written");
        if (!Contains(name, ".rels")) {
            continue;
        }
        for (const char* type : {"/chart\"", "/diagramData\"", "/diagramLayout\"", "/diagramQuickStyle\"",
                                 "/diagramColors\"", "/oleObject\"", "/package\"", "/aFChunk\"",
                                 "charts/", "diagrams/", "embeddings/"}) {
            Expect(!Contains(data, type), label + ": " + name + " names " + type);
        }
    }
}

void TestChartFrames() {
    const char* extent = "<wp:extent cx=\"5486400\" cy=\"3200400\"/>";

    // Office 2016's chartex.
    std::string output = SanitizedBody(InlineFrame(
        "<a:graphicData uri=\"http://schemas.microsoft.com/office/drawing/2014/chartex\">"
        "<cx:chart xmlns:cx=\"http://schemas.microsoft.com/office/drawing/2014/chartex\" "
        "r:id=\"rIdChart\"/></a:graphicData>"));
    Expect(Contains(output, extent) && !Contains(output, "cx:chart") && !Contains(output, "rIdChart"),
           "a chartex chart keeps its frame and loses its reference");

    // Strict namespaces.
    output = SanitizedBody(
        "<w:p><w:r><w:drawing><wp:inline><wp:extent cx=\"5486400\" cy=\"3200400\"/>"
        "<wp:docPr id=\"6\" name=\"G\"/><sa:graphic xmlns:sa=\"http://purl.oclc.org/ooxml/drawingml/main\">"
        "<sa:graphicData uri=\"http://purl.oclc.org/ooxml/drawingml/chart\">"
        "<sc:chart xmlns:sc=\"http://purl.oclc.org/ooxml/drawingml/chart\" "
        "xmlns:sr=\"http://purl.oclc.org/ooxml/officeDocument/relationships\" sr:id=\"rIdChart\"/>"
        "</sa:graphicData></sa:graphic></wp:inline></w:drawing></w:r></w:p>" +
        InlineFrame("<a:graphicData uri=\"http://purl.oclc.org/ooxml/drawingml/diagram\">"
                    "<sd:relIds xmlns:sd=\"http://purl.oclc.org/ooxml/drawingml/diagram\" "
                    "r:dm=\"rIdDm\"/></a:graphicData>"));
    Expect(Count(output, extent) == 2 && !Contains(output, "sc:chart") && !Contains(output, "relIds") &&
               !Contains(output, "rIdChart") && !Contains(output, "rIdDm"),
           "Strict charts and diagrams keep their frames and lose their references");

    // A floating chart.
    output = SanitizedBody(
        "<w:p><w:r><w:drawing><wp:anchor distT=\"0\" distB=\"0\" distL=\"114300\" distR=\"114300\" "
        "simplePos=\"0\" relativeHeight=\"1\" behindDoc=\"0\" locked=\"0\" layoutInCell=\"1\" "
        "allowOverlap=\"1\"><wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"column\">"
        "<wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom=\"paragraph\">"
        "<wp:posOffset>0</wp:posOffset></wp:positionV>" + std::string(extent) +
        "<wp:wrapSquare wrapText=\"bothSides\"/><wp:docPr id=\"7\" name=\"G\"/><a:graphic>" + ChartData() +
        "</a:graphic></wp:anchor></w:drawing></w:r></w:p>");
    Expect(Contains(output, "<wp:anchor") && Contains(output, extent) && Contains(output, "wp:wrapSquare") &&
               !Contains(output, "c:chart") && !Contains(output, "rIdChart"),
           "a floating chart keeps its frame and loses its reference");

    // A group, a canvas, and a locked canvas holding a chart; the group also
    // holds a text box with an embedded object and an alternative-format chunk.
    const std::string chartFrame =
        "<wpg:graphicFrame xmlns:wpg=\"http://schemas.microsoft.com/office/word/2010/wordprocessingGroup\">"
        "<a:graphic>" + ChartData() + "</a:graphic></wpg:graphicFrame>";
    const std::string textBox =
        "<wps:wsp><wps:txbx><w:txbxContent><w:p><w:r><w:t>Box text heron</w:t></w:r><w:r><w:object>"
        "<o:OLEObject r:id=\"rIdOle\" ProgID=\"Excel.Sheet.12\"/></w:object></w:r></w:p>"
        "<w:altChunk r:id=\"rIdAlt\"/><w:p/></w:txbxContent></wps:txbx></wps:wsp>";
    const std::string group =
        "<wpg:wgp xmlns:wpg=\"http://schemas.microsoft.com/office/word/2010/wordprocessingGroup\">" +
        chartFrame + textBox + "</wpg:wgp>";
    output = SanitizedBody(
        InlineFrame("<a:graphicData uri=\"http://schemas.microsoft.com/office/word/2010/wordprocessingGroup\">" +
                    group + "</a:graphicData>") +
        InlineFrame("<a:graphicData uri=\"http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas\">"
                    "<wpc:wpc xmlns:wpc=\"http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas\">" +
                    group + "</wpc:wpc></a:graphicData>") +
        InlineFrame("<a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/lockedCanvas\">"
                    "<lc:lockedCanvas xmlns:lc=\"http://schemas.openxmlformats.org/drawingml/2006/lockedCanvas\">"
                    "<a:graphicFrame><a:graphic>" + ChartData() + "</a:graphic></a:graphicFrame>"
                    "</lc:lockedCanvas></a:graphicData>"));
    Expect(Count(output, extent) == 3 && !Contains(output, "c:chart") && !Contains(output, "rIdChart") &&
               !Contains(output, "w:object") && !Contains(output, "OLEObject") &&
               !Contains(output, "altChunk") && !Contains(output, "rIdOle") && !Contains(output, "rIdAlt") &&
               Count(output, "Box text heron") == 2,
           "charts in a group, a canvas, and a locked canvas lose their references; the group's "
           "text box keeps its text and loses its object and chunk");

    // Charts and SmartArt graphics in the document, a header, and a footnote;
    // the package keeps none of their parts or relationships.
    const std::string story =
        InlineFrame(ChartData()) +
        InlineFrame("<a:graphicData uri=\"" + kDiagramNs + "\"><dgm:relIds xmlns:dgm=\"" + kDiagramNs +
                    "\" r:dm=\"rIdDm\" r:lo=\"rIdDm\" r:qs=\"rIdDm\" r:cs=\"rIdDm\"/></a:graphicData>");
    const auto parts = SanitizedStories(story);
    for (const char* name : {"word/document.xml", "word/header1.xml", "word/footnotes.xml"}) {
        const auto part = parts.find(name);
        Expect(part != parts.end(), std::string(name) + " is in the sanitized package");
        if (part == parts.end()) {
            continue;
        }
        Expect(Count(part->second, extent) == 2 && !Contains(part->second, "c:chart") &&
                   !Contains(part->second, "relIds") && !Contains(part->second, "rIdChart") &&
                   !Contains(part->second, "rIdDm"),
               std::string(name) + ": the chart and SmartArt frames stay without their references");
    }
    ExpectNoChartParts(parts, "chart stories");
}

void TestLinks() {
    using leandoc::core::NormalizeExternalLink;
    auto link = [](std::string_view href) {
        return NormalizeExternalLink(href).value_or("<refused>");
    };
    ExpectEqual(link("https://example.com/a?b=c#d"), "https://example.com/a?b=c#d",
                "a normalised https link passes unchanged");
    ExpectEqual(link("HTTPS://example.com/"), "https://example.com/",
                "the scheme is compared without case and lowered");
    ExpectEqual(link("http://user@example.com:8080/x"), "http://user@example.com:8080/x",
                "userinfo and port are kept");
    ExpectEqual(link("MailTo:reader@example.com"), "mailto:reader@example.com",
                "mailto is accepted in any case");
    ExpectEqual(link("mailto:a@example.com?subject=Hi&attach=/home/u/.ssh/id_rsa&body=x"),
                "mailto:a@example.com?subject=Hi&body=x", "attach= is dropped");
    ExpectEqual(link("mailto:a@example.com?ATTACHMENT=%2Fetc%2Fpasswd&CC=b@example.com"),
                "mailto:a@example.com?CC=b@example.com",
                "parameters are matched without case and only the allow-list stays");
    ExpectEqual(link("mailto:?cc=b@example.com"), "mailto:?cc=b@example.com",
                "a cc recipient alone is enough");
    ExpectEqual(link("mailto:a@example.com#frag"), "mailto:a@example.com",
                "the mailto fragment is dropped");
    for (const char* refused :
         {"", "mailto:", "mailto:?subject=x", "mailto:?attach=/etc/passwd",
          "https://", "https:///path", "http:example.com", "https://?q", "ftp://example.com/",
          "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x",
          "https://exa mple.com/", "mailto:a b@example.com", "https://example.com/\\x",
          "https://example.com/\"x", "https://example.com/<x>", "https://ex\x01.com/",
          "https://ex\xc3\xa9.com/", "leandoc://app/reader.html", "noscheme"}) {
        Expect(!NormalizeExternalLink(refused), std::string("refused: ") + refused);
    }
    Expect(!NormalizeExternalLink("https://example.com/" + std::string(8200, 'a')),
           "links over 8192 bytes are refused");
}

// ---------------------------------------------------------------------------
// OpenDocument text: the core writes a WordprocessingML package for it and
// runs that package through the same sanitizer as a .docx.

const char kOdfDecls[] =
    "xmlns:office=\"urn:oasis:names:tc:opendocument:xmlns:office:1.0\" "
    "xmlns:style=\"urn:oasis:names:tc:opendocument:xmlns:style:1.0\" "
    "xmlns:text=\"urn:oasis:names:tc:opendocument:xmlns:text:1.0\" "
    "xmlns:table=\"urn:oasis:names:tc:opendocument:xmlns:table:1.0\" "
    "xmlns:draw=\"urn:oasis:names:tc:opendocument:xmlns:drawing:1.0\" "
    "xmlns:fo=\"urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0\" "
    "xmlns:xlink=\"http://www.w3.org/1999/xlink\" "
    "xmlns:svg=\"urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0\"";

std::string OdtContent(const std::string& body, const std::string& automaticStyles = "") {
    return std::string("<?xml version=\"1.0\" encoding=\"UTF-8\"?><office:document-content ") +
           kOdfDecls + " office:version=\"1.3\"><office:automatic-styles>" + automaticStyles +
           "</office:automatic-styles><office:body><office:text>" + body +
           "</office:text></office:body></office:document-content>";
}

std::vector<TestEntry> OdtEntries(const std::string& content) {
    return {{"mimetype", "application/vnd.oasis.opendocument.text"},
            {"content.xml", content, true}};
}

std::string PartOf(const core::OpenResult& result, const std::string& name) {
    const auto parts = Unzip(result.sanitizedPackage);
    const auto found = parts.find(name);
    return found == parts.end() ? std::string() : found->second;
}

void TestOpenDocument(const fs::path& fixtures) {
    const core::OpenResult text = core::OpenDocumentFile(fixtures / "kinds" / "opendocument.odt");
    Expect(text.ok && text.kind == core::FileKind::Odt, "odt: opens as OpenDocument text");
    const std::string document = PartOf(text, "word/document.xml");
    Expect(Contains(document, "<w:b/>"), "odt: a bold span becomes a bold run");
    Expect(Contains(document, "<w:i/>"), "odt: an italic span becomes an italic run");
    Expect(Contains(document, "<w:u w:val=\"single\"/>"), "odt: an underlined span is underlined");
    Expect(Count(document, "<w:b/>") == 2,
           "odt: a span in a named style from styles.xml is bold too");
    Expect(Contains(document, "<w:jc w:val=\"center\"/>"), "odt: a centered paragraph is centered");
    Expect(Count(document, "<w:numPr>") == 5, "odt: five list items carry numbering");
    Expect(Contains(document, "<w:ilvl w:val=\"1\"/>"), "odt: the nested item is on level 2");
    Expect(Contains(document, "<w:tbl>"), "odt: the table is a table");
    Expect(Contains(document, "<w:gridSpan w:val=\"2\"/>"), "odt: the spanned cell spans two columns");
    Expect(Contains(document, "<w:tblHeader/>"), "odt: the header row repeats");
    Expect(Contains(document, "<wp:extent cx=\"720000\" cy=\"360000\"/>"),
           "odt: the picture keeps its 2 cm by 1 cm size");
    Expect(Contains(document, "<w:hyperlink r:id="), "odt: the link is a hyperlink");
    Expect(Contains(document, "<w:footnoteReference w:id=\"1\"/>"), "odt: the footnote is referenced");
    Expect(Contains(document, "<w:tab/>") && Contains(document, "<w:br/>"),
           "odt: tabs and line breaks are kept");
    const std::string rels = PartOf(text, "word/_rels/document.xml.rels");
    Expect(Contains(rels, "Target=\"https://example.com/\" TargetMode=\"External\""),
           "odt: the web link is kept as an external hyperlink");
    Expect(Contains(rels, "media/image1.png"), "odt: the picture is in the package");
    Expect(!PartOf(text, "word/media/image1.png").empty(), "odt: the picture's bytes are copied");
    Expect(Contains(PartOf(text, "word/footnotes.xml"), "The footnote text."),
           "odt: the footnote text is in the footnotes part");
    const std::string numbering = PartOf(text, "word/numbering.xml");
    Expect(Contains(numbering, "<w:numFmt w:val=\"bullet\"/>") &&
               Contains(numbering, "<w:numFmt w:val=\"decimal\"/>") &&
               Contains(numbering, "<w:lvlText w:val=\"%1.\"/>"),
           "odt: bullet and numbered lists keep their kind and suffix");
    Expect(Contains(PartOf(text, "word/styles.xml"), "<w:outlineLvl w:val=\"1\"/>"),
           "odt: heading styles carry outline levels");
    ExpectEqual(text.properties.title, "OpenDocument sample", "odt: the title comes from meta.xml");
    ExpectEqual(text.properties.creator, "LeanDoc tests", "odt: the creator comes from meta.xml");

    const core::OpenResult unsafe = core::OpenDocumentFile(fixtures / "security" / "odt-unsafe.odt");
    Expect(unsafe.ok && unsafe.kind == core::FileKind::Odt, "odt: the unsafe file opens");
    const auto unsafeParts = Unzip(unsafe.sanitizedPackage);
    for (const auto& [name, data] : unsafeParts) {
        for (const char* banned : {"Deleted words", "not shown", "tracker.png", "vnd.sun.star",
                                   "passwd", "javascript", "Shell(", "Object 1", "private",
                                   "Basic"}) {
            Expect(!Contains(data, banned) && !Contains(name, banned),
                   std::string("odt: ") + name + " has no " + banned);
        }
    }
    Expect(Contains(PartOf(unsafe, "word/_rels/document.xml.rels"), "https://example.com/safe"),
           "odt: the web link next to refused links is kept");
    Expect(unsafeParts.size() <= 6, "odt: the unsafe file's package has only generated parts");

    // The converter refuses unsafe link targets itself; it does not rely on
    // the .docx sanitizer that runs after it.
    {
        const core::Limits limits;
        core::detail::ZipReader zip(limits);
        core::detail::Failure failure;
        const std::string bytes = ReadFile(fixtures / "security" / "odt-unsafe.odt");
        std::string package;
        core::detail::FeatureTally tally;
        Expect(zip.Open(bytes, failure) && zip.ValidateEntries(failure) &&
                   core::detail::ConvertOpenDocumentText(zip, limits, package, tally, failure),
               "odt: the converter writes a package for the unsafe file");
        for (const auto& [name, data] : Unzip(package)) {
            for (const char* banned : {"javascript", "passwd", "tracker.png", "private"}) {
                Expect(!Contains(data, banned),
                       std::string("odt: the converter's ") + name + " has no " + banned);
            }
        }
    }

    // The hardened XML path applies to OpenDocument parts.
    const std::string doctype = "<?xml version=\"1.0\"?><!DOCTYPE x [<!ENTITY e \"boom\">]>" +
                                OdtContent("<text:p>&e;</text:p>").substr(21);
    const core::OpenResult dtd = OpenEntries(OdtEntries(doctype));
    ExpectEqual(dtd.errorCode, "xml-doctype", "odt: a DOCTYPE in content.xml is refused");
    Expect(dtd.kind == core::FileKind::Odt && dtd.sanitizedPackage.empty(),
           "odt: a refused file keeps its kind and has no package");
    auto withStyles = OdtEntries(OdtContent("<text:p>Body</text:p>"));
    withStyles.push_back({"styles.xml", "<?xml version=\"1.0\"?><!DOCTYPE s><s/>"});
    ExpectEqual(OpenEntries(withStyles).errorCode, "xml-doctype",
                "odt: a DOCTYPE in styles.xml is refused");

    // The archive checks of a .docx apply to an .odt before it is converted.
    auto unsafeName = OdtEntries(OdtContent("<text:p>Body</text:p>"));
    unsafeName.push_back({"Pictures/../x.png", "png"});
    ExpectEqual(OpenEntries(unsafeName).errorCode, "unsafe-entry-name", "odt: an unsafe entry name is refused");
    auto duplicate = OdtEntries(OdtContent("<text:p>Body</text:p>"));
    duplicate.push_back({"Content.XML", OdtContent("<text:p>Other</text:p>")});
    ExpectEqual(OpenEntries(duplicate).errorCode, "duplicate-entry", "odt: a duplicate entry is refused");
    std::string deep;
    for (int index = 0; index < 300; ++index) deep += "<text:span>";
    for (int index = 0; index < 300; ++index) deep += "</text:span>";
    ExpectEqual(OpenEntries(OdtEntries(OdtContent("<text:p>" + deep + "</text:p>"))).errorCode,
                "xml-too-deep", "odt: nesting deeper than the limit is refused");
    ExpectEqual(OpenEntries(OdtEntries(OdtContent("<text:p>Unclosed"))).errorCode,
                "xml-malformed", "odt: malformed content.xml is refused");

    // A password-protected file names its encrypted parts in the manifest.
    auto encrypted = OdtEntries("\x01\x02 encrypted bytes");
    encrypted.push_back(
        {"META-INF/manifest.xml",
         "<?xml version=\"1.0\"?><manifest:manifest xmlns:manifest=\"urn:oasis:names:tc:"
         "opendocument:xmlns:manifest:1.0\"><manifest:file-entry manifest:full-path=\"content.xml\" "
         "manifest:media-type=\"text/xml\"><manifest:encryption-data manifest:checksum-type=\"SHA1/1K\" "
         "manifest:checksum=\"AAAA\"/></manifest:file-entry></manifest:manifest>"});
    ExpectEqual(OpenEntries(encrypted).errorCode, "encrypted-entry",
                "odt: a password-protected file is refused as encrypted");

    // Pictures: only package entries of an allowed type are copied.
    const std::string frame =
        "<draw:frame svg:width=\"1in\" svg:height=\"0.5in\"><draw:image xlink:href=\"";
    auto pictures = OdtEntries(OdtContent(
        "<text:p>" + frame + "Pictures/a.png\"/></draw:frame>" + frame +
        "../outside.png\"/></draw:frame>" + frame + "Pictures/b.svg\"/></draw:frame>" + frame +
        "Pictures/missing.png\"/></draw:frame>" + frame + "/Pictures/a.png\"/></draw:frame></text:p>"));
    pictures.push_back({"Pictures/a.png", "\x89PNG\r\n\x1a\n" + std::string(24, '\0')});
    pictures.push_back({"Pictures/b.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"});
    const core::OpenResult pictured = OpenEntries(pictures);
    Expect(pictured.ok, "odt: a file with odd picture references opens");
    const std::string pictureDocument = PartOf(pictured, "word/document.xml");
    Expect(Count(pictureDocument, "<w:drawing>") == 1, "odt: only the package PNG is drawn");
    Expect(Contains(pictureDocument, "<wp:extent cx=\"914400\" cy=\"457200\"/>"),
           "odt: inches convert to EMU");
    for (const auto& [name, data] : Unzip(pictured.sanitizedPackage)) {
        Expect(!Contains(name, ".svg") && !Contains(name, "outside"),
               "odt: no " + name + " in the package");
    }

    // Repeated rows and columns are bounded.
    const core::OpenResult repeated = OpenEntries(OdtEntries(OdtContent(
        "<table:table><table:table-column table:number-columns-repeated=\"100000\"/>"
        "<table:table-row table:number-rows-repeated=\"1000000\"><table:table-cell "
        "table:number-columns-repeated=\"100000\"><text:p>x</text:p></table:table-cell>"
        "</table:table-row></table:table>")));
    Expect(repeated.ok, "odt: a table with huge repeat counts opens");
    Expect(repeated.sanitizedPackage.size() < 4u * 1024u * 1024u,
           "odt: huge repeat counts are capped (package " +
               std::to_string(repeated.sanitizedPackage.size()) + " bytes)");

    // No content.xml or no body: an empty document.
    const core::OpenResult empty = OpenEntries({{"mimetype", "application/vnd.oasis.opendocument.text"}});
    Expect(empty.ok && empty.kind == core::FileKind::Odt && !empty.sanitizedPackage.empty(),
           "odt: a file without content.xml is an empty document");

    // A hidden section stays hidden.
    const core::OpenResult hidden = OpenEntries(OdtEntries(OdtContent(
        "<text:section text:name=\"S\" text:display=\"none\"><text:p>Hidden words</text:p>"
        "</text:section><text:p>Shown words</text:p>")));
    ExpectEqual(PackageBodyText(hidden.sanitizedPackage), "Shown words",
                "odt: a hidden section is not shown");

    // Column widths come from the column styles; without them the table
    // takes the full width.
    const std::string sized = PartOf(OpenEntries(OdtEntries(OdtContent(
        "<table:table table:style-name=\"T\"><table:table-column table:style-name=\"C\" "
        "table:number-columns-repeated=\"2\"/><table:table-row><table:table-cell><text:p>a</text:p>"
        "</table:table-cell><table:table-cell><text:p>b</text:p></table:table-cell></table:table-row>"
        "</table:table>",
        "<style:style style:name=\"T\" style:family=\"table\"><style:table-properties "
        "style:width=\"4in\"/></style:style><style:style style:name=\"C\" style:family=\"table-column\">"
        "<style:table-column-properties style:column-width=\"2in\"/></style:style>"))),
        "word/document.xml");
    Expect(Count(sized, "<w:gridCol w:w=\"2880\"/>") == 2 &&
               Contains(sized, "<w:tblW w:w=\"5760\" w:type=\"dxa\"/>"),
           "odt: table and column widths are kept in twips");
    Expect(Contains(PartOf(text, "word/document.xml"), "<w:tblW w:w=\"5000\" w:type=\"pct\"/>"),
           "odt: a table without widths takes the full width");

    // Headings deeper than level 9 and paragraph styles resolve without loops.
    const core::OpenResult headings = OpenEntries(OdtEntries(OdtContent(
        "<text:h text:outline-level=\"12\">Deep</text:h><text:h>Plain heading</text:h>"
        "<text:p text:style-name=\"A\">Looped style</text:p>",
        "<style:style style:name=\"A\" style:family=\"paragraph\" style:parent-style-name=\"B\"/>"
        "<style:style style:name=\"B\" style:family=\"paragraph\" style:parent-style-name=\"A\"/>")));
    Expect(headings.ok, "odt: a style loop does not stop the file");
    ExpectEqual(OutlineText(headings), "9|0|Deep\n1|1|Plain heading",
                "odt: heading levels are clamped to 1..9 and default to 1");
}

}  // namespace

int main(int argc, char** argv) {
    if (argc < 2) {
        std::cerr << "usage: leandoc_core_tests <tests/fixtures>\n";
        return 2;
    }
    const fs::path fixtures = argv[1];
    TestFixtures(fixtures);
    TestLimits();
    TestNames();
    TestXmlSafety();
    TestJson();
    TestOutline();
    TestRightToLeft();
    TestSanitizing();
    TestDeletedParagraphMarks();
    TestDisplayedFeatures();
    TestLinks();
    TestChartFrames();
    TestClassification(fixtures);
    TestOpenDocument(fixtures);
    TestPackagePeak();
    TestLargeCrc();
    TestNameComparisons(fixtures);
    TestPerformance(fixtures);
    std::cout << checks - failures << " of " << checks << " checks passed\n";
    return failures == 0 ? 0 : 1;
}
