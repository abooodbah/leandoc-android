package io.github.abooodbah.leandoc

import android.content.pm.ActivityInfo
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.math.roundToInt

/**
 * OpenDocument text (.odt), as LeanDoc desktop 0.6.0 shows it: the app's
 * core turns the file into a Word package that goes through the same
 * cleaning as a .docx, and the reader shows it in the reading view. Macros
 * and scripts never run and nothing the file points to is fetched; the bar
 * above the page names what is left out. The saved view is for Word files
 * and an .odt never changes it.
 *
 * kinds/opendocument.odt and security/odt-unsafe.odt are the desktop's own
 * test files, opened through ACTION_VIEW with a content:// URI and the .odt
 * MIME type.
 */
@RunWith(AndroidJUnit4::class)
class OpenDocumentTest {

    @Before
    fun needsAWebViewThatRunsThePage() {
        assumeTrue(
            "docx-preview needs WebView ${WebViewSupport.MINIMUM_MAJOR} or later",
            Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR,
        )
    }

    @Test
    fun anOdtOpensInTheReadingViewAndThePageControlSaysWhy() = open(NOTES) { scenario ->
        assertEquals("opendocument.odt", Reader.text(scenario, "#fileName"))
        assertEquals("true", Reader.js(scenario, "document.getElementById('viewReading').getAttribute('aria-pressed')"))
        assertEquals("true", Reader.js(scenario, "document.getElementById('viewPage').getAttribute('aria-disabled')"))
        assertEquals(PAGE_VIEW_WORD_ONLY, Reader.js(scenario, "document.getElementById('viewPage').title"))
        assertEquals(true, Reader.js(scenario, "document.querySelector('input[name=\"settings-view\"][value=\"page\"]').disabled"))
        assertEquals(0, (Reader.js(scenario, "document.querySelectorAll('#docBody section.docx > header').length") as Number).toInt())
        assertEquals("nothing is listed as not shown", true, Reader.js(scenario, "document.getElementById('fidelityBar').hidden"))
    }

    @Test
    fun anOdtShowsItsHeadingsStylesListsTablePictureLinkAndFootnote() = open(NOTES) { scenario ->
        val text = Reader.text(scenario, "#docBody").orEmpty().replace(Regex("\\s+"), " ")
        for (phrase in listOf(
            "Quarterly notes", "Plain words, bold words, italic words, and underlined words.",
            "First bullet", "Nested bullet", "Step two", "Spans two columns", "A sentence with a footnote.",
        )) {
            assertTrue("text \"$phrase\" in: $text", text.contains(phrase))
        }
        // The desktop's own checks of the same file.
        val state = JSONObject(Reader.js(scenario, ODT_STATE) as String)
        for (name in listOf("bold", "strong", "italic", "underline", "centered", "spanned", "picture", "link", "footnote")) {
            assertEquals(name, true, state.getBoolean(name))
        }
        assertEquals("list items", 5, state.getInt("listItems"))
        assertEquals("table cells", 5, state.getInt("cells"))
        val outline = JSONArray(Reader.js(scenario, "JSON.stringify(Array.prototype.map.call(document.querySelectorAll('#outlineList a'), function (a) { return a.textContent; }))") as String)
        assertEquals(listOf("Quarterly notes", "Lists", "Table"), (0 until outline.length()).map { outline.getString(it) })
    }

    @Test
    fun anOdtNeverChangesTheViewSavedForWordFiles() {
        Reader.open(WORD).use { scenario ->
            Reader.waitForDocument(scenario)
            if (Reader.js(scenario, "document.documentElement.dataset.view") != "page") {
                Reader.js(scenario, "document.getElementById('viewPage').click()")
                Reader.waitFor(scenario, "document.documentElement.dataset.view === 'page'")
            }
        }
        open(NOTES) { scenario ->
            // A tap on the page control says why instead of switching.
            Reader.js(scenario, "document.getElementById('viewPage').click()")
            assertEquals("reading", Reader.js(scenario, "document.documentElement.dataset.view"))
        }
        Reader.open(WORD).use { scenario ->
            Reader.waitForDocument(scenario)
            assertEquals("a Word file opens in the saved view", "page", Reader.js(scenario, "document.documentElement.dataset.view"))
            assertEquals(false, Reader.js(scenario, "document.querySelector('input[name=\"settings-view\"][value=\"page\"]').disabled"))
        }
    }

    @Test
    fun anUnsafeOdtRunsAndFetchesNothingAndSaysWhatIsLeftOut() = open(UNSAFE) { scenario ->
        val text = Reader.text(scenario, "#docBody").orEmpty()
        assertTrue(text, text.contains("Kept text and inserted words."))
        assertTrue(text, text.contains("Cached section text."))
        assertEquals(false, Reader.js(scenario, "document.getElementById('fidelityBar').hidden"))
        val bar = Reader.text(scenario, "#fidelityBar").orEmpty()
        assertTrue(bar, bar.contains("macro", ignoreCase = true))
        assertEquals(0, (Reader.js(scenario, "document.querySelectorAll('#docBody script, #docBody iframe, #docBody object, #docBody embed').length") as Number).toInt())
        scenario.onActivity { activity ->
            val outside = activity.blockedRequests.filter { !it.startsWith(ReaderAssets.ORIGIN) }
            assertEquals("no request outside the reader", emptyList<String>(), outside)
        }
    }

    @Test
    fun anOdtFitsThisPhoneWithNoTextCutOff() = open(NOTES) { scenario ->
        assertTextInside(scenario)
    }

    @Test
    fun anOdtFitsASmallPhoneWithNoTextCutOff() = open(NOTES) { scenario ->
        narrow(scenario, 320)
        assertTextInside(scenario)
    }

    @Test
    fun anOdtTurnsWithTheScreenAndScrollsByTouch() = open(NOTES) { scenario ->
        var before: MainActivity? = null
        scenario.onActivity {
            before = it
            it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        }
        try {
            Reader.waitFor(scenario, "window.innerWidth > window.innerHeight")
            scenario.onActivity { assertTrue("the activity was kept", it === before) }
            Reader.waitForDocument(scenario)
            assertEquals("reading", Reader.js(scenario, "document.documentElement.dataset.view"))
            assertTextInside(scenario)
            Reader.waitFor(scenario, "document.getElementById('docScroller').scrollHeight > document.getElementById('docScroller').clientHeight + 100")
            Reader.swipeUp(scenario)
            Reader.waitFor(scenario, "${Reader.SCROLL_TOP} > 50")
        } finally {
            scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
            Reader.waitFor(scenario, "window.innerWidth < window.innerHeight")
        }
        assertTrue(Reader.text(scenario, "#docBody").orEmpty().contains("Quarterly notes"))
    }

    @Test
    fun anOdtCutShortShowsTheCoresMessage() {
        Reader.open("$NOTES-cut", ODT).use { scenario ->
            Reader.waitForState(scenario)
            assertEquals("This document could not be opened", Reader.text(scenario, "#stateEyebrow"))
            assertEquals("opendocument.odt", Reader.text(scenario, "#stateTitle"))
        }
    }

    @Test
    fun anOdtOverTheLimitIsRefusedByItsSize() {
        Reader.open("huge.odt", ODT).use { scenario ->
            Reader.waitForState(scenario)
            assertTrue(Reader.text(scenario, "#stateMessage").orEmpty().contains("64 MB limit"))
        }
        Reader.open("huge.odt-nosize", ODT).use { scenario ->
            Reader.waitForState(scenario)
            assertTrue(Reader.text(scenario, "#stateMessage").orEmpty().contains("64 MB limit"))
        }
        val written = Reader.written("huge.odt-nosize")
        assertTrue("delivered $written of ${FixtureProvider.HUGE_BYTES} bytes", written in 1 until FixtureProvider.HUGE_BYTES)
    }

    private fun open(name: String, block: (ActivityScenario<MainActivity>) -> Unit) =
        Reader.open(name, ODT).use { scenario ->
            Reader.waitForDocument(scenario)
            assertEquals("reading", Reader.js(scenario, "document.documentElement.dataset.view"))
            block(scenario)
        }

    /** Makes the WebView [dp] wide, as on a smaller screen. The reading view keeps its zoom. */
    private fun narrow(scenario: ActivityScenario<MainActivity>, dp: Int) {
        scenario.onActivity { activity ->
            val view = activity.webViewForTest!!
            view.layoutParams = view.layoutParams.apply {
                width = (dp * activity.resources.displayMetrics.density).roundToInt()
            }
        }
        Reader.waitFor(scenario, "document.documentElement.clientWidth <= $dp")
    }

    /** Fails unless every piece of text is drawn inside the paper, with nothing to scroll sideways to. */
    private fun assertTextInside(scenario: ActivityScenario<MainActivity>) {
        // The reading view reflows a frame or two after the width changes.
        val deadline = SystemClock.uptimeMillis() + 3_000
        var problem: String
        do {
            SystemClock.sleep(150)
            problem = Reader.js(scenario, TEXT_OUTSIDE) as String
        } while (problem.isNotEmpty() && SystemClock.uptimeMillis() < deadline)
        if (problem.isNotEmpty()) fail(problem)
    }

    private companion object {
        const val ODT = "application/vnd.oasis.opendocument.text"
        const val NOTES = "kinds/opendocument.odt"
        const val UNSAFE = "security/odt-unsafe.odt"
        const val WORD = "features/styles.docx"
        const val PAGE_VIEW_WORD_ONLY = "Page view is for Word files. OpenDocument files open in the reading view."

        /** What the desktop's reader test checks in opendocument.odt, as JSON. */
        const val ODT_STATE = """JSON.stringify((function () {
            var body = document.querySelector('#docBody');
            var styled = function (text, test) {
              return Array.prototype.some.call(body.querySelectorAll('span'), function (span) {
                return span.textContent === text && test(getComputedStyle(span));
              });
            };
            return {
              bold: styled('bold words', function (s) { return Number(s.fontWeight) >= 600; }),
              strong: styled('strong text', function (s) { return Number(s.fontWeight) >= 600; }),
              italic: styled('italic words', function (s) { return s.fontStyle === 'italic'; }),
              underline: styled('underlined words', function (s) { return (s.textDecorationLine || s.textDecoration).indexOf('underline') >= 0; }),
              centered: Array.prototype.some.call(body.querySelectorAll('p'), function (p) {
                return p.textContent.trim() === 'Centered line.' && getComputedStyle(p).textAlign === 'center';
              }),
              listItems: Array.prototype.filter.call(body.querySelectorAll('p'), function (p) { return /docx-num-/.test(p.className); }).length,
              cells: body.querySelectorAll('td').length,
              spanned: Array.prototype.some.call(body.querySelectorAll('td'), function (td) { return td.colSpan === 2; }),
              picture: Array.prototype.some.call(body.querySelectorAll('img'), function (img) { return img.complete && img.naturalWidth === 16; }),
              link: Array.prototype.some.call(body.querySelectorAll('a'), function (a) {
                return a.getAttribute('href') === 'https://example.com/' && a.textContent === 'Example site';
              }),
              footnote: body.textContent.indexOf('The footnote text.') >= 0
            };
          })())"""

        /**
         * An empty string when the document area has nothing to scroll
         * sideways to and every piece of text lies inside the paper;
         * otherwise the first piece that does not. The text and the paper
         * are measured in the same units.
         */
        const val TEXT_OUTSIDE = """(function () {
            var area = document.getElementById('docScroller');
            if (area.scrollWidth > area.clientWidth + 0.5) {
              return 'the document area scrolls sideways: ' + area.scrollWidth + ' px of ' + area.clientWidth;
            }
            var paper = document.querySelector('#docBody .docx-wrapper');
            if (!paper) return 'no paper';
            var box = paper.getBoundingClientRect();
            var walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
            var range = document.createRange();
            for (var node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!/\S/.test(node.textContent)) continue;
              range.selectNodeContents(node);
              var rects = range.getClientRects();
              for (var i = 0; i < rects.length; i++) {
                var r = rects[i];
                if (r.width < 0.5 || r.height < 0.5) continue;
                if (r.left < box.left - 0.5 || r.right > box.right + 0.5) {
                  return '"' + node.textContent.trim().slice(0, 40) + '" is drawn at x ' + Math.round(r.left) + ' to ' +
                    Math.round(r.right) + ', past the paper at x ' + Math.round(box.left) + ' to ' + Math.round(box.right) +
                    ' (' + document.documentElement.clientWidth + ' px wide)';
                }
              }
            }
            return '';
          })()"""
    }
}
