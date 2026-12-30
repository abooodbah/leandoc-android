package io.github.abooodbah.leandoc

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.content.res.Resources
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.OpenableColumns
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.Locale
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.roundToInt

/**
 * Shows one Word document in the desktop reader page. Files arrive through
 * VIEW and SEND intents or the page's Open button; the app reads them with the
 * grant that came with them and never writes to them. The desktop's C++ core
 * checks and sanitizes every document before the page sees it.
 */
class MainActivity : Activity() {
    // Milliseconds from creation to each step of the first document, for
    // scripts/measure.sh. Each step is logged once per activity.
    private val createdAt = SystemClock.uptimeMillis()
    private val phases = HashSet<String>()

    private fun phase(name: String) {
        if (phases.add(name)) Log.i(TIMING, "phase $name ${SystemClock.uptimeMillis() - createdAt} ms")
    }


    private sealed interface Shown {
        data object Empty : Shown

        /** [packageBytes] is served once to the page at [ReaderAssets.packageUrl], then dropped. */
        class Document(
            val name: String,
            val generation: Long,
            val report: String,
            @Volatile var packageBytes: ByteArray?,
            val contentKey: ByteArray,
            val place: String,
        ) : Shown

        /**
         * [report] gives the core's report, which is in English and which
         * the page translates, or the app's own, written in the interface
         * language each time it is sent.
         */
        class Fallback(val name: String, val generation: Long, val report: (Resources) -> String) : Shown
    }

    private lateinit var root: FrameLayout
    private lateinit var prefs: SharedPreferences
    private val main = Handler(Looper.getMainLooper())
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()

    private lateinit var places: ReadingPlaces

    private var webView: WebView? = null
    private var port: WebMessagePort? = null
    private var portPosted = false
    private var readerReady = false
    private var source: Uri? = null

    @Volatile private var shown: Shown = Shown.Empty
    private var generation = 0L
    private var loads = 0
    private var loading = false
    private var awaitingFirstRender = true
    private var theme = "system"
    private var readerView = "page"
    private var pageColor = "paper"
    private var language = "system"

    /** The app's own strings in the interface language. Read on the worker too. */
    @Volatile private lateinit var strings: Resources

    /** The page as loaded, with its language; in-page #anchors stay on it. */
    private var pageUrl = ReaderAssets.PAGE_URL

    // While the page shows a sheet, back closes it instead of the app.
    private var sheetOpen = false
    private var sheetBack: Any? = null

    /** Every request the WebView made that was refused. Read by the instrumented tests. */
    internal val blockedRequests = CopyOnWriteArrayList<String>()

    internal val webViewForTest: WebView? get() = webView

    /** Bytes of the sanitized package the app still holds. Read by the instrumented tests. */
    internal val heldPackageBytesForTest: Int get() = (shown as? Shown.Document)?.packageBytes?.size ?: 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences(PREFERENCES, MODE_PRIVATE)
        theme = prefs.getString(KEY_THEME, "system")?.takeIf { it in Themes.NAMES } ?: "system"
        readerView = prefs.getString(KEY_VIEW, "page") ?: "page"
        pageColor = if (prefs.getString(KEY_PAGE_COLOR, "paper") == "theme") "theme" else "paper"
        // Settings from 0.3.0 have no language: the app follows the phone.
        language = InterfaceLanguage.settingName(prefs.getString(KEY_LANGUAGE, null))
        strings = localized()
        places = ReadingPlaces(filesDir)

        root = FrameLayout(this)
        setContentView(root)
        layOutEdgeToEdge()
        applyBarColors()

        // Read and check the file while the WebView starts; creating the
        // WebView is the slowest part of a cold start.
        val restored = savedInstanceState?.getString(STATE_URI)?.let(Uri::parse)
        if (restored != null) open(restored) else openFrom(intent)

        val provider = WebView.getCurrentWebViewPackage()?.versionName
        if (!WebViewSupport.isSupported(provider)) {
            showUnsupported(webViewNeeded(provider))
            return
        }
        try {
            createWebView()
            phase("webview created")
        } catch (error: RuntimeException) {
            // Thrown when the WebView provider is missing or being updated.
            showUnsupported(webViewNeeded(null))
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openFrom(intent)
    }

    // The app may be stopped at any time from here. The page answers with a
    // place it has not sent yet.
    override fun onPause() {
        send(HostMessages.savePlace())
        super.onPause()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        source?.let { outState.putString(STATE_URI, it.toString()) }
    }

    // The system's light and dark switch arrives here too (uiMode in the
    // manifest), so the document, the page and the reading position stay;
    // only the colours of System follow.
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyBarColors()
        send(HostMessages.systemScheme(isNight()))
    }

    override fun onDestroy() {
        worker.shutdownNow()
        // Messages the page sent just before this can still be queued on the
        // main thread. Dropping the port first makes them no-ops instead of
        // answers on a closed port, which throws.
        readerReady = false
        port?.close()
        port = null
        webView?.destroy()
        super.onDestroy()
    }

    @Deprecated("Activity result API from the platform; AndroidX is not used.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data
        if (requestCode == REQUEST_OPEN && resultCode == RESULT_OK && uri != null) {
            open(uri)
        }
    }

    // Opening documents

    private fun openFrom(intent: Intent?) {
        val uri = when (intent?.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND -> sharedStream(intent)
            else -> null
        }
        if (uri != null) {
            open(uri)
        } else {
            source = null
            shown = Shown.Empty
            if (readerReady) sendCurrentView()
        }
    }

    private fun sharedStream(intent: Intent): Uri? =
        if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Intent.EXTRA_STREAM)
        }

    private fun open(uri: Uri) {
        source = uri
        val load = ++loads
        val next = ++generation
        loading = true
        worker.execute {
            val result = load(uri, next)
            main.post {
                if (load != loads || isDestroyed) return@post
                loading = false
                shown = result
                if (readerReady) sendCurrentView()
            }
        }
    }

    private fun load(uri: Uri, generation: Long): Shown {
        val name = displayName(uri)
        val bytes = try {
            // Only content URIs carry a grant from the sending app. Paths and
            // other schemes would read with this app's own access instead.
            if (uri.scheme != "content") throw SecurityException("not a content URI")
            val size = queryLong(uri, OpenableColumns.SIZE) ?: -1
            val input = contentResolver.openInputStream(uri) ?: throw IOException("no stream")
            input.use { DocumentReader.readLimited(it, DocumentReader.MAX_BYTES, size) }
        } catch (error: DocumentReader.TooLargeException) {
            val size = queryLong(uri, OpenableColumns.SIZE) ?: 0
            return failed(name, generation, HostMessages.CODE_TOO_LARGE, R.string.too_large, size)
        } catch (error: OutOfMemoryError) {
            return failed(name, generation, HostMessages.CODE_OUT_OF_MEMORY, R.string.out_of_memory, 0)
        } catch (error: Exception) {
            // FileNotFoundException, SecurityException and other provider failures.
            return failed(name, generation, HostMessages.CODE_READ_FAILED, R.string.cannot_read, 0)
        }
        val opened = try {
            DocCore.open(bytes, DocumentReader.MAX_BYTES)
        } catch (error: OutOfMemoryError) {
            null
        } ?: return failed(name, generation, HostMessages.CODE_OUT_OF_MEMORY, R.string.out_of_memory, bytes.size.toLong())
        val report = String(opened.report, Charsets.UTF_8)
        val packageBytes = opened.packageBytes
        return if (packageBytes != null) {
            Shown.Document(name, generation, report, packageBytes, opened.contentKey, places.find(opened.contentKey, name))
        } else {
            Shown.Fallback(name, generation) { report }
        }
    }

    private fun failed(name: String, generation: Long, code: String, message: Int, sourceBytes: Long): Shown =
        Shown.Fallback(name, generation) { strings ->
            HostMessages.failureReport(code, strings.getString(message), sourceBytes)
        }

    private fun displayName(uri: Uri): String {
        val queried = try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0 && cursor.moveToFirst() && !cursor.isNull(index)) cursor.getString(index) else null
            }
        } catch (error: Exception) {
            null
        }
        return queried?.takeIf { it.isNotBlank() }
            ?: uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() }
            ?: strings.getString(R.string.untitled)
    }

    private fun queryLong(uri: Uri, column: String): Long? = try {
        contentResolver.query(uri, arrayOf(column), null, null, null)?.use { cursor ->
            val index = cursor.getColumnIndex(column)
            if (index >= 0 && cursor.moveToFirst() && !cursor.isNull(index)) cursor.getLong(index) else null
        }
    } catch (error: Exception) {
        null
    }

    // The reader page

    private fun createWebView() {
        if (isDebuggable()) WebView.setWebContentsDebuggingEnabled(true)
        val view = WebView(this)
        view.setBackgroundColor(Color.TRANSPARENT)
        with(view.settings) {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            domStorageEnabled = false
            setGeolocationEnabled(false)
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = false
            mediaPlaybackRequiresUserGesture = true
            builtInZoomControls = true
            displayZoomControls = false
            // The system font size applies to the reader's own text.
            textZoom = (resources.configuration.fontScale * 100).roundToInt()
        }
        view.webViewClient = ReaderClient()
        if (isDebuggable()) view.webChromeClient = ConsoleLog
        root.addView(view, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        webView = view
        portPosted = false
        readerReady = false
        pageUrl = ReaderAssets.pageUrl(interfaceLanguage())
        view.loadUrl(pageUrl)
    }

    private inner class ReaderClient : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url.toString()
            val route = if (request.method == "GET") ReaderAssets.route(url) else null
            return when (route) {
                is ReaderAssets.Route.Asset -> try {
                    val encoding = if (route.mimeType.startsWith("text/")) "utf-8" else null
                    WebResourceResponse(route.mimeType, encoding, assets.open(route.assetPath))
                } catch (error: IOException) {
                    refuse(url)
                }
                is ReaderAssets.Route.Package -> servePackage(route.generation) ?: refuse(url)
                null -> refuse(url)
            }
        }

        // Links are handled by the page, which posts them. Anything that
        // still tries to navigate is refused, except moving to an #anchor.
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            return !(url.substringBefore('#') == pageUrl && url.contains('#'))
        }

        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            portPosted = false
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (view === webView && !portPosted && url.startsWith(ReaderAssets.PAGE_URL)) {
                portPosted = true
                phase("page loaded")
                connect(view)
            }
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            // Without this the whole app would close. Start a new page and show
            // the document again, read fresh from its source.
            if (view === webView) {
                root.removeView(view)
                webView = null
                port = null
                readerReady = false
                view.destroy()
                createWebView()
            }
            return true
        }
    }

    private fun refuse(url: String): WebResourceResponse {
        blockedRequests += url
        return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    /**
     * Runs on a WebView thread. Only the package of the document on screen is
     * served, once: the page keeps its own copy, so the app lets go of its
     * copy here. A page that comes back after a crash finds it gone and the
     * file is read again (sendCurrentView).
     */
    private fun servePackage(requested: Long): WebResourceResponse? {
        val current = shown as? Shown.Document ?: return null
        if (current.generation != requested) return null
        val bytes = current.packageBytes ?: return null
        current.packageBytes = null
        return WebResourceResponse(
            ReaderAssets.PACKAGE_TYPE,
            null,
            200,
            "OK",
            mapOf("Cache-Control" to "no-store"),
            ByteArrayInputStream(bytes),
        )
    }

    private fun connect(view: WebView) {
        val (mine, theirs) = view.createWebMessageChannel()
        mine.setWebMessageCallback(
            object : WebMessagePort.WebMessageCallback() {
                override fun onMessage(from: WebMessagePort, message: WebMessage) {
                    if (from === port) message.data?.let(::handleReaderMessage)
                }
            },
            main,
        )
        port = mine
        view.postWebMessage(WebMessage("leandoc-port", arrayOf(theirs)), Uri.parse(ReaderAssets.ORIGIN))
    }

    private fun send(message: String) {
        if (!readerReady) return
        try {
            port?.postMessage(WebMessage(message))
        } catch (closed: IllegalStateException) {
            // The page went away (renderer gone or activity closing); the
            // replacement page asks for everything again when it is ready.
            readerReady = false
        }
    }

    private fun handleReaderMessage(message: String) {
        when (val command = ReaderCommand.parse(message) ?: return) {
            ReaderCommand.Ready -> {
                // A new page has no sheet open.
                setSheetOpen(false)
                readerReady = true
                phase("reader ready")
                sendHost()
                send(HostMessages.theme(theme, readerView, pageColor))
                send(HostMessages.systemScheme(isNight()))
                sendCurrentView()
            }
            ReaderCommand.Open -> pickDocument()
            ReaderCommand.Reload -> source?.let(::open)
            ReaderCommand.OpenInEditor -> openInAnotherApp()
            is ReaderCommand.SetTheme -> {
                theme = command.theme
                prefs.edit().putString(KEY_THEME, theme).apply()
                send(HostMessages.theme(theme, readerView, pageColor))
                applyBarColors()
            }
            is ReaderCommand.SetView -> {
                readerView = command.view
                prefs.edit().putString(KEY_VIEW, readerView).apply()
            }
            is ReaderCommand.SetPageColor -> {
                pageColor = command.pageColor
                prefs.edit().putString(KEY_PAGE_COLOR, pageColor).apply()
            }
            is ReaderCommand.Link -> followLink(command.href)
            is ReaderCommand.Rendered -> {
                phase("rendered")
                Log.i(TIMING, "rendered ${command.pages} pages in ${command.ms} ms")
                if (awaitingFirstRender && command.generation == generation) reportDrawn()
            }
            is ReaderCommand.RenderFailed -> if (awaitingFirstRender) reportDrawn()
            is ReaderCommand.Timing -> Log.i(TIMING, "action ${command.action} ${command.ms} ms")
            is ReaderCommand.Sheet -> setSheetOpen(command.open)
            is ReaderCommand.Place -> (shown as? Shown.Document)?.takeIf { it.generation == command.generation }?.let {
                places.remember(it.contentKey, it.name, command.place)
            }
            ReaderCommand.ClearPlaces -> places.clear { ok -> main.post { send(HostMessages.placesCleared(ok)) } }
            is ReaderCommand.SetLanguage -> {
                // The page has already switched. The app's own strings follow:
                // its labels on the page, and a failure on screen is sent again.
                language = command.language
                prefs.edit().putString(KEY_LANGUAGE, language).apply()
                strings = localized()
                sendHost()
                if (shown is Shown.Fallback) sendCurrentView()
            }
        }
    }

    private fun sendHost() {
        send(HostMessages.androidLabels(strings.getString(R.string.document_actions)))
        send(HostMessages.host(versionName(), strings.getString(R.string.open_in_another_app), language, systemLanguage()))
    }

    private fun sendCurrentView() {
        when (val current = shown) {
            Shown.Empty -> if (!loading) {
                send(HostMessages.empty())
                if (awaitingFirstRender) reportDrawn()
            }
            is Shown.Document -> if (current.packageBytes == null) {
                // The page was replaced after the package was dropped.
                source?.let(::open)
            } else {
                phase("document sent")
                send(HostMessages.document(current.generation, current.name, ReaderAssets.packageUrl(current.generation), current.report, current.place))
            }
            is Shown.Fallback -> {
                send(HostMessages.fallback(current.generation, current.name, current.report(strings)))
                if (awaitingFirstRender) reportDrawn()
            }
        }
    }

    private fun reportDrawn() {
        val view = webView ?: return
        awaitingFirstRender = false
        // Fires once the page's new content is ready to be drawn on screen.
        view.postVisualStateCallback(
            0,
            object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    phase("drawn")
                    try {
                        reportFullyDrawn()
                    } catch (error: SecurityException) {
                        // Some older builds required a permission for this call.
                    }
                }
            },
        )
    }

    private fun showUnsupported(message: String) {
        root.removeAllViews()
        val padding = (24 * resources.displayMetrics.density).roundToInt()
        root.addView(
            TextView(this).apply {
                text = message
                gravity = Gravity.CENTER
                textSize = 18f
                setTextColor(getColor(R.color.ink))
                setPadding(padding, padding, padding, padding)
            },
            FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT),
        )
        awaitingFirstRender = false
        root.post {
            try {
                reportFullyDrawn()
            } catch (error: SecurityException) {
                // As above.
            }
        }
    }

    // Commands from the page

    private fun pickDocument() {
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, PICKER_TYPES)
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(pick, REQUEST_OPEN)
        } catch (error: ActivityNotFoundException) {
            send(HostMessages.status(strings.getString(R.string.no_file_picker), "error"))
        }
    }

    /** Offers the same file to every other app that opens it, never to LeanDoc itself. */
    private fun openInAnotherApp() {
        val uri = source ?: return
        val type = try {
            contentResolver.getType(uri)
        } catch (error: Exception) {
            null
        } ?: ReaderAssets.PACKAGE_TYPE
        val view = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, type)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val chooser = Intent.createChooser(view, null)
            .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(ComponentName(this, MainActivity::class.java)))
        try {
            startActivity(chooser)
        } catch (error: RuntimeException) {
            // ActivityNotFoundException, or a SecurityException when this app
            // may not pass the grant on.
            send(HostMessages.status(strings.getString(R.string.no_other_app), "warning"))
        }
    }

    private fun followLink(href: String) {
        when (val action = LinkAction.forHref(href)) {
            is LinkAction.External -> try {
                startActivity(
                    Intent(Intent.ACTION_VIEW, Uri.parse(action.uri)).addCategory(Intent.CATEGORY_BROWSABLE),
                )
            } catch (error: ActivityNotFoundException) {
                send(HostMessages.status(strings.getString(R.string.no_app_for_link), "warning"))
            }
            is LinkAction.Refuse -> {
                val message = when (action.reason) {
                    LinkAction.Reason.SCHEME -> R.string.link_scheme_blocked
                    LinkAction.Reason.OTHER_FILE -> R.string.link_other_files
                }
                send(HostMessages.status(strings.getString(message), "warning"))
            }
            LinkAction.Ignore -> Unit
        }
    }

    // Sheets

    private fun setSheetOpen(open: Boolean) {
        sheetOpen = open
        if (Build.VERSION.SDK_INT >= 33) {
            val dispatcher = onBackInvokedDispatcher
            val registered = sheetBack as OnBackInvokedCallback?
            if (open && registered == null) {
                val callback = OnBackInvokedCallback { closeSheet() }
                dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
                sheetBack = callback
            } else if (!open && registered != null) {
                dispatcher.unregisterOnBackInvokedCallback(registered)
                sheetBack = null
            }
        }
    }

    private fun closeSheet() {
        // Closed here at once, so back never waits on a page that went away.
        setSheetOpen(false)
        send(HostMessages.closeSheet())
    }

    // Android 13 and later call the OnBackInvokedCallback registered in
    // setSheetOpen, never this; earlier versions call this, never that.
    @SuppressLint("GestureBackNavigation")
    @Deprecated("Back before Android 13; later versions use the callback in setSheetOpen.")
    override fun onBackPressed() {
        if (sheetOpen) {
            closeSheet()
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    // Language

    /**
     * The language Android picks for the app from the phone's languages, as
     * the page names it: "zh-CN" when values-zh-rCN applies (zh-CN, zh-SG,
     * zh-Hans, zh), "ja" when values-ja applies, "ru" when values-ru does, otherwise "en". The
     * activity's own resources are never given the chosen language, so they
     * keep following the phone.
     */
    private fun systemLanguage(): String = resources.getString(R.string.interface_language)

    private fun interfaceLanguage(): String = InterfaceLanguage.resolve(language, systemLanguage())

    /** Resources for the app's own strings in the chosen language, or the phone's. */
    private fun localized(): Resources {
        if (language == "system") return resources
        val config = Configuration(resources.configuration)
        config.setLocale(Locale.forLanguageTag(language))
        return createConfigurationContext(config).resources
    }

    private fun webViewNeeded(provider: String?): String =
        strings.getString(
            R.string.webview_needed,
            WebViewSupport.MINIMUM_MAJOR,
            WebViewSupport.found(provider) ?: strings.getString(R.string.webview_none),
        )

    // Window

    @Suppress("DEPRECATION")
    private fun layOutEdgeToEdge() {
        if (Build.VERSION.SDK_INT < 30) return
        // Android 15 and later always draw behind the bars; doing the same from
        // Android 11 keeps one code path for insets and the keyboard.
        window.setDecorFitsSystemWindows(false)
        root.setOnApplyWindowInsetsListener { view, insets ->
            val bars = insets.getInsets(
                WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime(),
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsets.CONSUMED
        }
    }

    private fun isNight(): Boolean =
        resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    @Suppress("DEPRECATION")
    private fun applyBarColors() {
        val colors = Themes.colors(theme, isNight())
        val dark = colors.dark
        val surface = colors.surface
        root.setBackgroundColor(surface)
        window.statusBarColor = surface
        window.navigationBarColor = surface
        if (Build.VERSION.SDK_INT >= 30) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        } else {
            val light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            val flags = window.decorView.systemUiVisibility
            window.decorView.systemUiVisibility = if (dark) flags and light.inv() else flags or light
        }
    }

    private fun versionName(): String = try {
        packageManager.getPackageInfo(packageName, 0).versionName ?: ""
    } catch (error: Exception) {
        ""
    }

    private fun isDebuggable() = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0

    private object ConsoleLog : WebChromeClient() {
        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            Log.d("LeanDocPage", "${message.messageLevel()} ${message.message()} (${message.lineNumber()})")
            return true
        }
    }

    private companion object {
        const val PREFERENCES = "reader"
        const val TIMING = "LeanDocTiming"
        const val KEY_THEME = "theme"
        const val KEY_VIEW = "view"
        const val KEY_PAGE_COLOR = "pageColor"
        const val KEY_LANGUAGE = "language"
        const val STATE_URI = "document"
        const val REQUEST_OPEN = 1


        val PICKER_TYPES = arrayOf(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
            "application/vnd.ms-word.document.macroenabled.12",
            "application/vnd.ms-word.template.macroenabled.12",
            "application/vnd.oasis.opendocument.text",
            "application/msword",
            "application/octet-stream",
        )
    }
}
