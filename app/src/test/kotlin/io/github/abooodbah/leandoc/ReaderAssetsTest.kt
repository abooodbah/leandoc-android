package io.github.abooodbah.leandoc

import java.io.File
import java.security.MessageDigest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ReaderAssetsTest {
    private val assetDir = File("src/main/assets/reader")

    @Test
    fun servesListedFilesAndTheCurrentPackageOnly() {
        assertEquals(
            ReaderAssets.Route.Asset("reader/reader.html", "text/html"),
            ReaderAssets.route("https://reader.leandoc.invalid/reader.html"),
        )
        assertEquals(
            ReaderAssets.Route.Asset("reader/vendor/docx-preview.min.js", "text/javascript"),
            ReaderAssets.route("https://reader.leandoc.invalid/vendor/docx-preview.min.js?x#y"),
        )
        assertEquals(ReaderAssets.Route.Package(7), ReaderAssets.route(ReaderAssets.packageUrl(7)))
        val refused = listOf(
            "https://example.com/reader.html",
            "http://reader.leandoc.invalid/reader.html",
            "https://reader.leandoc.invalid.example.com/reader.html",
            "https://reader.leandoc.invalid:8443/reader.html",
            "https://reader.leandoc.invalid/",
            "https://reader.leandoc.invalid/../reader.html",
            "https://reader.leandoc.invalid/pkg//document.docx",
            "https://reader.leandoc.invalid/pkg/-1/document.docx",
            "https://reader.leandoc.invalid/pkg/1x/document.docx",
            "https://reader.leandoc.invalid/pkg/1/other.docx",
            "https://reader.leandoc.invalid/pkg/1/../../reader.html",
            "https://reader.leandoc.invalid/pkg/9999999999999999999/document.docx",
            "https://reader.leandoc.invalid/THIRD_PARTY_NOTICES.md",
            "data:text/html,hi",
            "file:///android_asset/reader/reader.html",
        )
        for (url in refused) assertNull(url, ReaderAssets.route(url))
    }

    // The reader loads its equation code (desktop 0.5.0) from /math.js, only
    // for a document with an equation.
    // The page reads ?lang= for its first paint; the file is the same.
    @Test
    fun thePageOpensInTheInterfaceLanguage() {
        assertEquals("https://reader.leandoc.invalid/reader.html?lang=zh-CN", ReaderAssets.pageUrl("zh-CN"))
        assertEquals("https://reader.leandoc.invalid/reader.html?lang=ja", ReaderAssets.pageUrl("ja"))
        assertEquals(ReaderAssets.Route.Asset("reader/reader.html", "text/html"), ReaderAssets.route(ReaderAssets.pageUrl("en")))
    }

    @Test
    fun servesTheEquationCode() {
        assertEquals(
            ReaderAssets.Route.Asset("reader/math.js", "text/javascript"),
            ReaderAssets.route("https://reader.leandoc.invalid/math.js"),
        )
        assertTrue("math.js is packaged", File(assetDir, "math.js").isFile)
    }

    // Desktop 0.3.3 took the app's fix for text cut off at the bottom of a
    // page when zooming, and the reader now grows a section itself
    // (keepTextOnPage). One copy sets a section's height: with two, each
    // saved the height it found, which could be the other's grown height,
    // and a section kept it at 100%.
    @Test
    fun onlyTheReaderSetsASectionsHeight() {
        val reader = File(assetDir, "reader.js").readText()
        assertTrue("the reader keeps text on its pages", reader.contains("function keepTextOnPage(page)"))
        val host = File(assetDir, "android-host.js").readText()
        assertNull(
            "android-host.js sets a height",
            Regex("""\.style\.height\s*=(?!=)""").find(host)?.value,
        )
    }

    // android-host.js has the reader look at the pages on screen again after
    // a change of zoom through the reader's own marks and scroll handler. A
    // new reader.js that renames them would leave text past a page's edge
    // after a turn on WebView 113, with no error.
    @Test
    fun theReaderCanBeAskedToLookAtThePagesAgain() {
        val reader = File(assetDir, "reader.js").readText()
        val host = File(assetDir, "android-host.js").readText()
        for (line in listOf("var KEPT = \"__ldKept\";", "var ON_SCREEN = \"__ldOnScreen\";")) {
            assertTrue("reader.js has $line", reader.contains(line))
            assertTrue("android-host.js has $line", host.contains(line))
        }
        assertTrue(
            "the reader looks at the pages in the window on each scroll",
            reader.contains("elements.docScroller.addEventListener(\"scroll\", keepPagesInWindow"),
        )
        assertTrue("android-host.js sends a scroll event", host.contains("scroller.dispatchEvent(new Event(\"scroll\"))"))
    }

    @Test
    fun everyServedFileIsPackagedAndEveryPackagedFileIsServed() {
        val packaged = assetDir.walkTopDown().filter { it.isFile }
            .map { "/" + it.relativeTo(assetDir).invariantSeparatorsPath }.toSet()
        assertEquals(packaged, ReaderAssets.paths)
    }

    @Test
    fun pageLoadsTheAndroidBridgeBeforeTheReader() {
        val page = File(assetDir, "reader.html").readText()
        val bridge = page.indexOf("""<script src="/android-host.js"></script>""")
        val firstScript = page.indexOf("""<script src="/vendor/jszip.min.js" defer></script>""")
        assertTrue("bridge script present", bridge > 0)
        assertTrue("bridge runs before every other script", bridge < firstScript)
        val desktopStyle = page.indexOf("""<link rel="stylesheet" href="/reader.css" />""")
        val androidStyle = page.indexOf("""<link rel="stylesheet" href="/android.css" />""")
        assertTrue("Android's stylesheet comes after the desktop's", androidStyle > desktopStyle && desktopStyle > 0)
        // The desktop policy stays in force: no frames, objects or workers, and
        // fetch only from the page's own origin (the package).
        assertTrue(page.contains("default-src 'none'"))
        assertTrue(page.contains("connect-src 'self'"))
        assertTrue(page.contains("worker-src 'none'"))
    }

    @Test
    fun copiedFilesMatchTheirRecordedSums() {
        val sums = File("../third_party/reader-assets.sha256").readLines()
            .filter { it.isNotBlank() && !it.startsWith("#") }
            .associate { line -> line.substringAfter("  ") to line.substringBefore("  ") }
        assertTrue("sums recorded", sums.size >= 50)
        for ((path, expected) in sums) {
            val bytes = File("..", path).readBytes()
            val actual = MessageDigest.getInstance("SHA-256").digest(bytes)
                .joinToString("") { "%02x".format(it) }
            assertEquals("$path changed; run scripts/update-reader-assets.sh", expected, actual)
        }
    }
}
