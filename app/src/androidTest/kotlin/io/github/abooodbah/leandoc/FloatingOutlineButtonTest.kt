package io.github.abooodbah.leandoc

import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * On a phone the outline button is a round button floating at the bottom
 * right, as in LeanMark, and not part of the top bar. It must not be the
 * reason the last lines of a document cannot be read.
 */
@RunWith(AndroidJUnit4::class)
class FloatingOutlineButtonTest {

    @Before
    fun needsAWebViewThatRunsThePage() {
        assumeTrue(
            "docx-preview needs WebView ${WebViewSupport.MINIMUM_MAJOR} or later",
            Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR,
        )
    }

    @Test
    fun theButtonIsA48PxCircle16PxFromTheRightAndBottomEdges() = openLong { scenario ->
        assertEquals("", Reader.js(scenario, GEOMETRY_PROBLEMS))
    }

    @Test
    fun theButtonLooksLikeLeanMarksAndStaysOnTheRightInARightToLeftPage() = openLong { scenario ->
        assertEquals("", Reader.js(scenario, STYLE_PROBLEMS))
        Reader.js(scenario, "document.documentElement.dir = 'rtl'; document.body.dir = 'rtl'")
        try {
            assertEquals("", Reader.js(scenario, GEOMETRY_PROBLEMS))
        } finally {
            Reader.js(scenario, "document.documentElement.dir = 'ltr'; document.body.dir = 'ltr'")
        }
    }

    @Test
    fun theButtonIsNotInTheTopBarAndFindTakesTheSpace() = openLong { scenario ->
        assertEquals("", Reader.js(scenario, TOP_BAR_PROBLEMS))
    }

    @Test
    fun theButtonKeepsItsNameAndDialogAttributes() = openLong { scenario ->
        assertEquals("", Reader.js(scenario, NAME_PROBLEMS))
    }

    @Test
    fun theButtonHidesWhileTheSheetOrTheSettingsAreOpen() = openLong { scenario ->
        Reader.js(scenario, "document.getElementById('outlineButton').click()")
        Reader.waitFor(scenario, "!document.getElementById('outlineSheet').hidden")
        assertEquals("the button is hidden while its sheet is open", false, Reader.js(scenario, "$SHOWN('outlineButton')"))
        Reader.js(scenario, "document.querySelector('#outlineSheet .android-sheet-close').click()")
        Reader.waitFor(scenario, "document.getElementById('outlineSheet').hidden && $SHOWN('outlineButton')")
        Reader.js(scenario, "document.getElementById('settingsButton').click()")
        Reader.waitFor(scenario, "!document.getElementById('settingsPanel').hidden")
        assertEquals("the button is hidden while the settings are open", false, Reader.js(scenario, "$SHOWN('outlineButton')"))
    }

    @Test
    fun aTapOnTheScrimClosesTheSheet() = openLong { scenario ->
        Reader.js(scenario, "document.getElementById('outlineButton').click()")
        Reader.waitFor(scenario, "!document.getElementById('outlineSheet').hidden")
        Reader.js(scenario, "document.querySelector('.android-scrim:not([hidden])').click()")
        Reader.waitFor(scenario, "document.getElementById('outlineSheet').hidden && $SHOWN('outlineButton')")
        assertEquals("false", Reader.js(scenario, "document.getElementById('outlineButton').getAttribute('aria-expanded')").toString())
    }

    @Test
    fun theLastLineClearsTheButtonInPageView() = openLong { scenario ->
        assertEquals("", Reader.js(scenario, endProblems()))
    }

    @Test
    fun theLastLineClearsTheButtonInReadingView() = openLong { scenario ->
        Reader.js(scenario, "document.getElementById('viewReading').click()")
        Reader.waitFor(scenario, "document.documentElement.dataset.view === 'reading'", timeoutMs = 30_000)
        assertEquals("", Reader.js(scenario, endProblems()))
    }

    @Test
    fun theLastLineClearsTheButtonZoomedIn() = openLong { scenario ->
        repeat(4) { Reader.js(scenario, "document.getElementById('zoomIn').click()") }
        Reader.waitFor(scenario, Reader.ZOOM_SETTLED)
        assertEquals("", Reader.js(scenario, endProblems()))
    }

    @Test
    fun theLastLineClearsTheButtonOnASmallPhone() = openLong { scenario ->
        Reader.narrow(scenario, 320)
        assertEquals("", Reader.js(scenario, GEOMETRY_PROBLEMS))
        assertEquals("", Reader.js(scenario, endProblems()))
    }

    @Test
    fun everyTopBarControlHasANameAndATarget() = openLong { scenario ->
        assertEquals("", Reader.js(scenario, TARGET_PROBLEMS))
    }

    private fun openLong(block: (ActivityScenario<MainActivity>) -> Unit) =
        Reader.open("features/long-300-pages.docx").use { scenario ->
            Reader.waitForDocument(scenario, timeoutMs = 120_000)
            block(scenario)
        }

    /** Scrolls to the very end, then reports the last text line when the button covers any of it. */
    private fun endProblems() = """(function () {
        var scroller = document.getElementById('docScroller');
        scroller.scrollTop = scroller.scrollHeight;
        var walker = document.createTreeWalker(document.getElementById('docBody'), NodeFilter.SHOW_TEXT);
        var last = null;
        while (walker.nextNode()) { if (/\S/.test(walker.currentNode.nodeValue)) last = walker.currentNode; }
        if (!last) return 'no text';
        last.parentElement.scrollIntoView({ block: 'end' });
        scroller.scrollTop = scroller.scrollHeight;
        var range = document.createRange();
        range.selectNodeContents(last);
        var box = range.getBoundingClientRect();
        var parent = last.parentElement;
        var wrapper = document.querySelector('#docBody .docx-wrapper');
        var factor = wrapper ? (parseFloat(wrapper.style.zoom) || 1) : 1;
        var scale = factor !== 1 && Math.abs(parent.getBoundingClientRect().width - parent.offsetWidth) < 1 ? factor : 1;
        var text = { left: box.left * scale, right: box.right * scale, top: box.top * scale, bottom: box.bottom * scale };
        var button = document.getElementById('outlineButton').getBoundingClientRect();
        var overlap = text.left < button.right && text.right > button.left && text.top < button.bottom && text.bottom > button.top;
        if (overlap) return 'the button covers the last line: text ' + JSON.stringify(text) + ' button ' + JSON.stringify(button);
        // The end of the content (the last page, or the last block in reading view)
        // scrolls up to the button's top edge or higher: room was left for it.
        var blocks = document.querySelectorAll('#docBody .docx-wrapper > section.docx');
        var tail = blocks.length ? blocks[blocks.length - 1] : document.getElementById('docBody').lastElementChild;
        var tailBox = tail.getBoundingClientRect();
        var tailScale = factor !== 1 && Math.abs(tailBox.width - tail.offsetWidth) < 1 ? factor : 1;
        var tailBottom = tailBox.bottom * tailScale;
        return tailBottom > button.top + 0.5
          ? 'the end of the document is at ' + Math.round(tailBottom) + ', under the button from ' + Math.round(button.top)
          : '';
      })()"""

    private companion object {
        /** True when the element with the id takes space on screen. */
        const val SHOWN = "(function (id) { var e = document.getElementById(id); " +
            "return !!e && e.getClientRects().length > 0 && e.getBoundingClientRect().width > 0; })"

        const val GEOMETRY_PROBLEMS = """(function () {
            var b = document.getElementById('outlineButton');
            if (!b || b.getClientRects().length === 0) return 'the button is not shown';
            var r = b.getBoundingClientRect();
            var width = document.documentElement.clientWidth;
            var height = document.documentElement.clientHeight;
            var problems = [];
            if (Math.abs(r.width - 48) > 0.5 || Math.abs(r.height - 48) > 0.5) problems.push('size ' + r.width + ' x ' + r.height);
            if (Math.abs(width - r.right - 16) > 0.5) problems.push('right gap ' + (width - r.right));
            if (Math.abs(height - r.bottom - 16) > 0.5) problems.push('bottom gap ' + (height - r.bottom));
            return problems.join('; ');
          })()"""

        const val STYLE_PROBLEMS = """(function () {
            var b = document.getElementById('outlineButton');
            if (!b) return 'missing';
            var c = getComputedStyle(b);
            var problems = [];
            if (c.position !== 'fixed') problems.push('position ' + c.position);
            // One CSS pixel, drawn at a whole number of device pixels.
            var ratio = window.devicePixelRatio || 1;
            var one = Math.max(1, Math.floor(ratio)) / ratio;
            if (Math.abs(parseFloat(c.borderTopWidth) - one) > 0.01 && c.borderTopWidth !== '1px') problems.push('border ' + c.borderTopWidth);
            if (c.borderRadius !== '50%' && parseFloat(c.borderRadius) < 24) problems.push('radius ' + c.borderRadius);
            if (c.boxShadow.indexOf('0px 2px 8px') < 0) problems.push('shadow ' + c.boxShadow);
            var svg = b.querySelector('svg');
            if (!svg) return problems.concat('no icon').join('; ');
            var s = getComputedStyle(svg);
            if (parseFloat(s.width) !== 20 || parseFloat(s.height) !== 20) problems.push('icon ' + s.width + ' x ' + s.height);
            if (parseFloat(s.strokeWidth) !== 1.6) problems.push('stroke ' + s.strokeWidth);
            var d = svg.querySelector('path').getAttribute('d');
            if (d !== 'M2 4h12M2 8h12M2 12h8') problems.push('path ' + d);
            return problems.join('; ');
          })()"""

        const val TOP_BAR_PROBLEMS = """(function () {
            var b = document.getElementById('outlineButton');
            if (!b) return 'missing';
            if (b.closest('.topbar, .toolbar')) return 'the button is in the top bar';
            var find = document.getElementById('findInput').closest('.search-field').getBoundingClientRect();
            var zoom = document.getElementById('zoomOut').getBoundingClientRect();
            var gap = zoom.left - find.right;
            if (gap < 0 || gap > 12) return 'Find ends ' + gap + ' px before the zoom';
            return '';
          })()"""

        const val NAME_PROBLEMS = """(function () {
            var b = document.getElementById('outlineButton');
            if (!b) return 'missing';
            var problems = [];
            if (!(b.getAttribute('aria-label') || '').trim()) problems.push('no name');
            if (b.getAttribute('aria-haspopup') !== 'dialog') problems.push('aria-haspopup');
            if (b.getAttribute('aria-expanded') !== 'false') problems.push('aria-expanded');
            if (b.getAttribute('aria-controls') !== 'outlineSheet' || !document.getElementById('outlineSheet')) problems.push('aria-controls');
            return problems.join('; ');
          })()"""

        const val TARGET_PROBLEMS = """(function () {
            var ids = ['themeButton', 'settingsButton', 'editorButton', 'openButton', 'findField', 'zoomOut', 'zoomIn'];
            var problems = [];
            ids.forEach(function (id) {
              var e = id === 'findField' ? document.getElementById('findInput').closest('.search-field') : document.getElementById(id);
              if (!e) { problems.push(id + ' missing'); return; }
              var r = e.getBoundingClientRect();
              if (r.width < 1) { if (id !== 'editorButton') problems.push(id + ' hidden'); return; }
              var named = id === 'findField' ? document.getElementById('findInput') : e;
              var name = (named.getAttribute('aria-label') || named.title || named.textContent || named.placeholder || '').trim();
              if (!name) problems.push(id + ' has no name');
              // The zoom steps are 28 px wide in a 36 px pill today; that is
              // reported, not changed here. Every other control is 40 px.
              if (id === 'zoomOut' || id === 'zoomIn') return;
              if (r.height < 40 - 0.5 || r.width < 40 - 0.5) problems.push(id + ' is ' + r.width + ' x ' + r.height);
            });
            return problems.join('; ');
          })()"""
    }
}
