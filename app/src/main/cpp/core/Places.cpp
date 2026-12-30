#include "core/Places.h"

#include <algorithm>
#include <array>
#include <fstream>
#include <system_error>
#include <utility>

namespace leandoc::places {
namespace {

bool IsHex(std::string_view text, std::size_t length) {
    return text.size() == length && std::all_of(text.begin(), text.end(), [](char character) {
        return (character >= '0' && character <= '9') || (character >= 'a' && character <= 'f');
    });
}

// Digits only, at most `digits` of them.
bool IsNumber(std::string_view text, std::size_t digits) {
    return !text.empty() && text.size() <= digits && std::all_of(text.begin(), text.end(), [](char character) {
        return character >= '0' && character <= '9';
    });
}

// Splits into exactly `Count` fields; false when there are more or fewer.
template <std::size_t Count>
bool Split(std::string_view text, char separator, std::array<std::string_view, Count>& fields) {
    for (std::size_t index = 0; index < Count; ++index) {
        const std::size_t end = text.find(separator);
        if ((end == std::string_view::npos) != (index + 1 == Count)) {
            return false;
        }
        fields[index] = text.substr(0, end);
        text.remove_prefix(end == std::string_view::npos ? text.size() : end + 1);
    }
    return true;
}

}  // namespace

std::string HashText(std::string_view text) {
    std::uint64_t hash = 14695981039346656037ull;
    for (const char character : text) {
        hash = (hash ^ static_cast<unsigned char>(character)) * 1099511628211ull;
    }
    std::string digits(16, '0');
    for (std::size_t index = digits.size(); index-- > 0; hash >>= 4) {
        digits[index] = "0123456789abcdef"[hash & 15];
    }
    return digits;
}

bool IsKey(std::string_view key) {
    return IsHex(key, 16);
}

bool IsPlace(std::string_view place) {
    std::array<std::string_view, 4> fields;
    return Split(place, ';', fields) && fields[0] == "v1" && IsNumber(fields[1], 8) &&
           IsNumber(fields[2], 8) && IsHex(fields[3], 8);
}

const char* MatchName(Match match) {
    switch (match) {
        case Match::Path:
            return "path";
        case Match::Name:
            return "name";
        default:
            return "content";
    }
}

void Store::Load(std::string_view text) {
    entries_.clear();
    text = text.substr(0, kMaximumFileBytes);
    while (!text.empty()) {
        const std::size_t end = text.find('\n');
        const std::string_view line = text.substr(0, end);
        text.remove_prefix(end == std::string_view::npos ? text.size() : end + 1);
        std::array<std::string_view, 4> fields;
        if (Split(line, '\t', fields) && IsKey(fields[0]) && IsKey(fields[1]) && IsPlace(fields[2]) &&
            IsNumber(fields[3], 12)) {
            entries_.push_back({std::string(fields[0]), std::string(fields[1]), std::string(fields[2]),
                                std::stoull(std::string(fields[3]))});
        }
    }
    if (entries_.size() > kMaximumPlaces) {
        entries_.erase(entries_.begin(), entries_.end() - static_cast<std::ptrdiff_t>(kMaximumPlaces));
    }
}

std::string Store::Serialize() const {
    std::string text;
    for (const Entry& entry : entries_) {
        text += entry.content + '\t' + entry.name + '\t' + entry.place + '\t' +
                std::to_string(entry.seconds) + '\n';
    }
    return text;
}

std::optional<Found> Store::Find(const Keys& keys) const {
    if (!IsKey(keys.content)) {
        return std::nullopt;
    }
    const Entry* named = nullptr;
    for (auto entry = entries_.rbegin(); entry != entries_.rend(); ++entry) {
        if (entry->content == keys.content) {
            return Found{entry->place, Match::Content};
        }
        if (named == nullptr && entry->name == keys.name) {
            named = &*entry;
        }
    }
    if (named == nullptr) {
        return std::nullopt;
    }
    return Found{named->place, keys.nameIsPath ? Match::Path : Match::Name};
}

bool Store::Set(const Keys& keys, std::string_view place, std::uint64_t seconds) {
    if (!IsKey(keys.content) || !IsKey(keys.name) || !IsPlace(place)) {
        return false;
    }
    entries_.erase(std::remove_if(entries_.begin(), entries_.end(),
                                  [&keys](const Entry& entry) {
                                      return entry.content == keys.content ||
                                             (keys.nameIsPath && entry.name == keys.name);
                                  }),
                   entries_.end());
    // Order, not the clock, says which is newest: a clock can be set back.
    entries_.push_back({keys.content, keys.name, std::string(place), seconds});
    if (entries_.size() > kMaximumPlaces) {
        entries_.erase(entries_.begin());
    }
    return true;
}

Store File::Read() const {
    Store store;
    if (path_.empty()) {
        return store;
    }
    std::ifstream input(path_, std::ios::binary);
    std::string text(kMaximumFileBytes, '\0');
    input.read(text.data(), static_cast<std::streamsize>(text.size()));
    text.resize(input.gcount() > 0 ? static_cast<std::size_t>(input.gcount()) : 0);
    store.Load(text);
    return store;
}

std::optional<Found> File::Find(const Keys& keys) const {
    return Read().Find(keys);
}

bool File::Remember(const Keys& keys, std::string_view place, std::uint64_t seconds) const {
    if (path_.empty()) {
        return false;
    }
    Store store = Read();
    if (!store.Set(keys, place, seconds)) {
        return false;
    }
    std::error_code error;
    std::filesystem::create_directories(path_.parent_path(), error);
    std::filesystem::path beside = path_;
    beside += ".new";
    {
        std::ofstream output(beside, std::ios::binary | std::ios::trunc);
        // For this user alone, where the system has such permissions.
        std::filesystem::permissions(
            beside, std::filesystem::perms::owner_read | std::filesystem::perms::owner_write, error);
        const std::string text = store.Serialize();
        output.write(text.data(), static_cast<std::streamsize>(text.size()));
        output.close();
        if (!output) {
            std::filesystem::remove(beside, error);
            return false;
        }
    }
    std::filesystem::rename(beside, path_, error);
    if (error) {
        std::error_code ignored;
        std::filesystem::remove(beside, ignored);
        return false;
    }
    return true;
}

bool File::Clear() const {
    if (path_.empty()) {
        return true;
    }
    std::error_code error;
    std::filesystem::remove(path_, error);
    return !error;
}

std::string MessageMembers(const std::optional<Found>& found) {
    if (!found) {
        return {};
    }
    // Both are plain ASCII with nothing to escape (IsPlace, MatchName).
    return ",\"place\":\"" + found->place + "\",\"placeMatch\":\"" + MatchName(found->match) + "\"";
}

}  // namespace leandoc::places
