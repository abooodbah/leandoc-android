#include "core/Odt.h"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <memory>
#include <string>
#include <string_view>
#include <unordered_map>
#include <utility>
#include <vector>

#include "core/Xml.h"

namespace leandoc::core::detail {
namespace {

constexpr char kWordNs[] = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
constexpr char kRelNs[] = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
constexpr char kRelBase[] = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
constexpr char kXmlDeclaration[] =
    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
constexpr char kWordType[] = "application/vnd.openxmlformats-officedocument.wordprocessingml.";

// Repeated rows beyond this many are left out: in a text document they
// repeat the same, usually empty, row. Word allows 63 columns.
constexpr std::uint32_t kMaximumRowRepeat = 100;
constexpr std::uint32_t kMaximumColumns = 63;
constexpr int kMaximumStyleChain = 16;

// -1 unset, otherwise the value.
struct RunProps {
    signed char bold = -1;
    signed char italic = -1;
    signed char underline = -1;
    signed char strike = -1;
    signed char position = -1;  // 0 baseline, 1 superscript, 2 subscript

    void Overlay(const RunProps& top) {
        if (top.bold >= 0) bold = top.bold;
        if (top.italic >= 0) italic = top.italic;
        if (top.underline >= 0) underline = top.underline;
        if (top.strike >= 0) strike = top.strike;
        if (top.position >= 0) position = top.position;
    }
    bool operator==(const RunProps& other) const {
        return bold == other.bold && italic == other.italic && underline == other.underline &&
               strike == other.strike && position == other.position;
    }
    bool operator!=(const RunProps& other) const { return !(*this == other); }
};

struct ParaProps {
    signed char align = -1;  // 0 start, 1 center, 2 end, 3 justify
    signed char rtl = -1;

    void Overlay(const ParaProps& top) {
        if (top.align >= 0) align = top.align;
        if (top.rtl >= 0) rtl = top.rtl;
    }
};

struct Style {
    std::string parent;
    RunProps run;
    ParaProps para;
};

struct ListLevel {
    bool bullet = true;
    std::string bulletChar;
    std::string format = "1";
    std::string prefix;
    std::string suffix;
    int start = 1;
    int display = 1;
};

struct ListStyle {
    ListLevel levels[9];
};

using StyleMap = std::unordered_map<std::string, Style>;

// The family of style:style that a style-name refers to.
enum class Family { Paragraph, Text };

struct ListItem {
    int numId = 0;
    int level = 0;
    bool first = true;  // the item's first paragraph carries the number
};

struct Context {
    int numId = 0;    // the enclosing list's numbering, 0 outside lists
    int level = -1;   // its level, 0-based
    std::string listStyle;
    ListItem* item = nullptr;
};

// One paragraph being written. Text is buffered so that adjacent text with
// the same properties becomes one run.
struct Paragraph {
    std::string runs;
    std::string text;
    RunProps textProps;
    bool textLink = false;
    bool lastSpace = true;  // drops leading white space (ODF 1.3 part 3, 6.1.2)
    bool inLink = false;
    std::string after;  // blocks from text boxes, written after the paragraph
};

signed char Flag(bool value) {
    return static_cast<signed char>(value ? 1 : 0);
}

bool ParseInteger(const char* text, long long minimum, long long maximum, long long& value) {
    if (text == nullptr || *text == '\0') {
        return false;
    }
    char* end = nullptr;
    const long long parsed = std::strtoll(text, &end, 10);
    if (end == text) {
        return false;
    }
    value = std::clamp(parsed, minimum, maximum);
    return true;
}

// An ODF length ("2cm", "0.5in", "12pt") in EMU, or -1.
long long LengthToEmu(const char* text) {
    if (text == nullptr || *text == '\0') {
        return -1;
    }
    char* end = nullptr;
    const double value = std::strtod(text, &end);
    if (end == text || !std::isfinite(value) || value <= 0) {
        return -1;
    }
    const std::string unit(end);
    double perUnit = 0;
    if (unit == "cm") perUnit = 360000.0;
    else if (unit == "mm") perUnit = 36000.0;
    else if (unit == "in" || unit == "inch") perUnit = 914400.0;
    else if (unit == "pt") perUnit = 12700.0;
    else if (unit == "pc") perUnit = 152400.0;
    else if (unit == "px") perUnit = 9525.0;
    else return -1;
    // At most 22 inches, the largest page Word offers.
    return static_cast<long long>(std::llround(std::min(value * perUnit, 22.0 * 914400.0)));
}

std::string NumberFormat(const std::string& format) {
    if (format.empty()) return "none";
    if (format == "a") return "lowerLetter";
    if (format == "A") return "upperLetter";
    if (format == "i") return "lowerRoman";
    if (format == "I") return "upperRoman";
    return "decimal";
}

// Bullets in the private use area belong to a symbol font the reader does
// not have; they are shown as a plain bullet.
std::string BulletText(const std::string& bullet) {
    if (bullet.empty()) {
        return "\xE2\x80\xA2";
    }
    const auto byte = [&bullet](std::size_t index) {
        return static_cast<unsigned char>(bullet[index]);
    };
    if (bullet.size() >= 3 && byte(0) == 0xEE) {
        return "\xE2\x80\xA2";  // U+E000 to U+EFFF
    }
    if (bullet.size() >= 3 && byte(0) == 0xEF && byte(1) >= 0x80 && byte(1) <= 0xA3) {
        return "\xE2\x80\xA2";  // U+F000 to U+F8FF
    }
    return bullet;
}

// Picture types the core keeps (the same list as a .docx's images), by
// extension.
const char* PictureType(const std::string& lowerName) {
    const std::size_t dot = lowerName.rfind('.');
    const std::size_t slash = lowerName.rfind('/');
    if (dot == std::string::npos || (slash != std::string::npos && dot < slash)) {
        return nullptr;
    }
    const std::string extension = lowerName.substr(dot + 1);
    if (extension == "png") return "image/png";
    if (extension == "jpg" || extension == "jpeg") return "image/jpeg";
    if (extension == "gif") return "image/gif";
    if (extension == "bmp") return "image/bmp";
    if (extension == "tif" || extension == "tiff") return "image/tiff";
    if (extension == "wmf") return "image/x-wmf";
    if (extension == "emf") return "image/x-emf";
    return nullptr;
}

bool HasScheme(std::string_view href) {
    for (const char character : href) {
        if (character == ':') {
            return true;
        }
        if (character == '/' || character == '?' || character == '#') {
            return false;
        }
    }
    return false;
}

class OdtWriter final {
public:
    OdtWriter(ZipReader& zip, const Limits& limits, FeatureTally& tally, Failure& failure)
        : zip_(zip), limits_(limits), tally_(tally), failure_(failure) {}

    bool Run(std::string& package) {
        if (!CheckManifest()) {
            return false;
        }
        for (const ZipEntry& entry : zip_.Entries()) {
            if (entry.key.rfind("basic/", 0) == 0 || entry.key.rfind("scripts/", 0) == 0) {
                macros_ = true;
            }
        }
        auto styles = std::make_unique<XmlPart>();
        bool present = false;
        if (!LoadPart("styles.xml", *styles, present)) {
            return false;
        }
        if (present) {
            ReadStyleSheet(styles->document, false);
        }
        styles.reset();

        auto meta = std::make_unique<XmlPart>();
        if (!LoadPart("meta.xml", *meta, present)) {
            return false;
        }
        if (present) {
            ReadMeta(meta->document);
        }
        meta.reset();

        auto content = std::make_unique<XmlPart>();
        if (!LoadPart("content.xml", *content, present)) {
            return false;
        }
        if (present) {
            ReadContent(content->document);
        }
        if (failure_.Failed()) {
            return false;
        }
        if (macros_) {
            tally_.Add(Feature::Macros);
        }
        return WritePackage(package);
    }

private:
    struct Picture {
        std::string entry;    // the archive entry
        std::string part;     // media/imageN.ext, relative to word/
        std::string type;
        std::string id;
    };

    // Namespace scope for one element, popped on return.
    class Enter final {
    public:
        Enter(NsScope& scope, pugi::xml_node element) : scope_(scope), mark_(scope.Mark()) {
            scope_.Push(element);
            name = scope_.Element(element);
        }
        ~Enter() { scope_.Pop(mark_); }
        Enter(const Enter&) = delete;
        Enter& operator=(const Enter&) = delete;
        QName name;

    private:
        NsScope& scope_;
        std::size_t mark_;
    };

    const char* Attr(pugi::xml_node element, Ns ns, const char* local) const {
        return FindAttribute(scope_, element, ns, local).value();
    }

    bool LoadPart(const char* name, XmlPart& part, bool& present) {
        present = false;
        const ZipEntry* entry = zip_.Find(name);
        if (entry == nullptr || entry->directory) {
            return true;
        }
        if (!zip_.Read(*entry, part.source, failure_) || !ParseXmlPart(part, limits_, failure_)) {
            return false;
        }
        present = true;
        return true;
    }

    // A password-protected file lists encryption data for its parts.
    bool CheckManifest() {
        auto manifest = std::make_unique<XmlPart>();
        bool present = false;
        if (!LoadPart("META-INF/manifest.xml", *manifest, present)) {
            return false;
        }
        if (present && FindEncryption(manifest->document.document_element())) {
            failure_.Set("encrypted-entry", "This document contains an encrypted part.");
            return false;
        }
        return true;
    }

    bool FindEncryption(pugi::xml_node element) {
        Enter entered(scope_, element);
        if (entered.name.Is(Ns::Manifest, "encryption-data")) {
            return true;
        }
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() == pugi::node_element && FindEncryption(child)) {
                return true;
            }
        }
        return false;
    }

    // ------------------------------------------------------------------
    // Styles

    void ReadStyleSheet(pugi::xml_document& document, bool automatic) {
        pugi::xml_node root = document.document_element();
        Enter rootScope(scope_, root);
        for (pugi::xml_node group = root.first_child(); group; group = group.next_sibling()) {
            if (group.type() != pugi::node_element) {
                continue;
            }
            Enter groupScope(scope_, group);
            const bool wanted = automatic ? groupScope.name.Is(Ns::Office, "automatic-styles")
                                          : groupScope.name.Is(Ns::Office, "styles");
            if (wanted) {
                ReadStyles(group, automatic);
            }
        }
    }

    void ReadStyles(pugi::xml_node group, bool automatic) {
        for (pugi::xml_node element = group.first_child(); element;
             element = element.next_sibling()) {
            if (element.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, element);
            if (entered.name.Is(Ns::Style, "style")) {
                ReadStyle(element, automatic);
            } else if (entered.name.Is(Ns::Text, "list-style")) {
                ReadListStyle(element, automatic);
            }
        }
    }

    void ReadStyle(pugi::xml_node element, bool automatic) {
        const std::string family = Attr(element, Ns::Style, "family");
        if (family == "table" || family == "table-column") {
            ReadWidth(element, family == "table");
            return;
        }
        if (family != "paragraph" && family != "text") {
            return;
        }
        Style style;
        style.parent = Attr(element, Ns::Style, "parent-style-name");
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, child);
            if (entered.name.Is(Ns::Style, "text-properties")) {
                ReadTextProperties(child, style.run);
            } else if (entered.name.Is(Ns::Style, "paragraph-properties")) {
                ReadParagraphProperties(child, style.para);
            }
        }
        StyleMap& map = family == "paragraph" ? (automatic ? autoParagraph_ : paragraph_)
                                              : (automatic ? autoText_ : text_);
        map[Attr(element, Ns::Style, "name")] = std::move(style);
    }

    // A table's width and its columns' widths, in twips.
    void ReadWidth(pugi::xml_node element, bool table) {
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, child);
            const long long emu =
                table ? (entered.name.Is(Ns::Style, "table-properties")
                             ? LengthToEmu(Attr(child, Ns::Style, "width"))
                             : -1)
                      : (entered.name.Is(Ns::Style, "table-column-properties")
                             ? LengthToEmu(Attr(child, Ns::Style, "column-width"))
                             : -1);
            if (emu > 0) {
                (table ? tableWidths_ : columnWidths_)[Attr(element, Ns::Style, "name")] = emu / 635;
            }
        }
    }

    long long WidthOf(const std::unordered_map<std::string, long long>& widths, const char* name) const {
        const auto found = widths.find(name);
        return found == widths.end() ? 0 : found->second;
    }

    void ReadTextProperties(pugi::xml_node element, RunProps& run) {
        const std::string weight = Attr(element, Ns::Fo, "font-weight");
        if (!weight.empty()) {
            run.bold = Flag(weight == "bold" || weight == "600" || weight == "700" ||
                            weight == "800" || weight == "900");
        }
        const std::string slant = Attr(element, Ns::Fo, "font-style");
        if (!slant.empty()) {
            run.italic = Flag(slant == "italic" || slant == "oblique");
        }
        const std::string underline = Attr(element, Ns::Style, "text-underline-style");
        if (!underline.empty()) {
            run.underline = Flag(underline != "none");
        }
        const std::string strike = Attr(element, Ns::Style, "text-line-through-style");
        if (!strike.empty()) {
            run.strike = Flag(strike != "none");
        }
        const std::string position = Attr(element, Ns::Style, "text-position");
        if (!position.empty()) {
            if (position.rfind("super", 0) == 0) {
                run.position = 1;
            } else if (position.rfind("sub", 0) == 0) {
                run.position = 2;
            } else {
                const double offset = std::strtod(position.c_str(), nullptr);
                run.position = static_cast<signed char>(offset > 0 ? 1 : offset < 0 ? 2 : 0);
            }
        }
    }

    void ReadParagraphProperties(pugi::xml_node element, ParaProps& para) {
        const std::string align = Attr(element, Ns::Fo, "text-align");
        if (align == "start" || align == "left") para.align = 0;
        else if (align == "center") para.align = 1;
        else if (align == "end" || align == "right") para.align = 2;
        else if (align == "justify") para.align = 3;
        const std::string mode = Attr(element, Ns::Style, "writing-mode");
        if (mode == "rl-tb" || mode == "rl") para.rtl = 1;
        else if (mode == "lr-tb" || mode == "lr") para.rtl = 0;
    }

    void ReadListStyle(pugi::xml_node element, bool automatic) {
        ListStyle list;
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, child);
            if (entered.name.ns != Ns::Text ||
                std::strncmp(entered.name.local, "list-level-style-", 17) != 0) {
                continue;
            }
            long long level = 0;
            if (!ParseInteger(Attr(child, Ns::Text, "level"), 1, 10, level) || level > 9) {
                continue;
            }
            ListLevel& target = list.levels[level - 1];
            target = ListLevel{};
            if (std::strcmp(entered.name.local + 17, "number") == 0) {
                target.bullet = false;
                target.format = Attr(child, Ns::Style, "num-format");
                target.prefix = Attr(child, Ns::Style, "num-prefix");
                target.suffix = Attr(child, Ns::Style, "num-suffix");
                long long value = 1;
                if (ParseInteger(Attr(child, Ns::Text, "start-value"), 0, 32767, value)) {
                    target.start = static_cast<int>(value);
                }
                if (ParseInteger(Attr(child, Ns::Text, "display-levels"), 1, 9, value)) {
                    target.display = static_cast<int>(std::min<long long>(value, level));
                }
            } else {
                target.bulletChar = Attr(child, Ns::Text, "bullet-char");
            }
        }
        (automatic ? autoLists_ : lists_)[Attr(element, Ns::Style, "name")] = std::move(list);
    }

    const Style* FindStyle(Family family, const std::string& name, bool automatic) const {
        if (name.empty()) {
            return nullptr;
        }
        const StyleMap& map = family == Family::Paragraph ? (automatic ? autoParagraph_ : paragraph_)
                                                          : (automatic ? autoText_ : text_);
        const auto found = map.find(name);
        return found == map.end() ? nullptr : &found->second;
    }

    // A style and its parents. Content refers to automatic styles first;
    // parents are always common styles. The chain is bounded, so a loop
    // ends.
    void Resolve(Family family, const std::string& name, RunProps* run, ParaProps* para) const {
        const Style* chain[kMaximumStyleChain] = {};
        int length = 0;
        const Style* style = FindStyle(family, name, true);
        if (style == nullptr) {
            style = FindStyle(family, name, false);
        }
        while (style != nullptr && length < kMaximumStyleChain) {
            chain[length++] = style;
            style = FindStyle(family, style->parent, false);
        }
        for (int index = length - 1; index >= 0; --index) {
            if (run != nullptr) run->Overlay(chain[index]->run);
            if (para != nullptr) para->Overlay(chain[index]->para);
        }
    }

    const ListStyle* FindList(const std::string& name) const {
        auto found = autoLists_.find(name);
        if (found != autoLists_.end()) {
            return &found->second;
        }
        found = lists_.find(name);
        return found == lists_.end() ? nullptr : &found->second;
    }

    // ------------------------------------------------------------------
    // meta.xml

    void ReadMeta(pugi::xml_document& document) {
        pugi::xml_node root = document.document_element();
        Enter rootScope(scope_, root);
        for (pugi::xml_node group = root.first_child(); group; group = group.next_sibling()) {
            if (group.type() != pugi::node_element) {
                continue;
            }
            Enter groupScope(scope_, group);
            if (!groupScope.name.Is(Ns::Office, "meta")) {
                continue;
            }
            for (pugi::xml_node item = group.first_child(); item; item = item.next_sibling()) {
                if (item.type() != pugi::node_element) {
                    continue;
                }
                Enter itemScope(scope_, item);
                if (itemScope.name.Is(Ns::Dc, "title") && title_.empty()) {
                    title_ = item.text().get();
                } else if (itemScope.name.Is(Ns::Dc, "creator") && creator_.empty()) {
                    creator_ = item.text().get();
                }
            }
        }
    }

    // ------------------------------------------------------------------
    // content.xml

    void ReadContent(pugi::xml_document& document) {
        // Automatic styles come first in content.xml, but are read before
        // the body in any case.
        ReadStyleSheet(document, true);
        pugi::xml_node root = document.document_element();
        Enter rootScope(scope_, root);
        for (pugi::xml_node group = root.first_child(); group; group = group.next_sibling()) {
            if (group.type() != pugi::node_element) {
                continue;
            }
            Enter groupScope(scope_, group);
            if (groupScope.name.Is(Ns::Office, "scripts")) {
                // Any script or event listener: never run, disclosed.
                if (HasElement(group)) {
                    macros_ = true;
                }
            } else if (groupScope.name.Is(Ns::Office, "body")) {
                for (pugi::xml_node body = group.first_child(); body; body = body.next_sibling()) {
                    if (body.type() != pugi::node_element) {
                        continue;
                    }
                    Enter bodyScope(scope_, body);
                    if (bodyScope.name.Is(Ns::Office, "text")) {
                        out_ = &document_;
                        Blocks(body, Context{});
                    }
                }
            }
        }
    }

    static bool HasElement(pugi::xml_node element) {
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() == pugi::node_element &&
                (child.first_child() || child.first_attribute())) {
                return true;
            }
        }
        return false;
    }

    bool Stopped() {
        if (failure_.Failed()) {
            return true;
        }
        if (document_.size() + notes_.size() > limits_.maximumPartBytes) {
            failure_.Set(
                "part-too-large",
                "A part of this document expands past LeanDoc's " +
                    std::to_string(limits_.maximumPartBytes / (1024ull * 1024ull)) +
                    " MB limit.");
            return true;
        }
        return false;
    }

    void Blocks(pugi::xml_node parent, const Context& context) {
        for (pugi::xml_node child = parent.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            if (Stopped()) {
                return;
            }
            Block(child, context);
        }
    }

    void Block(pugi::xml_node element, const Context& context) {
        Enter entered(scope_, element);
        const QName& name = entered.name;
        if (name.ns == Ns::Text) {
            const char* local = name.local;
            if (std::strcmp(local, "p") == 0) {
                WriteParagraph(element, 0, context);
            } else if (std::strcmp(local, "h") == 0) {
                long long level = 1;
                ParseInteger(Attr(element, Ns::Text, "outline-level"), 1, 9, level);
                WriteParagraph(element, static_cast<int>(level), context);
            } else if (std::strcmp(local, "list") == 0) {
                WriteList(element, context);
            } else if (std::strcmp(local, "tracked-changes") == 0) {
                tally_.Add(Feature::TrackedChanges, CountChildren(element, Ns::Text, "changed-region"));
            } else if (std::strcmp(local, "dde-connection-decls") == 0) {
                tally_.Add(Feature::DdeField, CountChildren(element, Ns::Text, "dde-connection-decl"));
            } else if (std::strcmp(local, "section") == 0) {
                WriteSection(element, context);
            } else if (std::strcmp(local, "sequence-decls") == 0 ||
                       std::strcmp(local, "variable-decls") == 0 ||
                       std::strcmp(local, "user-field-decls") == 0 ||
                       std::strcmp(local, "soft-page-break") == 0 ||
                       EndsWith(local, "-source")) {
                // Declarations and index definitions: nothing to show.
            } else {
                // Sections, indexes and their bodies, numbered paragraphs:
                // their blocks.
                Blocks(element, context);
            }
        } else if (name.ns == Ns::Table && std::strcmp(name.local, "table") == 0) {
            WriteTable(element);
        } else if (name.ns == Ns::Draw) {
            // A frame or shape anchored to the page sits in its own
            // paragraph.
            Paragraph paragraph;
            Inline(element, paragraph, RunProps{});
            FinishParagraph(paragraph, "");
        } else if (name.ns == Ns::Office && std::strcmp(name.local, "forms") == 0) {
            // Form definitions: never shown.
        } else if (name.ns == Ns::Office || name.ns == Ns::Text) {
            Blocks(element, context);
        }
    }

    static bool EndsWith(const char* text, const char* suffix) {
        const std::size_t length = std::strlen(text);
        const std::size_t suffixLength = std::strlen(suffix);
        return length >= suffixLength && std::strcmp(text + length - suffixLength, suffix) == 0;
    }

    std::uint32_t CountChildren(pugi::xml_node element, Ns ns, const char* local) {
        std::uint32_t count = 0;
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, child);
            if (entered.name.Is(ns, local)) {
                ++count;
            }
        }
        return count;
    }

    void WriteSection(pugi::xml_node element, const Context& context) {
        if (std::strcmp(Attr(element, Ns::Text, "display"), "none") == 0) {
            // A hidden section, as the word processor shows it.
            return;
        }
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, child);
            if (entered.name.Is(Ns::Text, "section-source") &&
                *Attr(child, Ns::Xlink, "href") != '\0') {
                // A section linked to another file: its saved text is shown,
                // the file is never read.
                tally_.Add(Feature::ExternalContent);
            }
        }
        Blocks(element, context);
    }

    // ------------------------------------------------------------------
    // Lists

    void WriteList(pugi::xml_node element, const Context& outer) {
        Context context = outer;
        context.item = nullptr;
        if (outer.numId == 0) {
            const std::string style = Attr(element, Ns::Text, "style-name");
            const bool continues = std::strcmp(Attr(element, Ns::Text, "continue-numbering"), "true") == 0;
            const auto last = lastList_.find(style);
            if (continues && last != lastList_.end()) {
                context.numId = last->second;
            } else {
                const ListStyle* found = FindList(style);
                numbering_.push_back(found != nullptr ? *found : ListStyle{});
                context.numId = static_cast<int>(numbering_.size());
                lastList_[style] = context.numId;
            }
            context.level = 0;
        } else {
            context.level = std::min(outer.level + 1, 8);
        }
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            if (Stopped()) {
                return;
            }
            Enter entered(scope_, child);
            const bool header = entered.name.Is(Ns::Text, "list-header");
            if (!header && !entered.name.Is(Ns::Text, "list-item")) {
                continue;
            }
            ListItem item;
            item.numId = context.numId;
            item.level = context.level;
            item.first = !header;
            Context inner = context;
            inner.item = &item;
            for (pugi::xml_node block = child.first_child(); block; block = block.next_sibling()) {
                if (block.type() != pugi::node_element) {
                    continue;
                }
                if (Stopped()) {
                    return;
                }
                // A nested text:list continues this list one level down.
                Block(block, inner);
            }
        }
    }

    // ------------------------------------------------------------------
    // Paragraphs

    void WriteParagraph(pugi::xml_node element, int heading, const Context& context) {
        const std::string styleName = Attr(element, Ns::Text, "style-name");
        RunProps base;
        ParaProps para;
        Resolve(Family::Paragraph, styleName, &base, &para);

        std::string properties;
        if (heading > 0) {
            properties += "<w:pStyle w:val=\"Heading" + std::to_string(heading) + "\"/>";
        } else if (inNote_) {
            properties += "<w:pStyle w:val=\"FootnoteText\"/>";
        }
        if (context.item != nullptr && context.item->first) {
            properties += "<w:numPr><w:ilvl w:val=\"" + std::to_string(context.item->level) +
                          "\"/><w:numId w:val=\"" + std::to_string(context.item->numId) +
                          "\"/></w:numPr>";
            context.item->first = false;
        } else if (context.item != nullptr) {
            properties += "<w:ind w:left=\"" + std::to_string(720 * (context.item->level + 1)) +
                          "\"/>";
        }
        const bool rtl = para.rtl == 1;
        if (rtl) {
            properties += "<w:bidi/>";
        }
        if (para.align == 1) {
            properties += "<w:jc w:val=\"center\"/>";
        } else if (para.align == 2) {
            properties += rtl ? "<w:jc w:val=\"left\"/>" : "<w:jc w:val=\"right\"/>";
        } else if (para.align == 3) {
            properties += "<w:jc w:val=\"both\"/>";
        } else if (para.align == 0 && rtl) {
            properties += "<w:jc w:val=\"right\"/>";
        }

        Paragraph paragraph;
        if (pendingNoteId_ >= 0) {
            paragraph.runs += "<w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr>"
                              "<w:footnoteRef/></w:r>";
            pendingNoteId_ = -1;
        }
        Inline(element, paragraph, base);
        FinishParagraph(paragraph, properties);
    }

    void FinishParagraph(Paragraph& paragraph, const std::string& properties) {
        Flush(paragraph);
        std::string& out = *out_;
        out += "<w:p>";
        if (!properties.empty()) {
            out += "<w:pPr>" + properties + "</w:pPr>";
        }
        out += paragraph.runs;
        out += "</w:p>";
        out += paragraph.after;
    }

    static void RunProperties(std::string& out, const RunProps& props, bool link) {
        std::string inner;
        if (link) inner += "<w:rStyle w:val=\"Hyperlink\"/>";
        if (props.bold == 1) inner += "<w:b/>";
        if (props.italic == 1) inner += "<w:i/>";
        if (props.strike == 1) inner += "<w:strike/>";
        if (props.underline == 1) inner += "<w:u w:val=\"single\"/>";
        if (props.position == 1) inner += "<w:vertAlign w:val=\"superscript\"/>";
        if (props.position == 2) inner += "<w:vertAlign w:val=\"subscript\"/>";
        if (!inner.empty()) {
            out += "<w:rPr>" + inner + "</w:rPr>";
        }
    }

    static void Flush(Paragraph& paragraph) {
        if (paragraph.text.empty()) {
            return;
        }
        paragraph.runs += "<w:r>";
        RunProperties(paragraph.runs, paragraph.textProps, paragraph.textLink);
        paragraph.runs += "<w:t xml:space=\"preserve\">";
        AppendXmlEscaped(paragraph.runs, paragraph.text);
        paragraph.runs += "</w:t></w:r>";
        paragraph.text.clear();
    }

    static void PrepareText(Paragraph& paragraph, const RunProps& props) {
        if (!paragraph.text.empty() &&
            (paragraph.textProps != props || paragraph.textLink != paragraph.inLink)) {
            Flush(paragraph);
        }
        paragraph.textProps = props;
        paragraph.textLink = paragraph.inLink;
    }

    // White space collapses to one space, as ODF lays it out.
    static void AddText(Paragraph& paragraph, const RunProps& props, const char* text) {
        PrepareText(paragraph, props);
        for (const char* cursor = text; *cursor != '\0'; ++cursor) {
            const char character = *cursor;
            if (character == ' ' || character == '\t' || character == '\n' || character == '\r') {
                if (!paragraph.lastSpace) {
                    paragraph.text += ' ';
                    paragraph.lastSpace = true;
                }
            } else {
                paragraph.text += character;
                paragraph.lastSpace = false;
            }
        }
    }

    static void AddRun(Paragraph& paragraph, const RunProps& props, const char* content) {
        Flush(paragraph);
        paragraph.runs += "<w:r>";
        RunProperties(paragraph.runs, props, paragraph.inLink);
        paragraph.runs += content;
        paragraph.runs += "</w:r>";
    }

    void InlineChildren(pugi::xml_node element, Paragraph& paragraph, const RunProps& props) {
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() == pugi::node_pcdata || child.type() == pugi::node_cdata) {
                AddText(paragraph, props, child.value());
            } else if (child.type() == pugi::node_element) {
                Inline(child, paragraph, props);
            }
        }
    }

    void Inline(pugi::xml_node element, Paragraph& paragraph, const RunProps& props) {
        if (failure_.Failed()) {
            return;
        }
        Enter entered(scope_, element);
        const QName& name = entered.name;
        if (name.ns == Ns::Text) {
            const char* local = name.local;
            if (std::strcmp(local, "p") == 0 || std::strcmp(local, "h") == 0) {
                // The element itself (WriteParagraph passes it in).
                InlineChildren(element, paragraph, props);
            } else if (std::strcmp(local, "span") == 0) {
                RunProps span = props;
                Resolve(Family::Text, Attr(element, Ns::Text, "style-name"), &span, nullptr);
                InlineChildren(element, paragraph, span);
            } else if (std::strcmp(local, "a") == 0) {
                WriteLink(element, paragraph, props);
            } else if (std::strcmp(local, "s") == 0) {
                long long count = 1;
                ParseInteger(Attr(element, Ns::Text, "c"), 1, 1024, count);
                PrepareText(paragraph, props);
                paragraph.text.append(static_cast<std::size_t>(count), ' ');
                paragraph.lastSpace = true;
            } else if (std::strcmp(local, "tab") == 0) {
                AddRun(paragraph, props, "<w:tab/>");
                paragraph.lastSpace = true;
            } else if (std::strcmp(local, "line-break") == 0) {
                AddRun(paragraph, props, "<w:br/>");
                paragraph.lastSpace = true;
            } else if (std::strcmp(local, "note") == 0) {
                WriteNote(element, paragraph);
            } else if (std::strcmp(local, "ruby") == 0) {
                for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
                    if (child.type() != pugi::node_element) {
                        continue;
                    }
                    Enter rubyScope(scope_, child);
                    if (rubyScope.name.Is(Ns::Text, "ruby-base")) {
                        InlineChildren(child, paragraph, props);
                    }
                }
            } else if (std::strcmp(local, "script") == 0) {
                macros_ = true;
            } else if (std::strcmp(local, "note-citation") == 0 ||
                       std::strcmp(local, "change") == 0 ||
                       std::strcmp(local, "change-start") == 0 ||
                       std::strcmp(local, "change-end") == 0 ||
                       std::strcmp(local, "soft-page-break") == 0 ||
                       std::strncmp(local, "bookmark", 8) == 0 ||
                       std::strncmp(local, "reference-mark", 14) == 0 ||
                       std::strncmp(local, "toc-mark", 8) == 0 ||
                       std::strncmp(local, "alphabetical-index-mark", 23) == 0 ||
                       std::strncmp(local, "user-index-mark", 15) == 0) {
                // Marks and change points carry no text of their own.
            } else {
                // Fields and other inline wrappers: their saved text.
                InlineChildren(element, paragraph, props);
            }
        } else if (name.ns == Ns::Office) {
            if (std::strcmp(name.local, "annotation") == 0) {
                tally_.Add(Feature::Comments);
            }
            // annotation-end and anything else: not shown.
        } else if (name.ns == Ns::Draw) {
            WriteDrawing(element, paragraph, props);
        }
        // Other namespaces (forms, presentation, extensions): not shown.
    }

    void WriteLink(pugi::xml_node element, Paragraph& paragraph, const RunProps& props) {
        const std::string href = Attr(element, Ns::Xlink, "href");
        if (paragraph.inLink || !IsAllowedLinkTarget(href)) {
            // Links to files, scripts, and places inside the document are
            // shown as their text.
            InlineChildren(element, paragraph, props);
            return;
        }
        Flush(paragraph);
        auto found = links_.find(href);
        if (found == links_.end()) {
            found = links_.emplace(href, NextId()).first;
            linkOrder_.push_back(href);
        }
        paragraph.runs += "<w:hyperlink r:id=\"" + found->second + "\">";
        paragraph.inLink = true;
        InlineChildren(element, paragraph, props);
        Flush(paragraph);
        paragraph.inLink = false;
        paragraph.runs += "</w:hyperlink>";
    }

    void WriteNote(pugi::xml_node element, Paragraph& paragraph) {
        if (inNote_) {
            return;
        }
        const int id = ++noteCount_;
        Flush(paragraph);
        paragraph.runs += "<w:r><w:rPr><w:rStyle w:val=\"FootnoteReference\"/></w:rPr>"
                          "<w:footnoteReference w:id=\"" + std::to_string(id) + "\"/></w:r>";

        std::string* saved = out_;
        notes_ += "<w:footnote w:id=\"" + std::to_string(id) + "\">";
        const std::size_t before = notes_.size();
        out_ = &notes_;
        inNote_ = true;
        pendingNoteId_ = id;
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, child);
            if (entered.name.Is(Ns::Text, "note-body")) {
                Blocks(child, Context{});
            }
        }
        if (notes_.size() == before) {
            notes_ += "<w:p><w:pPr><w:pStyle w:val=\"FootnoteText\"/></w:pPr><w:r><w:rPr>"
                      "<w:rStyle w:val=\"FootnoteReference\"/></w:rPr><w:footnoteRef/></w:r></w:p>";
        }
        pendingNoteId_ = -1;
        inNote_ = false;
        out_ = saved;
        notes_ += "</w:footnote>";
    }

    // ------------------------------------------------------------------
    // Frames, pictures, and shapes

    void WriteDrawing(pugi::xml_node element, Paragraph& paragraph, const RunProps& props) {
        const char* local = scope_.Element(element).local;
        if (std::strcmp(local, "frame") == 0) {
            WriteFrame(element, paragraph, props);
        } else if (std::strcmp(local, "a") == 0) {
            // A link around a frame: the frame, without the link.
            for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
                if (child.type() == pugi::node_element) {
                    Inline(child, paragraph, props);
                }
            }
        } else if (std::strcmp(local, "custom-shape") == 0 || std::strcmp(local, "rect") == 0 ||
                   std::strcmp(local, "ellipse") == 0 || std::strcmp(local, "circle") == 0 ||
                   std::strcmp(local, "line") == 0 || std::strcmp(local, "polyline") == 0 ||
                   std::strcmp(local, "polygon") == 0 || std::strcmp(local, "path") == 0 ||
                   std::strcmp(local, "connector") == 0 || std::strcmp(local, "g") == 0 ||
                   std::strcmp(local, "regular-polygon") == 0 || std::strcmp(local, "caption") == 0 ||
                   std::strcmp(local, "measure") == 0) {
            tally_.Add(Feature::Shape);
        } else if (std::strcmp(local, "control") == 0) {
            // A form control: not shown.
        }
    }

    void WriteFrame(pugi::xml_node frame, Paragraph& paragraph, const RunProps& props) {
        bool object = false;
        bool remote = false;
        const Picture* picture = nullptr;
        pugi::xml_node textBox;
        for (pugi::xml_node child = frame.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, child);
            if (entered.name.ns != Ns::Draw) {
                continue;
            }
            const char* local = entered.name.local;
            if (std::strcmp(local, "object") == 0 || std::strcmp(local, "object-ole") == 0 ||
                std::strcmp(local, "plugin") == 0 || std::strcmp(local, "applet") == 0 ||
                std::strcmp(local, "floating-frame") == 0) {
                object = true;
            } else if (std::strcmp(local, "image") == 0 && picture == nullptr) {
                picture = FindPicture(Attr(child, Ns::Xlink, "href"), remote);
            } else if (std::strcmp(local, "text-box") == 0 && !textBox) {
                textBox = child;
            }
        }
        if (object) {
            // The object's replacement picture is not shown either.
            tally_.Add(Feature::OleObject);
            return;
        }
        if (picture != nullptr) {
            long long width = LengthToEmu(Attr(frame, Ns::Svg, "width"));
            long long height = LengthToEmu(Attr(frame, Ns::Svg, "height"));
            if (width <= 0) width = 914400;
            if (height <= 0) height = 914400;
            const std::string id = std::to_string(++drawingCount_);
            const std::string cx = std::to_string(width);
            const std::string cy = std::to_string(height);
            const std::string drawing =
                "<w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\">"
                "<wp:extent cx=\"" + cx + "\" cy=\"" + cy + "\"/><wp:docPr id=\"" + id +
                "\" name=\"Picture " + id + "\"/><a:graphic><a:graphicData uri=\""
                "http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic>"
                "<pic:nvPicPr><pic:cNvPr id=\"" + id + "\" name=\"Picture " + id +
                "\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"" +
                picture->id + "\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>"
                "<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"" + cx + "\" cy=\"" + cy +
                "\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr>"
                "</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>";
            AddRun(paragraph, props, drawing.c_str());
            return;
        }
        if (remote) {
            tally_.Add(Feature::RemoteImage);
            return;
        }
        if (textBox) {
            // A text box's paragraphs (a captioned picture, for one) follow
            // the paragraph it is anchored in.
            Enter entered(scope_, textBox);
            std::string* saved = out_;
            const bool savedNote = inNote_;
            out_ = &paragraph.after;
            Blocks(textBox, Context{});
            out_ = saved;
            inNote_ = savedNote;
        }
    }

    // A picture inside the archive, or nullptr. Anything with a scheme or an
    // absolute path is outside the file: counted, never read.
    const Picture* FindPicture(const std::string& href, bool& remote) {
        if (href.empty()) {
            return nullptr;
        }
        if (HasScheme(href) || href[0] == '/' || href[0] == '\\') {
            remote = true;
            return nullptr;
        }
        std::string path = href;
        while (path.rfind("./", 0) == 0) {
            path.erase(0, 2);
        }
        std::size_t start = 0;
        while (start <= path.size()) {
            const std::size_t slash = path.find('/', start);
            const std::string segment =
                path.substr(start, slash == std::string::npos ? std::string::npos : slash - start);
            if (segment.empty() || segment == "." || segment == "..") {
                return nullptr;
            }
            if (slash == std::string::npos) {
                break;
            }
            start = slash + 1;
        }
        const ZipEntry* entry = zip_.Find(path);
        if (entry == nullptr || entry->directory) {
            return nullptr;
        }
        const char* type = PictureType(entry->key);
        if (type == nullptr) {
            return nullptr;
        }
        for (const Picture& existing : pictures_) {
            if (existing.entry == entry->name) {
                return &existing;
            }
        }
        Picture picture;
        picture.entry = entry->name;
        picture.type = type;
        picture.id = NextId();
        const std::size_t dot = entry->key.rfind('.');
        picture.part = "media/image" + std::to_string(pictures_.size() + 1) + entry->key.substr(dot);
        pictures_.push_back(std::move(picture));
        return &pictures_.back();
    }

    // ------------------------------------------------------------------
    // Tables

    // The grid: one width per column (0 when the file does not give it).
    void CollectColumns(pugi::xml_node element, std::vector<long long>& widths) {
        for (pugi::xml_node child = element.first_child(); child && widths.size() < kMaximumColumns;
             child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, child);
            if (entered.name.Is(Ns::Table, "table-column")) {
                long long repeat = 1;
                ParseInteger(Attr(child, Ns::Table, "number-columns-repeated"), 1, kMaximumColumns, repeat);
                const long long width = WidthOf(columnWidths_, Attr(child, Ns::Table, "style-name"));
                for (long long index = 0; index < repeat && widths.size() < kMaximumColumns; ++index) {
                    widths.push_back(width);
                }
            } else if (entered.name.Is(Ns::Table, "table-columns") ||
                       entered.name.Is(Ns::Table, "table-header-columns") ||
                       entered.name.Is(Ns::Table, "table-column-group")) {
                CollectColumns(child, widths);
            }
        }
    }

    void WriteTable(pugi::xml_node element) {
        std::vector<long long> widths;
        CollectColumns(element, widths);
        if (widths.empty()) {
            widths.push_back(0);
        }
        const auto columns = static_cast<std::uint32_t>(widths.size());
        const bool known = std::all_of(widths.begin(), widths.end(), [](long long width) {
            return width > 0;
        });
        long long total = 0;
        for (const long long width : widths) {
            total += width;
        }
        const long long tableWidth = WidthOf(tableWidths_, Attr(element, Ns::Table, "style-name"));
        std::string& out = *out_;
        // Without widths in the file, the table takes the full width, as a
        // new table in a word processor does.
        out += known ? "<w:tbl><w:tblPr><w:tblW w:w=\"" + std::to_string(tableWidth > 0 ? tableWidth : total) +
                           "\" w:type=\"dxa\"/><w:tblBorders>"
                     : std::string("<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/><w:tblBorders>");
        for (const char* side : {"top", "left", "bottom", "right", "insideH", "insideV"}) {
            out += std::string("<w:") + side + " w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"auto\"/>";
        }
        out += "</w:tblBorders><w:tblCellMar><w:left w:w=\"80\" w:type=\"dxa\"/>"
               "<w:right w:w=\"80\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr><w:tblGrid>";
        const std::string even = std::to_string(std::max<std::uint32_t>(9000 / columns, 100));
        for (const long long width : widths) {
            out += "<w:gridCol w:w=\"" + (known ? std::to_string(width) : even) + "\"/>";
        }
        out += "</w:tblGrid>";
        std::vector<std::uint32_t> spans(columns, 1);
        const std::size_t before = out.size();
        WriteRows(element, false, columns, spans);
        if (out_->size() == before) {
            // A table needs a row; a row needs a cell.
            *out_ += "<w:tr><w:tc><w:p/></w:tc></w:tr>";
        }
        *out_ += "</w:tbl>";
    }

    void WriteRows(pugi::xml_node element, bool header, std::uint32_t columns,
                   std::vector<std::uint32_t>& spans) {
        for (pugi::xml_node child = element.first_child(); child; child = child.next_sibling()) {
            if (child.type() != pugi::node_element) {
                continue;
            }
            if (Stopped()) {
                return;
            }
            Enter entered(scope_, child);
            if (entered.name.Is(Ns::Table, "table-row")) {
                long long repeat = 1;
                ParseInteger(Attr(child, Ns::Table, "number-rows-repeated"), 1, kMaximumRowRepeat, repeat);
                for (long long index = 0; index < repeat && !Stopped(); ++index) {
                    WriteRow(child, header, columns, spans);
                }
            } else if (entered.name.Is(Ns::Table, "table-header-rows")) {
                WriteRows(child, true, columns, spans);
            } else if (entered.name.Is(Ns::Table, "table-rows") ||
                       entered.name.Is(Ns::Table, "table-row-group")) {
                WriteRows(child, header, columns, spans);
            }
        }
    }

    void WriteRow(pugi::xml_node row, bool header, std::uint32_t columns,
                  std::vector<std::uint32_t>& spans) {
        *out_ += header ? "<w:tr><w:trPr><w:tblHeader/></w:trPr>" : "<w:tr>";
        std::uint32_t column = 0;
        std::uint32_t skip = 0;  // covered cells that a span to the left covers
        bool any = false;
        for (pugi::xml_node cell = row.first_child(); cell && column < columns;
             cell = cell.next_sibling()) {
            if (cell.type() != pugi::node_element) {
                continue;
            }
            Enter entered(scope_, cell);
            const bool covered = entered.name.Is(Ns::Table, "covered-table-cell");
            if (!covered && !entered.name.Is(Ns::Table, "table-cell")) {
                continue;
            }
            long long repeat = 1;
            ParseInteger(Attr(cell, Ns::Table, "number-columns-repeated"), 1, kMaximumColumns, repeat);
            for (long long index = 0; index < repeat && column < columns; ++index) {
                if (covered) {
                    if (skip > 0) {
                        --skip;
                        continue;
                    }
                    // Covered from the row above: a continued vertical merge.
                    const std::uint32_t span = std::min(spans[column], columns - column);
                    *out_ += "<w:tc><w:tcPr>";
                    if (span > 1) *out_ += "<w:gridSpan w:val=\"" + std::to_string(span) + "\"/>";
                    *out_ += "<w:vMerge/></w:tcPr><w:p/></w:tc>";
                    column += span;
                    skip = span - 1;
                    any = true;
                    continue;
                }
                long long across = 1;
                long long down = 1;
                ParseInteger(Attr(cell, Ns::Table, "number-columns-spanned"), 1, kMaximumColumns, across);
                ParseInteger(Attr(cell, Ns::Table, "number-rows-spanned"), 1, 1000000, down);
                const std::uint32_t span =
                    std::min(static_cast<std::uint32_t>(across), columns - column);
                spans[column] = span;
                *out_ += "<w:tc>";
                if (span > 1 || down > 1) {
                    *out_ += "<w:tcPr>";
                    if (span > 1) *out_ += "<w:gridSpan w:val=\"" + std::to_string(span) + "\"/>";
                    if (down > 1) *out_ += "<w:vMerge w:val=\"restart\"/>";
                    *out_ += "</w:tcPr>";
                }
                const std::size_t start = out_->size();
                Blocks(cell, Context{});
                if (out_->size() == start || !EndsWithParagraph(*out_)) {
                    *out_ += "<w:p/>";
                }
                *out_ += "</w:tc>";
                column += span;
                skip = span - 1;
                any = true;
            }
        }
        if (!any) {
            *out_ += "<w:tc><w:p/></w:tc>";
        }
        *out_ += "</w:tr>";
    }

    static bool EndsWithParagraph(const std::string& text) {
        return text.size() >= 6 && (text.compare(text.size() - 6, 6, "</w:p>") == 0 ||
                                    text.compare(text.size() - 6, 6, "<w:p/>") == 0);
    }

    std::string NextId() { return "rId" + std::to_string(++relationshipCount_); }

    // ------------------------------------------------------------------
    // The package

    static std::string Part(const char* root, const std::string& body) {
        return std::string(kXmlDeclaration) + "<w:" + root + " xmlns:w=\"" + kWordNs + "\">" + body +
               "</w:" + root + ">";
    }

    std::string StylesXml() const {
        std::string body =
            "<w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val=\"22\"/><w:szCs w:val=\"22\"/>"
            "</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after=\"120\"/></w:pPr>"
            "</w:pPrDefault></w:docDefaults>"
            "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\">"
            "<w:name w:val=\"Normal\"/></w:style>";
        static const char* const kSizes[] = {"32", "28", "26", "24", "24", "22", "22", "22", "22"};
        for (int level = 1; level <= 9; ++level) {
            const std::string number = std::to_string(level);
            body += "<w:style w:type=\"paragraph\" w:styleId=\"Heading" + number +
                    "\"><w:name w:val=\"heading " + number +
                    "\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:pPr><w:keepNext/>"
                    "<w:spacing w:before=\"240\" w:after=\"120\"/><w:outlineLvl w:val=\"" +
                    std::to_string(level - 1) + "\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"" +
                    kSizes[level - 1] + "\"/></w:rPr></w:style>";
        }
        body +=
            "<w:style w:type=\"character\" w:styleId=\"Hyperlink\"><w:name w:val=\"Hyperlink\"/>"
            "<w:rPr><w:color w:val=\"0563C1\"/><w:u w:val=\"single\"/></w:rPr></w:style>"
            "<w:style w:type=\"paragraph\" w:styleId=\"FootnoteText\"><w:name w:val=\"footnote text\"/>"
            "<w:basedOn w:val=\"Normal\"/><w:pPr><w:spacing w:after=\"0\"/></w:pPr>"
            "<w:rPr><w:sz w:val=\"20\"/></w:rPr></w:style>"
            "<w:style w:type=\"character\" w:styleId=\"FootnoteReference\">"
            "<w:name w:val=\"footnote reference\"/><w:rPr><w:vertAlign w:val=\"superscript\"/>"
            "</w:rPr></w:style>";
        return Part("styles", body);
    }

    std::string NumberingXml() const {
        std::string abstracts;
        std::string numbers;
        for (std::size_t index = 0; index < numbering_.size(); ++index) {
            const std::string id = std::to_string(index);
            abstracts += "<w:abstractNum w:abstractNumId=\"" + id +
                         "\"><w:multiLevelType w:val=\"hybridMultilevel\"/>";
            for (int level = 0; level < 9; ++level) {
                const ListLevel& source = numbering_[index].levels[level];
                std::string format;
                std::string text;
                if (source.bullet) {
                    format = "bullet";
                    text = BulletText(source.bulletChar);
                } else {
                    format = NumberFormat(source.format);
                    text = source.prefix;
                    if (format != "none") {
                        for (int shown = level - source.display + 1; shown <= level; ++shown) {
                            if (shown < 0) continue;
                            if (shown != level - source.display + 1 && shown > 0) text += ".";
                            text += "%" + std::to_string(shown + 1);
                        }
                    }
                    text += source.suffix;
                }
                abstracts += "<w:lvl w:ilvl=\"" + std::to_string(level) + "\"><w:start w:val=\"" +
                             std::to_string(source.start) + "\"/><w:numFmt w:val=\"" + format +
                             "\"/><w:lvlText w:val=\"";
                AppendXmlEscaped(abstracts, text);
                abstracts += "\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"" +
                             std::to_string(720 * (level + 1)) +
                             "\" w:hanging=\"360\"/></w:pPr></w:lvl>";
            }
            abstracts += "</w:abstractNum>";
            numbers += "<w:num w:numId=\"" + std::to_string(index + 1) +
                       "\"><w:abstractNumId w:val=\"" + id + "\"/></w:num>";
        }
        return Part("numbering", abstracts + numbers);
    }

    bool WritePackage(std::string& package) {
        const bool hasNumbering = !numbering_.empty();
        const bool hasNotes = noteCount_ > 0;
        const bool hasCore = !title_.empty() || !creator_.empty();

        std::string relationships =
            std::string(kXmlDeclaration) +
            "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
            "<Relationship Id=\"rIdStyles\" Type=\"" + kRelBase + "styles\" Target=\"styles.xml\"/>";
        if (hasNumbering) {
            relationships += "<Relationship Id=\"rIdNumbering\" Type=\"" + std::string(kRelBase) +
                             "numbering\" Target=\"numbering.xml\"/>";
        }
        if (hasNotes) {
            relationships += "<Relationship Id=\"rIdFootnotes\" Type=\"" + std::string(kRelBase) +
                             "footnotes\" Target=\"footnotes.xml\"/>";
        }
        for (const Picture& picture : pictures_) {
            relationships += "<Relationship Id=\"" + picture.id + "\" Type=\"" + kRelBase +
                             "image\" Target=\"" + picture.part + "\"/>";
        }
        for (const std::string& href : linkOrder_) {
            relationships += "<Relationship Id=\"" + links_.at(href) + "\" Type=\"" + kRelBase +
                             "hyperlink\" Target=\"";
            AppendXmlEscaped(relationships, href);
            relationships += "\" TargetMode=\"External\"/>";
        }
        relationships += "</Relationships>";

        std::string document =
            std::string(kXmlDeclaration) + "<w:document xmlns:w=\"" + kWordNs + "\" xmlns:r=\"" +
            kRelNs +
            "\" xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\""
            " xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\""
            " xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><w:body>";
        document += document_;
        document +=
            "<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" "
            "w:right=\"1134\" w:bottom=\"1134\" w:left=\"1134\" w:header=\"709\" w:footer=\"709\" "
            "w:gutter=\"0\"/></w:sectPr></w:body></w:document>";
        document_.clear();
        document_.shrink_to_fit();

        std::string types =
            std::string(kXmlDeclaration) +
            "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">"
            "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package."
            "relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/>"
            "<Override PartName=\"/word/document.xml\" ContentType=\"" + kWordType +
            "document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"" +
            kWordType + "styles+xml\"/>";
        if (hasNumbering) {
            types += "<Override PartName=\"/word/numbering.xml\" ContentType=\"" +
                     std::string(kWordType) + "numbering+xml\"/>";
        }
        if (hasNotes) {
            types += "<Override PartName=\"/word/footnotes.xml\" ContentType=\"" +
                     std::string(kWordType) + "footnotes+xml\"/>";
        }
        if (hasCore) {
            types += "<Override PartName=\"/docProps/core.xml\" ContentType=\"application/"
                     "vnd.openxmlformats-package.core-properties+xml\"/>";
        }
        for (const Picture& picture : pictures_) {
            types += "<Override PartName=\"/word/" + picture.part + "\" ContentType=\"" +
                     picture.type + "\"/>";
        }
        types += "</Types>";

        std::string root =
            std::string(kXmlDeclaration) +
            "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
            "<Relationship Id=\"rId1\" Type=\"" + kRelBase + "officeDocument\" "
            "Target=\"word/document.xml\"/>";
        if (hasCore) {
            root += "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/"
                    "2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/>";
        }
        root += "</Relationships>";

        StoredZipWriter writer;
        writer.Add("[Content_Types].xml", types);
        writer.Add("_rels/.rels", root);
        writer.Add("word/document.xml", document);
        document.clear();
        document.shrink_to_fit();
        writer.Add("word/_rels/document.xml.rels", relationships);
        writer.Add("word/styles.xml", StylesXml());
        if (hasNumbering) {
            writer.Add("word/numbering.xml", NumberingXml());
        }
        if (hasNotes) {
            writer.Add("word/footnotes.xml",
                       Part("footnotes",
                            "<w:footnote w:type=\"separator\" w:id=\"-1\"><w:p><w:r><w:separator/>"
                            "</w:r></w:p></w:footnote><w:footnote w:type=\"continuationSeparator\" "
                            "w:id=\"0\"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>" +
                                notes_));
        }
        if (hasCore) {
            std::string core =
                std::string(kXmlDeclaration) +
                "<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/"
                "metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\">";
            if (!title_.empty()) {
                core += "<dc:title>";
                AppendXmlEscaped(core, title_);
                core += "</dc:title>";
            }
            if (!creator_.empty()) {
                core += "<dc:creator>";
                AppendXmlEscaped(core, creator_);
                core += "</dc:creator>";
            }
            core += "</cp:coreProperties>";
            writer.Add("docProps/core.xml", core);
        }
        for (const Picture& picture : pictures_) {
            const ZipEntry* entry = zip_.Find(picture.entry);
            std::string bytes;
            if (entry == nullptr || !zip_.Read(*entry, bytes, failure_)) {
                return false;
            }
            writer.Add("word/" + picture.part, bytes);
        }
        package = writer.Finish();
        return true;
    }

    ZipReader& zip_;
    const Limits& limits_;
    FeatureTally& tally_;
    Failure& failure_;
    NsScope scope_;

    StyleMap paragraph_;
    StyleMap text_;
    StyleMap autoParagraph_;
    StyleMap autoText_;
    std::unordered_map<std::string, ListStyle> lists_;
    std::unordered_map<std::string, ListStyle> autoLists_;
    std::unordered_map<std::string, long long> tableWidths_;
    std::unordered_map<std::string, long long> columnWidths_;

    std::string title_;
    std::string creator_;
    bool macros_ = false;

    std::string document_;
    std::string notes_;
    std::string* out_ = &document_;
    bool inNote_ = false;
    int pendingNoteId_ = -1;
    int noteCount_ = 0;
    int drawingCount_ = 0;
    int relationshipCount_ = 0;
    std::vector<ListStyle> numbering_;
    std::unordered_map<std::string, int> lastList_;
    std::deque<Picture> pictures_;  // stable addresses
    std::unordered_map<std::string, std::string> links_;
    std::vector<std::string> linkOrder_;
};

}  // namespace

bool ConvertOpenDocumentText(
    ZipReader& zip,
    const Limits& limits,
    std::string& package,
    FeatureTally& tally,
    Failure& failure) {
    OdtWriter writer(zip, limits, tally, failure);
    return writer.Run(package) && !failure.Failed();
}

}  // namespace leandoc::core::detail
