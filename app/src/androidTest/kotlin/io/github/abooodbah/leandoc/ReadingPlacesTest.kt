package io.github.abooodbah.leandoc

import android.content.Intent
import android.os.SystemClock
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * A document opens where the reader stopped in it (desktop SPEC 5.4). The
 * place is kept in the app's own files as hashes and numbers; Android gives
 * a file's display name, never its path.
 */
@RunWith(AndroidJUnit4::class)
class ReadingPlacesTest {
    private val prefs get() = Reader.context.getSharedPreferences("reader", 0)

    @Before
    fun startWithoutPlaces() {
        assumeTrue("docx-preview needs WebView ${WebViewSupport.MINIMUM_MAJOR} or later", Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR)
        clean()
    }

    @After
    fun clean() {
        prefs.edit().clear().commit()
        Reader.placesFile.delete()
    }

    @Test
    fun aDocumentOpensAgainWhereItWasLeft() {
        var left = ""
        open(LONG) { scenario ->
            left = scrollToPage(scenario, 299)
            waitForPlace()
        }
        val kept = Reader.placesFile.readText()
        assertTrue(kept, Regex("[0-9a-f]{16}\t[0-9a-f]{16}\tv1;[0-9]+;[0-9]+;[0-9a-f]{8}\t[0-9]+\n").matches(kept))
        open(LONG) { scenario ->
            assertSameParagraph(left, topLine(scenario))
            assertEquals("opening alone saves nothing", kept, Reader.placesFile.readText())
        }
    }

    // As when the app is swiped away right after reading: nothing waits for
    // the scrolling to settle.
    @Test
    fun aPauseSavesThePlaceAtOnce() {
        var left = ""
        open(LONG) { scenario ->
            // The reader's own pause after scrolling never ends in this test.
            Reader.js(scenario, "window.setTimeout = function () { return 1; }; true")
            left = scrollToPage(scenario, 40)
            assertEquals("nothing saved yet", "", Reader.placesFile.takeIf { it.exists() }?.readText().orEmpty())
            scenario.moveToState(Lifecycle.State.STARTED)
            waitForPlace()
        }
        open(LONG) { scenario -> assertSameParagraph(left, topLine(scenario)) }
    }

    @Test
    fun thePlaceHoldsInTheOtherView() {
        var left = ""
        open(LONG) { scenario ->
            left = scrollToPage(scenario, 120)
            waitForPlace()
        }
        prefs.edit().putString("view", "reading").commit()
        open(LONG) { scenario ->
            assertEquals("reading", Reader.js(scenario, "document.documentElement.dataset.view"))
            assertSameParagraph(left, topLine(scenario))
            Reader.js(scenario, "document.getElementById('viewPage').click()")
            Reader.waitFor(scenario, "document.documentElement.dataset.view === 'page' && ${Reader.PAGES}.length > 100 && $READY")
            assertSameParagraph(left, topLine(scenario))
        }
    }

    @Test
    fun aFileChangedSinceOpensNearTheOldPlace() {
        var left = ""
        open("as/report.docx/$LONG") { scenario ->
            left = scrollToPage(scenario, 200)
            waitForPlace()
        }
        open("as/report.docx/edited/$LONG") { scenario -> assertSameParagraph(left, topLine(scenario)) }
    }

    // As with the Open button, or another app's file while one is on screen.
    @Test
    fun aDocumentOpenedOverAnotherHasItsOwnPlace() {
        var left = ""
        open(LONG) { scenario ->
            left = scrollToPage(scenario, 90)
            waitForPlace()
        }
        open("reader/long-document.docx") { scenario ->
            // All that the first screen saved is in the file once this one has looked.
            val saved = Reader.placesFile.readText()
            scrollToPage(scenario, 30)
            val next = Reader.viewIntent(FixtureProvider.uri(LONG), Reader.DOCX).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            var started: Intent? = null
            scenario.onActivity {
                started = it.intent
                it.startActivity(next)
            }
            Reader.waitFor(scenario, "${Reader.PAGES}.length === 300 && $READY", timeoutMs = 120_000)
            SystemClock.sleep(300)
            assertSameParagraph(left, topLine(scenario))
            assertEquals("the first document's place is kept", saved, Reader.placesFile.readText().take(saved.length))
            // ActivityScenario knows its activity by the intent it started it with.
            scenario.onActivity { it.intent = started }
        }
    }

    // Many apps name every file "document.docx".
    @Test
    fun anotherDocumentWithTheSameNameOpensAtItsTop() {
        open("as/document.docx/$LONG") { scenario ->
            scrollToPage(scenario, 200)
            waitForPlace()
        }
        open("as/document.docx/reader/long-document.docx") { scenario ->
            assertEquals(0, (Reader.js(scenario, Reader.SCROLL_TOP) as Number).toInt())
        }
    }

    @Test
    fun theSettingsForgetEveryPlace() {
        open(LONG) { scenario ->
            scrollToPage(scenario, 100)
            waitForPlace()
            Reader.js(scenario, "document.getElementById('settingsButton').click()")
            Reader.waitFor(scenario, "!document.getElementById('settingsPanel').hidden")
            assertTrue("this device", Reader.text(scenario, "#settingsPlacesNote")!!.contains("on this device only"))
            Reader.js(scenario, "document.getElementById('settingsPlacesClear').click()")
            Reader.waitFor(scenario, "document.getElementById('statusToast').textContent.indexOf('forgot all reading positions') >= 0")
            assertFalse(Reader.placesFile.exists())
        }
        open(LONG) { scenario -> assertEquals(0, (Reader.js(scenario, Reader.SCROLL_TOP) as Number).toInt()) }
    }

    @Test
    fun aDamagedStoreNeverStopsADocument() {
        Reader.placesFile.writeText("\u0000\u0001 not a store\n".repeat(50))
        open("features/styles.docx") { scenario ->
            assertEquals(0, (Reader.js(scenario, Reader.SCROLL_TOP) as Number).toInt())
        }
        Reader.placesFile.delete()
        assertTrue(Reader.placesFile.mkdirs())
        open("features/styles.docx") { scenario ->
            assertEquals("ready", Reader.js(scenario, "document.documentElement.dataset.renderState"))
        }
    }

    private fun open(name: String, block: (ActivityScenario<MainActivity>) -> Unit) =
        Reader.open(name, keepPlaces = true).use { scenario ->
            Reader.waitForDocument(scenario, timeoutMs = 120_000)
            SystemClock.sleep(300)
            block(scenario)
        }

    /** Page [number] to the window's top; returns its first line there. */
    private fun scrollToPage(scenario: ActivityScenario<MainActivity>, number: Int): String {
        Reader.js(scenario, "$PAGE_TOP($number)")
        SystemClock.sleep(300)
        return topLine(scenario)
    }

    private fun topLine(scenario: ActivityScenario<MainActivity>) =
        (Reader.js(scenario, TOP_LINE) as String).also { assertTrue("a line at the window's top", it.isNotEmpty()) }

    /** Every paragraph of the long document has a text of its own. */
    private fun assertSameParagraph(left: String, now: String) =
        assertEquals(left, now)

    private fun waitForPlace(timeoutMs: Long = 10_000) {
        val deadline = SystemClock.uptimeMillis() + timeoutMs
        while (!Reader.placesFile.exists() && SystemClock.uptimeMillis() < deadline) SystemClock.sleep(50)
        assertTrue("a place was saved", Reader.placesFile.exists())
    }

    private companion object {
        const val LONG = "features/long-300-pages.docx"
        const val READY = "document.documentElement.dataset.renderState === 'ready'"

        /** Scrolls a page to the window's top, in the units of the scroller. */
        const val PAGE_TOP = "(function (number) { ${Reader.PAGES}[number - 1].scrollIntoView({ block: 'start' }); })"

        /**
         * The text of the first paragraph below the window's top edge. A
         * point works in one unit at any zoom, where boxes do not.
         */
        const val TOP_LINE = """(function () {
            var scroller = document.getElementById('docScroller').getBoundingClientRect();
            for (var y = scroller.top + 2; y < scroller.bottom; y += 4) {
              for (var x = scroller.left + 20; x < scroller.right; x += 40) {
                var node = document.elementFromPoint(x, y);
                var paragraph = node && node.closest('#docBody p.ld-p');
                if (paragraph && /\S/.test(paragraph.textContent) && !paragraph.closest('header, footer')) {
                  return paragraph.textContent.trim();
                }
              }
            }
            return '';
          })()"""
    }
}
