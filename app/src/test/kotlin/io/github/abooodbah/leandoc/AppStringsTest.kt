package io.github.abooodbah.leandoc

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

/**
 * The app's own text in values/strings.xml, and its Simplified Chinese,
 * Japanese and Russian in values-zh-rCN, values-ja and values-ru. Those take the desktop's words
 * (the tables in fidelity.js) and nothing else; every other string stays
 * English and is listed here.
 */
class AppStringsTest {
    private val res = File("src/main/res")

    @Test
    fun englishIsWhatZeroThreeShowed() {
        val english = strings("values")
        ZERO_THREE.forEach { (name, text) -> assertEquals(name, text, english[name]) }
        assertEquals(
            "LeanDoc needs Android System WebView 80 or later to show documents. This device has 69.0.3497.100. " +
                "Update Android System WebView from Google Play, then open the file again.",
            format(english.getValue("webview_needed"), 80, "69.0.3497.100"),
        )
        assertEquals("none", english["webview_none"])
        assertEquals(DocumentReader.TOO_LARGE, english["too_large"])
    }

    @Test
    fun everyTranslationIsTheDesktopsWordForWord() {
        val english = strings("values")
        val desktop = desktopTables()
        for ((folder, language) in TRANSLATED) {
            val translated = strings(folder)
            assertTrue("$folder translates something", translated.isNotEmpty())
            translated.forEach { (name, text) ->
                val key = desktop.getValue("en").entries.firstOrNull { (key, value) ->
                    value == english[name] && desktop.getValue(language)[key] == text
                }?.key
                assertTrue("$folder/$name is not the desktop's $language for \"${english[name]}\": $text", key != null)
            }
        }
    }

    @Test
    fun theAndroidOnlyStringsStayEnglish() {
        val english = strings("values").keys - "app_name"
        for ((folder, _) in TRANSLATED) {
            assertEquals(folder, ANDROID_ONLY, english - strings(folder).keys)
        }
    }

    @Test
    fun eachFolderNamesItsLanguageAsThePageDoes() {
        assertEquals("en", language("values"))
        assertEquals("zh-CN", language("values-zh-rCN"))
        assertEquals("ja", language("values-ja"))
        assertEquals("ru", language("values-ru"))
        assertEquals(InterfaceLanguage.LANGUAGES, listOf("values", "values-zh-rCN", "values-ja", "values-ru").map(::language))
    }

    // The Language choice can show Chinese, Japanese or Russian on a phone set to
    // English. From a bundle, Google Play installs only the phone's own
    // languages unless the split is off.
    @Test
    fun thePlayBundleKeepsEveryLanguage() {
        val build = File("build.gradle.kts").readText()
        assertTrue(Regex("""bundle\s*\{\s*language\s*\{\s*enableSplit\s*=\s*false\s*\}\s*\}""").containsMatchIn(build))
    }

    private fun strings(folder: String, file: String = "strings.xml"): Map<String, String> {
        val path = File(res, "$folder/$file")
        if (!path.exists()) return emptyMap()
        val document = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(path)
        val nodes = document.getElementsByTagName("string")
        return (0 until nodes.length).associate { index ->
            val node = nodes.item(index) as Element
            node.getAttribute("name") to unescape(node.textContent)
        }
    }

    private fun language(folder: String): String? = strings(folder, "language.xml")["interface_language"]

    private fun unescape(text: String) = text.replace("\\'", "'").replace("\\\"", "\"")

    private fun format(pattern: String, number: Int, text: String) =
        pattern.replace("%1\$d", number.toString()).replace("%2\$s", text)

    /** The interface tables of fidelity.js: language, then key to text. */
    private fun desktopTables(): Map<String, Map<String, String>> {
        val all = File("src/main/assets/reader/fidelity.js").readLines()
        val first = all.indexOf("    var tables = {")
        val lines = all.subList(first, (first until all.size).first { all[it] == "    };" })
        val tables = HashMap<String, MutableMap<String, String>>()
        var current: MutableMap<String, String>? = null
        val start = Regex("""^      "?([a-zA-Z-]+)"?: \{$""")
        val entry = Regex("""^        (".*": ".*"),?$""")
        for (line in lines) {
            val opened = start.find(line)
            val pair = entry.find(line)
            when {
                opened != null -> current = HashMap<String, String>().also { tables[opened.groupValues[1]] = it }
                line.startsWith("      }") -> current = null
                pair != null && current != null -> {
                    val json = JSONObject("{" + pair.groupValues[1] + "}")
                    json.keys().forEach { current[it] = json.getString(it) }
                }
            }
        }
        assertEquals(setOf("en", "zh-CN", "ja", "ru"), tables.keys)
        assertTrue(tables.getValue("en").size > 200)
        return tables
    }

    private companion object {
        val TRANSLATED = listOf("values-zh-rCN" to "zh-CN", "values-ja" to "ja", "values-ru" to "ru")

        /** The app's text in 0.3.0, which an English phone still sees. */
        val ZERO_THREE = mapOf(
            "app_name" to "LeanDoc",
            "cannot_read" to "LeanDoc could not read this file. The app that shared it may have " +
                "withdrawn access. Open it again from that app.",
            "too_large" to "This file is larger than LeanDoc's 64 MB limit.",
            "out_of_memory" to "LeanDoc ran out of memory while reading this file.",
            "no_file_picker" to "This device has no file picker.",
            "no_other_app" to "No other app on this device can open this file.",
            "no_app_for_link" to "No app on this device can open that link.",
            "link_scheme_blocked" to "That link scheme is blocked for safety.",
            "link_other_files" to "LeanDoc can't follow links to other files on Android. " +
                "Open that file from your file manager.",
            "open_in_another_app" to "Open in another app",
            "document_actions" to "Document actions",
            "untitled" to "Untitled.docx",
        )

        /** No desktop translation: English in every language, for the maintainer to have translated. */
        val ANDROID_ONLY = setOf(
            "cannot_read",
            "too_large",
            "no_file_picker",
            "no_other_app",
            "no_app_for_link",
            "link_scheme_blocked",
            "link_other_files",
            "open_in_another_app",
            "document_actions",
            "untitled",
            "webview_needed",
            "webview_none",
        )
    }
}
