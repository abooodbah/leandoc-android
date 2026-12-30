// Where a reader stopped in each document (docs/SPEC.md section 5.4). One
// text file holds a line for each document: two keys, the place and the time
// it was saved. The keys are hashes; no name, path or text is kept. The hosts
// give the file's path, and every rule is here, the same for all of them.
#pragma once

#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace leandoc::places {

inline constexpr std::size_t kMaximumPlaces = 1000;
inline constexpr std::size_t kMaximumFileBytes = 256 * 1024;

// A 64-bit hash as 16 lowercase hexadecimal digits (FNV-1a).
std::string HashText(std::string_view text);

// Both keys of a document. `content` is OpenResult::contentKey, empty for a
// file LeanDoc does not show. `name` is HashText of the file's path or, on
// Android, which gives no path, of its display name.
struct Keys {
    std::string content;
    std::string name;
    // Two documents can have one display name, but not one path. A path
    // keeps only its newest place.
    bool nameIsPath = true;
};

bool IsKey(std::string_view key);

// "v1;<paragraph>;<character>;<text hash>": the core's paragraph index, a
// character offset in it, and 8 hexadecimal digits from the paragraph's text.
bool IsPlace(std::string_view place);

enum class Match { Content, Path, Name };
const char* MatchName(Match match);

struct Found {
    std::string place;
    Match match = Match::Content;
};

class Store final {
public:
    // Lines that do not follow the rules are left out, and so is everything
    // past kMaximumFileBytes.
    void Load(std::string_view text);
    std::string Serialize() const;  // oldest first

    // The place saved for this content or, when there is none, the newest
    // one saved under this name (the file was edited since).
    std::optional<Found> Find(const Keys& keys) const;

    // False, with nothing changed, for keys or a place that break the rules.
    // The oldest entries go once there are more than kMaximumPlaces.
    bool Set(const Keys& keys, std::string_view place, std::uint64_t seconds);

    std::size_t Size() const { return entries_.size(); }

private:
    struct Entry {
        std::string content;
        std::string name;
        std::string place;
        std::uint64_t seconds = 0;
    };
    std::vector<Entry> entries_;
};

// The store on disk. It is read again for each use, so two running copies of
// LeanDoc do not undo each other. A missing, damaged or locked file is never
// an error: there is no place then, and the document opens at its top.
class File final {
public:
    File() = default;  // keeps nothing
    explicit File(std::filesystem::path path) : path_(std::move(path)) {}

    std::optional<Found> Find(const Keys& keys) const;
    // Written beside the old file, then renamed over it.
    bool Remember(const Keys& keys, std::string_view place, std::uint64_t seconds) const;
    // Removes the file. True when none is left.
    bool Clear() const;

private:
    Store Read() const;
    std::filesystem::path path_;
};

// The members of the reader's "document" message for a found place, or "".
std::string MessageMembers(const std::optional<Found>& found);

}  // namespace leandoc::places
