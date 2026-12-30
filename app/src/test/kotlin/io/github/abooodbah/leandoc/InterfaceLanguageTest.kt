package io.github.abooodbah.leandoc

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test

class InterfaceLanguageTest {
    private val assets = File("src/main/assets/reader")

    @Test
    fun aSavedNameIsOneOfTheFiveChoicesIgnoringCase() {
        assertEquals(listOf("system", "en", "zh-CN", "ja", "ru"), InterfaceLanguage.SETTINGS)
        assertEquals("zh-CN", InterfaceLanguage.settingName("zh-cn"))
        assertEquals("zh-CN", InterfaceLanguage.settingName("ZH-CN"))
        assertEquals("ja", InterfaceLanguage.settingName("JA"))
        assertEquals("ru", InterfaceLanguage.settingName("RU"))
        assertEquals("en", InterfaceLanguage.settingName("En"))
        assertEquals("system", InterfaceLanguage.settingName("System"))
    }

    @Test
    fun settingsFromZeroThreeAndUnknownNamesFollowThePhone() {
        // 0.3.0 saves no language.
        assertEquals("system", InterfaceLanguage.settingName(null))
        listOf("", "fr", "zh", "zh-TW", "zh-Hans", "ja-JP", "zh_CN", "zh-CN ", "ｊａ", "ru-RU").forEach { name ->
            assertEquals(name, "system", InterfaceLanguage.settingName(name))
        }
    }

    @Test
    fun theSystemChoiceShowsTheLanguageAndroidPickedForTheApp() {
        assertEquals("en", InterfaceLanguage.resolve("system", "en"))
        assertEquals("zh-CN", InterfaceLanguage.resolve("system", "zh-CN"))
        assertEquals("ja", InterfaceLanguage.resolve("system", "ja"))
        assertEquals("ru", InterfaceLanguage.resolve("system", "ru"))
        assertEquals("en", InterfaceLanguage.resolve("system", "fr"))
        assertEquals("ru", InterfaceLanguage.resolve("ru", "en"))
        assertEquals("ja", InterfaceLanguage.resolve("ja", "en"))
        assertEquals("zh-CN", InterfaceLanguage.resolve("zh-CN", "ja"))
        assertEquals("en", InterfaceLanguage.resolve("en", "zh-CN"))
    }

    @Test
    fun theChoicesAreThoseOfTheReaderPage() {
        val page = File(assets, "reader.html").readText()
        val radios = Regex("""name="settings-language" value="([^"]+)"""").findAll(page).map { it.groupValues[1] }.toList()
        assertEquals(InterfaceLanguage.SETTINGS, radios)
        val tables = Regex("""var languages = \[([^\]]*)\];""").find(File(assets, "fidelity.js").readText())!!
            .groupValues[1].split(",").map { it.trim().trim('"') }
        assertEquals(InterfaceLanguage.LANGUAGES, tables)
    }
}
