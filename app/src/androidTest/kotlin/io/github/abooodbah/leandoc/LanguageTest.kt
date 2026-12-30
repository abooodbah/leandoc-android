package io.github.abooodbah.leandoc

import android.annotation.TargetApi
import android.app.LocaleManager
import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.LocaleList
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.Locale
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The Simplified Chinese and Japanese interface from desktop LeanDoc 0.4.0,
 * and the Russian one from 0.7.0.
 * The reader page uses the desktop's string tables; the app's own text comes
 * from Android resources (values-zh-rCN, values-ja, values-ru), which hold only the
 * desktop's words. The Language choice in the settings sheet (System,
 * English, 简体中文, 日本語, Русский) is saved as "language" beside the theme. The
 * emulators run in English (en-US).
 */
@RunWith(AndroidJUnit4::class)
class LanguageTest {
    private val prefs get() = Reader.context.getSharedPreferences("reader", 0)

    @Before
    @After
    fun startFromDefaults() {
        prefs.edit().clear().commit()
        if (Build.VERSION.SDK_INT >= 33) setAppLanguage(LocaleList.getEmptyLocaleList())
    }

    @Test
    fun settingsFromZeroThreeHaveNoLanguageAndAnEnglishPhoneSeesNoChange() {
        assumeWebView()
        assumeEnglishPhone()
        // What 0.3.0 saves: theme, view and page colour, no language.
        prefs.edit().putString("theme", "dim").putString("view", "page").putString("pageColor", "theme").commit()
        open("features/styles.docx") { scenario ->
            assertEquals("en", Reader.js(scenario, "document.documentElement.lang"))
            assertEquals(ENGLISH, Reader.js(scenario, LABELS))
            assertTrue(pageUrl(scenario), pageUrl(scenario).endsWith("/reader.html?lang=en"))
            openSheet(scenario)
            assertEquals("the Language group is shown", false, Reader.js(scenario, "document.getElementById('settingsLanguage').hidden"))
            assertEquals("system", Reader.js(scenario, CHECKED_LANGUAGE))
            assertEquals("Language", Reader.text(scenario, "#settingsLanguage legend"))
            assertEquals("System", Reader.text(scenario, "#settingsLanguage [data-i18n='settings.languageSystem']"))
            assertNull("nothing is saved until a language is chosen", prefs.getString("language", null))
            assertEquals("dim", Reader.js(scenario, "document.documentElement.dataset.theme"))
            assertEquals(true, Reader.js(scenario, "document.querySelector('input[name=\"settings-page\"][value=\"theme\"]').checked"))
        }
    }

    @Test
    fun choosingSimplifiedChineseTranslatesThePageAndIsSaved() {
        assumeWebView()
        open("features/styles.docx") { scenario ->
            openSheet(scenario)
            choose(scenario, "zh-CN")
            Reader.waitFor(scenario, "document.documentElement.lang === 'zh-CN'")
            waitForSaved("zh-CN")
            Reader.waitFor(scenario, "document.getElementById('settingsButton').getAttribute('aria-label') === '设置'")
            assertEquals(CHINESE, Reader.js(scenario, LABELS))
            assertEquals("语言", Reader.text(scenario, "#settingsLanguage legend"))
            assertEquals("跟随系统", Reader.text(scenario, "#settingsLanguage [data-i18n='settings.languageSystem']"))
            assertEquals("zh-CN", Reader.js(scenario, CHECKED_LANGUAGE))
            Reader.js(scenario, "document.getElementById('settingsClose').click()")
            Reader.js(scenario, "document.getElementById('outlineButton').click()")
            Reader.waitFor(scenario, "!document.getElementById('outlineSheet').hidden")
            assertEquals("大纲", Reader.text(scenario, "#outlineSheetTitle"))
        }
        open("features/styles.docx") { scenario ->
            assertEquals("the choice is kept", CHINESE, Reader.js(scenario, LABELS))
        }
    }

    @Test
    fun choosingJapaneseAndThenEnglishAgain() {
        assumeWebView()
        assumeEnglishPhone()
        open("features/styles.docx") { scenario ->
            openSheet(scenario)
            choose(scenario, "ja")
            Reader.waitFor(scenario, "document.documentElement.lang === 'ja'")
            waitForSaved("ja")
            Reader.waitFor(scenario, "document.getElementById('settingsButton').getAttribute('aria-label') === '設定'")
            assertEquals(JAPANESE, Reader.js(scenario, LABELS))
            assertEquals("言語", Reader.text(scenario, "#settingsLanguage legend"))
            choose(scenario, "en")
            Reader.waitFor(scenario, "document.documentElement.lang === 'en'")
            waitForSaved("en")
            Reader.waitFor(scenario, "document.getElementById('settingsButton').getAttribute('aria-label') === 'Settings'")
            assertEquals(ENGLISH, Reader.js(scenario, LABELS))
        }
    }

    @Test
    fun choosingRussianIsSavedAndCountsPagesInRussian() {
        assumeWebView()
        open("features/styles.docx") { scenario ->
            openSheet(scenario)
            choose(scenario, "ru")
            Reader.waitFor(scenario, "document.documentElement.lang === 'ru'")
            waitForSaved("ru")
            Reader.waitFor(scenario, "document.getElementById('settingsButton').getAttribute('aria-label') === 'Настройки'")
            assertEquals(RUSSIAN, Reader.js(scenario, LABELS))
            assertEquals("Язык", Reader.text(scenario, "#settingsLanguage legend"))
        }
        open("features/long-300-pages.docx") { scenario ->
            assertEquals("the choice is kept", "ru", Reader.js(scenario, "document.documentElement.lang"))
            val meta = Reader.text(scenario, "#fileMeta").orEmpty()
            assertTrue(meta, Regex("[0-9]+ страниц(а|ы)?$").containsMatchIn(meta))
        }
    }

    @Test
    fun aSavedLanguageIsUsedFromTheFirstPaintAndKeptThroughScrollAndRotation() {
        assumeWebView()
        prefs.edit().putString("language", "ja").commit()
        open("features/long-300-pages.docx") { scenario ->
            // The page is opened in Japanese, so its first paint is Japanese.
            assertTrue(pageUrl(scenario), pageUrl(scenario).endsWith("/reader.html?lang=ja"))
            assertEquals("ja", Reader.js(scenario, "document.documentElement.lang"))
            assertEquals(JAPANESE, Reader.js(scenario, LABELS))
            Reader.swipeUp(scenario)
            Reader.waitFor(scenario, "${Reader.SCROLL_TOP} > 0")
            // Wider than a phone, the buttons go back to the toolbar and the
            // group that holds them on a phone leaves the page.
            Reader.landscape(scenario) {
                assertEquals(JAPANESE.substringBeforeLast('|'), Reader.js(scenario, LABELS_IN_THE_TOOLBAR))
            }
            assertEquals(JAPANESE, Reader.js(scenario, LABELS))
            openSheet(scenario)
            assertEquals("ja", Reader.js(scenario, CHECKED_LANGUAGE))
        }
    }

    @Test
    fun anUnknownSavedLanguageFollowsThePhone() {
        assumeWebView()
        assumeEnglishPhone()
        // A name from a later version gives System.
        prefs.edit().putString("language", "fr").commit()
        open("features/styles.docx") { scenario ->
            assertEquals("en", Reader.js(scenario, "document.documentElement.lang"))
            openSheet(scenario)
            assertEquals("system", Reader.js(scenario, CHECKED_LANGUAGE))
        }
    }

    // The desktop's sentence for its "too-large" code names its own 256 MB
    // limit. The app's sentence names 64 MB; it has no desktop translation,
    // so it stays English.
    @Test
    fun aFileOverTheLimitKeepsTheAppsSentenceInChinese() {
        assumeWebView()
        prefs.edit().putString("language", "zh-CN").commit()
        Reader.open("huge.docx").use { scenario ->
            Reader.waitForState(scenario)
            assertEquals("无法打开此文档", Reader.text(scenario, "#stateEyebrow"))
            assertEquals("huge.docx", Reader.text(scenario, "#stateTitle"))
            assertEquals(TOO_LARGE, Reader.text(scenario, "#stateMessage"))
        }
    }

    @Test
    fun aFileTheAppCannotReadKeepsTheAppsSentenceInJapanese() {
        assumeWebView()
        prefs.edit().putString("language", "ja").commit()
        val missing = Uri.fromFile(java.io.File(Reader.context.filesDir, "missing.docx"))
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(missing, Reader.DOCX).setClass(Reader.context, MainActivity::class.java)
        ActivityScenario.launch<MainActivity>(view).use { scenario ->
            Reader.waitForState(scenario)
            assertEquals("このドキュメントを開けませんでした", Reader.text(scenario, "#stateEyebrow"))
            assertEquals(CANNOT_READ, Reader.text(scenario, "#stateMessage"))
        }
    }

    @Test
    fun aDamagedFileGetsTheDesktopsJapanese() {
        assumeWebView()
        prefs.edit().putString("language", "ja").commit()
        Reader.open("security/truncated.docx").use { scenario ->
            Reader.waitForState(scenario)
            assertEquals("このドキュメントを開けませんでした", Reader.text(scenario, "#stateEyebrow"))
            assertEquals("このドキュメントは破損しているため、読み取れません。", Reader.text(scenario, "#stateMessage"))
        }
    }

    @Test
    fun anErrorOnScreenFollowsALanguageChange() {
        assumeWebView()
        prefs.edit().putString("language", "zh-CN").commit()
        Reader.open("huge.docx").use { scenario ->
            Reader.waitForState(scenario)
            assertEquals("无法打开此文档", Reader.text(scenario, "#stateEyebrow"))
            openSheet(scenario)
            choose(scenario, "en")
            Reader.waitFor(scenario, "document.getElementById('stateEyebrow').textContent === 'This document could not be opened'")
            assertEquals(TOO_LARGE, Reader.text(scenario, "#stateMessage"))
            waitForSaved("en")
        }
    }

    @Test
    fun anOdtSaysWhyThereIsNoPageViewInChinese() {
        assumeWebView()
        prefs.edit().putString("language", "zh-CN").commit()
        open("kinds/opendocument.odt", ODT) { scenario ->
            assertEquals("reading", Reader.js(scenario, "document.documentElement.dataset.view"))
            assertEquals(
                "页面视图仅适用于 Word 文档。OpenDocument 文件以阅读视图打开。",
                Reader.js(scenario, "document.getElementById('viewPage').title"),
            )
        }
    }

    @Test
    fun theMainScreenAndTheSettingsSheetFitASmallPhoneInChinese() = fitsASmallPhone("zh-CN")

    @Test
    fun theMainScreenAndTheSettingsSheetFitASmallPhoneInJapanese() = fitsASmallPhone("ja")

    @Test
    fun theMainScreenAndTheSettingsSheetFitASmallPhoneInRussian() = fitsASmallPhone("ru")

    // The same with the phone's language for the app (Android 13 and later)
    // and the setting left at System, as on a phone set to Chinese, Japanese
    // or Russian.
    @Test
    fun theMainScreenAndTheSettingsSheetFitASmallPhoneSetToChinese() = fitsASmallPhone("zh-CN", phone = "zh-Hans-CN")

    @Test
    fun theMainScreenAndTheSettingsSheetFitASmallPhoneSetToJapanese() = fitsASmallPhone("ja", phone = "ja-JP")

    @Test
    fun theMainScreenAndTheSettingsSheetFitASmallPhoneSetToRussian() = fitsASmallPhone("ru", phone = "ru-RU")

    @Test
    fun androidUsesTheChineseResourcesForSimplifiedChineseAndTheJapaneseForJapanese() {
        val chinese = listOf("zh-CN", "zh-SG", "zh-Hans", "zh-Hans-CN", "zh-Hans-SG", "zh-Hans-HK", "zh")
        val japanese = listOf("ja", "ja-JP")
        val english = listOf("en-US", "en-GB", "fr-FR", "de-DE", "zh-TW", "zh-HK", "zh-MO", "zh-Hant", "zh-Hant-TW")
        for (tag in chinese) {
            assertEquals(tag, "zh-CN", resource(tag, "interface_language"))
            assertEquals(tag, "LeanDoc 在读取此文件时内存不足。", resource(tag, "out_of_memory"))
            assertEquals(tag, CANNOT_READ, resource(tag, "cannot_read"))
        }
        for (tag in japanese) {
            assertEquals(tag, "ja", resource(tag, "interface_language"))
            assertEquals(tag, "このファイルの読み取り中に LeanDoc のメモリが不足しました。", resource(tag, "out_of_memory"))
            assertEquals(tag, CANNOT_READ, resource(tag, "cannot_read"))
        }
        for (tag in listOf("ru", "ru-RU")) {
            assertEquals(tag, "ru", resource(tag, "interface_language"))
            assertEquals(tag, "LeanDoc не хватило памяти, чтобы прочитать этот файл.", resource(tag, "out_of_memory"))
            assertEquals(tag, CANNOT_READ, resource(tag, "cannot_read"))
        }
        for (tag in english) {
            assertEquals(tag, "en", resource(tag, "interface_language"))
            assertEquals(tag, "LeanDoc ran out of memory while reading this file.", resource(tag, "out_of_memory"))
        }
    }

    @Test
    fun theSystemSettingFollowsTheAppLanguageAndroidPicks() {
        assumeWebView()
        // Android 13 and later let the user pick a language per app; it is
        // what this app sees as the phone's language.
        assumeTrue("per-app languages need Android 13", Build.VERSION.SDK_INT >= 33)
        setAppLanguage(LocaleList.forLanguageTags("zh-SG"))
        open("features/styles.docx") { scenario ->
            assertEquals("zh-CN", Reader.js(scenario, "document.documentElement.lang"))
            assertTrue(pageUrl(scenario), pageUrl(scenario).endsWith("?lang=zh-CN"))
            assertEquals(CHINESE, Reader.js(scenario, LABELS))
            openSheet(scenario)
            assertEquals("system", Reader.js(scenario, CHECKED_LANGUAGE))
        }
        setAppLanguage(LocaleList.forLanguageTags("ja-JP"))
        open("features/styles.docx") { scenario ->
            assertEquals("ja", Reader.js(scenario, "document.documentElement.lang"))
            assertEquals(JAPANESE, Reader.js(scenario, LABELS))
        }
        setAppLanguage(LocaleList.forLanguageTags("zh-TW"))
        open("features/styles.docx") { scenario ->
            assertEquals("Traditional Chinese keeps English", "en", Reader.js(scenario, "document.documentElement.lang"))
        }
        assertNull(prefs.getString("language", null))
    }

    /**
     * At 320 dp: every control and label of the main screen, with a
     * document, an .odt and with none, and of the settings sheet is on
     * screen and none is cut off.
     */
    private fun fitsASmallPhone(language: String, phone: String? = null) {
        assumeWebView()
        if (phone == null) {
            prefs.edit().putString("language", language).commit()
        } else {
            assumeTrue("per-app languages need Android 13", Build.VERSION.SDK_INT >= 33)
            setAppLanguage(LocaleList.forLanguageTags(phone))
        }
        for ((name, type) in listOf("features/styles.docx" to Reader.DOCX, "kinds/opendocument.odt" to ODT)) {
            open(name, type) { scenario ->
                // The reading view of an .odt has no fit zoom to wait for.
                if (type == ODT) narrowTo320(scenario) else Reader.narrow(scenario, 320)
                assertEquals(language, Reader.js(scenario, "document.documentElement.lang"))
                assertEquals("$name, main screen", "", Reader.js(scenario, cutOff(MAIN)))
                openSheet(scenario)
                assertEquals("$name, settings sheet", "", Reader.js(scenario, cutOff(SHEET, "#settingsPanel")))
                Reader.js(scenario, "document.getElementById('settingsPanel').scrollTop = 1e6")
                SystemClock.sleep(200)
                assertEquals("$name, settings sheet scrolled to its end", "", Reader.js(scenario, cutOff(SHEET, "#settingsPanel")))
            }
        }
        val launcher = Intent(Intent.ACTION_MAIN).setClass(Reader.context, MainActivity::class.java)
        ActivityScenario.launch<MainActivity>(launcher).use { scenario ->
            Reader.waitForState(scenario)
            narrowTo320(scenario)
            assertEquals(language, Reader.js(scenario, "document.documentElement.lang"))
            assertEquals("the screen with no document", "", Reader.js(scenario, cutOff(STATE)))
        }
    }

    private fun narrowTo320(scenario: ActivityScenario<MainActivity>) {
        scenario.onActivity { activity ->
            val view = activity.webViewForTest!!
            view.layoutParams = view.layoutParams.apply {
                width = (320 * activity.resources.displayMetrics.density).toInt()
            }
        }
        Reader.waitFor(scenario, "document.documentElement.clientWidth <= 320")
        SystemClock.sleep(200)
    }

    private fun open(name: String, type: String = Reader.DOCX, block: (ActivityScenario<MainActivity>) -> Unit) =
        Reader.open(name, type).use { scenario ->
            Reader.waitForDocument(scenario, timeoutMs = 120_000)
            block(scenario)
        }

    private fun resource(tag: String, name: String): String {
        val config = Configuration(Reader.context.resources.configuration)
        config.setLocale(Locale.forLanguageTag(tag))
        val resources = Reader.context.createConfigurationContext(config).resources
        val id = resources.getIdentifier(name, "string", Reader.context.packageName)
        assertTrue("no string resource $name", id != 0)
        return resources.getString(id)
    }

    @TargetApi(33)
    private fun setAppLanguage(locales: LocaleList) {
        val manager = Reader.context.getSystemService(LocaleManager::class.java)
        manager.applicationLocales = locales
        val deadline = SystemClock.uptimeMillis() + 5_000
        while (manager.applicationLocales != locales && SystemClock.uptimeMillis() < deadline) SystemClock.sleep(50)
        Reader.instrumentation.waitForIdleSync()
    }

    private fun assumeWebView() = assumeTrue(
        "docx-preview needs WebView ${WebViewSupport.MINIMUM_MAJOR} or later",
        Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR,
    )

    private fun assumeEnglishPhone() {
        val system = android.content.res.Resources.getSystem().configuration.locales[0]
        assumeTrue("the emulator runs in English, not $system", system.language == "en")
    }

    private fun pageUrl(scenario: ActivityScenario<MainActivity>): String {
        var url: String? = null
        scenario.onActivity { url = it.webViewForTest?.url }
        return url.orEmpty()
    }

    private fun openSheet(scenario: ActivityScenario<MainActivity>) {
        Reader.js(scenario, "document.getElementById('settingsButton').click()")
        Reader.waitFor(scenario, "!document.getElementById('settingsPanel').hidden")
    }

    private fun choose(scenario: ActivityScenario<MainActivity>, language: String) {
        Reader.js(scenario, "document.querySelector('input[name=\"settings-language\"][value=\"$language\"]').click()")
    }

    private fun waitForSaved(value: String) {
        val deadline = SystemClock.uptimeMillis() + 5_000
        while (prefs.getString("language", null) != value && SystemClock.uptimeMillis() < deadline) SystemClock.sleep(50)
        assertEquals(value, prefs.getString("language", null))
    }

    private companion object {
        const val ODT = "application/vnd.oasis.opendocument.text"

        /**
         * What a phone shows and reads out: the find field, Open, the
         * settings button and sheet, the outline button, sheet and its close
         * button, the button for another app and the group of document
         * actions, joined by "|".
         */
        const val LABELS = """[
            document.getElementById('findInput').placeholder,
            document.getElementById('openButton').textContent.trim(),
            document.getElementById('settingsButton').getAttribute('aria-label'),
            document.getElementById('settingsTitle').textContent,
            document.getElementById('outlineButton').getAttribute('aria-label'),
            document.getElementById('outlineSheetTitle').textContent,
            document.querySelector('#outlineSheet .android-sheet-close').getAttribute('aria-label'),
            document.getElementById('editorButton').textContent.trim(),
            document.querySelector('.phone-actions').getAttribute('aria-label')
          ].join('|')"""

        /** [LABELS] without the group of buttons, which is in the page only at phone width. */
        const val LABELS_IN_THE_TOOLBAR = """[
            document.getElementById('findInput').placeholder,
            document.getElementById('openButton').textContent.trim(),
            document.getElementById('settingsButton').getAttribute('aria-label'),
            document.getElementById('settingsTitle').textContent,
            document.getElementById('outlineButton').getAttribute('aria-label'),
            document.getElementById('outlineSheetTitle').textContent,
            document.querySelector('#outlineSheet .android-sheet-close').getAttribute('aria-label'),
            document.getElementById('editorButton').textContent.trim()
          ].join('|')"""

        // English from reader.html and the app; the others from the desktop's
        // tables. The last two have no desktop translation.
        const val ENGLISH = "Find|Open|Settings|Settings|Outline|Outline|Close|Open in another app|Document actions"
        const val CHINESE = "查找|打开|设置|设置|大纲|大纲|关闭|Open in another app|Document actions"
        const val JAPANESE = "検索|開く|設定|設定|アウトライン|アウトライン|閉じる|Open in another app|Document actions"
        const val RUSSIAN = "Найти|Открыть|Настройки|Настройки|Структура|Структура|Закрыть|Open in another app|Document actions"

        const val CHECKED_LANGUAGE =
            "(document.querySelector('input[name=\"settings-language\"]:checked') || {}).value || ''"

        const val TOO_LARGE = "This file is larger than LeanDoc's 64 MB limit."
        const val CANNOT_READ = "LeanDoc could not read this file. The app that shared it may have " +
            "withdrawn access. Open it again from that app."

        const val MAIN = "#fileName, #fileMeta, #findInput, #zoomOut, #zoomValue, #zoomIn, #outlineButton, " +
            ".phone-actions > button, #fidelityText, #fidelityBar button"
        const val STATE = "#stateEyebrow, #stateTitle, #stateMessage, #stateOpenButton, #stateEditorButton, " +
            "#fileName, #fileMeta, .phone-actions > button"
        const val SHEET = "#settingsPanel h2, #settingsPanel legend, #settingsPanel label, #settingsPanel label > span, " +
            "#settingsPanel button, #settingsPanel .settings-label, #settingsPanel output, #settingsPanel p, #settingsPanel a"

        /**
         * An empty string when every element [selector] finds that is shown
         * lies inside [container] (or the screen) and shows its whole text.
         * A long file name ends in an ellipsis by design, as on the desktop,
         * so only its place is checked.
         */
        fun cutOff(selector: String, container: String? = null) = """(function () {
            var frame = ${if (container == null) "{ left: 0, right: document.documentElement.clientWidth }" else "document.querySelector('$container').getBoundingClientRect()"};
            var left = Math.max(0, frame.left);
            var right = Math.min(document.documentElement.clientWidth, frame.right);
            var problems = [];
            document.querySelectorAll('$selector').forEach(function (node) {
              if (!node.getClientRects().length) return;
              var style = getComputedStyle(node);
              var box = node.getBoundingClientRect();
              if (style.visibility === 'hidden' || box.width <= 1 || box.height <= 1) return;
              var name = (node.id || node.tagName.toLowerCase()) + ' "' + (node.textContent || node.placeholder || '').trim().slice(0, 30) + '"';
              if (box.left < left - 0.5 || box.right > right + 0.5) {
                problems.push(name + ' spans ' + Math.round(box.left) + ' to ' + Math.round(box.right) + ' of ' + Math.round(left) + ' to ' + Math.round(right));
              }
              if (node.id !== 'fileName' && style.display !== 'inline' && node.scrollWidth > node.clientWidth + 1) {
                problems.push(name + ' is cut off: ' + node.scrollWidth + ' wide in ' + node.clientWidth);
              }
            });
            return problems.join('; ');
          })()"""
    }
}
