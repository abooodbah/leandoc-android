package io.github.abooodbah.leandoc

import org.json.JSONObject

/**
 * Messages from the app to the desktop reader page, in the shape reader.js
 * handles in handleHostMessage. They match what the Linux host sends, with one
 * tab (id 1) and no tab strip.
 */
object HostMessages {
    const val TAB = 1

    // Codes for the failures the app finds before the core runs. The page
    // shows a report's sentence in another language by its code when the
    // sentence is not one of the desktop's, and the desktop's "too-large"
    // and "read-failed" sentences are not the app's (256 MB; no advice). The
    // page has no sentence for these codes, so it shows the app's own,
    // already in the interface language.
    const val CODE_TOO_LARGE = "android-too-large"
    const val CODE_READ_FAILED = "android-read-failed"
    const val CODE_OUT_OF_MEMORY = "android-out-of-memory"

    /**
     * [editorLabel] is shown as it is (android-host.js). [language] is the
     * saved setting ("system", "en", "zh-CN", "ja" or "ru") and [systemLanguage]
     * the language Android picked for the app, which System follows.
     */
    fun host(version: String, editorLabel: String, language: String, systemLanguage: String): String = JSONObject()
        .put("type", "host")
        .put("platform", "android")
        .put("version", version)
        .put("editor", JSONObject().put("kind", "app").put("label", editorLabel))
        .put("tabs", false)
        .put("places", true)
        .put("language", language)
        .put("systemLanguage", systemLanguage)
        .toString()

    /**
     * For android-host.js, which keeps it: the labels it adds to the page
     * that the desktop has no words for, in the interface language.
     */
    fun androidLabels(actions: String): String =
        "{\"type\":\"androidLabels\",\"actions\":${JSONObject.quote(actions)}}"

    fun theme(theme: String, view: String, pageColor: String = "paper"): String = JSONObject()
        .put("type", "theme").put("theme", theme).put("view", view).put("pageColor", pageColor).toString()

    fun empty(): String = """{"type":"empty","recent":[]}"""

    /** [report] is the core's JSON report and [place] ReadingPlaces.find's answer, both inserted as they are. */
    fun document(generation: Long, fileName: String, packageUrl: String, report: String, place: String = ""): String =
        "{\"type\":\"document\",\"tab\":$TAB,\"generation\":$generation," +
            "\"fileName\":${JSONObject.quote(fileName)},\"displayPath\":${JSONObject.quote(fileName)}," +
            "\"packageUrl\":${JSONObject.quote(packageUrl)},\"report\":$report$place}"

    fun fallback(generation: Long, fileName: String, report: String): String =
        "{\"type\":\"fallback\",\"tab\":$TAB,\"generation\":$generation," +
            "\"fileName\":${JSONObject.quote(fileName)},\"displayPath\":${JSONObject.quote(fileName)}," +
            "\"report\":$report}"

    /** For android-host.js, which compares the whole text: back closes an open sheet. */
    fun closeSheet(): String = """{"type":"closeSheet"}"""

    /** Asks for the reading place before the app may be stopped. The page answers with "place", or not at all. */
    fun savePlace(): String = """{"type":"savePlace"}"""

    fun placesCleared(ok: Boolean): String = """{"type":"placesCleared","ok":$ok}"""

    /** For android-host.js: whether the system is dark, which System shows. */
    fun systemScheme(dark: Boolean): String = """{"type":"systemScheme","dark":$dark}"""

    fun status(message: String, tone: String = "info"): String =
        JSONObject().put("type", "status").put("message", message).put("tone", tone).toString()

    /**
     * A report in the core's shape for a failure the app finds before the core
     * runs, such as a file that cannot be read or is over the size limit.
     */
    fun failureReport(code: String, message: String, sourceBytes: Long): String = JSONObject()
        .put("ok", false)
        .put("errorCode", code)
        .put("errorMessage", message)
        .put("kind", "not-a-document")
        .put("sourceBytes", sourceBytes)
        .put("features", org.json.JSONArray())
        .put("outline", org.json.JSONArray())
        .put(
            "properties",
            JSONObject().put("title", "").put("creator", "").put("rightToLeft", false),
        )
        .toString()
}
