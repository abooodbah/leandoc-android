package io.github.abooodbah.leandoc

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReaderProtocolTest {
    @Test
    fun commandsFromThePage() {
        assertEquals(ReaderCommand.Ready, ReaderCommand.parse("""{"type":"ready"}"""))
        assertEquals(ReaderCommand.Open, ReaderCommand.parse("""{"type":"open"}"""))
        assertEquals(ReaderCommand.Reload, ReaderCommand.parse("""{"type":"reload"}"""))
        assertEquals(ReaderCommand.OpenInEditor, ReaderCommand.parse("""{"type":"openInEditor","tab":1}"""))
        for (theme in listOf("system", "light", "dark", "dim", "dusk")) {
            assertEquals(ReaderCommand.SetTheme(theme), ReaderCommand.parse("""{"type":"setTheme","theme":"$theme"}"""))
        }
        assertEquals(ReaderCommand.SetPageColor("theme"), ReaderCommand.parse("""{"type":"setPageColor","pageColor":"theme"}"""))
        assertEquals(ReaderCommand.SetPageColor("paper"), ReaderCommand.parse("""{"type":"setPageColor","pageColor":"paper"}"""))
        assertNull(ReaderCommand.parse("""{"type":"setPageColor","pageColor":"sepia"}"""))
        assertEquals(ReaderCommand.SetView("reading"), ReaderCommand.parse("""{"type":"setView","view":"reading"}"""))
        assertEquals(ReaderCommand.Link("https://a.example/"), ReaderCommand.parse("""{"type":"link","href":"https://a.example/"}"""))
        assertEquals(ReaderCommand.Rendered(4, 12, 30), ReaderCommand.parse("""{"type":"rendered","tab":1,"generation":4,"pages":12,"ms":30}"""))
        assertEquals(
            ReaderCommand.RenderFailed(4, "boom"),
            ReaderCommand.parse("""{"type":"renderFailed","tab":1,"generation":4,"message":"boom"}"""),
        )
    }

    @Test
    fun actionTimesFromThePage() {
        for (action in listOf("find", "zoom", "theme", "resize")) {
            assertEquals(
                ReaderCommand.Timing(action, 125),
                ReaderCommand.parse("""{"type":"timing","action":"$action","ms":125}"""),
            )
        }
        for (text in listOf(
            """{"type":"timing","action":"other","ms":5}""",
            """{"type":"timing","action":"find"}""",
            """{"type":"timing","action":"find","ms":-1}""",
            """{"type":"timing","action":"find","ms":"5"}""",
        )) {
            assertNull(text, ReaderCommand.parse(text))
        }
    }

    @Test
    fun sheetsAndTheBackGesture() {
        assertEquals(ReaderCommand.Sheet(true), ReaderCommand.parse("""{"type":"sheet","open":true}"""))
        assertEquals(ReaderCommand.Sheet(false), ReaderCommand.parse("""{"type":"sheet","open":false}"""))
        assertNull(ReaderCommand.parse("""{"type":"sheet"}"""))
        assertNull(ReaderCommand.parse("""{"type":"sheet","open":"yes"}"""))
        // android-host.js matches the whole text of these messages.
        assertTrue(bridge0().contains("'" + HostMessages.systemScheme(true) + "'"))
        assertTrue(bridge0().contains("'" + HostMessages.systemScheme(false) + "'"))
        assertEquals("""{"type":"closeSheet"}""", HostMessages.closeSheet())
        val bridge = File("src/main/assets/reader/android-host.js").readText()
        assertTrue(bridge.contains("var CLOSE_SHEET = '" + HostMessages.closeSheet() + "';"))
    }

    private fun bridge0() = File("src/main/assets/reader/android-host.js").readText()

    @Test
    fun badOrUnknownCommandsAreIgnored() {
        for (text in listOf(
            "", "ready", "[]", """{"type":"setTheme","theme":"sepia"}""", """{"type":"setView","view":"web"}""",
            """{"type":"link","href":""}""", """{"type":"rendered","pages":3}""", """{"type":"rendered","generation":-1}""",
            """{"type":"selectTab","id":2}""", """{"type":"openRecent","id":"0"}""", """{"type":"clearRecent"}""",
        )) {
            assertNull(text, ReaderCommand.parse(text))
        }
        assertNull(ReaderCommand.parse("""{"type":"link","href":"${"a".repeat(8193)}"}"""))
    }

    @Test
    fun hostMessagesMatchTheDesktopShape() {
        val host = JSONObject(HostMessages.host("0.1.0", "Open in another app", "system", "en"))
        assertEquals("host", host.getString("type"))
        assertEquals("android", host.getString("platform"))
        assertEquals("0.1.0", host.getString("version"))
        assertEquals("app", host.getJSONObject("editor").getString("kind"))
        assertEquals("Open in another app", host.getJSONObject("editor").getString("label"))
        assertFalse(host.getBoolean("tabs"))
        // The saved setting and the language Android picked for the app,
        // which the page's System follows.
        assertEquals("system", host.getString("language"))
        assertEquals("en", host.getString("systemLanguage"))
        val chinese = JSONObject(HostMessages.host("0.4.0", "Open in another app", "zh-CN", "ja"))
        assertEquals("zh-CN", chinese.getString("language"))
        assertEquals("ja", chinese.getString("systemLanguage"))

        val theme = JSONObject(HostMessages.theme("light", "reading"))
        assertEquals("light", theme.getString("theme"))
        assertEquals("reading", theme.getString("view"))
        assertEquals("theme", JSONObject(HostMessages.theme("dusk", "page", "theme")).getString("pageColor"))

        val report = """{"ok":true,"errorCode":"","kind":"docx","sourceBytes":10,"features":[],"outline":[]}"""
        val document = JSONObject(
            HostMessages.document(3, "Report \"Q3\".docx", ReaderAssets.packageUrl(3), report),
        )
        assertEquals("document", document.getString("type"))
        assertEquals(1, document.getInt("tab"))
        assertEquals(3, document.getLong("generation"))
        assertEquals("Report \"Q3\".docx", document.getString("fileName"))
        assertEquals("https://reader.leandoc.invalid/pkg/3/document.docx", document.getString("packageUrl"))
        assertTrue(document.getJSONObject("report").getBoolean("ok"))

        val fallback = JSONObject(HostMessages.fallback(5, "old.doc", report))
        assertEquals("fallback", fallback.getString("type"))
        assertEquals(5, fallback.getLong("generation"))

        assertEquals("empty", JSONObject(HostMessages.empty()).getString("type"))
        assertEquals("warning", JSONObject(HostMessages.status("x", "warning")).getString("tone"))
    }

    // Desktop SPEC 5.4: the page shows its setting only to a host that keeps
    // places, and gets a found place with the document.
    @Test
    fun readingPlacesFollowTheDesktopsMessages() {
        assertTrue(JSONObject(HostMessages.host("0.5.0", "Open in another app", "system", "en")).getBoolean("places"))
        val report = """{"ok":true}"""
        assertFalse(JSONObject(HostMessages.document(3, "a.docx", "u", report)).has("place"))
        val found = JSONObject(HostMessages.document(3, "a.docx", "u", report, ""","place":"v1;4;0;0a1b2c3d","placeMatch":"name""""))
        assertEquals("v1;4;0;0a1b2c3d", found.getString("place"))
        assertEquals("name", found.getString("placeMatch"))
        assertTrue(found.getJSONObject("report").getBoolean("ok"))
        assertEquals("""{"type":"savePlace"}""", HostMessages.savePlace())
        assertTrue(JSONObject(HostMessages.placesCleared(true)).getBoolean("ok"))
        assertFalse(JSONObject(HostMessages.placesCleared(false)).getBoolean("ok"))
        val reader = File("src/main/assets/reader/reader.js").readText()
        for (type in listOf("savePlace", "placesCleared")) assertTrue(type, reader.contains("case \"$type\":"))

        assertEquals(
            ReaderCommand.Place(7, "v1;4;0;0a1b2c3d"),
            ReaderCommand.parse("""{"type":"place","tab":1,"generation":7,"place":"v1;4;0;0a1b2c3d"}"""),
        )
        assertEquals(ReaderCommand.ClearPlaces, ReaderCommand.parse("""{"type":"clearPlaces"}"""))
        for (text in listOf(
            """{"type":"place","place":"v1;4;0;0a1b2c3d"}""", """{"type":"place","generation":7}""",
            """{"type":"place","generation":7,"place":4}""", """{"type":"place","generation":7,"place":"${"1".repeat(65)}"}""",
        )) {
            assertNull(text, ReaderCommand.parse(text))
        }
    }

    @Test
    fun theLanguageChoiceFromThePage() {
        for (language in listOf("system", "en", "zh-CN", "ja", "ru")) {
            assertEquals(ReaderCommand.SetLanguage(language), ReaderCommand.parse("""{"type":"setLanguage","language":"$language"}"""))
        }
        assertEquals(ReaderCommand.SetLanguage("zh-CN"), ReaderCommand.parse("""{"type":"setLanguage","language":"ZH-cn"}"""))
        // A name from a later version follows the phone, as the page does.
        assertEquals(ReaderCommand.SetLanguage("system"), ReaderCommand.parse("""{"type":"setLanguage","language":"fr"}"""))
        assertNull(ReaderCommand.parse("""{"type":"setLanguage"}"""))
        assertNull(ReaderCommand.parse("""{"type":"setLanguage","language":1}"""))
    }

    // android-host.js keeps this message for itself: the labels it adds to
    // the page that the desktop has no words for.
    @Test
    fun theBridgesOwnLabelsComeFromTheApp() {
        val labels = HostMessages.androidLabels("Document actions")
        assertEquals("androidLabels", JSONObject(labels).getString("type"))
        assertEquals("Document actions", JSONObject(labels).getString("actions"))
        val prefix = """{"type":"androidLabels","""
        assertTrue(labels.startsWith(prefix))
        assertTrue(bridge0().contains("var ANDROID_LABELS = '$prefix';"))
        assertEquals("\u6587\u6863 \"x\"", JSONObject(HostMessages.androidLabels("\u6587\u6863 \"x\"")).getString("actions"))
    }

    // The page shows a report's sentence in Chinese or Japanese by its error
    // code when the English is not one of the desktop's. The desktop's
    // "too-large" says 256 MB and its "read-failed" drops the app's advice,
    // so the app's own failures have codes the page has no sentence for:
    // the page shows the app's sentence as sent.
    @Test
    fun theAppsFailureCodesAreNotTheDesktops() {
        val fidelity = File("src/main/assets/reader/fidelity.js").readText()
        val codes = listOf(HostMessages.CODE_TOO_LARGE, HostMessages.CODE_READ_FAILED, HostMessages.CODE_OUT_OF_MEMORY)
        assertEquals(3, codes.toSet().size)
        for (code in codes) {
            assertTrue(code, code.startsWith("android-"))
            assertFalse(code, fidelity.contains("\"error.$code\""))
        }
    }

    @Test
    fun failureReportsHaveEveryKeyTheReaderReads() {
        val report = JSONObject(HostMessages.failureReport(HostMessages.CODE_TOO_LARGE, DocumentReader.TOO_LARGE, 70_000_000))
        assertFalse(report.getBoolean("ok"))
        assertEquals("android-too-large", report.getString("errorCode"))
        assertEquals("This file is larger than LeanDoc's 64 MB limit.", report.getString("errorMessage"))
        assertEquals(70_000_000, report.getLong("sourceBytes"))
        assertEquals(0, report.getJSONArray("features").length())
        assertEquals(0, report.getJSONArray("outline").length())
        assertFalse(report.getJSONObject("properties").getBoolean("rightToLeft"))
    }
}
