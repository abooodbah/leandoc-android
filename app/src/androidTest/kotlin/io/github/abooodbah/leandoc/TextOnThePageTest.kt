package io.github.abooodbah.leandoc

import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * At the zoom that fits a page to a phone, every line stays on its page.
 * The reader splits pages at 100% and gives each section of a split page
 * the height it was measured at; drawn smaller, lines and table rows take a
 * little more room, and the last line of a column or the last row of a
 * table went to a column beside the page, cut off at the page's edge.
 *
 * The documents are the ones the desktop's reader tests build
 * (fixtures/reader/, from scripts/desktop-test-documents.mjs), and the
 * desktop's equations and 300-page test files. Each test
 * opens one through ACTION_VIEW with a content:// URI, then brings each
 * page into view, as scrolling does, before it looks at the page.
 */
@RunWith(AndroidJUnit4::class)
class TextOnThePageTest {

    @Before
    fun needsAWebViewThatRunsThePage() {
        assumeTrue(
            "docx-preview needs WebView ${WebViewSupport.MINIMUM_MAJOR} or later",
            Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR,
        )
    }

    @Test
    fun aTwoColumnPaperKeepsEveryLineOnThisPhone() = open(PAPER) { scenario ->
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun aTwoColumnPaperKeepsEveryLineOnANarrowerPhone() = open(PAPER) { scenario ->
        Reader.narrow(scenario, 360)
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun aTwoColumnPaperKeepsEveryLineOnASmallPhone() = open(PAPER) { scenario ->
        Reader.narrow(scenario, 320)
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun aTwoColumnPaperKeepsEveryLineInLandscape() = open(PAPER) { scenario ->
        Reader.landscape(scenario) {
            everyPageKeepsItsText(scenario)
            Reader.narrow(scenario, 600)
            everyPageKeepsItsText(scenario)
        }
    }

    @Test
    fun wideTablesKeepEveryRowOnThisPhone() = open(TABLES) { scenario ->
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun wideTablesKeepEveryRowOnASmallPhone() = open(TABLES) { scenario ->
        Reader.narrow(scenario, 320)
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun wideTablesKeepEveryRowInLandscape() = open(TABLES) { scenario ->
        Reader.landscape(scenario) {
            everyPageKeepsItsText(scenario)
            Reader.narrow(scenario, 600)
            everyPageKeepsItsText(scenario)
        }
    }

    @Test
    fun twoColumnSectionsKeepEveryLineOnThisPhone() = open(SECTIONS) { scenario ->
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun aContentsPageKeepsEveryLineOnThisPhone() = open(CONTENTS) { scenario ->
        everyPageKeepsItsText(scenario)
    }

    // Equations (desktop 0.5.0) take their real height when the pages are
    // laid out, and stay on their pages at the fit zoom.
    @Test
    fun equationsStayOnTheirPagesOnThisPhone() = open(EQUATIONS) { scenario ->
        assumeMathML()
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun equationsStayOnTheirPagesOnASmallPhone() = open(EQUATIONS) { scenario ->
        assumeMathML()
        Reader.narrow(scenario, 320)
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun equationsStayOnTheirPagesInLandscape() = open(EQUATIONS) { scenario ->
        assumeMathML()
        Reader.landscape(scenario) {
            everyPageKeepsItsText(scenario)
        }
    }

    @Test
    fun aTallEquationStaysOnItsPageOnASmallPhone() = open(TALL_EQUATION) { scenario ->
        assumeMathML()
        everyPageKeepsItsText(scenario)
        Reader.narrow(scenario, 320)
        everyPageKeepsItsText(scenario)
    }

    // Long documents, with the page breaks of desktop 0.4.0 and 0.4.1.
    @Test
    fun aLongDocumentSplitAfterTheFirstScreenKeepsEveryLineOnThisPhone() = open(LONG_DOCUMENT) { scenario ->
        Reader.waitFor(scenario, "$PAGES.length === 64")
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun theThreeHundredPageDocumentKeepsEveryLineOnThisPhone() = open(THREE_HUNDRED_PAGES, timeoutMs = 120_000) { scenario ->
        everyPageKeepsItsText(scenario)
    }

    @Test
    fun aKeptParagraphAndSavedRowsKeepEveryLineOnASmallPhone() {
        for (name in listOf(KEPT_LINES, SAVED_ROWS)) {
            open(name) { scenario ->
                Reader.narrow(scenario, 320)
                everyPageKeepsItsText(scenario)
            }
        }
    }

    @Test
    fun everyLineStaysAfterZoomSteps() = open(TABLES) { scenario ->
        // 50%, 67% and 50% again: wider than the screen, so the page scrolls sideways.
        for (button in listOf("zoomIn", "zoomIn", "zoomOut")) {
            val before = Reader.zoom(scenario)
            Reader.js(scenario, "document.getElementById('$button').click()")
            Reader.waitFor(scenario, "document.documentElement.dataset.zoom !== '$before' && " + ZOOM_SETTLED)
            everyPageKeepsItsText(scenario, fitsTheWidth = false)
        }
    }

    // On current WebView, with the phone's serif font standing in for Times
    // New Roman, a table row or a line drawn at the fit zoom takes a little
    // more room than the reader measured at 100% (headless Chromium 141: the
    // last row of the first page of wide-tables.docx went past the page at
    // 31% to 66%). The emulator's WebView 113 draws them in the room
    // measured. These tests make every row or paragraph 2 px taller once
    // the document is shown, as the newer WebView does, and take a zoom
    // step, after which the reader looks at the pages again.
    @Test
    fun rowsTallerThanMeasuredStayOnTheirPages() = open(TABLES) { scenario ->
        drawTallerThanMeasured(scenario, "#docBody td { padding-bottom: 2px !important; }")
        everyPageKeepsItsText(scenario, fitsTheWidth = false)
    }

    @Test
    fun linesTallerThanMeasuredStayInTheirColumns() = open(PAPER) { scenario ->
        drawTallerThanMeasured(scenario, "#docBody article p { padding-bottom: 2px !important; }")
        everyPageKeepsItsText(scenario, fitsTheWidth = false)
    }

    @Test
    fun aGrownSectionGetsItsMeasuredHeightBackAtFullSize() = open(PAPER) { scenario ->
        val measured = Reader.js(scenario, MEASURED_HEIGHTS) as String
        drawTallerThanMeasured(scenario, "#docBody article p { padding-bottom: 2px !important; }")
        everyPageKeepsItsText(scenario, fitsTheWidth = false)
        assertEquals("a section grew", true, Reader.js(scenario, GROWN_BY_THE_READER))
        // The lines are as measured again; at 100% no section needs more room.
        Reader.js(scenario, "document.getElementById('$TALLER').remove()")
        while (Reader.zoom(scenario) != "100") {
            val before = Reader.zoom(scenario)
            Reader.js(scenario, "document.getElementById('zoomIn').click()")
            Reader.waitFor(scenario, "document.documentElement.dataset.zoom !== '$before' && " + ZOOM_SETTLED)
        }
        everyPageKeepsItsText(scenario, fitsTheWidth = false)
        assertEquals(
            "every section has the height the reader measured; sections now: ${Reader.js(scenario, SECTIONS_NOW)}",
            measured,
            Reader.js(scenario, HEIGHTS),
        )
    }

    // The reader keeps text on its pages itself since desktop 0.3.3, which
    // took this fix from the app. The app no longer grows sections too: two
    // copies each saved the height they found, which could be the other's
    // grown height, and a section kept it at 100%.
    @Test
    fun onlyTheReaderGrowsASection() = open(PAPER) { scenario ->
        drawTallerThanMeasured(scenario, "#docBody article p { padding-bottom: 2px !important; }")
        everyPageKeepsItsText(scenario, fitsTheWidth = false)
        assertEquals("a section grew", true, Reader.js(scenario, GROWN_BY_THE_READER))
        assertEquals("the app grew none", false, Reader.js(scenario, "document.querySelector('[data-android-height]') !== null"))
    }

    @Test
    fun atFullSizeEveryPageKeepsItsPaperHeight() = open(TABLES) { scenario ->
        // From the fit zoom up to 100%: a section grown to hold its text at
        // a smaller zoom gets back the height the reader measured.
        while (Reader.zoom(scenario) != "100") {
            val before = Reader.zoom(scenario)
            Reader.js(scenario, "document.getElementById('zoomIn').click()")
            Reader.waitFor(scenario, "document.documentElement.dataset.zoom !== '$before' && " + ZOOM_SETTLED)
        }
        everyPageKeepsItsText(scenario, fitsTheWidth = false)
        assertEquals("", Reader.js(scenario, PAGES_TALLER_THAN_PAPER))
    }

    @Test
    fun theLinesInViewStayOnTheirPagesAfterScrollingByTouch() = open(PAPER) { scenario ->
        repeat(3) {
            Reader.swipeUp(scenario)
            SystemClock.sleep(600)
            val shown = Reader.js(scenario, PAGES_IN_VIEW) as String
            assertTrue("a page is in view", shown.isNotEmpty())
            for (index in shown.split(',').map { it.toInt() }) {
                assertPageKeepsItsText(scenario, index)
            }
        }
        assertTrue("the paper scrolled", (Reader.js(scenario, Reader.SCROLL_TOP) as Number).toDouble() > 100)
    }

    // A page on screen when the zoom changes, with no scroll: turned to
    // landscape at the top of the paper and back. The lines are drawn 2 px
    // taller than measured, so each page needs to grow at the new zoom.
    @Test
    fun aPageThatComesOnScreenWithoutAScrollKeepsItsText() = open(PAPER) { scenario ->
        assertEquals("at the top", 0.0, (Reader.js(scenario, Reader.SCROLL_TOP) as Number).toDouble(), 0.5)
        val portrait = Reader.zoom(scenario)
        assertTrue("two pages in view", (Reader.js(scenario, PAGES_IN_VIEW) as String).split(',').size >= 2)
        countScrolls(scenario)
        drawTaller(scenario)
        Reader.landscape(scenario) {
            assertEquals("one page in view in landscape", "0", Reader.js(scenario, PAGES_IN_VIEW))
        }
        Reader.waitFor(scenario, "document.documentElement.dataset.zoom === '$portrait' && " + ZOOM_SETTLED)
        pagesInViewKeepTheirText(scenario)
    }

    // The same with one zoom step instead of a turn, and no scroll.
    @Test
    fun aPageOnScreenKeepsItsTextAfterAZoomStepWithoutAScroll() = open(PAPER) { scenario ->
        assertEquals("at the top", 0.0, (Reader.js(scenario, Reader.SCROLL_TOP) as Number).toDouble(), 0.5)
        countScrolls(scenario)
        drawTaller(scenario)
        val before = Reader.zoom(scenario)
        Reader.js(scenario, "document.getElementById('zoomIn').click()")
        Reader.waitFor(scenario, "document.documentElement.dataset.zoom !== '$before' && " + ZOOM_SETTLED)
        pagesInViewKeepTheirText(scenario)
    }

    // Counts scrolls only: the scroll event android-host.js sends to have
    // the reader look at the pages again moves nothing (isTrusted is false).
    private fun countScrolls(scenario: ActivityScenario<MainActivity>) {
        Reader.js(
            scenario,
            "window.__scrolls = 0; document.getElementById('docScroller').addEventListener('scroll', " +
                "function (event) { if (event.isTrusted) window.__scrolls += 1; })",
        )
    }

    private fun drawTaller(scenario: ActivityScenario<MainActivity>) {
        Reader.js(
            scenario,
            "(function(){var s=document.createElement('style');s.id='$TALLER';" +
                "s.textContent='#docBody article p { padding-bottom: 2px !important; }';document.head.appendChild(s)})()",
        )
    }

    private fun pagesInViewKeepTheirText(scenario: ActivityScenario<MainActivity>) {
        val shown = Reader.js(scenario, PAGES_IN_VIEW) as String
        assertTrue("a page is in view", shown.isNotEmpty())
        for (index in shown.split(',').map { it.toInt() }) {
            try {
                assertPageKeepsItsText(scenario, index)
            } catch (error: AssertionError) {
                throw AssertionError("${error.message}; state: ${Reader.js(scenario, TURN_STATE)}")
            }
        }
        assertEquals("no scroll", 0, (Reader.js(scenario, "window.__scrolls") as Number).toInt())
        assertEquals("still at the top", 0.0, (Reader.js(scenario, Reader.SCROLL_TOP) as Number).toDouble(), 0.5)
    }

    private fun open(name: String, timeoutMs: Long = 45_000, block: (ActivityScenario<MainActivity>) -> Unit) =
        Reader.open(name).use { scenario ->
            Reader.waitForDocument(scenario, timeoutMs)
            Reader.waitFor(scenario, ZOOM_SETTLED)
            assertEquals("page", Reader.js(scenario, "document.documentElement.dataset.view"))
            block(scenario)
        }

    /** Chromium lays out MathML from version 109; before it equations show on one line. */
    private fun assumeMathML() = assumeTrue("MathML needs WebView 109 or later", Reader.webViewMajor >= 109)

    /** Adds [rule] to the shown document, then takes one zoom step. */
    private fun drawTallerThanMeasured(scenario: ActivityScenario<MainActivity>, rule: String) {
        Reader.js(
            scenario,
            "(function(){var s=document.createElement('style');s.id='$TALLER';s.textContent=${org.json.JSONObject.quote(rule)};" +
                "document.head.appendChild(s)})()",
        )
        val before = Reader.zoom(scenario)
        Reader.js(scenario, "document.getElementById('zoomIn').click()")
        Reader.waitFor(scenario, "document.documentElement.dataset.zoom !== '$before' && " + ZOOM_SETTLED)
    }

    /** Brings each page into view in turn and checks that its text is on it. */
    private fun everyPageKeepsItsText(scenario: ActivityScenario<MainActivity>, fitsTheWidth: Boolean = true) {
        val count = Reader.pageCount(scenario)
        assertTrue("the document has pages", count > 0)
        for (index in 0 until count) {
            Reader.js(scenario, "$PAGES[$index].scrollIntoView({block: 'start'})")
            assertPageKeepsItsText(scenario, index)
        }
        if (fitsTheWidth) {
            assertEquals(
                "the document area scrolls sideways",
                true,
                Reader.js(scenario, "(function(){var a=document.getElementById('docScroller');return a.scrollWidth <= a.clientWidth + 0.5})()"),
            )
        }
    }

    private fun assertPageKeepsItsText(scenario: ActivityScenario<MainActivity>, index: Int) {
        // The app looks at a page once it comes near the screen, a frame or
        // two after scrolling; a page that keeps text off it fails here.
        val deadline = SystemClock.uptimeMillis() + 3_000
        var problem: String
        do {
            SystemClock.sleep(150)
            problem = Reader.js(scenario, "($TEXT_OFF_PAGE)($index)") as String
        } while (problem.isNotEmpty() && SystemClock.uptimeMillis() < deadline)
        if (problem.isNotEmpty()) fail(problem)
    }

    private companion object {
        const val PAPER = "reader/two-column-floats.docx"
        const val TABLES = "reader/wide-tables.docx"
        const val SECTIONS = "reader/two-column-sections.docx"
        const val CONTENTS = "reader/contents-leaders.docx"
        const val EQUATIONS = "features/equations.docx"
        const val TALL_EQUATION = "reader/tall-equation.docx"
        const val LONG_DOCUMENT = "reader/long-document.docx"
        const val THREE_HUNDRED_PAGES = "features/long-300-pages.docx"
        const val KEPT_LINES = "reader/kept-lines.docx"
        const val SAVED_ROWS = "reader/saved-rows.docx"

        const val PAGES = Reader.PAGES

        /** For a failure message: zoom, scroll, pages in view, and each page's sections and flags. */
        const val TURN_STATE = "JSON.stringify({zoom: document.documentElement.dataset.zoom, " +
            "top: document.getElementById('docScroller').scrollTop, scrolls: window.__scrolls, " +
            "pages: Array.prototype.map.call($PAGES, function (p) { return {kept: p.__ldKept, on: p.__ldOnScreen, " +
            "sections: Array.prototype.map.call(p.children, function (a) { return a.nodeName === 'ARTICLE' ? " +
            "[a.style.height, a.__ldMeasuredHeight || null, a.getAttribute('data-android-height')] : null; }).filter(Boolean)}; })})"

        /** Each section's height as drawn, as JSON. */
        const val HEIGHTS = "JSON.stringify(Array.prototype.map.call(" +
            "document.querySelectorAll('#docBody .docx-wrapper > section.docx > article'), function (a) { return a.style.height; }))"

        /** Each section's height as the reader measured it, before it grew any (reader.js keepTextOnPage). */
        const val MEASURED_HEIGHTS = "JSON.stringify(Array.prototype.map.call(" +
            "document.querySelectorAll('#docBody .docx-wrapper > section.docx > article'), " +
            "function (a) { return a.__ldMeasuredHeight || a.style.height; }))"

        /** True when the reader has grown a section to keep its text on the page. */
        const val GROWN_BY_THE_READER = "Array.prototype.some.call(" +
            "document.querySelectorAll('#docBody .docx-wrapper > section.docx > article'), " +
            "function (a) { return '__ldMeasuredHeight' in a; })"

        /** For a failure message: each section's height, what each copy saved, and the zoom. */
        const val SECTIONS_NOW = "JSON.stringify({zoom: document.documentElement.dataset.zoom, sections: Array.prototype.map.call(" +
            "document.querySelectorAll('#docBody .docx-wrapper > section.docx > article'), " +
            "function (a) { return [a.style.height, a.__ldMeasuredHeight || null, a.getAttribute('data-android-height')]; })})"

        /** The id of the style that draws rows or lines taller than measured. */
        const val TALLER = "android-test-taller"
        const val ZOOM_SETTLED = Reader.ZOOM_SETTLED

        /** An empty string when every page is as tall as its paper. */
        const val PAGES_TALLER_THAN_PAPER = """(function () {
            var taller = [];
            $PAGES.forEach(function (page, index) {
              var paper = parseFloat(getComputedStyle(page).minHeight);
              if (page.offsetHeight > paper + 1) taller.push('page ' + (index + 1) + ' is ' + page.offsetHeight + ' px tall, its paper ' + paper);
            });
            return taller.join('; ');
          })()"""

        /** The indexes of the pages on screen, as "0,1". */
        const val PAGES_IN_VIEW = """(function () {
            var area = document.getElementById('docScroller').getBoundingClientRect();
            var shown = [];
            $PAGES.forEach(function (page, index) {
              var box = page.getBoundingClientRect();
              var factor = parseFloat(page.parentElement.style.zoom) || 1;
              var scale = factor !== 1 && Math.abs(box.width - page.offsetWidth) < 1 ? factor : 1;
              if (box.bottom * scale > area.top && box.top * scale < area.bottom) shown.push(index);
            });
            return shown.join(',');
          })()"""

        /**
         * An empty string when every piece of text on the page with the given
         * index is drawn inside the page; otherwise the first piece that is
         * not. The page clips at its edge, so text past it is not shown.
         * Boxes are compared with the page's own, in the same units, which
         * holds on WebView before 128 too.
         */
        const val TEXT_OFF_PAGE = """function (index) {
            var page = $PAGES[index];
            if (!page) return 'no page ' + (index + 1);
            var box = page.getBoundingClientRect();
            var walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
            var range = document.createRange();
            for (var node = walker.nextNode(); node; node = walker.nextNode()) {
              if (!/\S/.test(node.textContent)) continue;
              range.selectNodeContents(node);
              var rects = range.getClientRects();
              for (var i = 0; i < rects.length; i++) {
                var r = rects[i];
                if (r.width < 0.5 || r.height < 0.5) continue;
                if (r.left < box.left - 0.5 || r.right > box.right + 0.5 ||
                    r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5) {
                  return 'page ' + (index + 1) + ' at zoom ' + document.documentElement.dataset.zoom +
                    '%: "' + node.textContent.trim().slice(0, 40) + '" is drawn at x ' + Math.round(r.left) +
                    ' to ' + Math.round(r.right) + ', y ' + Math.round(r.top) + ' to ' + Math.round(r.bottom) +
                    ', past the page at x ' + Math.round(box.left) + ' to ' + Math.round(box.right) +
                    ', y ' + Math.round(box.top) + ' to ' + Math.round(box.bottom);
                }
              }
            }
            return '';
          }"""
    }
}
