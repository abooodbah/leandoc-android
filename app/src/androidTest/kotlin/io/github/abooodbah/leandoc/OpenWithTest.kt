package io.github.abooodbah.leandoc

import android.content.Intent
import android.content.pm.PackageManager
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * LeanDoc is offered in "Open with" for OpenDocument text (.odt), as for
 * Word files: Files and Drive send an .odt with its MIME type, Gmail and
 * some other apps with a generic type and the file's name, and others share
 * it. Each intent here names only the app's package, not its activity, so
 * Android picks the activity by the manifest's filters.
 */
@RunWith(AndroidJUnit4::class)
class OpenWithTest {

    private val packageManager = Reader.context.packageManager

    private fun handlers(intent: Intent): List<String> =
        packageManager.queryIntentActivities(intent, PackageManager.MATCH_DEFAULT_ONLY)
            .filter { it.activityInfo.packageName == Reader.context.packageName }
            .map { it.activityInfo.name }

    private fun view(type: String) = Intent(Intent.ACTION_VIEW)
        .setDataAndType(FixtureProvider.uri(NOTES), type)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

    private fun share(type: String) = Intent(Intent.ACTION_SEND)
        .setType(type)
        .putExtra(Intent.EXTRA_STREAM, FixtureProvider.uri(NOTES))
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

    @Test
    fun leanDocIsOfferedForAnOdtWithItsTypeAGenericTypeOrShared() {
        val main = MainActivity::class.java.name
        assertEquals("with its MIME type", listOf(main), handlers(view(ODT)))
        assertEquals("as generic binary data, by name", listOf(main), handlers(view("application/octet-stream")))
        assertEquals("as ZIP data, by name", listOf(main), handlers(view("application/zip")))
        assertEquals("shared", listOf(main), handlers(share(ODT)))
    }

    @Test
    fun anOdtOpenedWithItsTypeShowsInTheReadingView() = launch(view(ODT))

    @Test
    fun anOdtOpenedAsGenericDataShowsInTheReadingView() = launch(view("application/octet-stream"))

    @Test
    fun anOdtSharedWithLeanDocShowsInTheReadingView() = launch(share(ODT))

    private fun launch(intent: Intent) {
        assumeTrue(
            "docx-preview needs WebView ${WebViewSupport.MINIMUM_MAJOR} or later",
            Reader.webViewMajor >= WebViewSupport.MINIMUM_MAJOR,
        )
        ActivityScenario.launch<MainActivity>(intent.setPackage(Reader.context.packageName)).use { scenario ->
            Reader.waitForDocument(scenario)
            assertEquals("opendocument.odt", Reader.text(scenario, "#fileName"))
            assertEquals("reading", Reader.js(scenario, "document.documentElement.dataset.view"))
            assertTrue(Reader.text(scenario, "#docBody").orEmpty().contains("Quarterly notes"))
        }
    }

    private companion object {
        const val ODT = "application/vnd.oasis.opendocument.text"
        const val NOTES = "kinds/opendocument.odt"
    }
}
