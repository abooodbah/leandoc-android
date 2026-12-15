package io.github.abooodbah.leandoc

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Page breaks of LeanDoc desktop 0.4.0 and 0.4.1 on a phone: a paragraph
 * kept together that is taller than a page goes on over fresh pages, a
 * column break in a one-column section starts a page, a table row where
 * Word started a page starts it, a page far past its foot in a document of
 * more than 60 pages is split, and a chart the reader does not draw keeps
 * its space.
 *
 * The documents are the ones the desktop's reader tests build
 * (fixtures/reader/, from scripts/desktop-test-documents.mjs), each opened
 * through ACTION_VIEW with a content:// URI and laid out by the app's own
 * core. The expected pages are the desktop tests' own.
 */
@RunWith(AndroidJUnit4::class)
class PageBreakTest {

    @Before
    fun needsAWebViewThatRunsThePage() {
        assumeTrue(
            "docx-preview needs WebView ${WebViewSupport.MINIMUM_MAJOR} or later",
            Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR,
        )
    }

    @Test
    fun aKeptParagraphTallerThanAPageGoesOnOverFreshPages() = open(KEPT_LINES) { scenario ->
        assertEquals(3, Reader.pageCount(scenario))
        val lines = Reader.js(scenario, "JSON.stringify((Array.prototype.map.call(document.querySelectorAll('#docBody article'), " +
            "function (a) { return a.textContent; }).join('').match(/Kept line \\d+\\./g)) || [])") as String
        assertEquals((1..40).map { "Kept line $it." }, JSONArray(lines).strings())
    }

    @Test
    fun aColumnBreakStartsAPageInOneColumnAndNotInTwo() = open(COLUMN_BREAK) { scenario ->
        val pages = pageTexts(scenario)
        assertEquals(2, pages.size)
        assertTrue(pages[0], pages[0].contains("Opening line two.") && !pages[0].contains("Heading after"))
        assertTrue(pages[1], pages[1].startsWith("Heading after the column break"))
        assertTrue(pages[1], pages[1].contains("Right column text."))
    }

    @Test
    fun aPageStartsAtTheTableRowWordStartedItAt() = open(SAVED_ROWS) { scenario ->
        val rows = JSONArray(
            Reader.js(scenario, "JSON.stringify(Array.prototype.map.call(${Reader.PAGES}, function (page) {" +
                " return (page.textContent.match(/Row \\d+\\./g) || []).map(function (t) { return Number(t.slice(4, -1)); }); }))") as String,
        )
        val pages = (0 until rows.length()).map { index -> rows.getJSONArray(index).let { row -> (0 until row.length()).map { row.getInt(it) } } }
        assertEquals(4, pages.size)
        assertEquals(listOf(1, 31, 61, 91), pages.map { it.first() })
        assertEquals(listOf(30, 30, 30, 10), pages.map { it.size })
        assertEquals((1..100).toList(), pages.flatten())
        val text = Reader.text(scenario, "#docBody .docx-wrapper").orEmpty()
        assertTrue("the paragraph after the table is shown", text.contains("After the table."))
    }

    @Test
    fun aPageFarPastItsFootInALongDocumentIsSplit() = open(LONG_DOCUMENT) { scenario ->
        // The pages after the first screen join the document in batches.
        Reader.waitFor(scenario, "${Reader.PAGES}.length === 64")
        val pages = pageTexts(scenario)
        assertEquals(listOf(36, 36, 28), pages.drop(61).map { Regex("Long page line \\d+\\.").findAll(it).count() })
        assertTrue(pages[60].take(30), pages[60].startsWith("Saved page 61 line 1."))
        val headers = JSONArray(
            Reader.js(scenario, "JSON.stringify(Array.prototype.map.call(${Reader.PAGES}, function (page) {" +
                " return Array.prototype.map.call(page.querySelectorAll(':scope > header'), function (h) { return h.textContent.trim(); }).join(''); }))") as String,
        ).strings()
        assertEquals(
            listOf("Page 1 of 64", "Page 61 of 64", "Page 62 of 64", "Page 64 of 64"),
            listOf(headers[0], headers[60], headers[61], headers[63]),
        )
        Reader.swipeUp(scenario)
        Reader.waitFor(scenario, "${Reader.SCROLL_TOP} > 100")
    }

    @Test
    fun aChartTheReaderDoesNotDrawKeepsItsSpace() = open(CHART_FRAME) { scenario ->
        Reader.bringPageIntoView(scenario, 0)
        // Sizes are compared with the page's width, in the same units, so the
        // fit zoom does not matter: the frame is 432 by 252 pt on a page 612 pt wide.
        val frame = org.json.JSONObject(
            Reader.js(
                scenario,
                """JSON.stringify((function () {
                  var paragraphs = Array.prototype.slice.call(document.querySelectorAll('#docBody article p'));
                  var find = function (text) { return paragraphs.filter(function (p) { return p.textContent.indexOf(text) >= 0; })[0]; };
                  var holder = find('$BEFORE_CHART').nextElementSibling;
                  var box = Array.prototype.filter.call(holder.querySelectorAll('div'), function (d) { return d.style.display === 'inline-block'; })[0];
                  if (!box) return { found: false };
                  var r = box.getBoundingClientRect();
                  var page = box.closest('section.docx').getBoundingClientRect();
                  return { found: true, children: box.childElementCount, width: r.width / page.width, height: r.height / r.width,
                    below: find('$AFTER_CHART').getBoundingClientRect().top >= r.bottom - 1, last: !!find('$LAST_TEXT') };
                })())""",
            ) as String,
        )
        assertEquals("the chart's frame is drawn", true, frame.getBoolean("found"))
        assertEquals("the frame is empty", 0, frame.getInt("children"))
        assertEquals("the frame's width against the page's", 432.0 / 612.0, frame.getDouble("width"), 0.01)
        assertEquals("the frame's height against its width", 252.0 / 432.0, frame.getDouble("height"), 0.01)
        assertEquals("the paragraph after the chart starts below its frame", true, frame.getBoolean("below"))
        assertEquals("the text after the second chart is shown", true, frame.getBoolean("last"))
    }

    @Test
    fun aKeptParagraphCutShortShowsTheCoresMessage() {
        Reader.open("$KEPT_LINES-cut").use { scenario ->
            Reader.waitForState(scenario)
            assertEquals("This document could not be opened", Reader.text(scenario, "#stateEyebrow"))
            assertEquals("kept-lines.docx", Reader.text(scenario, "#stateTitle"))
        }
    }

    @Test
    fun theSplitPagesStayAfterTurningAndTurningBack() = open(KEPT_LINES) { scenario ->
        Reader.landscape(scenario) {
            assertEquals(3, Reader.pageCount(scenario))
        }
        Reader.waitFor(scenario, Reader.ZOOM_SETTLED)
        assertEquals(3, Reader.pageCount(scenario))
    }

    private fun open(name: String, block: (ActivityScenario<MainActivity>) -> Unit) =
        Reader.open(name).use { scenario ->
            Reader.waitForDocument(scenario)
            Reader.waitFor(scenario, Reader.ZOOM_SETTLED)
            assertEquals("page", Reader.js(scenario, "document.documentElement.dataset.view"))
            block(scenario)
        }

    /** Each page's text, its sections' text joined. */
    private fun pageTexts(scenario: ActivityScenario<MainActivity>): List<String> =
        JSONArray(
            Reader.js(scenario, "JSON.stringify(Array.prototype.map.call(${Reader.PAGES}, function (page) {" +
                " return Array.prototype.map.call(page.querySelectorAll(':scope > article'), function (a) { return a.textContent; }).join(''); }))") as String,
        ).strings()

    private fun JSONArray.strings(): List<String> = (0 until length()).map { getString(it) }

    private companion object {
        const val KEPT_LINES = "reader/kept-lines.docx"
        const val COLUMN_BREAK = "reader/column-break.docx"
        const val SAVED_ROWS = "reader/saved-rows.docx"
        const val LONG_DOCUMENT = "reader/long-document.docx"
        const val CHART_FRAME = "reader/chart-frame.docx"

        /** The text around the charts in chart-frame.docx (make-chart-frame-docx.mjs). */
        const val BEFORE_CHART = "Before the chart heron."
        const val AFTER_CHART = "After the chart lynx."
        const val LAST_TEXT = "After the second chart otter."
    }
}
