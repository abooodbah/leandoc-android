package io.github.abooodbah.leandoc

import android.content.Intent
import android.graphics.Bitmap
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.File
import org.junit.After
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Takes the screens a design review looks at: the main screen, the outline
 * sheet, the settings sheet, the empty screen, a long document opened again
 * after it was left in the middle, and Chinese, Japanese and Russian at
 * 320 dp, in light and dark. It checks nothing. It runs only when the
 * instrumentation is started with `-e designShots <name>`; the pictures go
 * to the app's files folder under that name.
 */
@RunWith(AndroidJUnit4::class)
class DesignShotsTest {
    private val tag: String? = InstrumentationRegistry.getArguments().getString("designShots")
    /** `-e fullScreen yes` when the whole screen is already 320 dp wide: nothing is narrowed. */
    private val fullScreen = InstrumentationRegistry.getArguments().getString("fullScreen") == "yes"
    private val prefs get() = Reader.context.getSharedPreferences("reader", 0)

    @Before
    fun only() {
        assumeTrue("not a design review run", tag != null)
        assumeTrue("needs a WebView that runs the page", Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR)
    }

    @After
    fun reset() {
        prefs.edit().clear().commit()
    }

    @Test fun lightScreens() = screens("light")

    @Test fun darkScreens() = screens("dark")

    @Test fun lightReopening() {
        reopening("light")
        // Left in page view, opened again in reading view.
        prefs.edit().putString("view", "reading").commit()
        reopened("reopened-reading", "light")
    }

    @Test fun darkReopening() = reopening("dark")

    private fun reopening(theme: String) {
        prefs.edit().clear().putString("theme", theme).commit()
        Reader.placesFile.delete()
        Reader.open(LONG, keepPlaces = true).use { scenario ->
            Reader.waitForDocument(scenario, timeoutMs = 120_000)
            Reader.js(scenario, "${Reader.PAGES}[149].scrollIntoView({ block: 'start' })")
            SystemClock.sleep(3_000)
            shot("left", theme)
        }
        reopened("reopened", theme)
    }

    private fun reopened(scene: String, theme: String) =
        Reader.open(LONG, keepPlaces = true).use { scenario ->
            Reader.waitForDocument(scenario, timeoutMs = 120_000)
            SystemClock.sleep(3_000)
            shot(scene, theme)
        }

    private fun screens(theme: String) {
        prefs.edit().clear().putString("theme", theme).commit()
        Reader.open("store/library-renovation-report.docx").use { scenario ->
            Reader.waitForDocument(scenario, timeoutMs = 60_000)
            SystemClock.sleep(2_500)
            shot("main", theme)
            Reader.js(scenario, "document.getElementById('outlineButton').click()")
            Reader.waitFor(scenario, "!document.getElementById('outlineSheet').hidden")
            SystemClock.sleep(1_000)
            shot("sheet", theme)
            Reader.js(scenario, "document.querySelector('#outlineSheet .android-sheet-close').click()")
            SystemClock.sleep(500)
            Reader.waitFor(scenario, "document.getElementById('outlineSheet').hidden")
            Reader.js(scenario, "document.getElementById('settingsButton').click()")
            Reader.waitFor(scenario, "!document.getElementById('settingsPanel').hidden")
            SystemClock.sleep(1_000)
            shot("settings", theme)
            Reader.js(scenario, "document.getElementById('settingsPanel').scrollTop = 1e6")
            SystemClock.sleep(500)
            shot("settings-end", theme)
        }
        ActivityScenario.launch<MainActivity>(Intent(Reader.context, MainActivity::class.java)).use {
            SystemClock.sleep(3_000)
            shot("empty", theme)
        }
        for (language in listOf("zh-CN", "ja", "ru")) {
            prefs.edit().clear().putString("theme", theme).putString("language", language).commit()
            Reader.open("store/library-renovation-report.docx").use { scenario ->
                Reader.waitForDocument(scenario, timeoutMs = 60_000)
                if (!fullScreen) Reader.narrow(scenario, 320)
                SystemClock.sleep(2_500)
                shot("main-$language-320", theme)
                Reader.js(scenario, "document.getElementById('outlineButton').click()")
                Reader.waitFor(scenario, "!document.getElementById('outlineSheet').hidden")
                SystemClock.sleep(1_000)
                shot("sheet-$language-320", theme)
                Reader.js(scenario, "document.querySelector('#outlineSheet .android-sheet-close').click()")
                Reader.waitFor(scenario, "document.getElementById('outlineSheet').hidden")
                Reader.js(scenario, "document.getElementById('settingsButton').click()")
                Reader.waitFor(scenario, "!document.getElementById('settingsPanel').hidden")
                Reader.js(scenario, "document.getElementById('settingsPanel').scrollTop = 1e6")
                SystemClock.sleep(1_000)
                shot("settings-end-$language-320", theme)
            }
        }
    }

    private fun shot(scene: String, theme: String) {
        val folder = File(Reader.context.getExternalFilesDir(null), "shots/$tag").apply { mkdirs() }
        val bitmap = Reader.instrumentation.uiAutomation.takeScreenshot()
        File(folder, "$tag-$scene-$theme.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private companion object {
        const val LONG = "features/long-300-pages.docx"
    }
}
