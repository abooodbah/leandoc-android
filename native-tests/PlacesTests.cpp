// The reading places every host keeps (core/Places.h): the keys, the lines of
// the file, its limits, and what a damaged or missing file does.

#include "core/DocCore.h"
#if __has_include("core/Places.h")
#include "core/Places.h"
#define LEANDOC_HAS_PLACES 1
#endif

#include <filesystem>
#include <fstream>
#include <iostream>
#include <iterator>
#include <string>


namespace {

int failures = 0;

void Check(bool condition, const char* description) {
    if (!condition) {
        ++failures;
        std::cerr << "FAIL  " << description << '\n';
    }
}

#ifdef LEANDOC_HAS_PLACES

namespace fs = std::filesystem;
namespace places = leandoc::places;
using places::Keys;
using places::Match;

std::string Key(std::size_t number) {
    return places::HashText("document " + std::to_string(number));
}

const std::string kPlace = "v1;12;40;0a1b2c3d";

std::string PlaceAt(std::size_t paragraph) {
    return "v1;" + std::to_string(paragraph) + ";0;00000000";
}

void TestKeysAndPlaces() {
    // FNV-1a's published values.
    Check(places::HashText("") == "cbf29ce484222325", "the hash of nothing is the offset basis");
    Check(places::HashText("a") == "af63dc4c8601ec8c", "the hash of \"a\" is FNV-1a's");
    Check(places::IsKey(Key(1)), "a hash is a key");
    for (const char* wrong : {"", "cbf29ce48422232", "cbf29ce4842223255", "CBF29CE484222325", "report.docx     "}) {
        Check(!places::IsKey(wrong), "anything else is not a key");
    }
    for (const char* right : {"v1;0;0;00000000", "v1;99999999;12;deadbeef"}) {
        Check(places::IsPlace(right), "a place follows the rules");
    }
    for (const char* wrong : {"", "v1", "v2;0;0;00000000", "v1;0;0", "v1;0;0;00000000;", "v1;-1;0;00000000",
                              "v1;0;x;00000000", "v1;;0;00000000", "v1;100000000;0;00000000", "v1;0;0;0000000",
                              "v1;0;0;0000000G", "v1;0;0;00000000\"", " v1;0;0;00000000"}) {
        Check(!places::IsPlace(wrong), "a place that breaks the rules is refused");
    }
}

void TestStore() {
    places::Store store;
    const Keys first{Key(1), Key(101), true};
    Check(!store.Find(first), "an empty store has no place");
    Check(store.Set(first, kPlace, 5), "a place is saved");
    auto found = store.Find(first);
    Check(found && found->place == kPlace && found->match == Match::Content, "and found by its content");
    found = store.Find({Key(1), Key(102), true});
    Check(found && found->match == Match::Content, "a copy or a renamed file keeps its place");
    found = store.Find({Key(2), Key(101), true});
    Check(found && found->match == Match::Path, "an edited file is found by its path");
    found = store.Find({Key(2), Key(101), false});
    Check(found && found->match == Match::Name, "or by its name, where the system gives no path");
    Check(!store.Find({Key(2), Key(102), true}), "another file has no place");
    Check(!store.Find({"", Key(101), true}), "a file LeanDoc does not show has none");

    Check(!store.Set({"", Key(101), true}, kPlace, 6), "no content key, nothing saved");
    Check(!store.Set({Key(1), "report.docx", true}, kPlace, 6), "a name in the clear is refused");
    Check(!store.Set(first, "somewhere", 6), "so is a place that breaks the rules");
    Check(store.Size() == 1 && store.Find(first)->place == kPlace, "and the store is unchanged");

    Check(store.Set({Key(2), Key(101), true}, PlaceAt(7), 7), "the edited file saves its own place");
    Check(store.Size() == 1, "a path keeps one place, however often its file is edited");
    Check(store.Set({Key(3), Key(200), false}, PlaceAt(8), 8) && store.Set({Key(4), Key(200), false}, PlaceAt(9), 9) &&
              store.Size() == 3,
          "two documents with one display name keep a place each");
    Check(store.Find({Key(3), Key(200), false})->place == PlaceAt(8), "found by their content");
    Check(store.Find({Key(5), Key(200), false})->place == PlaceAt(9), "the newest one for the name alone");

    const std::string text = store.Serialize();
    Check(text == Key(2) + "\t" + Key(101) + "\t" + PlaceAt(7) + "\t7\n" + Key(3) + "\t" + Key(200) + "\t" +
                      PlaceAt(8) + "\t8\n" + Key(4) + "\t" + Key(200) + "\t" + PlaceAt(9) + "\t9\n",
          "a line for each document, oldest first");
    places::Store again;
    again.Load(text);
    Check(again.Serialize() == text, "the text reads back the same");
}

void TestLimits() {
    places::Store store;
    for (std::size_t index = 0; index < places::kMaximumPlaces + 5; ++index) {
        // The clock runs backwards here: order decides, not the time.
        store.Set({Key(index), Key(100000 + index), true}, PlaceAt(index), 10000 - index);
    }
    Check(store.Size() == places::kMaximumPlaces, "the store has a limit");
    Check(!store.Find({Key(4), Key(1), true}) && store.Find({Key(5), Key(1), true}), "the oldest go first");
    Check(store.Serialize().size() < places::kMaximumFileBytes, "a full store fits its file");
    store.Set({Key(5), Key(100005), true}, PlaceAt(1), 1);
    store.Set({Key(9000), Key(9001), true}, PlaceAt(1), 1);
    Check(store.Find({Key(5), Key(1), true}).has_value() && !store.Find({Key(6), Key(1), true}),
          "a place saved again is new again");

    std::string longer;
    for (std::size_t index = 0; index < places::kMaximumPlaces + 3; ++index) {
        longer += Key(index) + "\t" + Key(1) + "\t" + kPlace + "\t1\n";
    }
    store.Load(longer);
    Check(store.Size() == places::kMaximumPlaces && !store.Find({Key(2), Key(2), true}),
          "a longer file is cut to its newest places");
    store.Load(std::string(places::kMaximumFileBytes, 'x') + "\n" + longer);
    Check(store.Size() == 0, "nothing past the size limit is read");
    store.Load("garbage\n\n\t\t\t\n" + Key(1) + "\t" + Key(2) + "\t" + kPlace + "\t-4\n" + Key(1) + "\t" + Key(2) +
               "\t" + kPlace + "\t4\textra\n" + Key(3) + "\t" + Key(4) + "\t" + kPlace + "\t4");
    Check(store.Size() == 1 && store.Find({Key(3), Key(4), true}).has_value(), "bad lines are left out, good ones read");
}

void TestFile() {
    const fs::path folder = fs::temp_directory_path() / "leandoc-places-tests";
    fs::remove_all(folder);
    const fs::path path = folder / "state" / "places.txt";
    const places::File file(path);
    const Keys keys{Key(1), Key(2), true};
    Check(!file.Find(keys), "a missing file has no place");
    Check(file.Clear(), "and is clear already");
    Check(file.Remember(keys, kPlace, 3), "the first place makes the file and its folder");
    Check(places::File(path).Find(keys)->place == kPlace, "another start finds it");
    Check(!fs::exists(folder / "state" / "places.txt.new"), "no half-written file is left");
#ifndef _WIN32
    Check((fs::status(path).permissions() & fs::perms::all) == (fs::perms::owner_read | fs::perms::owner_write),
          "only the user can read it");
#endif
    // Two running copies: each sees what the other saved.
    const places::File other(path);
    Check(other.Remember({Key(3), Key(4), true}, kPlace, 4) && file.Remember({Key(5), Key(6), true}, kPlace, 5) &&
              other.Find(keys) && other.Find({Key(5), Key(6), true}),
          "two copies of LeanDoc keep each other's places");
    std::ofstream(path, std::ios::binary | std::ios::trunc) << std::string("\0\xff\xfe damaged", 11);
    Check(!file.Find(keys), "a damaged file has no place");
    Check(file.Remember(keys, kPlace, 6) && file.Find(keys), "and is written anew");
    Check(file.Clear() && !fs::exists(path) && !file.Find(keys), "forgetting removes the file");

    const places::File none;
    Check(!none.Find(keys) && !none.Remember(keys, kPlace, 1) && none.Clear(), "no path keeps nothing");
    fs::create_directories(path);
    Check(!file.Find(keys) && !file.Remember(keys, kPlace, 1), "a folder in its place is not an error");
    fs::remove_all(folder);
}

void TestMessage() {
    Check(places::MessageMembers(std::nullopt).empty(), "no place adds nothing to the message");
    Check(places::MessageMembers(places::Found{kPlace, Match::Path}) ==
              ",\"place\":\"v1;12;40;0a1b2c3d\",\"placeMatch\":\"path\"",
          "a found place and how it was found");
    Check(std::string(places::MatchName(Match::Content)) == "content" &&
              std::string(places::MatchName(Match::Name)) == "name",
          "the other two ways");
}

void TestContentKey(const fs::path& fixtures) {
    const auto read = [](const fs::path& path) {
        std::ifstream input(path, std::ios::binary);
        return std::string(std::istreambuf_iterator<char>(input), {});
    };
    const auto headings = leandoc::core::OpenDocumentBytes(read(fixtures / "features" / "styles.docx"));
    const auto other = leandoc::core::OpenDocumentBytes(read(fixtures / "features" / "numbering.docx"));
    Check(headings.ok && places::IsKey(headings.contentKey), "a document has a content key");
    Check(headings.contentKey != other.contentKey, "two documents have two");
    Check(leandoc::core::OpenDocumentBytes(headings.sanitizedPackage).contentKey != headings.contentKey,
          "the key is the file's own, not the package's");
    Check(leandoc::core::ReportToJson(headings).find(headings.contentKey) == std::string::npos,
          "the page is not told the key");
    Check(leandoc::core::OpenDocumentBytes("{\\rtf1 text}").contentKey.empty(), "a file that is no package has none");
}

#endif

}  // namespace

int main(int argc, char** argv) {
#ifdef LEANDOC_HAS_PLACES
    TestKeysAndPlaces();
    TestStore();
    TestLimits();
    TestFile();
    TestMessage();
    TestContentKey(argc > 1 ? argv[1] : "tests/fixtures");
#else
    (void)argc;
    (void)argv;
    Check(false, "the core keeps reading places (core/Places.h)");
#endif
    std::cout << (failures == 0 ? "reading place checks passed\n" : "reading place checks failed\n");
    return failures == 0 ? 0 : 1;
}
