// JNI entry points for io.github.abooodbah.leandoc.DocCore. The document rules
// live in core/, shared unchanged with the desktop app; this file only moves
// bytes across the JNI boundary.

#include <jni.h>

#include <cstdint>
#include <string>
#include <string_view>

#include "core/DocCore.h"
#include "core/Places.h"

namespace {

namespace core = leandoc::core;
namespace places = leandoc::places;

constexpr char kResultClass[] = "io/github/abooodbah/leandoc/OpenedDocument";

jbyteArray ToByteArray(JNIEnv* env, std::string_view value) {
    jbyteArray array = env->NewByteArray(static_cast<jsize>(value.size()));
    if (array != nullptr && !value.empty()) {
        env->SetByteArrayRegion(
            array, 0, static_cast<jsize>(value.size()),
            reinterpret_cast<const jbyte*>(value.data()));
    }
    return array;
}

std::string ToString(JNIEnv* env, jbyteArray array) {
    std::string bytes;
    const jsize length = array == nullptr ? 0 : env->GetArrayLength(array);
    bytes.resize(static_cast<std::size_t>(length));
    if (length > 0) {
        env->GetByteArrayRegion(array, 0, length, reinterpret_cast<jbyte*>(bytes.data()));
    }
    return bytes;
}

// Android gives a file's display name, not its path, and two documents can
// share one.
places::Keys PlaceKeys(JNIEnv* env, jbyteArray contentKey, jbyteArray name) {
    return {ToString(env, contentKey), places::HashText(ToString(env, name)), false};
}

}  // namespace

extern "C" {

// Classifies and sanitizes one document. Returns an OpenedDocument holding the
// core's JSON report (UTF-8) and, for documents the reader renders, the
// sanitized package; otherwise the package is null. The content key is for the
// reading places (core/Places.h).
JNIEXPORT jobject JNICALL
Java_io_github_abooodbah_leandoc_DocCore_open(
    JNIEnv* env, jclass, jbyteArray document, jlong maximumInputBytes) {
    std::string bytes = ToString(env, document);

    core::Limits limits;
    if (maximumInputBytes > 0) {
        limits.maximumInputBytes = static_cast<std::uint64_t>(maximumInputBytes);
    }
    core::OpenResult result = core::OpenDocumentBytes(bytes, limits);
    std::string().swap(bytes);
    const std::string report = core::ReportToJson(result);

    jclass type = env->FindClass(kResultClass);
    if (type == nullptr) {
        return nullptr;
    }
    jmethodID constructor = env->GetMethodID(type, "<init>", "([B[B[B)V");
    if (constructor == nullptr) {
        return nullptr;
    }
    jbyteArray reportBytes = ToByteArray(env, report);
    jbyteArray package = nullptr;
    if (!result.sanitizedPackage.empty()) {
        package = ToByteArray(env, result.sanitizedPackage);
        std::string().swap(result.sanitizedPackage);
    }
    jbyteArray contentKey = ToByteArray(env, result.contentKey);
    if (reportBytes == nullptr || contentKey == nullptr || env->ExceptionCheck()) {
        return nullptr;
    }
    return env->NewObject(type, constructor, reportBytes, package, contentKey);
}

// The reading places: `text` is the store as the app read it from its file.
// The core's own file code stays out of the library: it needs the C++ stream
// classes, over 200 KB for each ABI.

// The members of the page's "document" message for a saved place, or empty.
JNIEXPORT jbyteArray JNICALL
Java_io_github_abooodbah_leandoc_DocCore_findPlace(
    JNIEnv* env, jclass, jbyteArray text, jbyteArray contentKey, jbyteArray name) {
    places::Store store;
    store.Load(ToString(env, text));
    return ToByteArray(env, places::MessageMembers(store.Find(PlaceKeys(env, contentKey, name))));
}

// The store with this place in it, or null when the place breaks the rules.
JNIEXPORT jbyteArray JNICALL
Java_io_github_abooodbah_leandoc_DocCore_withPlace(
    JNIEnv* env, jclass, jbyteArray text, jbyteArray contentKey, jbyteArray name,
    jbyteArray place, jlong seconds) {
    places::Store store;
    store.Load(ToString(env, text));
    if (!store.Set(PlaceKeys(env, contentKey, name), ToString(env, place),
                   static_cast<std::uint64_t>(seconds))) {
        return nullptr;
    }
    return ToByteArray(env, store.Serialize());
}

}  // extern "C"
