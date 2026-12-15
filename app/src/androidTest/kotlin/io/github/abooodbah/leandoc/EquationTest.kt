package io.github.abooodbah.leandoc

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Equations in Word files, as LeanDoc desktop 0.5.0 draws them: each Office
 * Math object as MathML, in page view and reading view, from the reader's
 * own equation code (math.js), which loads only for a document with an
 * equation. An equation takes its real height when pages are laid out.
 *
 * features/equations.docx and features/malformed-equation.docx are the
 * desktop's core fixtures; reader/tall-equation.docx is built by the
 * desktop's generator. Each is opened through ACTION_VIEW with a content://
 * URI and goes through the app's own core.
 */
@RunWith(AndroidJUnit4::class)
class EquationTest {

    @Before
    fun needsAWebViewThatDrawsMathML() {
        assumeTrue(
            "docx-preview needs WebView ${WebViewSupport.MINIMUM_MAJOR} or later",
            Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR,
        )
        // Chromium lays out MathML from version 109. Before it the reader's
        // <math> elements show their characters on one line.
        assumeTrue("MathML needs WebView $MATHML_WEBVIEW or later", Reader.webViewMajor >= MATHML_WEBVIEW)
    }

    @Test
    fun everyOfficeMathObjectIsDrawn() = open(EQUATIONS) { scenario ->
        // One paragraph per kind of object, each with its equation drawn.
        val missing = Reader.js(
            scenario,
            "(function(){var ids=${LABELS.joinToString(",", "[", "]") { JSONObject.quote(it) }};" +
                "var ps=Array.prototype.slice.call(document.querySelectorAll('#docBody p'));" +
                "return ids.filter(function(id){var p=ps.filter(function(q){return q.textContent.indexOf(id)===0;})[0];" +
                "return !p||!p.querySelector('math');}).join(', ');})()",
        )
        assertEquals("paragraphs without a drawn equation", "", missing)
        val count = (Reader.js(scenario, "document.querySelectorAll('#docBody math').length") as Number).toInt()
        assertTrue("$count equations drawn", count >= LABELS.size)
        assertFalse("no equation marker", Reader.text(scenario, "#docBody").orEmpty().contains("[Equation]"))
        assertEquals("nothing is listed as not shown", true, Reader.js(scenario, "document.getElementById('fidelityBar').hidden"))
    }

    @Test
    fun theEquationCodeLoadsOnlyForADocumentWithEquations() {
        Reader.open("features/styles.docx").use { scenario ->
            Reader.waitForDocument(scenario)
            assertEquals("undefined", Reader.js(scenario, "typeof window.LeanDocMath"))
            assertEquals(0, (Reader.js(scenario, "document.querySelectorAll('script[src=\"/math.js\"]').length") as Number).toInt())
        }
        open(EQUATIONS) { scenario ->
            assertEquals("object", Reader.js(scenario, "typeof window.LeanDocMath"))
            scenario.onActivity { activity ->
                assertEquals("the app served the equation code", emptyList<String>(), activity.blockedRequests.filter { "math" in it })
            }
        }
    }

    @Test
    fun aTallEquationMovesToTheNextPage() = open(TALL_EQUATION) { scenario ->
        assertEquals(2, Reader.pageCount(scenario))
        Reader.bringPageIntoView(scenario, 1)
        val layout = JSONObject(
            Reader.js(
                scenario,
                """JSON.stringify((function () {
                  var pages = Array.prototype.slice.call(${Reader.PAGES});
                  var math = Array.prototype.filter.call(document.querySelectorAll('#docBody math'), function (m) { return m.querySelector('mtable'); })[0];
                  var after = Array.prototype.filter.call(document.querySelectorAll('#docBody p'), function (p) { return p.textContent.indexOf('The line after') >= 0; })[0];
                  var line = Array.prototype.filter.call(document.querySelectorAll('#docBody p'), function (p) { return p.textContent === 'Filler line 1.'; })[0];
                  var box = math.getBoundingClientRect();
                  var content = math.closest('article').getBoundingClientRect();
                  return { page: pages.indexOf(math.closest('section.docx')) + 1, afterPage: pages.indexOf(after.closest('section.docx')) + 1,
                    lines: box.height / line.getBoundingClientRect().height,
                    inside: box.top >= content.top - 0.5 && box.bottom <= content.bottom + 0.5,
                    below: after.getBoundingClientRect().top >= box.bottom - 0.5 };
                })())""",
            ) as String,
        )
        assertTrue("the equation is ${layout.getDouble("lines")} lines tall", layout.getDouble("lines") > 5)
        assertEquals("the equation moves to the next page", 2, layout.getInt("page"))
        assertEquals("the equation sits inside its page's text area", true, layout.getBoolean("inside"))
        assertEquals(2, layout.getInt("afterPage"))
        assertEquals("the next line starts below the equation", true, layout.getBoolean("below"))
    }

    @Test
    fun equationsAreDrawnInReadingViewToo() = open(EQUATIONS) { scenario ->
        val drawn = Reader.js(scenario, "document.querySelectorAll('#docBody math').length")
        try {
            Reader.js(scenario, "document.getElementById('viewReading').click()")
            Reader.waitFor(scenario, "document.documentElement.dataset.view === 'reading'")
            Reader.waitForDocument(scenario)
            assertEquals(drawn, Reader.js(scenario, "document.querySelectorAll('#docBody math').length"))
            assertEquals(
                "the document area scrolls sideways",
                true,
                Reader.js(scenario, "(function(){var a=document.getElementById('docScroller');return a.scrollWidth <= a.clientWidth + 0.5})()"),
            )
        } finally {
            Reader.js(scenario, "document.getElementById('viewPage').click()")
            Reader.waitFor(scenario, "document.documentElement.dataset.view === 'page'")
        }
    }

    @Test
    fun findMatchesAcrossAnEquationsCharacters() = open(EQUATIONS) { scenario ->
        Reader.js(scenario, "var f=document.getElementById('findInput'); f.value='E=mc2'; f.dispatchEvent(new Event('input'))")
        Reader.waitFor(scenario, "/^1\\/1$/.test(document.getElementById('findCount').textContent)")
    }

    @Test
    fun anEquationThePageCannotDrawKeepsItsMarkerAndTheRestShows() = open("features/malformed-equation.docx") { scenario ->
        val text = Reader.text(scenario, "#docBody").orEmpty()
        assertTrue(text, text.contains("Text after the equation."))
        assertTrue(text, text.contains("[Equation]"))
        assertTrue("the equations missing a property or an argument are drawn",
            (Reader.js(scenario, "document.querySelectorAll('#docBody math').length") as Number).toInt() >= 1)
        assertTrue(Reader.text(scenario, "#fidelityBar").orEmpty().contains("equation", ignoreCase = true))
    }

    @Test
    fun equationsCutShortShowTheCoresMessage() {
        Reader.open("$EQUATIONS-cut").use { scenario ->
            Reader.waitForState(scenario)
            assertEquals("This document could not be opened", Reader.text(scenario, "#stateEyebrow"))
            assertEquals("equations.docx", Reader.text(scenario, "#stateTitle"))
        }
    }

    @Test
    fun equationsStayDrawnAfterTurningAndScrolling() = open(EQUATIONS) { scenario ->
        val drawn = Reader.js(scenario, "document.querySelectorAll('#docBody math').length")
        Reader.landscape(scenario) {
            assertEquals(drawn, Reader.js(scenario, "document.querySelectorAll('#docBody math').length"))
            Reader.swipeUp(scenario)
            Reader.waitFor(scenario, "${Reader.SCROLL_TOP} > 100")
        }
        assertEquals(drawn, Reader.js(scenario, "document.querySelectorAll('#docBody math').length"))
    }

    private fun open(name: String, block: (ActivityScenario<MainActivity>) -> Unit) =
        Reader.open(name).use { scenario ->
            Reader.waitForDocument(scenario)
            Reader.waitFor(scenario, Reader.ZOOM_SETTLED)
            assertEquals("page", Reader.js(scenario, "document.documentElement.dataset.view"))
            block(scenario)
        }

    private companion object {
        const val MATHML_WEBVIEW = 109
        const val EQUATIONS = "features/equations.docx"
        const val TALL_EQUATION = "reader/tall-equation.docx"

        /** The paragraphs of equations.docx, each followed by one kind of Office Math object. */
        val LABELS = listOf(
            "Accent:", "Bar:", "Border box:", "Delimiters:", "Equation array:", "Fractions:", "Function:",
            "Group character:", "Limits:", "Matrix:", "N-ary:", "Phantom:", "Radicals:", "Scripts:",
        )
    }
}
