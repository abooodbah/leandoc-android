(function () {
  "use strict";

  var webView2Bridge = window.chrome && window.chrome.webview;
  var webKitBridge = window.webkit &&
    window.webkit.messageHandlers &&
    window.webkit.messageHandlers.leandoc;
  var Fixups = window.LeanDocFixups;
  var Wording = window.LeanDocText;
  var Strings = Wording && Wording.strings;
  var systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  var root = document.documentElement;
  var elements = {
    clearRecent: document.getElementById("clearRecent"),
    docBody: document.getElementById("docBody"),
    docScroller: document.getElementById("docScroller"),
    docStyles: document.getElementById("docStyles"),
    editorButton: document.getElementById("editorButton"),
    fidelityBar: document.getElementById("fidelityBar"),
    fidelityCollapse: document.getElementById("fidelityCollapse"),
    fidelityDetails: document.getElementById("fidelityDetails"),
    fidelityEditor: document.getElementById("fidelityEditor"),
    fidelityList: document.getElementById("fidelityList"),
    fidelityText: document.getElementById("fidelityText"),
    fileMeta: document.getElementById("fileMeta"),
    fileName: document.getElementById("fileName"),
    findCount: document.getElementById("findCount"),
    findInput: document.getElementById("findInput"),
    liveStatus: document.getElementById("liveStatus"),
    openButton: document.getElementById("openButton"),
    outline: document.getElementById("outline"),
    outlineList: document.getElementById("outlineList"),
    outlineToggle: document.getElementById("outlineToggle"),
    readerPane: document.getElementById("readerPane"),
    recentList: document.getElementById("recentList"),
    recentSection: document.getElementById("recentSection"),
    stateEditorButton: document.getElementById("stateEditorButton"),
    stateEyebrow: document.getElementById("stateEyebrow"),
    stateMessage: document.getElementById("stateMessage"),
    stateOpenButton: document.getElementById("stateOpenButton"),
    statePane: document.getElementById("statePane"),
    stateTitle: document.getElementById("stateTitle"),
    status: document.getElementById("statusToast"),
    tabStrip: document.getElementById("tabStrip"),
    settingsButton: document.getElementById("settingsButton"),
    settingsLanguage: document.getElementById("settingsLanguage"),
    settingsWebEditor: document.getElementById("settingsWebEditor"),
    settingsUpdateCheck: document.getElementById("settingsUpdateCheck"),
    settingsUpdates: document.getElementById("settingsUpdates"),
    settingsVersion: document.getElementById("settingsVersion"),
    updateBar: document.getElementById("updateBar"),
    updateCommand: document.getElementById("updateCommand"),
    updateCommandText: document.getElementById("updateCommandText"),
    updateDismiss: document.getElementById("updateDismiss"),
    updateOpen: document.getElementById("updateOpen"),
    updateText: document.getElementById("updateText"),
    firstRunPanel: document.getElementById("firstRunPanel"),
    firstRunUpdate: document.getElementById("firstRunUpdate"),
    firstRunDefault: document.getElementById("firstRunDefault"),
    firstRunUpdateCheck: document.getElementById("firstRunUpdateCheck"),
    firstRunDefaultApp: document.getElementById("firstRunDefaultApp"),
    firstRunSave: document.getElementById("firstRunSave"),
    firstRunLater: document.getElementById("firstRunLater"),
    firstRunNever: document.getElementById("firstRunNever"),
    settingsDefaultApp: document.getElementById("settingsDefaultApp"),
    settingsDefaultAppButton: document.getElementById("settingsDefaultAppButton"),
    settingsClose: document.getElementById("settingsClose"),
    settingsPlaces: document.getElementById("settingsPlaces"),
    settingsPlacesClear: document.getElementById("settingsPlacesClear"),
    settingsPanel: document.getElementById("settingsPanel"),
    settingsZoomFit: document.getElementById("settingsZoomFit"),
    settingsZoomIn: document.getElementById("settingsZoomIn"),
    settingsZoomOut: document.getElementById("settingsZoomOut"),
    settingsZoomReset: document.getElementById("settingsZoomReset"),
    settingsZoomValue: document.getElementById("settingsZoomValue"),
    shortcutList: document.getElementById("shortcutList"),
    themeButton: document.getElementById("themeButton"),
    themeLabel: document.getElementById("themeLabel"),
    themeSwatch: document.getElementById("themeSwatch"),
    viewPage: document.getElementById("viewPage"),
    viewReading: document.getElementById("viewReading"),
    zoomIn: document.getElementById("zoomIn"),
    zoomOut: document.getElementById("zoomOut"),
    zoomValue: document.getElementById("zoomValue")
  };

  var ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  var MAX_MATCHES = 5000;

  var host = { platform: "", version: "", editorKind: "", editorLabel: "", tabs: false };
  var isMac = /Mac/.test(navigator.platform || "");
  var currentTheme = "system";
  var currentView = "page";
  // The view the user chose (or the host saved). An OpenDocument file is
  // shown in the reading view without changing it.
  var userView = "page";
  var tabs = [];
  var activeTabId = null;
  var focusTabAfterRender = false;
  // The document on screen, or being prepared for the screen.
  var current = null;
  var displayed = false;
  var renderSerial = 0;
  // Only the active tab's package is kept, for view switches, with the
  // parsed model of each view it was shown in (see modelFor).
  var packageCache = null;
  var blobUrls = [];
  // Each title-page section's header and footer for its later pages (see
  // renderTitleChrome), by the section's index in Fixups.TITLE_SECTION.
  var titleChrome = [];
  var CHROME = "__ldChrome";
  var savedScroll = new Map();
  var collapsedBars = new Map();
  var announcedDocuments = new Set();
  var zoomMode = "auto";
  var zoomFactor = 1;
  var supportsZoom = !!(window.CSS && CSS.supports && CSS.supports("zoom", "2"));
  var outlineEntries = [];
  var currentOutlineIndex = -1;
  // The entry the reader jumped to stays current until the reader scrolls
  // (wheel, keys, pointer, touch) or the view moves more than half a screen
  // from the jump (find, a reload). Two headings close together would
  // otherwise highlight the second one right after a click on the first, and
  // pages that lay out lazily can nudge the position by themselves after a
  // jump, so an exact position cannot tell.
  var pinnedOutline = null;
  var search = { matches: [], index: -1, marks: false };
  // Find runs after a short pause in typing, as in LeanMark. Each search
  // walks the whole document and repaints every match: one search per key
  // held a 300-page report for up to 0.8 s after each key in WebKitGTK.
  // Enter, F3, and Escape act on a waiting search at once.
  var SEARCH_PAUSE_MS = 120;
  var searchTimer = 0;
  var toastTimer = 0;
  var scrollFrame = 0;
  var resizeTimer = 0;
  var RESIZE_SETTLE_MS = 150;
  var wheelTotal = 0;
  var settingsReturnFocus = null;
  // The interface language, from the tables in fidelity.js. A host opens
  // reader.html?lang=<language> so the first paint is already translated;
  // its host message then brings the saved setting and the system language.
  var languageSetting = "system";
  var hostSystemLanguage = "";
  var hostSavesLanguage = false;
  var language = startLanguage();
  // What the state pane, the line under the file name, and the recent list
  // show, kept so a change of language can write them again.
  var stateView = null;
  var identityView = null;
  var recentEntries = [];
  var hostEditorName = "";

  function startLanguage() {
    var requested = "";
    try {
      requested = new URLSearchParams(window.location.search).get("lang") || "";
    } catch (_error) {
      requested = "";
    }
    if (!Strings) {
      return "en";
    }
    return Strings.languages.indexOf(requested) >= 0
      ? requested
      : Strings.resolve("system", navigator.language);
  }

  function t(key, values) {
    if (!Strings) {
      return key === "status.rendererMissing" ? "LeanDoc could not load its document renderer." : key;
    }
    return Strings.text(language, key, values);
  }

  function post(message) {
    var text = JSON.stringify(message);
    try {
      if (webView2Bridge) {
        webView2Bridge.postMessage(text);
      } else if (webKitBridge) {
        webKitBridge.postMessage(text);
      }
    } catch (_error) {
      // A host that has gone away cannot be told anything.
    }
  }

  function idKey(id) {
    return id === null || id === undefined ? "" : String(id);
  }

  function sameId(left, right) {
    return idKey(left) !== "" && idKey(left) === idKey(right);
  }

  function now() {
    return window.performance && performance.now ? performance.now() : Date.now();
  }

  function modifier(event) {
    return isMac ? event.metaKey : event.ctrlKey;
  }

  function shortcut(text) {
    return isMac ? text.replace(/Ctrl\+/g, "Cmd+") : text;
  }

  function announce(message) {
    elements.liveStatus.textContent = "";
    window.setTimeout(function () {
      elements.liveStatus.textContent = message;
    }, 30);
  }

  function showStatus(message, tone) {
    window.clearTimeout(toastTimer);
    elements.status.textContent = message;
    elements.status.dataset.tone = tone === "warning" || tone === "error" ? tone : "info";
    elements.status.hidden = !message;
    toastTimer = window.setTimeout(function () {
      elements.status.hidden = true;
    }, tone === "warning" || tone === "error" ? 8000 : 5000);
  }

  function formatBytes(bytes) {
    var value = Number(bytes);
    if (!isFinite(value) || value <= 0) {
      return "";
    }
    if (value < 1024) {
      return value + " B";
    }
    if (value < 1024 * 1024) {
      return (value / 1024).toFixed(value < 10240 ? 1 : 0) + " KB";
    }
    return (value / (1024 * 1024)).toFixed(1) + " MB";
  }

  // Theme

  // The theme button's order, as in LeanMark. Dim and Dusk are the softer
  // dark themes.
  var THEMES = ["system", "light", "dark", "dim", "dusk"];
  // The page: white like paper (the default, as in 0.1), or the theme's
  // colours.
  var PAGE_COLORS = ["paper", "theme"];
  var currentPageColor = "paper";
  // Which web page the editor button opens when the host finds no desktop
  // editor: word or google. The host saves it and sends the matching label.
  var currentWebEditor = "word";
  // The colours the open document names (Fixups.colorPalette) and its theme
  // part's colours, for the page that follows a dark theme.
  var documentColors = { palette: [], theme: {} };
  var pageColorStyle = document.createElement("style");
  pageColorStyle.id = "pageColorStyle";
  document.head.appendChild(pageColorStyle);

  function applyTheme(theme) {
    currentTheme = THEMES.indexOf(theme) > 0 ? theme : "system";
    if (currentTheme === "system") {
      root.removeAttribute("data-theme");
    } else {
      root.setAttribute("data-theme", currentTheme);
    }
    // The dot has one fixed colour per theme (.theme-swatch in the CSS).
    elements.themeLabel.textContent = t("theme." + currentTheme);
    elements.themeSwatch.dataset.swatch = currentTheme;
    var name = themeDisplayName(currentTheme);
    elements.themeButton.setAttribute("aria-label", t("theme.buttonLabel", { name: name }));
    elements.themeButton.title = shortcut(t("theme.buttonTitle", { name: name }));
    updateSettingsPanel();
    updatePageColorStyle();
  }

  function applyPageColor(choice) {
    currentPageColor = PAGE_COLORS.indexOf(choice) > 0 ? choice : "paper";
    if (currentPageColor === "paper") {
      root.removeAttribute("data-page-color");
    } else {
      root.setAttribute("data-page-color", currentPageColor);
    }
    updateSettingsPanel();
    updatePageColorStyle();
  }

  function shownThemeIsDark() {
    return currentTheme === "dark" || currentTheme === "dim" || currentTheme === "dusk" ||
      (currentTheme === "system" && systemTheme.matches);
  }

  // A page that follows the theme takes the theme's canvas and text colours.
  // On a dark theme every colour the document names is mapped onto it
  // (Fixups.darkPageColor); on a light theme the document keeps its colours.
  // A paper page sets nothing, so it draws exactly the colours it named.
  function updatePageColorStyle() {
    if (currentPageColor !== "theme") {
      pageColorStyle.textContent = "";
      return;
    }
    var tokens = window.getComputedStyle(root);
    var paper = tokens.getPropertyValue("--canvas").trim();
    var ink = tokens.getPropertyValue("--text-primary").trim();
    var page = ["--ld-paper: " + paper, "--ld-ink: " + ink];
    var theme = [];
    if (shownThemeIsDark()) {
      documentColors.palette.forEach(function (entry, index) {
        page.push(Fixups.PAGE_COLOR_PREFIX + index + ": " +
          Fixups.darkPageColor(entry.color, entry.role, paper, ink));
      });
      Object.keys(documentColors.theme).forEach(function (name) {
        var value = String(documentColors.theme[name]);
        if (/^[a-z0-9]+$/i.test(name) && /^[0-9a-f]{6}$/i.test(value)) {
          theme.push("--docx-" + name + "-color: " + Fixups.darkPageColor("#" + value, "line", paper, ink));
        }
      });
    }
    pageColorStyle.textContent = "#docBody { " + page.join("; ") + "; }" +
      (theme.length ? " #docBody .docx { " + theme.join("; ") + "; }" : "");
  }

  // "Dusk", or "System (Dark)", so the name never depends on the dot's colour.
  function themeDisplayName(theme) {
    return theme === "system"
      ? t("theme.systemShown", { theme: t(systemTheme.matches ? "theme.dark" : "theme.light") })
      : t("theme." + theme);
  }

  function cycleTheme() {
    var next = THEMES[(THEMES.indexOf(currentTheme) + 1) % THEMES.length];
    applyTheme(next);
    post({ type: "setTheme", theme: next });
  }

  // Host details and the editor action

  function editorLabel() {
    return host.editorLabel;
  }

  function updateEditorButtons() {
    var label = editorLabel();
    [elements.editorButton, elements.fidelityEditor, elements.stateEditorButton]
      .forEach(function (button) {
        button.textContent = label;
      });
    elements.editorButton.hidden = !label;
    elements.editorButton.title = label ? shortcut(t("editor.title", { label: label })) : "";
    elements.fidelityEditor.hidden = !label;
    var fallback = elements.statePane.dataset.state === "fallback";
    elements.stateEditorButton.hidden = !label || !fallback;
    // On a fallback page the editor is the main way forward.
    elements.stateOpenButton.className = "button " +
      (fallback && label ? "button-secondary" : "button-primary");
  }

  function updateShortcutTitles() {
    elements.openButton.title = shortcut(t("open.title"));
    elements.settingsButton.title = shortcut(t("settings.buttonTitle"));
    elements.viewPage.title = pageViewUnavailable() ? t("view.pageWordOnly") : shortcut(t("view.pageTitle"));
    elements.viewReading.title = shortcut(t("view.readingTitle"));
    elements.zoomIn.title = shortcut(t("zoom.inTitle"));
    elements.zoomOut.title = shortcut(t("zoom.outTitle"));
    elements.findInput.title = shortcut(t("find.title"));
    applyTheme(currentTheme);
    updateEditorButtons();
    updateZoomLabel(effectiveZoom());
  }

  // The update check (docs/update-check.md). The host sends updateCheck
  // only where the check exists (not in a Store install), and an update
  // message only when the check is on and found a newer release.
  var updateCheck = { available: false, enabled: false };
  var pendingUpdate = null;
  var VERSION_PATTERN = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

  function receiveUpdateCheck(data) {
    var check = data && typeof data.updateCheck === "object" ? data.updateCheck : null;
    updateCheck.available = !!check && check.available === true;
    updateCheck.enabled = updateCheck.available && check.enabled === true;
    elements.settingsUpdates.hidden = !updateCheck.available;
    elements.settingsUpdateCheck.checked = updateCheck.enabled;
    if (!updateCheck.enabled) {
      forgetUpdate();
    } else {
      dropFirstRunUpdatePart();
    }
  }

  // With the check off there is no notice, whatever a check found earlier.
  function forgetUpdate() {
    if (pendingUpdate) {
      pendingUpdate = null;
      renderUpdate();
    }
  }

  function renderVersion() {
    elements.settingsVersion.hidden = !VERSION_PATTERN.test(host.version);
    elements.settingsVersion.textContent = elements.settingsVersion.hidden
      ? "" : t("settings.version", { version: host.version });
  }

  function receiveUpdate(data) {
    var version = typeof data.version === "string" ? data.version : "";
    if (!VERSION_PATTERN.test(version) || !updateCheck.enabled) {
      return;
    }
    var command = typeof data.command === "string" && data.command.length <= 80 ? data.command : "";
    var announceIt = !pendingUpdate || pendingUpdate.version !== version;
    pendingUpdate = { version: version, command: command };
    renderUpdate();
    if (announceIt) {
      announce(t("update.available", { version: version }));
    }
  }

  function renderUpdate() {
    elements.updateBar.hidden = !pendingUpdate;
    if (!pendingUpdate) {
      return;
    }
    elements.updateText.textContent = t("update.available", { version: pendingUpdate.version });
    elements.updateCommand.hidden = !pendingUpdate.command;
    elements.updateCommandText.textContent = pendingUpdate.command;
    elements.updateOpen.hidden = !!pendingUpdate.command;
    placeSettingsPanel();
  }

  function dismissUpdate() {
    if (!pendingUpdate) {
      return;
    }
    var hadFocus = elements.updateBar.contains(document.activeElement);
    post({ type: "dismissUpdate", version: pendingUpdate.version });
    pendingUpdate = null;
    renderUpdate();
    if (hadFocus) {
      elements.settingsButton.focus({ preventScroll: true });
    }
  }

  // The default app button and the first-run panel. The host offers the
  // button only where LeanDoc is registered for Word documents, and sends
  // firstRun once, after the first page; the page never takes the focus for
  // it and posts the answer. Only Save applies the ticked choices.
  var defaultAppAvailable = false;
  var firstRunState = "none";

  function receiveDefaultApp(data) {
    defaultAppAvailable = !!data.defaultApp && typeof data.defaultApp === "object" &&
      data.defaultApp.available === true;
    elements.settingsDefaultApp.hidden = !defaultAppAvailable;
  }

  // The update part only asks to turn the check on, so it is left out
  // while the check is on: unticked there, it would contradict Settings.
  function receiveFirstRun(data) {
    if (firstRunState !== "none") {
      return;
    }
    var updatePart = data.updateCheck === true && updateCheck.available && !updateCheck.enabled;
    var defaultPart = data.defaultApp === true && defaultAppAvailable;
    if (!updatePart && !defaultPart) {
      return;
    }
    firstRunState = "showing";
    elements.firstRunUpdate.hidden = !updatePart;
    elements.firstRunDefault.hidden = !defaultPart;
    elements.firstRunUpdateCheck.checked = false;
    elements.firstRunDefaultApp.checked = false;
    elements.firstRunPanel.hidden = false;
    placeSettingsPanel();
    announce(t("first.announce"));
  }

  function answerFirstRun(choice) {
    if (firstRunState !== "showing") {
      return;
    }
    firstRunState = "answered";
    if (choice === "save") {
      if (!elements.firstRunUpdate.hidden && elements.firstRunUpdateCheck.checked) {
        updateCheck.enabled = true;
        elements.settingsUpdateCheck.checked = true;
        post({ type: "setUpdateCheck", enabled: true });
      }
      if (!elements.firstRunDefault.hidden && elements.firstRunDefaultApp.checked) {
        post({ type: "openDefaultApps" });
      }
    }
    post({ type: "firstRunAnswer", choice: choice });
    closeFirstRun();
  }

  function closeFirstRun() {
    var hadFocus = elements.firstRunPanel.contains(document.activeElement);
    elements.firstRunPanel.hidden = true;
    placeSettingsPanel();
    if (hadFocus) {
      elements.settingsButton.focus({ preventScroll: true });
    }
  }

  // The update check was turned on while the panel is open, in Settings or
  // by another process: the update part has nothing left to ask. A panel
  // left with nothing to ask closes, with no answer to post.
  function dropFirstRunUpdatePart() {
    if (firstRunState !== "showing" || elements.firstRunUpdate.hidden) {
      return;
    }
    if (elements.firstRunDefault.hidden) {
      firstRunState = "closed";
      closeFirstRun();
      return;
    }
    var hadFocus = elements.firstRunUpdate.contains(document.activeElement);
    elements.firstRunUpdate.hidden = true;
    elements.firstRunUpdateCheck.checked = false;
    placeSettingsPanel();
    if (hadFocus) {
      elements.firstRunDefaultApp.focus({ preventScroll: true });
    }
  }

  function receiveHost(data) {
    host.platform = String(data.platform || "");
    host.version = String(data.version || "");
    renderVersion();
    receiveUpdateCheck(data);
    receiveDefaultApp(data);
    var editor = data.editor && typeof data.editor === "object" ? data.editor : {};
    host.editorKind = String(editor.kind || "");
    hostEditorName = typeof editor.label === "string" ? editor.label : "";
    host.editorLabel = Wording.editorActionLabel(hostEditorName, language);
    host.tabs = data.tabs === true;
    hostKeepsPlaces = data.places === true;
    elements.settingsPlaces.hidden = !hostKeepsPlaces;
    // A host that saves the web editor sends the setting; an older one sends
    // none and the page offers no choice that could not be saved.
    elements.settingsWebEditor.hidden = typeof data.webEditor !== "string";
    currentWebEditor = data.webEditor === "google" ? "google" : "word";
    isMac = host.platform === "macos" || (!host.platform && isMac);
    root.dataset.platform = host.platform;
    // A host that saves the language sends the setting and the system
    // language. An older one sends neither: the page keeps the language it
    // started in and offers no choice that could not be saved.
    hostSavesLanguage = typeof data.language === "string";
    elements.settingsLanguage.hidden = !hostSavesLanguage;
    if (hostSavesLanguage && Strings) {
      languageSetting = Strings.normalizeSetting(data.language);
      hostSystemLanguage = typeof data.systemLanguage === "string" ? data.systemLanguage : "";
      var shown = Strings.resolve(languageSetting, systemLanguageTag());
      if (shown !== language) {
        language = shown;
        translatePage();
        return;
      }
    }
    updateShortcutTitles();
    renderTabs();
    updateSettingsPanel();
  }

  function systemLanguageTag() {
    return hostSystemLanguage || navigator.language || "";
  }

  function chooseLanguage(setting) {
    if (!Strings) {
      return;
    }
    languageSetting = Strings.normalizeSetting(setting);
    post({ type: "setLanguage", language: languageSetting });
    var shown = Strings.resolve(languageSetting, systemLanguageTag());
    if (shown !== language) {
      language = shown;
      translatePage();
    }
  }

  // The strings reader.html marks with data-i18n and data-i18n-<attribute>.
  // At start this is all a non-English page needs: nothing else is drawn yet,
  // and start-up writes the theme, titles, and zoom label after it.
  function translateMarked() {
    root.lang = language;
    document.querySelectorAll("[data-i18n]").forEach(function (node) {
      node.textContent = t(node.getAttribute("data-i18n"));
    });
    ["title", "aria-label", "placeholder"].forEach(function (name) {
      document.querySelectorAll("[data-i18n-" + name + "]").forEach(function (node) {
        node.setAttribute(name, t(node.getAttribute("data-i18n-" + name)));
      });
    });
  }

  // Writes every string on the page in the current language: the marked
  // strings of reader.html, then everything the page wrote itself. It runs
  // at start only when the language is not English, and on each change.
  function translatePage() {
    translateMarked();
    host.editorLabel = Wording ? Wording.editorActionLabel(hostEditorName, language) : "";
    updateShortcutTitles();
    renderStateText();
    renderIdentity();
    renderRecent(recentEntries);
    labelOutlineToggle();
    labelFidelityDetails();
    if (current && !current.fallback && displayed) {
      updateFidelity(false);
    }
    elements.docBody.querySelectorAll('a[data-ld-link="none"]').forEach(function (link) {
      link.setAttribute("title", t("link.blocked"));
    });
    outlineEntries.forEach(function (entry) {
      if (!entry.text && entry.link) {
        entry.link.textContent = t("outline.untitled");
      }
    });
    renderTabs();
    if (!elements.settingsPanel.hidden) {
      renderShortcutList();
    }
    updateSettingsPanel();
    renderVersion();
    renderUpdate();
  }

  function openInEditor() {
    var tab = current ? current.tab : activeTabId;
    post({ type: "openInEditor", tab: tab === undefined ? null : tab });
  }

  // Scroll position

  function scrollRatio() {
    var scroller = elements.docScroller;
    var available = scroller.scrollHeight - scroller.clientHeight;
    return available > 0 ? scroller.scrollTop / available : 0;
  }

  function scrollToRatio(ratio) {
    var scroller = elements.docScroller;
    var available = scroller.scrollHeight - scroller.clientHeight;
    scroller.scrollTop = Math.max(0, available * (ratio || 0));
  }

  // Reading places (SPEC 5.4)
  //
  // A place is a paragraph, by the core's index, and a character in it: the
  // start of the first whole line in the window. Both views and every window
  // size have that character, and pages laid out late do not move it, which
  // a height in pixels or a share of the document's height would not survive.
  // The host keeps the place of a file that is closed ("place" messages); the
  // page itself keeps those of its tabs, with the pixels the line sat below
  // the window's top.
  var PLACE = /^v1;(\d{1,8});(\d{1,8});([0-9a-f]{8})$/;
  var PLACE_PAUSE_MS = 400;
  var hostKeepsPlaces = false;
  var placeTimer = 0;
  // Where the last scroll or render left the window. Engines also send a
  // scroll event when only the layout changed; that is not the reader's.
  var lastTop = 0;
  // The position the render in progress goes to.
  var pendingPosition = null;
  // The position shown last by a render. While it is `active` the page
  // returns to it whenever the layout around it changes; the first input or
  // scroll of the reader's own ends that. Until the page is scrolled it is
  // still the current position, so switching views back and forth does not
  // creep from line start to line start.
  var held = null;
  var heldObserver = null;

  // FNV-1a over a paragraph's text, to find it again in an edited file.
  function placeHash(text) {
    var hash = 0x811c9dc5;
    for (var index = 0; index < text.length; index += 1) {
      hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    }
    return ("0000000" + (hash >>> 0).toString(16)).slice(-8);
  }

  // A host's place text as a position, or null when it is not one.
  function hostPosition(place, match) {
    var fields = PLACE.exec(String(place || ""));
    if (!fields) {
      return null;
    }
    return {
      place: { index: Number(fields[1]), offset: Number(fields[2]), hash: fields[3] },
      match: match === "content" || match === "path" ? match : "name"
    };
  }

  function placeText(place) {
    return "v1;" + place.index + ";" + place.offset + ";" + place.hash;
  }

  function paragraphIndex(paragraph) {
    var match = /(?:^|\s)ld-pi-(\d+)(?:\s|$)/.exec(paragraph.className);
    return match ? Number(match[1]) : -1;
  }

  // A paragraph split over pages, in order: every part has its index. A
  // table's header row repeated on later pages is not the paragraph.
  function paragraphParts(index) {
    return Array.prototype.filter.call(elements.docBody.querySelectorAll("p.ld-pi-" + index), function (part) {
      return !part.closest("[data-ld-repeated]");
    });
  }

  function textNodes(paragraph) {
    var walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    var nodes = [];
    while (walker.nextNode()) {
      nodes.push(walker.currentNode);
    }
    return nodes;
  }

  function placeHashOf(parts) {
    return placeHash(Fixups.normalizeText(parts.map(function (part) {
      return part.textContent;
    }).join("")));
  }

  // The box of the first drawn character at or after `offset`, or null.
  function characterBox(nodes, offset) {
    var range = document.createRange();
    for (var index = 0; index < nodes.length; index += 1) {
      var length = nodes[index].length;
      for (; offset < length; offset += 1) {
        range.setStart(nodes[index], offset);
        range.setEnd(nodes[index], offset + 1);
        var rects = range.getClientRects();
        if (rects.length) {
          return rects[0];
        }
      }
      offset -= length;
    }
    return null;
  }

  // Engines from before CSS zoom was standardized give the boxes inside the
  // zoomed pages in unzoomed pixels.
  function boxScale() {
    var wrapper = elements.docBody.querySelector(".docx-wrapper");
    var inside = wrapper ? wrapper.getBoundingClientRect().height : 0;
    var scale = inside > 0 && supportsZoom ? elements.docBody.getBoundingClientRect().height / inside : 1;
    return Math.abs(scale - 1) < 0.02 ? 1 : scale;
  }

  // Where a place's line is, in window pixels, or null.
  function placeTop(parts, offset) {
    if (!parts.length) {
      return null;
    }
    var box = null;
    if (offset > 0) {
      var nodes = [].concat.apply([], parts.map(textNodes));
      var length = nodes.reduce(function (sum, node) { return sum + node.length; }, 0);
      box = characterBox(nodes, Math.min(offset, Math.max(0, length - 1)));
    }
    return (box || parts[0].getBoundingClientRect()).top * boxScale();
  }

  // The first character of `part` whose line starts at or below `top`, or -1.
  function firstCharacterBelow(part, top, scale) {
    if (part.getBoundingClientRect().top * scale >= top) {
      return 0;
    }
    var nodes = textNodes(part);
    var low = 0;
    var high = nodes.reduce(function (sum, node) { return sum + node.length; }, 0);
    var length = high;
    while (low < high) {
      var middle = (low + high) >> 1;
      var box = characterBox(nodes, middle);
      if (box && box.top * scale < top) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low < length && characterBox(nodes, low) ? low : -1;
  }

  // The place at the top of the window: { place, delta }, or null for a
  // document without indexed paragraphs.
  function placeInWindow() {
    var scroller = elements.docScroller;
    if (scroller.scrollTop <= 1) {
      return { place: { index: 0, offset: 0, hash: "00000000" }, delta: 0 };
    }
    var top = scroller.getBoundingClientRect().top;
    var scale = boxScale();
    var pages = elements.docBody.querySelectorAll(".docx-wrapper > section.docx");
    var low = 0;
    var high = pages.length;
    while (low < high) {
      var middle = (low + high) >> 1;
      if (pages[middle].getBoundingClientRect().bottom * scale > top + 1) {
        high = middle;
      } else {
        low = middle + 1;
      }
    }
    var first = null;
    for (var page = low; page < pages.length && page < low + 4; page += 1) {
      var paragraphs = pages[page].querySelectorAll("article p.ld-p");
      for (var index = 0; index < paragraphs.length; index += 1) {
        var paragraph = paragraphs[index];
        var box = paragraph.getBoundingClientRect();
        if (box.bottom * scale <= top + 1 || !box.height || paragraphIndex(paragraph) < 0 ||
            paragraph.closest("[data-ld-repeated]")) {
          continue;
        }
        first = first || paragraph;
        if (box.top * scale > top + scroller.clientHeight) {
          // Nothing starts in the window: a picture or a cell fills it.
          return placeOf(first, 0, top);
        }
        var offset = /\S/.test(paragraph.textContent) ? firstCharacterBelow(paragraph, top - 1.5, scale) : -1;
        if (offset >= 0) {
          return placeOf(paragraph, offset, top);
        }
      }
    }
    return first && placeOf(first, 0, top);
  }

  function placeOf(paragraph, offset, top) {
    var index = paragraphIndex(paragraph);
    var parts = paragraphParts(index);
    parts.slice(0, parts.indexOf(paragraph)).forEach(function (part) {
      offset += part.textContent.length;
    });
    return {
      place: { index: index, offset: offset, hash: placeHashOf(parts) },
      delta: placeTop(parts, offset) - top
    };
  }

  function documentLoading() {
    return elements.docBody.getAttribute("aria-busy") === "true";
  }

  // The position to come back to after a view switch, a reload, or another
  // tab. The share of the height is for a document without places.
  function currentPosition() {
    if (documentLoading()) {
      return pendingPosition;
    }
    if (held && Math.abs(elements.docScroller.scrollTop - held.scrollTop) < 2) {
      return held.position;
    }
    var found = placeInWindow();
    return {
      place: found && found.place,
      delta: found ? found.delta : 0,
      view: root.dataset.view,
      ratio: scrollRatio(),
      match: "page"
    };
  }

  // The paragraph and character to show for a position in the pages about to
  // be attached: { index, offset, delta, page }, or null for the top of the
  // document. A file with the content the place was saved for has the
  // paragraph at its index. In any other the paragraph with the same text
  // counts, the nearest to that index; when it is gone, the index itself,
  // or the document's end. Under the same name alone (Android) it may be
  // another document, and without that text it opens at its top.
  function resolvePosition(position, pages) {
    var place = position && position.place;
    if (!place || (!place.index && !place.offset)) {
      return null;
    }
    var found = [];
    pages.forEach(function (page) {
      page.querySelectorAll("article p.ld-p").forEach(function (paragraph) {
        var index = paragraphIndex(paragraph);
        var last = found[found.length - 1];
        if (last && last.index === index) {
          last.parts.push(paragraph);
        } else if (index >= 0) {
          found.push({ index: index, page: page, parts: [paragraph] });
        }
      });
    });
    if (!found.length) {
      return null;
    }
    var near = 0;
    while (near + 1 < found.length && found[near + 1].index <= place.index) {
      near += 1;
    }
    var chosen = found[near];
    if (position.match !== "content") {
      var same = null;
      for (var step = 0; !same && step < found.length; step += 1) {
        same = [found[near - step], found[near + step]].filter(function (entry) {
          return entry && placeHashOf(entry.parts) === place.hash;
        })[0] || null;
      }
      if (!same && position.match === "name") {
        return null;
      }
      chosen = same || chosen;
    }
    return {
      index: chosen.index,
      offset: place.offset,
      delta: position.view === currentView ? position.delta || 0 : 0,
      page: pages.indexOf(chosen.page)
    };
  }

  // Shows a resolved position and holds it.
  function holdPosition(position, resolved) {
    held = { position: position, target: resolved, parts: paragraphParts(resolved.index), active: true, scrollTop: 0, height: 0 };
    showHeld();
    if (!heldObserver && typeof ResizeObserver === "function") {
      heldObserver = new ResizeObserver(function () {
        if (held && held.active) {
          showHeld();
        }
      });
      heldObserver.observe(elements.docBody);
      heldObserver.observe(elements.docScroller);
    }
  }

  function showHeld() {
    var scroller = elements.docScroller;
    var top = placeTop(held.parts, held.target.offset);
    if (top !== null) {
      scroller.scrollTop += top - scroller.getBoundingClientRect().top - held.target.delta;
    }
    held.scrollTop = scroller.scrollTop;
    held.height = scroller.scrollHeight;
  }

  function releaseHeld() {
    if (held) {
      held.active = false;
    }
  }

  function positionScrolled() {
    var top = elements.docScroller.scrollTop;
    if (Math.abs(top - lastTop) < 2) {
      return;
    }
    lastTop = top;
    if (held) {
      if (Math.abs(elements.docScroller.scrollTop - held.scrollTop) < 2) {
        return;
      }
      if (held.active && elements.docScroller.scrollHeight !== held.height) {
        showHeld();
        return;
      }
      held = null;
    }
    schedulePlace();
  }

  function schedulePlace() {
    if (!hostKeepsPlaces || !displayed) {
      return;
    }
    window.clearTimeout(placeTimer);
    placeTimer = window.setTimeout(savePlace, PLACE_PAUSE_MS);
  }

  function savePlace() {
    window.clearTimeout(placeTimer);
    placeTimer = 0;
    if (!displayed || !current || current.fallback || documentLoading()) {
      return;
    }
    var position = currentPosition();
    var text = position.place ? placeText(position.place) : "";
    if (text && text !== current.savedPlace) {
      current.savedPlace = text;
      post({ type: "place", tab: current.tab, generation: current.generation, place: text });
    }
  }

  // Before the document goes: a place that waits for the scrolling to stop.
  function flushPlace() {
    if (placeTimer) {
      savePlace();
    }
  }

  function clearPlaces() {
    window.clearTimeout(placeTimer);
    placeTimer = 0;
    post({ type: "clearPlaces" });
  }

  function receivePlacesCleared(data) {
    if (current) {
      current.savedPlace = "";
    }
    if (data.ok === false) {
      showStatus(t("places.clearFailed"), "error");
    } else {
      showStatus(t("places.cleared"), "info");
    }
  }

  // Empty state and fallback pages

  function clearDocument() {
    renderSerial += 1;
    packageCache = null;
    held = null;
    pendingPosition = null;
    clearSearch();
    revokeBlobUrls(blobUrls);
    blobUrls = [];
    stopMatchingNear();
    elements.docStyles.replaceChildren();
    elements.docBody.replaceChildren();
    elements.docBody.setAttribute("aria-busy", "false");
    outlineEntries = [];
    elements.outlineList.replaceChildren();
    elements.outline.hidden = true;
    elements.fidelityBar.hidden = true;
  }

  function setControlsEnabled(enabled) {
    elements.findInput.disabled = !enabled;
    elements.viewPage.disabled = !enabled;
    elements.viewReading.disabled = !enabled;
    elements.zoomIn.disabled = !enabled;
    elements.zoomOut.disabled = !enabled;
    elements.zoomValue.disabled = !enabled;
    elements.settingsZoomFit.disabled = !enabled;
    elements.settingsZoomReset.disabled = !enabled;
    elements.settingsZoomIn.disabled = !enabled;
    elements.settingsZoomOut.disabled = !enabled;
    elements.settingsPanel.querySelectorAll('input[name="settings-view"]').forEach(function (input) {
      input.disabled = !enabled || (input.value === "page" && pageViewUnavailable());
    });
    if (enabled) {
      updateZoomLabel(effectiveZoom());
    }
  }

  // texts() gives { eyebrow, title, message } in the current language.
  function showState(kind, texts) {
    displayed = false;
    elements.readerPane.hidden = true;
    elements.statePane.hidden = false;
    elements.statePane.dataset.state = kind;
    stateView = { kind: kind, texts: texts };
    renderStateText();
    root.removeAttribute("data-has-document");
    elements.recentSection.hidden = kind !== "empty" ||
      !elements.recentList.childElementCount;
    setControlsEnabled(false);
    updateEditorButtons();
    root.dataset.renderState = kind;
  }

  function renderStateText() {
    if (!stateView) {
      return;
    }
    var texts = stateView.texts();
    elements.stateEyebrow.textContent = texts.eyebrow;
    elements.stateTitle.textContent = texts.title;
    elements.stateMessage.textContent = texts.message;
    elements.stateOpenButton.textContent = t(stateView.kind === "fallback"
      ? "fallback.openButton"
      : "empty.openButton");
  }

  // The file name, and the line under it. An empty name is "Untitled", or
  // LeanDoc itself when no document is open; meta() gives the line in the
  // current language.
  function setIdentity(name, meta, path, untitled) {
    identityView = { name: name || "", meta: meta, path: path || "", untitled: untitled !== false };
    renderIdentity();
  }

  function renderIdentity() {
    if (!identityView) {
      return;
    }
    var name = identityView.name || (identityView.untitled ? t("identity.untitled") : "");
    elements.fileName.textContent = name || "LeanDoc";
    elements.fileName.title = identityView.path;
    elements.fileMeta.textContent = identityView.meta() || "";
    document.title = name ? name + " · LeanDoc" : "LeanDoc";
  }

  function renderRecent(recent) {
    recentEntries = Array.isArray(recent) ? recent.slice(0, 10) : [];
    var fragment = document.createDocumentFragment();
    recentEntries.forEach(function (entry) {
      var path = entry && typeof entry.path === "string" ? entry.path : "";
      if (!path) {
        return;
      }
      var name = entry.name ? String(entry.name) : path.split(/[\\/]/).pop();
      var item = document.createElement("li");
      var button = document.createElement("button");
      button.type = "button";
      button.className = "recent-item";
      button.dataset.path = path;
      // A host may name entries by an opaque id (Linux does, so a file name
      // that is not valid UTF-8 still opens); it is posted back as given.
      if (entry.id !== undefined && entry.id !== null && String(entry.id) !== "") {
        button.dataset.recentId = String(entry.id);
      }
      button.setAttribute("aria-label", t("recent.itemLabel", { name: name, path: path }));
      var nameNode = document.createElement("span");
      nameNode.className = "recent-name";
      nameNode.textContent = name;
      var pathNode = document.createElement("span");
      pathNode.className = "recent-path";
      pathNode.textContent = path;
      button.append(nameNode, pathNode);
      item.appendChild(button);
      fragment.appendChild(item);
    });
    elements.recentList.replaceChildren(fragment);
  }

  function receiveEmpty(data) {
    flushPlace();
    clearDocument();
    current = null;
    applyDocumentView();
    renderRecent(data.recent);
    setIdentity("", function () {
      return t("app.tagline");
    }, "", false);
    showState("empty", function () {
      return { eyebrow: "LeanDoc", title: t("empty.title"), message: t("empty.message") };
    });
  }

  function receiveFallback(data) {
    flushPlace();
    if (displayed && current && !sameId(current.tab, data.tab)) {
      savedScroll.set(idKey(current.tab), currentPosition());
    }
    clearDocument();
    var report = data.report && typeof data.report === "object" ? data.report : {};
    current = {
      tab: data.tab,
      generation: data.generation,
      fileName: String(data.fileName || ""),
      displayPath: String(data.displayPath || ""),
      report: report,
      fallback: true
    };
    applyDocumentView();
    var info = Wording.describeFallback(report, language);
    var fallback = current;
    setIdentity(fallback.fileName, notShown, fallback.displayPath);
    showState("fallback", function () {
      var shown = Wording.describeFallback(fallback.report, language);
      return { eyebrow: shown.title, title: fallback.fileName || t("identity.untitled"), message: shown.message };
    });
    elements.statePane.dataset.code = info.code;
  }

  function notShown() {
    return t("identity.notShown");
  }

  function showRenderFailure() {
    var name = current ? current.fileName : "";
    clearDocument();
    if (current) {
      current.fallback = true;
    }
    setIdentity(name, notShown, current ? current.displayPath : "");
    showState("fallback", function () {
      return {
        eyebrow: t("fallback.notShownTitle"),
        title: name || t("identity.untitled"),
        message: t("fallback.layoutFailed")
      };
    });
    elements.statePane.dataset.code = "render-failed";
    root.dataset.renderState = "failed";
  }

  // Rendering

  function renderOptions() {
    var reading = currentView === "reading";
    return {
      className: "docx",
      inWrapper: true,
      hideWrapperOnPrint: false,
      ignoreWidth: reading,
      ignoreHeight: reading,
      ignoreFonts: true,
      breakPages: !reading,
      ignoreLastRenderedPageBreak: false,
      // LeanDoc sizes tabs itself (setTabStops); docx-preview's experimental
      // tabs changed widths half a second after the pages were split.
      experimental: false,
      trimXmlDeclaration: true,
      renderHeaders: !reading,
      renderFooters: !reading,
      renderFootnotes: true,
      renderEndnotes: true,
      renderComments: false,
      renderChanges: false,
      renderAltChunks: false,
      useBase64URL: false,
      keepOrigin: true,
      debug: false
    };
  }

  function fetchPackage(url) {
    var target;
    try {
      target = new URL(String(url || ""), window.location.href);
    } catch (_error) {
      return Promise.reject(new Error("The package address is not valid."));
    }
    if (target.origin !== window.location.origin) {
      return Promise.reject(new Error("The package is not on the reader's origin."));
    }
    return fetch(target.href, { cache: "no-store", credentials: "same-origin" })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("The package could not be loaded (" + response.status + ").");
        }
        return response.arrayBuffer();
      });
  }

  function collectBlobUrls(nodes) {
    var found = [];
    function add(value) {
      if (typeof value === "string" && value.indexOf("blob:") === 0 &&
          found.indexOf(value) < 0) {
        found.push(value);
      }
    }
    nodes.forEach(function (node) {
      if (node.nodeName === "STYLE") {
        (node.textContent.match(/blob:[^)"'\s]+/g) || []).forEach(add);
      } else if (node.querySelectorAll) {
        node.querySelectorAll("img[src], image").forEach(function (image) {
          add(image.getAttribute("src") || image.getAttribute("href") ||
            image.getAttribute("xlink:href"));
        });
      }
    });
    return found;
  }

  function revokeBlobUrls(urls) {
    urls.forEach(function (url) {
      try {
        URL.revokeObjectURL(url);
      } catch (_error) {
        // Already released.
      }
    });
  }

  function receiveDocument(data) {
    var report = data.report && typeof data.report === "object" ? data.report : {};
    if (report.ok === false) {
      receiveFallback(data);
      return;
    }
    var sameTab = !!current && sameId(current.tab, data.tab);
    // Android has one tab and no paths; there a new generation is a new file.
    var sameFile = sameTab && (data.displayPath
      ? current.displayPath === String(data.displayPath)
      : sameId(current.generation, data.generation));
    // A document shown before in this window comes back to where it was here;
    // the host's saved place is for one opened anew.
    flushPlace();
    var position = null;
    if (displayed && current && !sameTab) {
      savedScroll.set(idKey(current.tab), currentPosition());
    }
    if (sameFile && displayed) {
      position = currentPosition();
    } else if (!sameTab && savedScroll.has(idKey(data.tab))) {
      position = savedScroll.get(idKey(data.tab));
      savedScroll.delete(idKey(data.tab));
    } else {
      position = hostPosition(data.place, data.placeMatch);
    }
    held = null;

    renderSerial += 1;
    var serial = renderSerial;
    var started = now();
    packageCache = null;
    current = {
      tab: data.tab,
      generation: data.generation,
      fileName: String(data.fileName || ""),
      displayPath: String(data.displayPath || ""),
      packageUrl: String(data.packageUrl || ""),
      report: report,
      pages: 0,
      fallback: false
    };
    applyDocumentView();
    var size = formatBytes(report.sourceBytes);
    setIdentity(current.fileName, function () {
      return (size ? size + " · " : "") + t("identity.opening");
    }, current.displayPath);
    root.dataset.renderState = "loading";
    elements.docBody.setAttribute("aria-busy", "true");

    var expected = current;
    if (hasEquations(report)) {
      loadMath();
    }
    fetchPackage(current.packageUrl).then(function (buffer) {
      if (serial !== renderSerial) {
        return null;
      }
      packageCache = {
        tab: expected.tab, generation: expected.generation, buffer: buffer, models: {},
        equations: hasEquations(expected.report)
      };
      return renderPackage(serial, position, started, true);
    }).catch(function (error) {
      if (serial === renderSerial) {
        failRender(expected, error);
      }
    });
  }

  function failRender(expected, error) {
    var message = error && error.message ? String(error.message) : "Unknown error.";
    post({
      type: "renderFailed",
      tab: expected.tab,
      generation: expected.generation,
      message: message.slice(0, 500)
    });
    showRenderFailure();
  }

  // Parses into docx-preview's model, applies LeanDoc's model fixes, renders
  // detached nodes, and attaches them only if no newer request arrived.
  // Lets the page handle input and paint between the long steps of a render,
  // so the window stays responsive while a long document loads (P-04).
  function yieldToPage() {
    return new Promise(function (resolve) {
      window.setTimeout(resolve, 0);
    });
  }

  // Equations are drawn by assets/math.js (window.LeanDocMath), which the
  // page loads only for a document whose report counts any: a document
  // without an equation never fetches or runs it.
  var mathScript = null;

  function hasEquations(report) {
    return Number(report && report.equations) > 0;
  }

  function loadMath() {
    if (window.LeanDocMath) {
      return Promise.resolve(window.LeanDocMath);
    }
    if (!mathScript) {
      mathScript = new Promise(function (resolve) {
        var script = document.createElement("script");
        script.src = "/math.js";
        script.onload = function () {
          if (window.LeanDocMath) {
            document.addEventListener("copy", copyEquations);
          }
          resolve(window.LeanDocMath || null);
        };
        // Without it each equation keeps its "[Equation]" text.
        script.onerror = function () {
          mathScript = null;
          resolve(null);
        };
        document.head.appendChild(script);
      });
    }
    return mathScript;
  }

  // A selection that holds an equation copies its characters, not the
  // web view's line per MathML token (LeanDocMath.selectionText).
  function copyEquations(event) {
    // Once loaded, the listener stays; it returns at once for a document
    // without equations.
    if (!packageCache || !packageCache.equations) {
      return;
    }
    var selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed || !event.clipboardData) {
      return;
    }
    var range = selection.getRangeAt(0);
    var text = window.LeanDocMath.selectionText(range);
    if (text === null) {
      return;
    }
    var holder = document.createElement("div");
    holder.appendChild(range.cloneContents());
    event.clipboardData.setData("text/plain", text);
    event.clipboardData.setData("text/html", holder.innerHTML);
    event.preventDefault();
  }

  // An equation the core handed over but the page could not draw (the
  // equation code did not load or failed, or the equation was too large)
  // keeps its "[Equation]" marker: a carrier run docx-preview rendered with
  // its style, or a placeholder left in place. The fidelity bar counts each
  // one as not displayed, so the bar stays true. A header's or footer's
  // copy on every page counts once.
  // The page keeps a document id as data-ld-anchor (prepareDocumentDom).
  function countMissedEquations() {
    var seen = new Set();
    elements.docBody.querySelectorAll('[data-ld-anchor^="ld-math-"], [data-ld-anchor^="ld-eq-"]')
      .forEach(function (node) {
        seen.add(node.getAttribute("data-ld-anchor"));
      });
    return seen.size;
  }

  // Each carrier run the page did not turn into a placeholder (the
  // equation code did not load, or refused that equation) gets an id of its
  // part and number. Carrier numbers restart in every part, and a header
  // repeats on each of its pages, so the bar counts each id once.
  var CARRIER_STYLE = /^LeanDocEquation(\d+)$/;

  function markUnconvertedCarriers(doc) {
    (doc && Array.isArray(doc.parts) ? doc.parts : []).forEach(function (part, partIndex) {
      if (!part) {
        return;
      }
      var stack = [];
      if (part.body) {
        stack.push(part.body);
      }
      if (part.rootElement) {
        stack.push(part.rootElement);
      }
      (Array.isArray(part.notes) ? part.notes : []).forEach(function (note) {
        stack.push(note);
      });
      while (stack.length) {
        var element = stack.pop();
        if (!element || typeof element !== "object") {
          continue;
        }
        var match = element.type === "run" && typeof element.styleName === "string"
          ? CARRIER_STYLE.exec(element.styleName) : null;
        if (match && !element.id) {
          element.id = "ld-eq-" + partIndex + "-" + match[1];
          continue;
        }
        (Array.isArray(element.children) ? element.children : []).forEach(function (child) {
          stack.push(child);
        });
      }
    });
  }

  function withMissedEquations(report, missed) {
    if (!missed) {
      return report;
    }
    var features = (Array.isArray(report.features) ? report.features : []).map(function (feature) {
      return Object.assign({}, feature);
    });
    var equation = features.filter(function (feature) {
      return feature && feature.code === "equation";
    })[0];
    if (equation) {
      equation.count = (Number(equation.count) || 0) + missed;
    } else {
      features.push({ code: "equation", count: missed, notDisplayed: true, singular: "equation", plural: "equations" });
    }
    return Object.assign({}, report, { features: features });
  }

  // Swaps the rendered placeholders for their equations, before the pages
  // are laid out, so each equation takes its real height.
  function placeEquations(nodes, trees) {
    if (trees && trees.length && window.LeanDocMath) {
      window.LeanDocMath.place(nodes, trees);
    }
  }

  // A view switch renders from the document that view parsed before, while
  // the document is open, instead of unzipping and parsing the package again:
  // the parse was 186 to 383 ms of a 900 to 1,150 ms switch for a 300-page
  // report in WebKitGTK. The parse depends on the view (reading view ignores
  // cell widths), so each view keeps its own. A render changes the model it is
  // given (docx-preview splits paragraphs at page breaks and merges styles
  // into their children), so each view keeps a copy of every part's data as
  // the model fixes left it, and each render starts from a fresh copy of it.
  // The copy is one structured clone, so objects shared between parts stay
  // shared. Between renders only the copy is kept. Only renders for a view
  // switch keep one: a document that is only opened costs no extra memory.
  var MODEL_SKIP = { _package: true, _documentParser: true, _xmlDocument: true, rels: true, path: true };

  function saveModel(doc) {
    var parts = (doc.parts || []).filter(Boolean);
    try {
      var data = parts.map(function (part) {
        var values = {};
        Object.keys(part).forEach(function (key) {
          if (!MODEL_SKIP[key]) {
            values[key] = part[key];
          }
        });
        return values;
      });
      return { parts: parts, data: structuredClone(data) };
    } catch (_error) {
      // Something the browser cannot copy: this view parses again next time.
      return null;
    }
  }

  function restoreModel(saved) {
    var copies = structuredClone(saved.data);
    saved.parts.forEach(function (part, index) {
      Object.assign(part, copies[index]);
    });
  }

  // The rendered model is not needed once the pages exist; the copy is.
  function releaseModel(saved) {
    saved.parts.forEach(function (part, index) {
      Object.keys(saved.data[index]).forEach(function (key) {
        part[key] = null;
      });
    });
  }

  // The parsed and fixed model for the view, from this document's earlier
  // parse when it has one.
  function modelFor(cache, view, options, serial, keep) {
    var known = cache.models[view];
    if (known) {
      restoreModel(known.saved);
      return Promise.resolve(known);
    }
    var parsed = null;
    var maths = cache.equations ? loadMath() : Promise.resolve(null);
    return window.docx.parseAsync(cache.buffer, options).then(function (result) {
      parsed = result;
      return yieldToPage();
    }).then(function () {
      return maths;
    }).then(function (mathApi) {
      if (serial !== renderSerial) {
        return null;
      }
      // Before the model fixes, which drop the parts' XML it reads.
      var mathTrees = [];
      if (mathApi) {
        try {
          mathTrees = mathApi.prepare(parsed);
        } catch (_error) {
          mathTrees = [];
        }
      }
      if (cache.equations) {
        markUnconvertedCarriers(parsed);
      }
      var prepared = Fixups.prepareModel(parsed);
      var entry = {
        doc: parsed,
        mathTrees: mathTrees,
        hyphenate: prepared.autoHyphenation,
        tabInterval: prepared.defaultTabStop,
        customMarks: prepared.customMarkNotes || [],
        numberedCustomMarks: prepared.numberedCustomMarkNotes || [],
        titleSections: prepared.titleSections || [],
        colors: { palette: prepared.palette || [], theme: prepared.themeColors || {} },
        saved: keep ? saveModel(parsed) : null
      };
      if (entry.saved && packageCache === cache) {
        cache.models[view] = entry;
      }
      return entry;
    });
  }

  // JSZip decodes UTF-8 in script, 16 KiB at a time. The browser's own decoder
  // gives the same text (a byte order mark kept, as JSZip keeps it) sooner.
  function readTextNatively(zip) {
    var decoder = new TextDecoder("utf-8", { ignoreBOM: true });
    Object.keys(zip.files).forEach(function (name) {
      var file = zip.files[name];
      var read = file.async;
      file.async = function (type) {
        return type === "string"
          ? read.call(file, "uint8array").then(function (bytes) { return decoder.decode(bytes); })
          : read.apply(file, arguments);
      };
    });
    return zip;
  }

  // docx-preview opens a package with JSZip.loadAsync; a Strict OOXML one
  // is rewritten to the transitional form there (Fixups.transitionalPackage),
  // before docx-preview reads any part of it.
  function openStrictPackages() {
    var zip = window.JSZip;
    if (!zip || typeof zip.loadAsync !== "function" || !Fixups || zip.loadAsync.leanDocStrict) {
      return;
    }
    var load = zip.loadAsync;
    var open = function () {
      return load.apply(this, arguments).then(readTextNatively).then(Fixups.transitionalPackage);
    };
    open.leanDocStrict = true;
    zip.loadAsync = open;
  }

  function renderPackage(serial, position, started, firstRender) {
    pendingPosition = position;
    var options = renderOptions();
    var view = currentView;
    var expected = current;
    return modelFor(packageCache, view, options, serial, !firstRender).then(function (model) {
      if (!model) {
        return null;
      }
      return yieldToPage().then(function () {
        if (serial !== renderSerial) {
          return null;
        }
        return window.docx.renderDocument(model.doc, options).then(function (nodes) {
          placeEquations(nodes, model.mathTrees);
          return renderTitleChrome(model.doc, model.titleSections, options, model.mathTrees).then(function (chrome) {
            titleChrome = chrome;
            if (model.saved) {
              releaseModel(model.saved);
            }
            return nodes;
          });
        });
      }).then(function (nodes) {
        if (!nodes) {
          return null;
        }
        if (serial !== renderSerial) {
          revokeBlobUrls(collectBlobUrls(nodes));
          return null;
        }
        documentColors = model.colors;
        documentTabInterval = model.tabInterval > 0 ? model.tabInterval : 36;
        documentCustomMarks = model.customMarks || [];
        documentNumberedCustomMarks = model.numberedCustomMarks || [];
        updatePageColorStyle();
        return attachDocument(nodes, view, serial, model.hyphenate, position).then(function (attached) {
          if (attached) {
            finishRender(expected, position, started, firstRender, attached);
          }
        });
      });
    });
  }

  function rerender(position) {
    if (!current || current.fallback || !packageCache) {
      return;
    }
    renderSerial += 1;
    var serial = renderSerial;
    var expected = current;
    elements.docBody.setAttribute("aria-busy", "true");
    root.dataset.renderState = "loading";
    renderPackage(serial, position, now(), false).catch(function (error) {
      if (serial === renderSerial) {
        failRender(expected, error);
      }
    });
  }

  // Long documents are attached a batch of pages at a time, with the first
  // pages shown at once. Laying out and styling a thousand pages in one task
  // froze the page for seconds. Batches follow each other for about SLICE_MS;
  // then the window draws a frame and handles input. A frame after every
  // batch, however short, made the browser draw 50 frames for 1,000 pages.
  // "rendered" is still posted only when every page is in place.
  var PROGRESSIVE_PAGES = 60;
  var FIRST_BATCH = 8;
  var BATCH = 20;

  // Such a document's pages are docx-preview's, from the page starts Word
  // saved. Where Word saved none for several of its pages, one page held
  // their text. A page whose text runs past its foot by more than a
  // quarter of its text area (TALL_PAGE) is split, a batch at a time after
  // the first screen is shown, before the batch joins the document; only a
  // page that holds more text or paragraphs than most is laid out to find
  // out (TALL_TEXT). A page that runs a little past its foot keeps its
  // text: there the reader's text sets longer than Word's, and moving it to
  // a page of its own or to the next saved page moved the start of every
  // page after it.
  var TALL_PAGE = 1.25;

  // Page layout for documents that carry no page breaks.
  // docx-preview starts a page only at an explicit page break, a section
  // break, or one of the lastRenderedPageBreak markers Word saves after laying
  // a document out. python-docx, pandoc, and other generators write none, so
  // their whole text sat on one page as tall as the document. Once a page is
  // attached and unzoomed, everything below its bottom margin moves to a new
  // page with the same size, margins, header, and footer. A paragraph splits
  // between lines and a table between rows; a heading moves with the block it
  // introduces. A block that cannot split and is taller than a page stays
  // whole on a page of its own.
  //
  // Column sections follow Word. A section that runs past the page fills its
  // first column to the bottom, then the next. A section that ends at a
  // continuous section break on the page has its columns balanced. The last
  // section of a page docx-preview made (the document's last section, or one
  // a page break ends) is not balanced. Footnotes print at the foot of the
  // page that refers to them; endnotes go to the last page.
  var PAGINATION_LIMIT = 5000;
  var ATOMIC_INLINE = /^(math|img|svg|canvas|object|video|iframe)$/i;
  var ATOMIC_SELECTOR = "math, img, svg, canvas, object, video, iframe";

  // A block that moves to the next page with the block after it: a heading,
  // or a paragraph Word keeps with the next (w:keepNext, ld-keep-next).
  // Word keeps a paragraph with the next only for w:keepNext, its own or its
  // style's, whatever the style is called. Paragraphs in "heading 2" and
  // "heading 3" styles without it had moved whole runs of paragraphs to the
  // next page when the style's name was enough.
  function isHeadingBlock(node) {
    if (/^H[1-6]$/.test(node.nodeName)) {
      return true;
    }
    var name = typeof node.className === "string" ? node.className : "";
    return /(^|\s)ld-keep-next(\s|$)/.test(name);
  }

  // The top of each line a range of a paragraph covers, or null when its
  // lines do not run down one column. A line starts where a fragment begins
  // below every fragment of the line before, so a raised or lowered run (a
  // citation, a subscript) stays on its line.
  function lineTops(range) {
    var tops = [];
    var bottom = -Infinity;
    var ordered = true;
    Array.prototype.forEach.call(range.getClientRects(), function (rect) {
      if (rect.width === 0 && rect.height === 0) {
        return;
      }
      if (rect.top >= bottom - 1) {
        tops.push(rect.top);
        bottom = rect.bottom;
      } else if (tops.length && rect.bottom <= tops[tops.length - 1] + 1) {
        // Above the current line: text continued in another column.
        ordered = false;
      } else {
        bottom = Math.max(bottom, rect.bottom);
      }
    });
    return ordered ? tops : null;
  }

  // Word's widow and orphan control, on unless the paragraph turns it off:
  // a paragraph split across pages leaves at least two lines on each. Returns
  // the point to split before (the same one, or the start of the last kept
  // line), or null when the whole paragraph moves.
  function widowSafePoint(paragraph, point, kept) {
    if (/(^|\s)ld-widow-off(\s|$)/.test(paragraph.className)) {
      return point;
    }
    var moving = document.createRange();
    moving.setStart(kept.endContainer, kept.endOffset);
    moving.setEnd(paragraph, paragraph.childNodes.length);
    var keptTops = lineTops(kept);
    var movingTops = lineTops(moving);
    if (!keptTops || !movingTops) {
      return point;
    }
    if (keptTops.length < 2) {
      return null;
    }
    if (movingTops.length >= 2) {
      return point;
    }
    if (keptTops.length < 3) {
      return null;
    }
    var lastTop = keptTops[keptTops.length - 1];
    return firstPointPast(paragraph, function (rect) {
      return rect.top >= lastTop - 1;
    });
  }

  function childrenNamed(page, name) {
    return Array.prototype.filter.call(page.children, function (child) {
      return child.nodeName === name;
    });
  }

  function contentBottom(page) {
    var style = window.getComputedStyle(page);
    var height = parseFloat(style.minHeight);
    if (!(height > 0)) {
      return null;
    }
    var bottom = page.getBoundingClientRect().top + height - (parseFloat(style.paddingBottom) || 0);
    var footers = childrenNamed(page, "FOOTER");
    var footer = footers[footers.length - 1];
    if (footer) {
      // A footer taller than the bottom margin reaches up into the text area.
      var reach = footer.offsetHeight - (parseFloat(window.getComputedStyle(footer).minHeight) || 0);
      if (reach > 0) {
        bottom -= reach;
      }
    }
    return bottom;
  }

  var OVERFLOW_GAP = 4000;
  // The height a section was measured at, when it was given a pixel more.
  var MEASURED = "__ldMeasured";

  function columnCount(article) {
    var count = parseInt(window.getComputedStyle(article).columnCount, 10);
    return count > 1 ? count : 1;
  }

  // Whether a box lies past the text area: below `limit` or, once the
  // section has a fixed height, in an overflow column beside the section.
  function overflowTest(article, limit) {
    var box = article.getBoundingClientRect();
    // A one-column section's overflow columns start a column gap past its
    // edge (a big one, see layOutPage). A table wider than the text area, or
    // indented to the left, reaches past that edge without being overflow.
    // An empty box has no width: an empty table (its rows deleted) at the
    // section's left edge read as left of the text area, and took a page of
    // its own and one for its heading. It counts as a pixel wide, and in a
    // one-column section as past the page on the left only in a
    // right-to-left overflow column.
    var side = box.right - 0.5;
    var start = box.left + 0.5;
    if (columnCount(article) === 1) {
      var gap = parseFloat(window.getComputedStyle(article).columnGap);
      side = gap > 0 ? box.right + gap / 2 : Infinity;
      start = gap > 0 ? box.left - gap / 2 : -Infinity;
    }
    var test = function (rect) {
      return rect.bottom > limit + 0.5 || rect.left >= side || Math.max(rect.right, rect.left + 1) <= start;
    };
    test.limit = limit;
    return test;
  }

  function isOver(node, over) {
    var rects = node.getClientRects();
    for (var index = 0; index < rects.length; index += 1) {
      if (over(rects[index])) {
        return true;
      }
    }
    return false;
  }

  // A table split across pages keeps its column widths, as in Word. Fitted
  // to its own rows, a continued table of automatic width came out narrower
  // than its first part.
  function freezeColumns(table) {
    if (childrenNamed(table, "COLGROUP").length) {
      return;
    }
    var widths = null;
    Array.prototype.forEach.call(table.rows, function (row) {
      var cells = Array.prototype.slice.call(row.cells);
      var plain = cells.every(function (cell) {
        return cell.colSpan === 1 && cell.style.display !== "none";
      });
      if (plain && (!widths || cells.length > widths.length)) {
        widths = cells.map(function (cell) {
          return cell.getBoundingClientRect().width;
        });
      }
    });
    if (!widths || !widths.length) {
      return;
    }
    // The table's own box spans every column it is split across.
    var width = 0;
    var group = document.createElement("colgroup");
    widths.forEach(function (value) {
      width += value;
      var column = document.createElement("col");
      column.style.width = value + "px";
      group.appendChild(column);
    });
    table.insertBefore(group, table.firstChild);
    table.style.tableLayout = "fixed";
    table.style.width = width + "px";
  }

  function hasClass(node, name) {
    return new RegExp("(^|\\s)" + name + "(\\s|$)").test(typeof node.className === "string" ? node.className : "");
  }

  // The rows Word repeats at the top of each page a table runs onto: a
  // thead, or the leading rows marked w:tblHeader (Fixups ld-header-row).
  function leadingHeaderRows(table) {
    if (table.tHead) {
      return table.tHead.rows.length;
    }
    var count = 0;
    while (count < table.rows.length && hasClass(table.rows[count], "ld-header-row")) {
      count += 1;
    }
    return count < table.rows.length ? count : 0;
  }

  // How many lines of a paragraph lie inside the text area, from its top.
  function linesInside(paragraph, over) {
    var range = document.createRange();
    range.selectNodeContents(paragraph);
    var count = 0;
    var bottom = -Infinity;
    var rects = range.getClientRects();
    for (var index = 0; index < rects.length; index += 1) {
      var rect = rects[index];
      if (rect.width === 0 && rect.height === 0) {
        continue;
      }
      if (over(rect)) {
        break;
      }
      if (rect.top >= bottom - 1) {
        count += 1;
        bottom = rect.bottom;
      }
    }
    return count;
  }

  // Where each cell of a row crossing the bottom of the page splits, or null
  // when the row moves whole: Word breaks a row between lines, in every
  // cell at once, unless the row is marked w:cantSplit or not one line of
  // it fits. A row that starts or ends a vertical merge moves whole.
  function rowSplit(row, over) {
    if (hasClass(row, "ld-cant-split")) {
      return null;
    }
    var cells = Array.prototype.slice.call(row.cells);
    if (!cells.length || cells.some(function (cell) { return cell.rowSpan > 1; })) {
      return null;
    }
    var fits = false;
    var plans = cells.map(function (cell) {
      var blocks = Array.prototype.slice.call(cell.children);
      var at = -1;
      for (var index = 0; index < blocks.length; index += 1) {
        if (isOver(blocks[index], over)) {
          at = index;
          break;
        }
      }
      // An outer row may consist entirely of a nested table. Plan its
      // break before moving any cells, so we can tell whether anything
      // would stay on this page even in the first row of the first table.
      var nested = at >= 0 && blocks[at].nodeName === "TABLE" ? tableSplit(blocks[at], over, true) : null;
      if (at < 0 ? cell.textContent.trim() : at > 0 || nested) {
        fits = true;
      } else if (at === 0 && blocks[0].nodeName === "P") {
        var lines = linesInside(blocks[0], over);
        if (lines >= 2 || (lines === 1 && hasClass(blocks[0], "ld-widow-off"))) {
          fits = true;
        }
      }
      return { cell: cell, blocks: blocks, at: at, nested: nested };
    });
    return fits ? plans : null;
  }

  // Where each cell of a row splits at a line Word's page began at: every
  // cell moves what lies at or below it, and a cell whose text all went on
  // in Word (a saved start before its text) moves whole.
  function linePlans(row, over) {
    return Array.prototype.map.call(row.cells, function (cell) {
      var blocks = Array.prototype.slice.call(cell.children);
      var whole = !!cell.querySelector("[id^='" + Fixups.SAVED_CELL + "']") && blocks.length > 0;
      var at = whole ? 0 : -1;
      for (var index = 0; index < blocks.length && at < 0; index += 1) {
        if (isOver(blocks[index], over)) {
          at = index;
        }
      }
      return { cell: cell, blocks: blocks, at: at, whole: whole };
    });
  }

  // A row whose text lies inside the text area, and only the space after
  // its last paragraphs reaches past it. Left as it is, Chrome moves the row
  // into the overflow column, where it cannot be seen, so that space is
  // dropped and the row stays. Returns whether the row now fits.
  function onlySpacingOver(row, over) {
    var ends = Array.prototype.map.call(row.cells, function (cell) {
      return cell.lastElementChild && cell.lastElementChild.nodeName === "P" ? cell.lastElementChild : null;
    }).filter(Boolean);
    var saved = ends.map(function (end) {
      return end.style.marginBottom;
    });
    ends.forEach(function (end) {
      end.style.marginBottom = "0";
    });
    if (!isOver(row, over)) {
      return true;
    }
    ends.forEach(function (end, index) {
      end.style.marginBottom = saved[index];
    });
    return false;
  }

  function linesMove(plans) {
    return plans.some(function (plan) {
      return plan.at >= 0;
    });
  }

  // The test for the lines of a row that splits at the foot of the page.
  // Its part on the page ends there with its cells' bottom margin and
  // border, which the row did not have where Chrome ran it on into the
  // overflow column: with an 8 px bottom cell margin, the 24 lines that
  // stayed went whole to the overflow column, where they were not seen. In
  // a section with columns a row runs on from the foot of one column into
  // the next, where it needs no foot.
  function rowFootTest(row, over) {
    var article = row.closest("article");
    if (!(over.limit > -Infinity) || !article || columnCount(article) > 1) {
      return over;
    }
    var foot = 0;
    Array.prototype.forEach.call(row.cells, function (cell) {
      var style = window.getComputedStyle(cell);
      foot = Math.max(foot, (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0));
    });
    if (!(foot > 0)) {
      return over;
    }
    // The part ends where the section's column does, with its foot inside.
    var limit = Math.min(over.limit + 0.5, article.getBoundingClientRect().bottom - foot);
    return function (rect) {
      return over(rect) || rect.bottom > limit;
    };
  }

  // A minimum that will fit on a fresh page should move there whole.
  // If even a full page is too short, let the text itself split.
  function moveForHeight(row, over, plans) {
    var height = /^([\d.]+)pt$/.exec(row.style.height || "");
    if (!height || !(over.limit > -Infinity)) {
      return false;
    }
    var first = row.getClientRects()[0];
    var article = row.closest("article");
    var box = article && article.getBoundingClientRect();
    var end = Math.max(over.limit + 0.5, box ? box.bottom : -Infinity);
    var minimum = parseFloat(height[1]) * 4 / 3;
    return first && first.top + minimum > end && (!box || minimum <= end - box.top || !linesMove(plans));
  }

  // Moves the lines of each cell past the page into a copy of the row and
  // returns the copy. The part on the page ends at the foot of the page:
  // the row's height (w:trHeight), where it was more than the room left,
  // went past the page with it.
  function splitRow(row, plans, over, exact) {
    var rest = row.cloneNode(false);
    rest.removeAttribute("id");
    rest.classList.remove("ld-saved-split");
    row.style.height = "";
    plans.forEach(function (plan) {
      var copy = plan.cell.cloneNode(false);
      copy.removeAttribute("id");
      rest.appendChild(copy);
      if (plan.at < 0) {
        return;
      }
      var from = plan.at;
      var block = plan.blocks[from];
      var moved = !plan.whole && block.nodeName === "P" ? splitParagraph(block, over, false, exact) : null;
      if (plan.nested) {
        moved = continueTable(block, plan.nested);
      }
      if (moved) {
        copy.appendChild(moved);
        from += 1;
      }
      for (; from < plan.blocks.length; from += 1) {
        copy.appendChild(plan.blocks[from]);
      }
    });
    return rest;
  }

  // A cell merged down past the page can give its first row an empty
  // fragment in the overflow column. Keep the merge together if it can
  // move to a fresh page. If it is taller than a page or Word saved a
  // break just below the row, only a fragment with height moves the row.
  function rowIsOver(row, over, beforeSaved) {
    var rects = row.getClientRects();
    var empty = false;
    for (var index = 0; index < rects.length; index += 1) {
      if (over(rects[index])) {
        if (rects[index].height > 0) {
          return true;
        }
        empty = true;
      }
    }
    if (!empty || beforeSaved) {
      return false;
    }
    var height = row.closest("article").clientHeight;
    return !Array.prototype.some.call(row.cells, function (cell) {
      return cell.rowSpan > 1 && cell.scrollHeight > height;
    });
  }

  // The cell of a row that starts at a grid column, or null. docx-preview
  // keeps the cells a vertical merge covers, hidden, so every row counts the
  // grid from its first cell.
  function cellAtColumn(row, column) {
    var start = 0;
    for (var index = 0; index < row.cells.length && start <= column; index += 1) {
      if (start === column) {
        return row.cells[index];
      }
      start += row.cells[index].colSpan || 1;
    }
    return null;
  }

  // Each page has its own table. A vertical merge that crosses the break
  // needs its hidden cell back on the next page, or the following cells
  // shift left. When the break splits a row, that row counts on both
  // pages and its copy, not the original, starts the continued merge.
  function splitMerges(rows, at, piece) {
    for (var index = 0; index < at; index += 1) {
      var row = rows[index];
      var column = 0;
      for (var position = 0; position < row.cells.length; position += 1) {
        var cell = row.cells[position];
        var span = cell.rowSpan;
        if (span > 1 && index + span > at && cell.style.display !== "none") {
          var below = cellAtColumn(piece || rows[at], column);
          if (below && below.style.display === "none") {
            cell.rowSpan = at - index + (piece ? 1 : 0);
            below.style.display = "";
            below.rowSpan = index + span - at;
          }
        }
        column += cell.colSpan || 1;
      }
    }
  }

  // The top of the line a saved line mark (Fixups.SAVED_LINE) stands on: the
  // box of the first letter after it, or the mark's own box.
  function markedLine(mark) {
    var walker = document.createTreeWalker(mark.closest("td") || mark.parentNode, NodeFilter.SHOW_TEXT);
    walker.currentNode = mark;
    var range = document.createRange();
    for (var node = walker.nextNode(); node; node = walker.nextNode()) {
      var at = node.data.search(/\S/);
      if (at >= 0) {
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        var rects = range.getClientRects();
        if (rects.length) {
          return rects[rects.length - 1];
        }
      }
    }
    return mark.getClientRects()[0] || null;
  }

  // The first row of a table that Word split across pages (Fixups
  // ld-saved-split) and the top of the line its page began at, as
  // { index, top }, when the reader can split the row there: the line lies
  // on the page, some of the row lies above it, and no cell of the row is
  // merged down or marked w:cantSplit. Otherwise null.
  function savedLine(table, over) {
    if (!table.querySelector("tr.ld-saved-split")) {
      return null;
    }
    var rows = table.rows;
    for (var index = leadingHeaderRows(table); index < rows.length; index += 1) {
      var row = rows[index];
      if (!hasClass(row, "ld-saved-split")) {
        continue;
      }
      if (hasClass(row, "ld-cant-split") || Array.prototype.some.call(row.cells, function (cell) {
        return cell.rowSpan > 1;
      })) {
        return null;
      }
      var top = Infinity;
      var marks = row.querySelectorAll("[id^='" + Fixups.SAVED_LINE + "']");
      for (var at = 0; at < marks.length; at += 1) {
        var box = markedLine(marks[at]);
        if (!box || over(box)) {
          return null;
        }
        top = Math.min(top, box.top);
      }
      var above = Array.prototype.some.call(row.cells, function (cell) {
        var range = document.createRange();
        range.selectNodeContents(cell);
        return Array.prototype.some.call(range.getClientRects(), function (rect) {
          return rect.height > 0 && (rect.top + rect.bottom) / 2 < top;
        });
      });
      return top < Infinity && above ? { index: index, top: top } : null;
    }
    return null;
  }

  // The index of the first row of a table, after its header rows and its
  // first body row, that Word started a page at (Fixups ld-saved-row), or -1.
  function savedRow(table) {
    if (!table.querySelector("tr.ld-saved-row")) {
      return -1;
    }
    var rows = table.rows;
    for (var index = leadingHeaderRows(table) + 1; index < rows.length; index += 1) {
      if (hasClass(rows[index], "ld-saved-row")) {
        return index;
      }
    }
    return -1;
  }

  // Whether Word started a page at the first body row of a table that
  // follows other blocks on its page.
  function startsAtSavedRow(table) {
    if (table.nodeName !== "TABLE" || !table.previousElementSibling) {
      return false;
    }
    var rows = table.rows;
    var at = leadingHeaderRows(table);
    return at < rows.length && hasClass(rows[at], "ld-saved-row");
  }

  // Moves the rows that do not fit into a copy of the table placed after it,
  // and returns the copy, or null when the table moves whole. A row that
  // crosses the bottom splits between lines (rowSplit). The copy starts
  // with the table's header rows. A table at the top of its page whose first
  // row is taller than the page keeps that row, and the rows after it move:
  // they stayed on the page, past its bottom, and a 63-page document showed
  // as 56.
  function splitTable(table, over) {
    var plan = tableSplit(table, over, false);
    return plan ? continueTable(table, plan) : null;
  }

  function tableSplit(table, over, nested) {
    var rows = table.rows;
    var headerRows = leadingHeaderRows(table);
    var first = -1;
    var saved = savedRow(table);
    var line = savedLine(table, over);
    for (var index = headerRows; index < rows.length; index += 1) {
      if (line && index === line.index) {
        // Word split this row at a line on the page: the page ends there.
        first = index;
        break;
      }
      if (saved >= 0 && index === saved) {
        // Word began a page at this row: the page ends before it.
        first = index;
        saved = -2;
        break;
      }
      var past = rowIsOver(rows[index], over, index + 1 === saved);
      if (past && !onlySpacingOver(rows[index], over)) {
        first = index;
        break;
      }
    }
    if (first < 0) {
      return null;
    }
    line = line && line.index === first ? line : null;
    var lineOver = line && function (rect) {
      return (rect.top + rect.bottom) / 2 > line.top || over(rect);
    };
    var plans = line ? linePlans(rows[first], lineOver) : saved === -2 ? null : rowSplit(rows[first], over);
    // A row split where Word began its page inside it ends at that line;
    // the foot rules below are for rows the reader splits itself.
    var rowOver = over;
    if (!line && plans && moveForHeight(rows[first], over, plans)) {
      // Dropping the minimum from the first fragment and keeping it
      // on the second made a row taller than its contents on two pages.
      plans = null;
    } else if (!line && plans && linesMove(plans)) {
      rowOver = rowFootTest(rows[first], over);
      if (rowOver !== over) {
        plans = rowSplit(rows[first], rowOver);
      }
    }
    var from = first;
    if (!plans && first === headerRows) {
      if (nested || table.previousElementSibling || first + 1 >= rows.length) {
        return null;
      }
      from = first + 1;
    }
    return { first: first, from: from, headerRows: headerRows, plans: plans,
      exact: !!line, over: over, splitAt: lineOver || rowOver };
  }

  function continueTable(table, plan) {
    var rows = table.rows;
    var first = plan.first;
    var from = plan.from;
    freezeColumns(table);
    var piece = plan.plans ? splitRow(rows[first], plan.plans, plan.splitAt, plan.exact) : null;
    if (table.querySelector("td[rowspan]")) {
      splitMerges(rows, from, piece);
    }
    rows[first].classList.remove("ld-saved-split");
    if (plan.exact && first + 1 < rows.length && hasClass(rows[first + 1], "ld-saved-after")) {
      // The page starts where Word's did, inside this row, not after it.
      rows[first + 1].classList.remove("ld-saved-row", "ld-saved-after");
    }
    if (piece) {
      // What stayed can still end past the page by the space after its last
      // paragraphs alone.
      onlySpacingOver(rows[first], plan.over);
    }
    var rest = table.cloneNode(false);
    Array.prototype.forEach.call(table.children, function (child) {
      if (child.nodeName === "COLGROUP" || child.nodeName === "THEAD") {
        rest.appendChild(child.cloneNode(true));
      }
    });
    var moving = [];
    if (!table.tHead) {
      for (var header = 0; header < plan.headerRows; header += 1) {
        var repeated = rows[header].cloneNode(true);
        repeated.setAttribute("data-ld-repeated", "");
        repeated.removeAttribute("id");
        Array.prototype.forEach.call(repeated.querySelectorAll("[id]"), function (node) {
          node.removeAttribute("id");
        });
        moving.push({ row: repeated, parent: rows[header].parentNode });
      }
    }
    if (piece) {
      moving.push({ row: piece, parent: rows[first].parentNode });
      from = first + 1;
    }
    Array.prototype.slice.call(rows, from).forEach(function (row) {
      moving.push({ row: row, parent: row.parentNode });
    });
    var sections = [];
    moving.forEach(function (item) {
      if (item.parent === table) {
        rest.appendChild(item.row);
        return;
      }
      var copy = null;
      for (var at = 0; at < sections.length; at += 1) {
        if (sections[at].source === item.parent) {
          copy = sections[at].copy;
        }
      }
      if (!copy) {
        copy = item.parent.cloneNode(false);
        rest.appendChild(copy);
        sections.push({ source: item.parent, copy: copy });
      }
      copy.appendChild(item.row);
    });
    // Only article children are refilled by takeRows. An inner
    // continuation is carried by its parent cell with all its rows.
    if (table.parentNode.nodeName === "ARTICLE") {
      queueRows(table, rest, sections.length === 0);
    }
    table.parentNode.insertBefore(rest, table.nextSibling);
    return rest;
  }

  // A long table's continuation keeps about a page of rows; the rest wait in
  // a queue on it, as blocks wait on their section. Moving every remaining
  // row to each new page laid them all out again at every split: a table of
  // 4,000 rows took 27 seconds in 0.1.1, and 47 with the block queue but no
  // row queue. Only a continuation is queued, after its
  // first part has fixed the column widths with every row present.
  var ROWS = "__ldRows";
  var ROW_CHUNK = 80;

  function queueRows(table, rest, plain) {
    var queue = table[ROWS];
    table[ROWS] = null;
    var nodes = [];
    if (plain && rest.rows.length > ROW_CHUNK) {
      Array.prototype.slice.call(rest.rows, ROW_CHUNK).forEach(function (row) {
        nodes.push(rest.removeChild(row));
      });
    }
    for (; queue && queue.next < queue.nodes.length; queue.next += 1) {
      nodes.push(queue.nodes[queue.next]);
    }
    rest[ROWS] = nodes.length ? { nodes: nodes, next: 0 } : null;
  }

  // The table on the page that still has rows waiting, or null.
  function tableWithRows(articles) {
    for (var index = 0; index < articles.length; index += 1) {
      for (var table = articles[index].firstElementChild; table; table = table.nextElementSibling) {
        var queue = table[ROWS];
        if (queue && queue.next < queue.nodes.length) {
          return table;
        }
      }
    }
    return null;
  }

  // Moves up to `count` waiting rows of a table on the page back into it and
  // returns the first, or null when no table on the page has waiting rows.
  function takeRows(articles, count) {
    var table = tableWithRows(articles);
    if (!table) {
      return null;
    }
    var queue = table[ROWS];
    var first = queue.nodes[queue.next];
    for (var taken = 0; queue.next < queue.nodes.length && taken < count; taken += 1) {
      table.appendChild(queue.nodes[queue.next]);
      queue.nodes[queue.next] = null;
      queue.next += 1;
    }
    return first;
  }

  function flushRows(article) {
    for (var table = article.firstElementChild; table; table = table.nextElementSibling) {
      var queue = table[ROWS];
      for (; queue && queue.next < queue.nodes.length; queue.next += 1) {
        table.appendChild(queue.nodes[queue.next]);
      }
      table[ROWS] = null;
    }
  }

  // The first character or inline object of a paragraph that lies past the
  // text area, or null. Text in a column layout breaks between lines, so the
  // first character past the area starts a line.
  // A character's own box is its last rectangle: the first character after
  // a line broken at a hyphenation point also returns, first, the box of
  // the hyphen Chrome prints at the end of the line before. Read from that
  // box, the page split fell one letter late: "exp" | "eriments" where the
  // line broke at "ex-", and the hyphen was printed after the wrong letter.
  function firstPointPast(paragraph, over) {
    var range = document.createRange();
    function charOver(node, offset) {
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      var rects = range.getClientRects();
      return rects.length > 0 && over(rects[rects.length - 1]);
    }
    function visit(parent) {
      for (var child = parent.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === Node.TEXT_NODE) {
          var text = child.nodeValue;
          var last = text.length - 1;
          while (last >= 0 && /\s/.test(text.charAt(last))) {
            last -= 1;
          }
          if (last < 0 || !charOver(child, last)) {
            continue;
          }
          // Characters past the area come after every character inside it,
          // so the first one is found by halving: with a scan from the start,
          // a 60,000-word paragraph took 12 seconds to split into pages.
          // Spaces are measured at the next character that is not a space.
          var visible = function (at) {
            while (at < last && /\s/.test(text.charAt(at))) {
              at += 1;
            }
            return at;
          };
          var low = 0;
          var high = last;
          while (low < high) {
            var middle = (low + high) >> 1;
            if (charOver(child, visible(middle))) {
              high = middle;
            } else {
              low = middle + 1;
            }
          }
          return { node: child, offset: visible(low) };
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          if (ATOMIC_INLINE.test(child.nodeName)) {
            if (isOver(child, over)) {
              return { node: child, offset: -1 };
            }
          } else {
            var found = visit(child);
            if (found) {
              return found;
            }
          }
        }
      }
      return null;
    }
    return visit(paragraph);
  }

  // Splits a paragraph before its first line past the text area and returns
  // the part that moves, or null when no line of it fits. A list item splits
  // too, as in Word; its continuation shows no number (reader.css). Moved
  // whole, a 204 pt numbered paragraph left most of a column empty.
  // The range of a paragraph that stays on the page when it is split, or
  // null when it moves whole.
  function keptPart(paragraph, over, freshPage, exact) {
    if (paragraph.nodeName !== "P" || (!freshPage && !exact && /(^|\s)ld-keep-lines(\s|$)/.test(paragraph.className))) {
      return null;
    }
    var point = firstPointPast(paragraph, over);
    if (!point) {
      return null;
    }
    var kept = document.createRange();
    kept.setStart(paragraph, 0);
    function keepBefore(at) {
      if (at.offset < 0) {
        kept.setEndBefore(at.node);
      } else {
        kept.setEnd(at.node, at.offset);
      }
    }
    keepBefore(point);
    if (!kept.toString().trim() && !kept.cloneContents().querySelector(ATOMIC_SELECTOR)) {
      return null;
    }
    var safe = exact ? point : widowSafePoint(paragraph, point, kept);
    if (!safe) {
      return null;
    }
    if (safe !== point) {
      keepBefore(safe);
    }
    return kept;
  }

  // Letters of the scripts Chrome and Word hyphenate.
  var HYPHENATED_LETTER = /[A-Za-z\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff]/;
  // Those letters and the digits: a line breaks between two of them only at
  // a hyphenation point, and Chrome hyphenates no number.
  var WORD_CHARACTER = /[0-9A-Za-z\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff]/;

  // Whether an element parts the text before it from the text after it:
  // a line break, a tab, a picture or equation, or a box that is not inline.
  function partsWords(element) {
    return element.nodeName === "BR" || !!element.closest(ATOMIC_SELECTOR + ", ." + Fixups.TAB_CLASS) ||
      window.getComputedStyle(element).display !== "inline";
  }

  // Whether a split point (a text node and offset) falls inside a word: the
  // character after it is a letter or digit, the one before it a letter,
  // a digit or a soft hyphen, with only inline boxes between them; no line
  // break, tab, picture or space. Range text leaves a <br> out, so two lines joined by
  // one read as one word, and the first line's end took a hyphen. Returns
  // where that word starts (node and offset), whether a soft hyphen ends
  // the part before the split and whether letters meet there (a point a
  // hyphenation can break at), or null.
  function wordAround(paragraph, node, offset) {
    if (!node || node.nodeType !== Node.TEXT_NODE || !WORD_CHARACTER.test(node.nodeValue.charAt(offset))) {
      return null;
    }
    var after = node.nodeValue.charAt(offset);
    var walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    var current = node;
    var at = offset;
    var start = null;
    var soft = false;
    var letters = false;
    for (;;) {
      var text = current.nodeValue;
      var index = at;
      if (index > 0) {
        if (!start) {
          var before = text.charAt(index - 1);
          soft = before === "\u00ad";
          if (!soft && !WORD_CHARACTER.test(before)) {
            return null;
          }
          letters = HYPHENATED_LETTER.test(before) && HYPHENATED_LETTER.test(after);
        }
        while (index > 0 && !/\s/.test(text.charAt(index - 1))) {
          index -= 1;
        }
        start = { node: current, offset: index, soft: soft, letters: letters };
        if (index > 0) {
          return start;
        }
      }
      // The text node before this one, through the inline boxes around it.
      walker.currentNode = current;
      var previous = walker.previousNode();
      while (previous && previous.nodeType === Node.ELEMENT_NODE) {
        if (!previous.contains(current) && partsWords(previous)) {
          return start;
        }
        previous = walker.previousNode();
      }
      if (!previous || previous.parentElement.closest(ATOMIC_SELECTOR + ", ." + Fixups.TAB_CLASS)) {
        return start;
      }
      current = previous;
      at = previous.nodeValue.length;
    }
  }

  function splitParagraph(paragraph, over, freshPage, exact) {
    var kept = keptPart(paragraph, over, freshPage, exact);
    if (!kept) {
      return null;
    }
    var moving = document.createRange();
    moving.setStart(kept.endContainer, kept.endOffset);
    moving.setEnd(paragraph, paragraph.childNodes.length);
    // A page that starts inside a word: the line broke at a hyphenation
    // point, whose hyphen Chrome prints only where a line breaks. Word
    // prints it at the foot of the page. Only a split inside a word takes
    // one, and only where a line can break inside a word: at a soft hyphen,
    // or in a paragraph Chrome hyphenates (the document turns automatic
    // hyphenation on). In a document that leaves it off, Word does not
    // break a word at the foot of a page: the whole word goes on to the
    // next page.
    // A part split again (settleSplit) hands its old end, and that end's
    // hyphen, to the new middle part.
    var endHyphen = paragraph.getAttribute("data-ld-hyphen");
    var word = wordAround(paragraph, kept.endContainer, kept.endOffset);
    var hyphen = false;
    if (word) {
      if (word.soft || word.letters && window.getComputedStyle(paragraph).hyphens === "auto") {
        hyphen = true;
      } else {
        kept.setEnd(word.node, word.offset);
        if (!kept.toString().trim() && !kept.cloneContents().querySelector(ATOMIC_SELECTOR)) {
          return null;
        }
        moving.setStart(kept.endContainer, kept.endOffset);
      }
    }
    paragraph.removeAttribute("data-ld-hyphen");
    var rest = paragraph.cloneNode(false);
    rest.removeAttribute("id");
    if (endHyphen !== null) {
      rest.setAttribute("data-ld-hyphen", endHyphen);
    }
    rest.appendChild(moving.extractContents());
    if (hyphen) {
      markHyphen(paragraph);
    }
    rest.setAttribute("data-ld-continued", "");
    rest.style.textIndent = "0";
    rest.style.marginTop = "0";
    if (!paragraph[SPLIT_STYLE]) {
      paragraph[SPLIT_STYLE] = { marginBottom: paragraph.style.marginBottom, textAlignLast: paragraph.style.textAlignLast };
    }
    paragraph.style.marginBottom = "0";
    if (window.getComputedStyle(paragraph).textAlign === "justify") {
      paragraph.style.textAlignLast = "justify";
    }
    paragraph.parentNode.insertBefore(rest, paragraph.nextSibling);
    return rest;
  }

  // Marks the end of a part split inside a word for the hyphen Word prints
  // there (reader.css). The hyphen takes the paragraph's size, which can be
  // wider than the one the line was laid out with, and it must not push the
  // line's last letters onto a line of their own past the page: when the
  // part grows with it, the hyphen takes no room on the line.
  function markHyphen(paragraph) {
    var height = paragraph.getBoundingClientRect().height;
    paragraph.setAttribute("data-ld-hyphen", "");
    if (paragraph.getBoundingClientRect().height > height + 0.5) {
      paragraph.setAttribute("data-ld-hyphen", "hang");
    }
  }

  // The first table of an article that Word's page starts inside, or at the
  // start of when other blocks come before it; null when there is none.
  function savedStart(article, over) {
    for (var node = article.firstElementChild; node; node = node.nextElementSibling) {
      if (node.nodeName === "TABLE" && (startsAtSavedRow(node) || savedRow(node) >= 0 || savedLine(node, over))) {
        return node;
      }
    }
    return null;
  }

  // Lays out the page's sections for a text area that ends at `limit` and
  // finds the first block past it. A section that does not fit, and the
  // page's last column section, get the remaining height with columns filled
  // in order; Chrome then breaks the text between lines into overflow columns
  // beside the section. A one-column section that does not fit is measured
  // the same way, as one column, and restored after the split.
  function layOutPage(articles, styles, limit) {
    var layout = { tests: [], temporary: [], start: null, index: -1, whole: false, oversized: false };
    articles.forEach(function (article, index) {
      article.style.cssText = styles[index];
      if (layout.start) {
        layout.tests[index] = function () {
          return true;
        };
        return;
      }
      var columns = columnCount(article) > 1;
      var box = article.getBoundingClientRect();
      var fits = box.bottom <= limit + 0.5;
      if (fits && !(columns && article.hasAttribute("data-ld-fill"))) {
        layout.tests[index] = overflowTest(article, limit);
        if (!columns) {
          var forced = savedStart(article, layout.tests[index]);
          if (forced) {
            layout.start = forced;
            layout.index = index;
            layout.whole = startsAtSavedRow(forced);
          }
        }
        return;
      }
      var space = Math.floor(limit - box.top);
      if (space < 1) {
        layout.tests[index] = function () {
          return true;
        };
        if (article.firstElementChild) {
          layout.start = article.firstElementChild;
          layout.index = index;
          layout.whole = true;
        }
        return;
      }
      if (!columns) {
        article.style.columnCount = "1";
        article.style.columnGap = OVERFLOW_GAP + "px";
        layout.temporary[index] = true;
      }
      article.style.columnFill = "auto";
      // A box that ends up to half a pixel past the limit counts as inside
      // (overflowTest), and a table's border adds half a pixel to its end:
      // a column that ended at the limit pushed such a row into the
      // overflow column, where it could not be seen.
      var tall = columns ? space : Math.ceil(limit - box.top) + 1;
      article.style.height = tall + "px";
      if (tall > space) {
        // The page keeps the height it had.
        article.style.marginBottom = (space - tall) + "px";
        article[MEASURED] = space;
      }
      var over = overflowTest(article, limit);
      layout.tests[index] = over;
      for (var node = article.firstElementChild; node; node = node.nextElementSibling) {
        if (!columns && node.nodeName === "TABLE" && (startsAtSavedRow(node) || savedRow(node) >= 0 || savedLine(node, over))) {
          layout.start = node;
          layout.index = index;
          layout.whole = startsAtSavedRow(node);
          break;
        }
        if (isOver(node, over)) {
          layout.start = node;
          layout.index = index;
          break;
        }
      }
    });
    return layout;
  }

  // Footnotes by id, taken off the pages docx-preview made, each keeping the
  // number its reference shows. Endnote lists stay where they are.
  function collectFootnotes(pages) {
    var notes = new Map();
    var selector = "[id^='" + Fixups.NOTE_ANCHOR + "']";
    pages.forEach(function (page) {
      childrenNamed(page, "OL").forEach(function (list) {
        var items = Array.prototype.slice.call(list.children);
        var ids = items.map(function (item) {
          var anchor = item.nodeName === "LI" ? item.querySelector(selector) : null;
          return anchor ? anchor.id.slice(Fixups.NOTE_ANCHOR.length) : null;
        });
        if (!items.length || ids.indexOf(null) >= 0) {
          return;
        }
        items.forEach(function (item, index) {
          item.value = (list.start || 1) + index;
          if (!notes.has(ids[index])) {
            notes.set(ids[index], item);
          }
        });
        page.removeChild(list);
      });
    });
    return notes;
  }

  // Ids of the footnotes referred to from the page, in order. With `tests`,
  // a reference past the text area is left out.
  function referencedNotes(page, notes, tests) {
    var ids = [];
    if (!notes.size) {
      return ids;
    }
    var selector = "[id^='" + Fixups.NOTE_REFERENCE_ANCHOR + "']";
    childrenNamed(page, "ARTICLE").forEach(function (article, index) {
      article.querySelectorAll(selector).forEach(function (anchor) {
        var id = anchor.id.slice(Fixups.NOTE_REFERENCE_ANCHOR.length);
        var mark = anchor.nextElementSibling || anchor;
        if (!notes.has(id) || ids.indexOf(id) >= 0 || (tests && tests[index] && isOver(mark, tests[index]))) {
          return;
        }
        ids.push(id);
      });
    });
    return ids;
  }

  function footnoteList(page) {
    return childrenNamed(page, "OL").filter(function (list) {
      return list.classList.contains("ld-footnotes");
    })[0] || null;
  }

  // Puts the footnotes `ids` at the foot of the page, before any endnotes
  // and the footer.
  function placeNotes(page, notes, ids) {
    var list = footnoteList(page);
    if (list) {
      page.removeChild(list);
    }
    if (!ids.length) {
      return;
    }
    list = document.createElement("ol");
    list.className = "ld-footnotes";
    ids.forEach(function (id) {
      list.appendChild(notes.get(id));
    });
    var before = Array.prototype.filter.call(page.children, function (child) {
      return child.nodeName === "OL" || child.nodeName === "FOOTER";
    })[0] || null;
    page.insertBefore(list, before);
  }

  function notesHeight(page) {
    var list = footnoteList(page);
    if (!list) {
      return 0;
    }
    var style = window.getComputedStyle(list);
    return list.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) +
      (parseFloat(style.marginBottom) || 0);
  }

  function sameIds(left, right) {
    return left.length === right.length && left.every(function (id, index) {
      return id === right[index];
    });
  }

  // Blocks not yet on a page wait, detached, in their section's queue. With
  // the whole rest of the document on the page being split, every split laid
  // out everything after it: a 62-page supplement with 52 tables took 20
  // seconds to open, in one task that froze the window. A page now holds its
  // first blocks and takes more from the queue only until it is full, so each
  // split lays out about one page.
  var PENDING = "__ldPending";
  var HEAD_BLOCKS = 12;
  var FILL_BATCH = 8;
  var FILL_BATCH_MAX = 64;

  // An article's queue: its waiting nodes, and the index of the next one.
  function waiting(article) {
    var queue = article[PENDING];
    return queue && queue.next < queue.nodes.length ? queue : null;
  }

  // Keeps the first HEAD_BLOCKS blocks of a page and queues the rest.
  function holdBack(page) {
    var kept = 0;
    childrenNamed(page, "ARTICLE").forEach(function (article) {
      var nodes = [];
      var node = article.firstChild;
      while (node) {
        var following = node.nextSibling;
        if (kept >= HEAD_BLOCKS || nodes.length) {
          nodes.push(article.removeChild(node));
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          kept += 1;
        }
        node = following;
      }
      article[PENDING] = { nodes: nodes, next: 0 };
    });
  }

  function firstWaiting(articles) {
    for (var index = 0; index < articles.length; index += 1) {
      if (waiting(articles[index])) {
        return articles[index];
      }
    }
    return null;
  }

  // Moves up to `count` queued blocks onto the page, in document order, and
  // returns the first one, or null when nothing waits.
  function takePending(articles, count) {
    var article = firstWaiting(articles);
    if (!article) {
      return null;
    }
    var queue = article[PENDING];
    var first = null;
    var taken = 0;
    while (queue.next < queue.nodes.length && taken < count) {
      var node = queue.nodes[queue.next];
      queue.nodes[queue.next] = null;
      queue.next += 1;
      article.appendChild(node);
      if (node.nodeType === Node.ELEMENT_NODE) {
        first = first || node;
        taken += 1;
      }
    }
    return first;
  }

  // The waiting rows of a table on the page come before the blocks after it.
  function takeMore(articles, count) {
    return takeRows(articles, count) || takePending(articles, count);
  }

  // Takes queued blocks onto the page until its text reaches the bottom of
  // the text area or nothing waits.
  function fillPage(page, bottom) {
    var articles = childrenNamed(page, "ARTICLE");
    var batch = FILL_BATCH;
    for (;;) {
      // A table with rows waiting decides by its own bottom: the blocks after
      // it can pass the page while its rows do not, and the page then split
      // after the table, leaving its rows queued on a finished page.
      var table = tableWithRows(articles);
      var end = -Infinity;
      if (table) {
        end = table.getBoundingClientRect().bottom;
      } else {
        articles.forEach(function (article) {
          end = Math.max(end, article.getBoundingClientRect().bottom);
        });
      }
      if (end > bottom + 0.5) {
        return;
      }
      if (!takeMore(articles, batch)) {
        return;
      }
      batch = Math.min(batch * 2, FILL_BATCH_MAX);
    }
  }

  // Puts every queued block back, for pages the budget left unsplit.
  function flushPending(page) {
    childrenNamed(page, "ARTICLE").forEach(function (article) {
      flushRows(article);
      var queue = article[PENDING];
      for (; queue && queue.next < queue.nodes.length; queue.next += 1) {
        article.appendChild(queue.nodes[queue.next]);
      }
      article[PENDING] = null;
    });
  }

  // Text boxes Word floats (Fixups.floatTextBoxes). Each leaves an empty
  // mark where it was anchored and becomes a block of its own before its
  // anchor's paragraph (liftFloats), where the reading view shows it and its
  // lines are matched. In a section with columns it spans them all
  // (reader.css). The page view then takes a box that Word positions on the
  // page off the text (takePageFloats) and puts it at the top or the foot of
  // the first page whose text area holds its mark, across the columns, so
  // the text of every column flows below or above it (placeFloats).
  // A split paragraph's own margin and last-line alignment, for a join.
  var SPLIT_STYLE = "__ldSplitStyle";
  var FLOAT_BOX = "__ldFloat";
  var FLOAT_MARK = "__ldFloatMark";

  // A footnote with a mark of the author's own (Fixups.customMarkNotes)
  // shows that mark, not docx-preview's number, at the reference and in
  // the note, unless the note starts with its own reference mark
  // (Fixups.notesWithReferenceMark): Word prints the number there.
  var documentCustomMarks = [];
  var documentNumberedCustomMarks = [];

  // A row of exact height (w:hRule="exact", Fixups ld-exact-row) is that
  // tall in Word whatever it holds, and text that does not fit is hidden.
  // A table row grows to its cells in the browser, so such a row ran taller
  // than Word's.
  // Each cell's content goes in a box no taller than the row's room,
  // which hides the rest. All sizes are read before any box is made, on
  // the attached page, before its lines are measured (matchWordLines).
  function clipExactRows(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var rows = Array.prototype.slice.call(container.querySelectorAll("tr.ld-exact-row:not([data-ld-clipped])"));
    var plans = rows.map(function (row) {
      var height = /^([\d.]+)pt$/.exec(row.style.height || "");
      row.setAttribute("data-ld-clipped", "");
      if (!height) {
        return null;
      }
      var total = parseFloat(height[1]) * 4 / 3;
      return Array.prototype.map.call(row.cells, function (cell) {
        var style = window.getComputedStyle(cell);
        var room = total - (parseFloat(style.paddingTop) || 0) - (parseFloat(style.paddingBottom) || 0) -
          (parseFloat(style.borderTopWidth) || 0) - (parseFloat(style.borderBottomWidth) || 0);
        return { cell: cell, room: Math.max(0, room) };
      });
    });
    plans.forEach(function (cells) {
      (cells || []).forEach(function (plan) {
        var box = document.createElement("div");
        box.className = "ld-exact-cell";
        box.style.maxHeight = plan.room + "px";
        while (plan.cell.firstChild) {
          box.appendChild(plan.cell.firstChild);
        }
        plan.cell.appendChild(box);
      });
    });
  }

  function hideCustomMarks(container) {
    if (!container.querySelector) {
      return;
    }
    documentCustomMarks.forEach(function (id) {
      var anchor = container.querySelector("[id='" + Fixups.NOTE_REFERENCE_ANCHOR + id + "']");
      var number = anchor ? anchor.nextElementSibling : null;
      if (number && number.nodeName === "SUP") {
        number.classList.add("ld-custom-mark");
      }
      var note = container.querySelector("[id='" + Fixups.NOTE_ANCHOR + id + "']");
      var item = note ? note.closest("li") : null;
      if (item && documentNumberedCustomMarks.indexOf(id) < 0) {
        item.classList.add("ld-custom-mark");
      }
    });
  }

  function liftFloats(container) {
    if (!container.querySelectorAll) {
      return;
    }
    container.querySelectorAll("." + Fixups.FLOAT_CLASS).forEach(function (box) {
      var holder = box.parentNode;
      var paragraph = holder && holder.closest ? holder.closest("p") : null;
      if (!paragraph || !paragraph.parentNode) {
        return;
      }
      // docx-preview's picture container holds only the box.
      if (holder === paragraph || holder.nodeName !== "DIV" || holder.childNodes.length !== 1) {
        holder = box;
      }
      var mark = document.createElement("span");
      mark.className = "ld-float-mark";
      mark[FLOAT_BOX] = box;
      box[FLOAT_MARK] = mark;
      holder.parentNode.replaceChild(mark, holder);
      paragraph.parentNode.insertBefore(box, paragraph);
    });
  }

  function isPageFloat(node) {
    return hasClass(node, Fixups.FLOAT_CLASS + "-top") || hasClass(node, Fixups.FLOAT_CLASS + "-bottom");
  }

  function takePageFloats(pages) {
    var boxes = [];
    pages.forEach(function (page) {
      page.querySelectorAll("." + Fixups.FLOAT_CLASS).forEach(function (box) {
        if (box[FLOAT_MARK] && isPageFloat(box)) {
          box.parentNode.removeChild(box);
          boxes.push(box);
        }
      });
    });
    return boxes;
  }

  // A box no page took (a page past the budget, or one without a height)
  // goes back before its anchor's paragraph.
  function restoreFloats(boxes) {
    boxes.forEach(function (box) {
      var paragraph = box.parentNode ? null : box[FLOAT_MARK].closest("p");
      if (paragraph && paragraph.parentNode) {
        paragraph.parentNode.insertBefore(box, paragraph);
      }
    });
  }

  function pageFloats(page, place) {
    return Array.prototype.filter.call(page.children, function (child) {
      return hasClass(child, Fixups.FLOAT_CLASS + "-" + place);
    });
  }

  function floatsHeight(page, place) {
    var height = 0;
    pageFloats(page, place).forEach(function (box) {
      var style = window.getComputedStyle(box);
      height += box.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) +
        (parseFloat(style.marginBottom) || 0);
    });
    return height;
  }

  // Puts a box at the top of the page's text area, after the boxes already
  // there, or at its foot, above the notes.
  function insertPageFloat(page, box) {
    var articles = childrenNamed(page, "ARTICLE");
    if (hasClass(box, Fixups.FLOAT_CLASS + "-top")) {
      page.insertBefore(box, articles[0] || null);
      return;
    }
    var after = articles.length ? articles[articles.length - 1] : null;
    var bottoms = pageFloats(page, "bottom");
    if (bottoms.length) {
      after = bottoms[bottoms.length - 1];
    }
    page.insertBefore(box, after ? after.nextSibling : null);
  }

  // Whether an empty mark lies past the text area. Its box has no width, so
  // at the left edge of the first column it would read as left of the text.
  function markIsOver(mark, over) {
    var rect = mark.getClientRects()[0];
    return !rect || over({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.left + 1 });
  }

  // Places the boxes whose marks lie in the page's text area; true when one
  // was placed and the page must be laid out again. A deferred box waits for
  // the next page.
  function placeFloats(page, articles, layout, deferred) {
    var placed = false;
    articles.forEach(function (article, index) {
      var over = layout.tests[index];
      article.querySelectorAll(".ld-float-mark").forEach(function (mark) {
        var box = mark[FLOAT_BOX];
        if (!box || box.parentNode || deferred.indexOf(box) >= 0 || (over && markIsOver(mark, over))) {
          return;
        }
        insertPageFloat(page, box);
        placed = true;
      });
    });
    return placed;
  }

  // The boxes on the page whose marks the boxes themselves pushed past it.
  // Word keeps a box on the page of its anchor's paragraph, so such a box
  // and its paragraph go to the next page together; left here, the box
  // printed a page before its anchor.
  // A paragraph that starts the page keeps its box, which has nowhere better
  // to go.
  // A paragraph moves with the headings kept with it, so a mark in such a
  // heading moves too.
  function strandedFloats(page, articles, layout) {
    var first = articles.length ? articles[0].firstElementChild : null;
    var moved = firstMovedBlock(articles, layout);
    return Array.prototype.filter.call(page.children, function (box) {
      var mark = isPageFloat(box) ? box[FLOAT_MARK] : null;
      var index = mark ? articles.indexOf(mark.closest("article")) : -1;
      if (index < 0 || !layout.tests[index]) {
        return false;
      }
      var block = blockOf(articles[index], mark);
      if (block === first) {
        return false;
      }
      return markIsOver(mark, layout.tests[index]) ||
        (!!moved && (block === moved || !!(moved.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING)));
    });
  }

  // The block of `article` that holds `node`.
  function blockOf(article, node) {
    while (node && node.parentNode !== article) {
      node = node.parentNode;
    }
    return node;
  }

  // Ends the page before the paragraph that anchors the first deferred box,
  // unless the page already ends before it.
  function breakBeforeAnchor(articles, layout, deferred) {
    var marks = deferred.map(function (box) {
      return box[FLOAT_MARK];
    }).sort(function (a, b) {
      return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
    var article = marks.length ? marks[0].closest("article") : null;
    var block = article ? blockOf(article, marks[0]) : null;
    if (!block || articles.indexOf(article) < 0) {
      return;
    }
    if (layout.start && !(block.compareDocumentPosition(layout.start) & Node.DOCUMENT_POSITION_FOLLOWING)) {
      return;
    }
    layout.start = block;
    layout.index = articles.indexOf(article);
    layout.whole = true;
  }

  // Splitting a paragraph can change how its kept lines wrap: a justified
  // paragraph whose last kept line broke inside a word at the foot of a
  // column took one more line once split, and that line printed in a third
  // column past the page's edge. Whatever still lies past the text area
  // after the split goes to the front of the next page. Only a page whose
  // last block ends past the text area is laid out again: doing it for every
  // page cost a 19-page paper 7% of its opening time. The check waits until
  // the next page is split (settlePending), where the layout it reads is the
  // one that page needs anyway; run at once, it laid every page out twice.
  function settleSplit(page, next, articles, styles, limit) {
    var target = childrenNamed(next, "ARTICLE")[0];
    for (var round = 0; target && round < 4; round += 1) {
      var kept = [];
      var keptStyles = [];
      articles.forEach(function (article, index) {
        if (article.parentNode === page) {
          kept.push(article);
          keptStyles.push(styles[index]);
        }
      });
      if (!kept.length || !endsPast(kept[kept.length - 1], limit)) {
        return;
      }
      var check = layOutPage(kept, keptStyles, limit);
      var article = check.start ? kept[check.index] : null;
      // Only the page's last section continues on the next page.
      if (!article || article !== kept[kept.length - 1]) {
        return;
      }
      var start = check.start;
      if (!check.whole) {
        // A block other than a paragraph that only partly fits (a table)
        // was already split by rows; moving all of it would leave a gap.
        if (start.nodeName !== "P") {
          return;
        }
        start = splitParagraph(start, check.tests[check.index]) || start;
      }
      if (start === article.firstElementChild) {
        return;
      }
      var head = target.firstElementChild;
      var front = target.firstChild;
      var tail = null;
      for (var node = start; node;) {
        var following = node.nextSibling;
        target.insertBefore(node, front);
        if (node.nodeType === Node.ELEMENT_NODE) {
          tail = node;
        }
        node = following;
      }
      joinSplitParagraph(tail, head);
    }
  }

  // Whether an article's last block ends below `limit` or right of the
  // article (in a column past its last).
  function endsPast(article, limit) {
    var last = article.lastElementChild;
    if (!last) {
      return false;
    }
    var rects = last.getClientRects();
    if (!rects.length) {
      return true;
    }
    var rect = rects[rects.length - 1];
    // A wide table may run past a one-column page's text on purpose; only a
    // column page can push text into a column beside the page.
    return rect.bottom > limit + 0.5 ||
      (columnCount(article) > 1 && rect.right > article.getBoundingClientRect().right + 1);
  }

  // Joins the moved end of a split paragraph and its continuation, which
  // the first split put at the top of the next page.
  function joinSplitParagraph(tail, head) {
    var key = paragraphKey(tail);
    if (key === null || !head || key !== paragraphKey(head) || !head.hasAttribute("data-ld-continued")) {
      return;
    }
    // The joined part ends where the continuation ended.
    var endHyphen = head.getAttribute("data-ld-hyphen");
    while (head.firstChild) {
      tail.appendChild(head.firstChild);
    }
    head.parentNode.removeChild(head);
    if (endHyphen !== null) {
      tail.setAttribute("data-ld-hyphen", endHyphen);
    } else {
      tail.removeAttribute("data-ld-hyphen");
    }
    var saved = tail[SPLIT_STYLE];
    if (saved) {
      tail.style.marginBottom = saved.marginBottom;
      tail.style.textAlignLast = saved.textAlignLast;
      tail[SPLIT_STYLE] = null;
    }
  }

  // The split page whose settleSplit waits for its next page, or null.
  var pendingSettle = null;

  // Runs the waiting settleSplit, when it waits for `next` or, with no
  // argument, whatever it waits for.
  function settlePending(next) {
    var pending = pendingSettle;
    if (!pending || (next && pending.next !== next)) {
      return;
    }
    pendingSettle = null;
    settleSplit(pending.page, pending.next, pending.articles, pending.styles, pending.limit);
  }

  // A page that begins with rows the page before could not hold continues
  // past the row after one Word split across pages (Fixups ld-saved-after)
  // when that row lies within FLOW_FILL of its top: Word's page began inside
  // the row before, which the reader could not split there, and the row or
  // two that ran over had made a page of their own.
  var OVERFLOW_PAGE = "__ldOverflowPage";

  // Whether a page split off begins at a marked row.
  function beginsAtSavedRow(page) {
    var article = childrenNamed(page, "ARTICLE")[0];
    var first = article ? article.firstElementChild : null;
    if (!first || first.nodeName !== "TABLE") {
      return false;
    }
    var row = first.rows[leadingHeaderRows(first)];
    return !!row && hasClass(row, "ld-saved-row");
  }

  // Unmarks the first marked row of a section when it is the row after one
  // Word split and lies within FLOW_FILL of the section's top. Returns
  // whether it did.
  function continueAtSavedRow(article, over, limit) {
    if (!article.querySelector("tr.ld-saved-after")) {
      return false;
    }
    var top = article.getBoundingClientRect().top;
    var near = top + (limit - top) * FLOW_FILL;
    for (var node = article.firstElementChild; node; node = node.nextElementSibling) {
      if (node.getBoundingClientRect().top > near) {
        return false;
      }
      if (node.nodeName !== "TABLE") {
        continue;
      }
      for (var index = 0; index < node.rows.length; index += 1) {
        var row = node.rows[index];
        var box = row.getClientRects()[0];
        if (!box || box.top > near || over(box)) {
          return false;
        }
        if (hasClass(row, "ld-saved-row") && !row.hasAttribute("data-ld-repeated")) {
          if (!hasClass(row, "ld-saved-after")) {
            return false;
          }
          row.classList.remove("ld-saved-row", "ld-saved-after");
          return true;
        }
      }
    }
    return false;
  }

  // Splits one page at its bottom margin and returns the new page after it,
  // or null when everything already fits or nothing more can move.
  function splitPage(page, notes) {
    settlePending(page);
    var bottom = contentBottom(page);
    if (bottom === null) {
      return null;
    }
    fillPage(page, bottom);
    var articles = childrenNamed(page, "ARTICLE");
    var styles = articles.map(function (article) {
      return article.style.cssText;
    });
    // The notes take room from the text, which can move a reference and its
    // note to the next page; a few rounds settle it.
    var placed = [];
    var layout = null;
    var deferred = [];
    for (;;) {
      for (var round = 0; round < 4; round += 1) {
        var limit = bottom - notesHeight(page) - floatsHeight(page, "bottom");
        layout = layOutPage(articles, styles, limit);
        if (page[OVERFLOW_PAGE]) {
          page[OVERFLOW_PAGE] = false;
          if (continueAtSavedRow(articles[0], layout.tests[0], limit)) {
            layout = layOutPage(articles, styles, limit);
          }
        }
        var ids = referencedNotes(page, notes, layout.tests);
        if (sameIds(ids, placed)) {
          break;
        }
        placed = ids;
        placeNotes(page, notes, ids);
      }
      if (placeFloats(page, articles, layout, deferred)) {
        continue;
      }
      var stranded = strandedFloats(page, articles, layout);
      if (stranded.length) {
        stranded.forEach(function (box) {
          page.removeChild(box);
          deferred.push(box);
        });
        continue;
      }
      // The page's last block can end inside its own spacing after: the page
      // is full, but no block lies past it. The waiting blocks come next and
      // one of them is past the page; without this the rest of the section
      // stayed on this one page.
      if (layout.start || !takeMore(articles, FILL_BATCH)) {
        break;
      }
    }
    if (deferred.length) {
      breakBeforeAnchor(articles, layout, deferred);
    }
    var next = layout.start ? moveRest(page, articles, styles, layout) : null;
    if (next) {
      next[OVERFLOW_PAGE] = !beginsAtSavedRow(next);
      pendingSettle = { page: page, next: next, articles: articles, styles: styles,
        limit: bottom - notesHeight(page) - floatsHeight(page, "bottom") };
    }
    // A one-column section keeps the height it was measured at: restored,
    // the last kept paragraph's bottom margin, dropped at the break, grew the
    // page. One holding a block taller than the page gets its own height.
    articles.forEach(function (article, index) {
      if (layout.temporary[index] && article.parentNode === page && (!next || layout.oversized)) {
        article.style.cssText = styles[index];
      } else if (article[MEASURED] && article.parentNode === page) {
        // A section keeps the height it was measured at, unless its last
        // table row then lies in the overflow column.
        var last = article.lastElementChild;
        var tall = article.style.height;
        article.style.height = article[MEASURED] + "px";
        article.style.marginBottom = "";
        if (last && last.nodeName === "TABLE" && isOver(last.rows[last.rows.length - 1], layout.tests[index])) {
          article.style.height = tall;
          article.style.marginBottom = (article[MEASURED] - parseFloat(tall)) + "px";
        }
      }
    });
    return next;
  }

  // A block that moves to the next page takes the headings before it along.
  // A chain of kept blocks that runs back to the page's first block, itself
  // kept with the next, cannot fit on any page: Word breaks it where the
  // page ends, and the page stays full. Moved, it left pages of one
  // paragraph each.
  function withHeadings(start, first) {
    var moved = start;
    var previous = start.previousElementSibling;
    while (previous && previous !== first && isHeadingBlock(previous)) {
      moved = previous;
      previous = previous.previousElementSibling;
    }
    if (previous === first && moved !== start && isHeadingBlock(first)) {
      return start;
    }
    return moved;
  }

  // The first block moveRest will move whole, the headings it takes along
  // included, or null when the page's first block or a split comes first.
  function firstMovedBlock(articles, layout) {
    var start = layout.start;
    var first = articles.length ? articles[0].firstElementChild : null;
    if (!start || start === first) {
      return null;
    }
    if (!layout.whole && (start.nodeName === "TABLE" || keptPart(start, layout.tests[layout.index]))) {
      return null;
    }
    return withHeadings(start, first);
  }

  // Moves everything from the first block past the page to a new page.
  function moveRest(page, articles, styles, layout) {
    var start = layout.start;
    var first = articles[0].firstElementChild;
    var continued = null;
    if (!layout.whole) {
      var over = layout.tests[layout.index];
      // A kept paragraph can move whole once. If it already starts the page,
      // split it at a line boundary so the rest stays on the paper.
      continued = start.nodeName === "TABLE" ? splitTable(start, over) : splitParagraph(start, over, start === first);
    }
    if (continued) {
      start = continued;
    } else if (start === first) {
      // The first block alone is taller than the page: it keeps this page.
      layout.oversized = true;
      // Its waiting rows stay with it on this page, as before the queue.
      flushRows(start.parentNode);
      start = start.nextElementSibling;
      for (var after = 1; !start && after < articles.length; after += 1) {
        start = articles[after].firstElementChild;
      }
      start = start || takePending(articles, 1);
      if (!start) {
        return null;
      }
    } else {
      start = withHeadings(start, first);
    }

    var next = page.cloneNode(false);
    // A title page's own header and footer stay on it (renderTitleChrome).
    var chrome = page[CHROME];
    next[CHROME] = chrome;
    function chromeOf(name) {
      if (!chrome) {
        return childrenNamed(page, name);
      }
      var node = name === "HEADER" ? chrome.header : chrome.footer;
      return node ? [node] : [];
    }
    chromeOf("HEADER").forEach(function (header) {
      next.appendChild(header.cloneNode(true));
    });
    var from = articles.indexOf(start.parentNode);
    for (var position = from; position < articles.length; position += 1) {
      var source = articles[position];
      var target = source.cloneNode(false);
      target.style.cssText = styles[position];
      // The section's waiting blocks follow it to the next page.
      target[PENDING] = source[PENDING];
      source[PENDING] = null;
      var node = position === from ? start : source.firstChild;
      while (node) {
        var following = node.nextSibling;
        target.appendChild(node);
        node = following;
      }
      next.appendChild(target);
      if (position > from || !source.firstElementChild) {
        page.removeChild(source);
      }
    }
    // Endnotes follow the text to its last page; placed text boxes stay.
    Array.prototype.slice.call(page.children).forEach(function (child) {
      if (child.nodeName !== "HEADER" && child.nodeName !== "ARTICLE" && child.nodeName !== "FOOTER" &&
          !child.classList.contains("ld-footnotes") && !isPageFloat(child)) {
        next.appendChild(child);
      }
    });
    chromeOf("FOOTER").forEach(function (footer) {
      next.appendChild(footer.cloneNode(true));
    });
    page.parentNode.insertBefore(next, page.nextSibling);
    if (chrome && !chrome.fitted) {
      // Fitted once, on the first page that shows them, as the rendered
      // pages were (matchWordLines).
      chrome.fitted = true;
      ["HEADER", "FOOTER"].forEach(function (name) {
        childrenNamed(next, name).forEach(function (node) {
          matchWordLines(node);
          if (name === "HEADER") {
            chrome.header = node.cloneNode(true);
          } else {
            chrome.footer = node.cloneNode(true);
          }
        });
      });
    }
    return next;
  }

  // Where Word started a page only because its text reached the bottom, it
  // saved a w:lastRenderedPageBreak, and docx-preview starts a page there.
  // When LeanDoc's text before such a start runs past the page, Word would
  // have started that page earlier too: the text that does not fit continues
  // on the page that starts there, instead of on a page of its own. Each
  // overflow had made a page that held a line or two, about twice as many
  // pages as Word for a document whose text runs a little longer here.
  // fixups.js marks these starts; page and section breaks stay where they
  // are.
  function startsAtSavedBreak(page) {
    var articles = childrenNamed(page, "ARTICLE");
    var first = articles.length ? articles[0].firstElementChild : null;
    return !!first && !!first.querySelector("[id^='" + Fixups.SAVED_PAGE_START + "']");
  }

  // The text that does not fit can span sections. Its last section is the
  // one the saved start is in, and continues in the first section of the
  // page that starts there. The sections before it ended at continuous
  // breaks: Word sets them at the top of the next page in their own columns,
  // balanced, and that page's first section follows (Word 16 on
  // tests/reader/make-section-flow-docx.mjs). Two lines of two-column text
  // before a one-column figure section had made a page of their own. Such
  // text continues when it takes at most FLOW_FILL of a page's text height.
  var FLOW_FILL = 0.1;

  // Whether the text of `page`, just split off, takes at most FLOW_FILL of
  // its text area's height.
  function isShort(page) {
    var articles = childrenNamed(page, "ARTICLE");
    var top = articles[0].getBoundingClientRect().top;
    var limit = top + (contentBottom(page) - top) * FLOW_FILL;
    fillPage(page, limit);
    return articles[articles.length - 1].getBoundingClientRect().bottom <= limit;
  }

  // What Word places itself, docx-preview draws in the column where its
  // anchor falls: a floating table (w:tblpPr), a picture with text wrapped
  // around it (wp:anchor) and a drop cap (w:framePr) as CSS floats, and a
  // picture with text above and below it, or one over the text, from the
  // start of its anchor's line. One wider than its column reaches across the
  // next column from the first, and runs past the page's edge from the last
  // (to the left, when it floats right), where Word sets a table or a
  // picture from the margin and breaks a dropped word inside its column. A
  // page break that moves can move such a thing from one column to another:
  // the caption of a figure in a 14-page paper, whole at the foot of a first
  // column, started the second column a page earlier and ran past the page.
  // A document that has one in a section with columns keeps the page breaks
  // it had (flowsInto). A one-column section has one place for it, wherever
  // the page breaks fall. A table or a picture in the text's flow goes with
  // its column in Word too.
  var wideFloats = false;

  // Whether Word places `node` itself: a float, or the picture of an anchor
  // that text does not wrap around. docx-preview makes the holder of such a
  // picture as wide as its line ("100%", text above and below) or gives it
  // no width ("0px", over the text); the holder of a picture in a line of
  // text has the picture's width.
  function isAnchored(node) {
    if (node.style.cssFloat) {
      return true;
    }
    var width = node.parentElement.style.width;
    return width === "100%" || width === "0px";
  }

  // A drop cap of one letter is not measured. Measuring anything here lays
  // the whole document out once more, and a 19-page paper whose only float
  // is such a letter, 27 px wide, opened 20 to 40 ms later.
  function isDroppedLetter(node) {
    return node.nodeName === "P" && node.textContent.length < 2;
  }

  function hasWideFloat(pages) {
    return pages.some(function (page) {
      return childrenNamed(page, "ARTICLE").some(function (article) {
        if (columnCount(article) < 2) {
          return false;
        }
        return Array.prototype.some.call(article.querySelectorAll("[style*='float'], img"), function (node) {
          return isAnchored(node) && !isDroppedLetter(node) && node.getBoundingClientRect().width > columnWidth(article);
        });
      });
    });
  }

  function flowsInto(rest, page) {
    if (!page || !startsAtSavedBreak(page)) {
      return false;
    }
    var from = childrenNamed(rest, "ARTICLE");
    var last = from[from.length - 1];
    var first = childrenNamed(page, "ARTICLE")[0];
    // A column section flows too, into a section with the same columns: in
    // two-column papers each overflow made a page that held a paragraph or
    // two, and a 17-page paper showed as 23 pages.
    if (columnCount(last) !== columnCount(first) || last.style.cssText !== first.style.cssText) {
      return false;
    }
    var same = rest.style.cssText === page.style.cssText;
    if (from.length === 1 && same) {
      // A short spill can share the next page. When the spill itself
      // fills a page, joining it consumes the saved heading break and
      // shifts every following saved start by a page.
      if (hasClass(first.firstElementChild, "ld-soft-heading")) {
        return isShort(rest);
      }
      return true;
    }
    // The two cases below move page breaks that stood before them.
    if (wideFloats) {
      return false;
    }
    // `rest` copies the size and margins of the page it came off, which are
    // those of that page's first section. Text of the one section that
    // starts `page` takes that page's own: in Word a page has the top margin
    // of the section at its top, and a paper whose title section's top
    // margin is 1 pt less than its text's showed a line and a half on a page
    // alone.
    if (from.length === 1) {
      return true;
    }
    // Earlier sections join only a page of the same size and margins (a
    // continuous section on another page size starts a new page in Word),
    // and only when the text is short. Word has no such limit. Here it
    // keeps the change to the line or two that Word fits on the page
    // before: text that takes more of a page keeps its own page, as it did,
    // because continued it moved the starts of the pages after it off
    // Word's.
    return same && isShort(rest);
  }

  // Takes every node of an article, waiting ones included, off it.
  function takeNodes(article) {
    var nodes = Array.prototype.slice.call(article.childNodes);
    nodes.forEach(function (node) {
      article.removeChild(node);
    });
    var queue = waiting(article);
    if (queue) {
      nodes = nodes.concat(queue.nodes.slice(queue.next));
    }
    article[PENDING] = null;
    return nodes;
  }

  function paragraphKey(node) {
    var match = node && node.nodeName === "P" && /(?:^|\s)ld-pi-(\d+)(?:\s|$)/.exec(node.className);
    return match ? match[1] : null;
  }

  // Moves the page `rest` holds to the front of `page`, which starts at a
  // saved page start, and removes `rest`. docx-preview split the paragraph
  // the saved start is in; its two parts become one paragraph again. The
  // sections of `rest` before its last stay sections of their own, above.
  function flowInto(rest, page) {
    var target = childrenNamed(page, "ARTICLE")[0];
    var sections = childrenNamed(rest, "ARTICLE");
    var moving = takeNodes(sections.pop());
    var staying = takeNodes(target);
    sections.forEach(function (article) {
      page.insertBefore(article, target);
    });
    var tail = null;
    for (var back = moving.length - 1; back >= 0 && !tail; back -= 1) {
      tail = moving[back].nodeType === Node.ELEMENT_NODE ? moving[back] : null;
    }
    var at = 0;
    while (at < staying.length && staying[at].nodeType !== Node.ELEMENT_NODE) {
      at += 1;
    }
    var head = at < staying.length ? staying[at] : null;
    if (paragraphKey(tail) !== null && paragraphKey(tail) === paragraphKey(head)) {
      while (head.firstChild) {
        tail.appendChild(head.firstChild);
      }
      staying.splice(at, 1);
    }
    // The first HEAD_BLOCKS blocks are laid out and the rest wait, as
    // holdBack leaves a page.
    var queued = [];
    var kept = 0;
    moving.concat(staying).forEach(function (node) {
      if (kept >= HEAD_BLOCKS || queued.length) {
        queued.push(node);
        return;
      }
      target.appendChild(node);
      if (node.nodeType === Node.ELEMENT_NODE) {
        kept += 1;
      }
    });
    target[PENDING] = { nodes: queued, next: 0 };
    // Endnotes that followed the text come along.
    Array.prototype.slice.call(rest.children).forEach(function (child) {
      if (child.nodeName !== "HEADER" && child.nodeName !== "ARTICLE" && child.nodeName !== "FOOTER" &&
          !child.classList.contains("ld-footnotes")) {
        page.appendChild(child);
      }
    });
    rest.parentNode.removeChild(rest);
  }

  // Word 2007 saved a page start at the top of each column of a section
  // with columns, not only at each page, and docx-preview starts a page at
  // every one, so each page held one column's text. Word starts a page only once its columns are
  // full. A page whose last section has columns and continues on the next
  // page at a saved start, but whose text ends before that section's last
  // column or in its upper half, ended at a column start: the next page's
  // text continues on it.
  var COLUMN_JOIN_FILL = 0.5;

  function endsAtColumnStart(page, following) {
    if (!startsAtSavedBreak(following) || page.style.cssText !== following.style.cssText) {
      return false;
    }
    var articles = childrenNamed(page, "ARTICLE");
    var last = articles[articles.length - 1];
    var first = childrenNamed(following, "ARTICLE")[0];
    var count = last ? columnCount(last) : 1;
    // splitPage leaves a column section that fits with its columns filled in
    // order, at the height it was measured at.
    if (count < 2 || columnCount(first) !== count || !last.style.height) {
      return false;
    }
    var block = last.lastElementChild;
    var rects = block ? block.getClientRects() : [];
    if (!rects.length) {
      return false;
    }
    var box = last.getBoundingClientRect();
    var rect = rects[rects.length - 1];
    return rect.left < box.right - columnWidth(last) - 1 ||
      rect.bottom <= box.top + (box.bottom - box.top) * COLUMN_JOIN_FILL;
  }

  // Puts the text of `page` in front of the text of `following`, which takes
  // its place, header and footer included, and removes `page`.
  function joinColumnPage(page, following) {
    ["HEADER", "FOOTER"].forEach(function (name) {
      var own = childrenNamed(page, name)[0];
      var theirs = childrenNamed(following, name)[0];
      if (own && theirs) {
        following.replaceChild(own, theirs);
      }
    });
    if (page[CHROME]) {
      following[CHROME] = page[CHROME];
    }
    flowInto(page, following);
  }

  // Splitting runs in slices of about SLICE_MS and lets the window handle
  // input and paint between them, as the other long steps of a render do
  // (P-04). A newer render stops it: it resolves null.
  var SLICE_MS = 40;

  // Whether the text of `page` runs past its foot by more than TALL_PAGE of
  // its text area.
  function isTall(page) {
    var bottom = contentBottom(page);
    var articles = childrenNamed(page, "ARTICLE");
    if (bottom === null || !articles.length) {
      return false;
    }
    var top = articles[0].getBoundingClientRect().top;
    var end = top;
    articles.forEach(function (article) {
      var last = article.lastElementChild;
      if (last) {
        end = Math.max(end, last.getBoundingClientRect().bottom);
      }
    });
    return end > top + (bottom - top) * TALL_PAGE;
  }

  // Laying out every page of a long document to find the tall ones cost
  // tests/perf's generated report-1000.docx 1.3 seconds and twice the
  // memory, so only a page that
  // could be tall is laid out: one that holds at least TALL_TEXT times the
  // text, or more than TALL_PARAGRAPHS times the paragraphs outside tables,
  // of a page Word filled, the middle one of the pages that end where Word
  // saved the next page's start. A page of prose that runs onto a second
  // page holds about twice the text of a full one; a page of listings or of
  // a list holds many short paragraphs. A table's cells hold many
  // paragraphs in few lines. A document with no saved page start has no
  // page Word filled to compare with, and no page is laid out.
  var TALL_TEXT = 2;
  var TALL_PARAGRAPHS = 1.75;

  // Counted without copying the page's text: textContent made a string of
  // every page, megabytes for a long document.
  function pageSize(page) {
    var text = 0;
    var paragraphs = 0;
    childrenNamed(page, "ARTICLE").forEach(function (article) {
      var walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
      for (var node = walker.nextNode(); node; node = walker.nextNode()) {
        text += node.length;
      }
      for (var block = article.firstElementChild; block; block = block.nextElementSibling) {
        paragraphs += block.nodeName === "P" ? 1 : 0;
      }
    });
    return { text: text, paragraphs: paragraphs };
  }

  function middle(values) {
    var sorted = values.slice().sort(function (a, b) {
      return a - b;
    });
    return sorted[sorted.length >> 1] || 0;
  }

  // Whether `page` starts at a saved page start. The first screen's pages
  // have their document ids moved aside already (prepareDocumentDom).
  function startsSaved(page) {
    var article = page ? childrenNamed(page, "ARTICLE")[0] : null;
    var first = article ? article.firstElementChild : null;
    return !!first && !!first.querySelector("[id^='" + Fixups.SAVED_PAGE_START + "'], [data-ld-anchor^='" +
      Fixups.SAVED_PAGE_START + "']");
  }

  // The pages of `pages` that could be tall.
  function mayBeTallPages(pages) {
    var filled = pages.filter(function (page, index) {
      return startsSaved(pages[index + 1]);
    });
    if (!filled.length) {
      return [];
    }
    var full = filled.map(pageSize);
    var text = middle(full.map(function (size) {
      return size.text;
    }));
    var paragraphs = middle(full.map(function (size) {
      return size.paragraphs;
    }));
    return pages.filter(function (page) {
      var size = pageSize(page);
      return size.text >= text * TALL_TEXT || size.paragraphs > paragraphs * TALL_PARAGRAPHS;
    });
  }

  // Splits the tall pages of `list`, pages of a long document in document
  // order, in `stage`: a copy of the document's wrapper, unzoomed and out of
  // sight. Each page of `list` ends in `stage`, the pages split from it
  // (page[SPLIT_PARTS]) after it. A tall page gets Word's lines first; the
  // others get them when they come near the window (matchWhenNear).
  var MATCHED = "__ldMatched";
  var SPLIT_PARTS = "__ldSplitParts";

  function splitTallPages(list, stage) {
    list.forEach(function (page) {
      page[SPLIT_PARTS] = [];
      stage.appendChild(page);
    });
    var tall = list.filter(isTall);
    tall.forEach(function (page) {
      if (!page[MATCHED]) {
        matchWordLines(page);
        page[MATCHED] = true;
        if (!isTall(page)) {
          return;
        }
      }
      // A page numbered already lends its unfilled fields to the pages split
      // from it; all are numbered again once the document is complete.
      resetPageFields(page);
      var notes = collectFootnotes([page]);
      var floats = takePageFloats([page]);
      pendingSettle = null;
      wideFloats = hasWideFloat([page]);
      var articles = childrenNamed(page, "ARTICLE");
      articles[articles.length - 1].setAttribute("data-ld-fill", "");
      var parts = page[SPLIT_PARTS];
      var cursor = page;
      for (var guard = 0; guard < PAGINATION_LIMIT && cursor && isTall(cursor); guard += 1) {
        var next = splitPage(cursor, notes);
        if (next) {
          next[MATCHED] = true;
          parts.push(next);
        }
        cursor = next;
      }
      settlePending();
      [page].concat(parts).forEach(function (part) {
        placeNotes(part, notes, referencedNotes(part, notes, null));
      });
      restoreFloats(floats);
    });
  }

  function paginatePages(pages, serial) {
    var result = [];
    var budget = PAGINATION_LIMIT;
    var notes = collectFootnotes(pages);
    var floats = takePageFloats(pages);
    pendingSettle = null;
    wideFloats = hasWideFloat(pages);
    pages.forEach(function (page) {
      var articles = childrenNamed(page, "ARTICLE");
      if (articles.length) {
        articles[articles.length - 1].setAttribute("data-ld-fill", "");
      }
      holdBack(page);
    });
    var index = 0;
    var cursor = null;
    return new Promise(function (resolve, reject) {
      function slice() {
        try {
          step();
        } catch (error) {
          reject(error);
        }
      }
      function step() {
        if (serial !== renderSerial) {
          resolve(null);
          return;
        }
        var sliceStart = now();
        do {
          if (!cursor) {
            if (index >= pages.length) {
              settlePending();
              // Nothing stays queued, and every note ends on the page that
              // holds its reference, including pages past the budget.
              result.forEach(function (page) {
                flushPending(page);
                placeNotes(page, notes, referencedNotes(page, notes, null));
              });
              restoreFloats(floats);
              resolve(result);
              return;
            }
            cursor = pages[index];
            index += 1;
            result.push(cursor);
          }
          var next = null;
          if (budget > 0) {
            budget -= 1;
            next = splitPage(cursor, notes);
          } else {
            settlePending();
          }
          if (next && index < pages.length && flowsInto(next, pages[index])) {
            settlePending();
            flowInto(next, pages[index]);
            next = null;
          } else if (!next && budget > 0 && index < pages.length && endsAtColumnStart(cursor, pages[index])) {
            settlePending();
            joinColumnPage(cursor, pages[index]);
            result.pop();
            cursor = null;
            continue;
          }
          if (next) {
            result.push(next);
            cursor = next;
          } else {
            flushPending(cursor);
            cursor = null;
          }
        } while (now() - sliceStart < SLICE_MS);
        window.setTimeout(slice, 0);
      }
      slice();
    });
  }

  // A hidden element measures zero, so the pages are laid out invisibly while
  // they are split: the reader pane, if hidden, is shown out of the flow, and
  // the document area is hidden until the pages are final. The newest render
  // owns this state; a stopped one leaves it to its successor.
  var measuring = null;

  function beginMeasuring(serial) {
    if (!measuring) {
      var pane = elements.readerPane;
      measuring = { paneWasHidden: pane.hidden };
      if (pane.hidden) {
        pane.style.visibility = "hidden";
        pane.style.position = "absolute";
        pane.style.inset = "0";
        pane.hidden = false;
      }
      elements.docBody.style.visibility = "hidden";
    }
    measuring.serial = serial;
  }

  // A stopped render leaves its half-split pages hidden; the next render
  // that shows a document clears it (showDocumentBody).
  function endMeasuring(serial, stopped) {
    if (!measuring || measuring.serial !== serial) {
      return;
    }
    var pane = elements.readerPane;
    if (measuring.paneWasHidden) {
      pane.hidden = true;
      pane.style.visibility = "";
      pane.style.position = "";
      pane.style.inset = "";
    }
    if (!stopped) {
      showDocumentBody();
    }
    measuring = null;
  }

  function showDocumentBody() {
    elements.docBody.style.visibility = "";
  }

  // `body` gets Word's lines first, in a task of its own: in the same task
  // as the first layout, a 1,500-row table held the window for 600 ms
  // where 380 is the layout alone.
  function paginateMeasurable(pages, serial, body) {
    beginMeasuring(serial);
    return new Promise(function (resolve) {
      window.setTimeout(resolve, 0);
    }).then(function () {
      if (serial !== renderSerial) {
        return null;
      }
      body.forEach(matchWordLines);
      return paginatePages(pages, serial);
    }).then(function (result) {
      endMeasuring(serial, !result);
      return result;
    }, function (error) {
      endMeasuring(serial);
      throw error;
    });
  }

  // docx-preview writes a sub- or superscript, a radical's degree, and a
  // function name as a token element (<mn>, <ms>) that holds one <ms> per
  // run. A token element lays element children out one under the other, so
  // a subscript of four runs, "sess", printed one letter per line. Such a
  // token becomes an <mrow>, which sets its runs in a line.
  var MATHML = "http://www.w3.org/1998/Math/MathML";

  function fixMathTokens(container) {
    if (!container.querySelectorAll) {
      return;
    }
    container.querySelectorAll("math mn, math ms, math mi, math mo, math mtext").forEach(function (token) {
      if (!token.firstElementChild) {
        return;
      }
      var row = document.createElementNS(MATHML, "mrow");
      Array.prototype.forEach.call(token.attributes, function (attribute) {
        row.setAttribute(attribute.name, attribute.value);
      });
      while (token.firstChild) {
        row.appendChild(token.firstChild);
      }
      token.parentNode.replaceChild(row, token);
    });
  }

  // Word breaks an equation wider than its column after a comma or before a
  // relation or operator, and every line stays in the column. Chrome's
  // MathML does not wrap: an equation in a table cell of a two-column paper
  // widened its table across the gap, over the next column's text. An
  // equation that reaches past its paragraph, or fills its paragraph and
  // makes its table wider than a column, is cut at those breaks into
  // equations of their own, which the line wraps between, left-aligned in
  // one block as Word sets them.
  var MATH_TOKEN = /^(ms|mi|mn|mo|mtext)$/i;
  var MATH_OPERATOR = /[=+\-*\/<>\u00b1\u00d7\u00f7\u2212\u2248\u2260\u2264\u2265]/;

  function wrapWideMaths(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var maths = container.querySelectorAll("math");
    if (!maths.length) {
      return;
    }
    Array.prototype.filter.call(maths, function (math) {
      return mathExcess(math) > 0.5;
    }).forEach(function (math) {
      Array.prototype.slice.call(math.children).forEach(splitMathToken);
      var block = document.createElement("span");
      block.className = "ld-math-lines";
      var part = null;
      Array.prototype.slice.call(math.children).forEach(function (item, index, items) {
        if (!part || breaksBefore(items, index)) {
          part = block.appendChild(math.cloneNode(false));
        }
        part.appendChild(item);
      });
      math.parentNode.replaceChild(block, math);
    });
  }

  // How far the equation reaches past its paragraph, or, when it fills its
  // paragraph, how much wider than a column its block is. An equation that
  // fits stays whole.
  function mathExcess(math) {
    var paragraph = math.closest("p");
    if (!paragraph) {
      return 0;
    }
    var rect = math.getBoundingClientRect();
    var own = paragraph.getBoundingClientRect();
    // Not laid out (a hidden pane): nothing to compare, and every equation
    // looked wider than its 0-wide column.
    if (!own.width) {
      return 0;
    }
    var excess = rect.right - own.right;
    var article = paragraph.closest("article");
    if (!article || rect.width < own.width - 1) {
      return excess;
    }
    var outer = paragraph;
    while (outer.parentElement !== article) {
      outer = outer.parentElement;
    }
    return Math.max(excess, outer.getBoundingClientRect().width - columnWidth(article));
  }

  function columnWidth(article) {
    var style = getComputedStyle(article);
    var count = parseInt(style.columnCount, 10) || 1;
    var scale = article.offsetWidth ? article.getBoundingClientRect().width / article.offsetWidth : 1;
    var inner = article.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    return (inner - (parseFloat(style.columnGap) || 0) * (count - 1)) / count * scale;
  }

  // "a, b = c / d" becomes "a, " "b " "= c " "/ d": a break may follow a
  // comma and its spaces, or come before an operator, a slash among them.
  function splitMathToken(token) {
    if (!MATH_TOKEN.test(token.nodeName) || token.firstElementChild) {
      return;
    }
    var text = token.textContent;
    var pieces = [];
    var start = 0;
    for (var index = 0; index < text.length; index += 1) {
      var character = text.charAt(index);
      if (character === ",") {
        var end = index + 1;
        while (text.charAt(end) === " ") {
          end += 1;
        }
        pieces.push(text.slice(start, end));
        start = end;
        index = end - 1;
      } else if (index > start && MATH_OPERATOR.test(character)) {
        pieces.push(text.slice(start, index));
        start = index;
      }
    }
    if (start < text.length) {
      pieces.push(text.slice(start));
    }
    if (pieces.length < 2) {
      return;
    }
    pieces.forEach(function (piece) {
      var copy = token.cloneNode(false);
      copy.textContent = piece;
      token.parentNode.insertBefore(copy, token);
    });
    token.parentNode.removeChild(token);
  }

  // A space of its own (<mspace>, from math.js) stays at the end of the
  // line before a break, so every line starts at its first character.
  function breaksBefore(items, index) {
    var item = items[index];
    if (/^mspace$/i.test(item.nodeName)) {
      return false;
    }
    var at = index - 1;
    while (at > 0 && /^mspace$/i.test(items[at].nodeName)) {
      at -= 1;
    }
    var before = items[at];
    return (MATH_TOKEN.test(before.nodeName) && /,\s*$/.test(before.textContent)) ||
      (MATH_TOKEN.test(item.nodeName) && MATH_OPERATOR.test(item.textContent.trim().charAt(0)));
  }

  // Width of one space in each run font, for shrinkJustifiedSpaces.
  var spaceContext = null;
  var spaceWidths = new Map();

  function spaceWidthOf(style) {
    var font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(" ");
    if (!spaceWidths.has(font)) {
      spaceContext = spaceContext || document.createElement("canvas").getContext("2d");
      spaceContext.font = font;
      spaceWidths.set(font, spaceContext.measureText(" ").width);
    }
    return spaceWidths.get(font);
  }

  function hasOwnSpace(element) {
    for (var node = element.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 3 && node.data.indexOf(" ") >= 0) {
        return true;
      }
    }
    return false;
  }

  function hasOwnText(element) {
    for (var node = element.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 3 && /\S/.test(node.data)) {
        return true;
      }
    }
    return false;
  }

  // Word makes each line as tall as the text on it. In CSS every line is at
  // least as tall as its paragraph's own font, which often comes from a
  // style the runs override: the cells of the survey's tables set 8 pt runs
  // in a Table Grid style of 11 pt, so every row was a third taller than
  // Word's and the tables pushed two pages' worth of text onward. A
  // paragraph with text takes the size of its largest run. Empty paragraphs
  // keep the size of their mark (Fixups.prepareModel). The paragraph also
  // takes that run's font: a strut in another font sits on the same
  // baseline with other ascent and descent, which made the 8 pt cells
  // 9.96 pt tall where Word's lines are 9.22 pt.
  //
  // Every pass below reads all computed styles first and writes after. A
  // write between two reads makes the browser restyle the document again,
  // and a 1,000-page report took three times as long to open.
  function fitParagraphsToRuns(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var changes = [];
    container.querySelectorAll("p").forEach(function (paragraph) {
      var largest = 0;
      var smallest = Infinity;
      var family = "";
      [paragraph].concat(Array.prototype.slice.call(paragraph.querySelectorAll("span"))).forEach(function (element) {
        if (hasOwnText(element)) {
          var style = getComputedStyle(element);
          var size = parseFloat(style.fontSize) || 0;
          smallest = Math.min(smallest, size);
          if (size > largest) {
            largest = size;
            family = style.fontFamily;
          }
        }
      });
      if (!largest) {
        return;
      }
      var own = getComputedStyle(paragraph);
      var ownSize = parseFloat(own.fontSize);
      // A paragraph whose text is all one size larger than its mark takes
      // that size too, unless it is numbered (its label keeps the mark's).
      var grows = ownSize < largest - 0.01 && smallest > largest - 0.01 && !/(^|\s)docx-num-/.test(paragraph.className);
      var size = ownSize > largest + 0.01 || grows ? largest + "px" : "";
      var font = family && own.fontFamily !== family ? family : "";
      // docx-preview gives a paragraph a min-height of its style's size
      // (w:sz), so that an empty one keeps a line; with text, the floor held
      // a one-line paragraph of 8 pt runs in a 10 pt style at 10 pt, where
      // Word's line is 9.2 pt, and a box of two tables ran 10 pt taller.
      var floor = size && Math.abs(parseFloat(own.minHeight) - parseFloat(own.fontSize)) < 0.01 ? size : "";
      if (size || font) {
        changes.push([paragraph, size, font, floor]);
      }
    });
    changes.forEach(function (change) {
      if (change[1]) {
        change[0].style.fontSize = change[1];
      }
      if (change[3]) {
        change[0].style.minHeight = change[3];
      }
      if (change[2]) {
        change[0].style.fontFamily = change[2];
      }
    });
  }

  // Lets the spaces of justified lines shrink as far as Word lets them (see
  // Fixups.justifiedWordSpacing). Runs before the pages are measured, since
  // it changes where lines and pages break.
  function shrinkJustifiedSpaces(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var changes = [];
    container.querySelectorAll("p").forEach(function (paragraph) {
      if (getComputedStyle(paragraph).textAlign !== "justify") {
        return;
      }
      [paragraph].concat(Array.prototype.slice.call(paragraph.querySelectorAll("span"))).forEach(function (element) {
        if (hasOwnSpace(element)) {
          var spacing = Fixups.justifiedWordSpacing(spaceWidthOf(getComputedStyle(element)));
          if (spacing) {
            changes.push([element, spacing + "px"]);
          }
        }
      });
    });
    changes.forEach(function (change) {
      change[0].style.wordSpacing = change[1];
    });
  }

  // One shared rule per distinct value instead of an inline style on every
  // paragraph: in Chromium an element with an inline style gets a computed
  // style of its own, and 13,200 of them took the 1,000-page report from
  // 294 to 720 MiB.
  var lineRules = { sheet: null, names: new Map() };

  function lineClass(property, value) {
    var key = property + ":" + value;
    if (!lineRules.names.has(key)) {
      if (!lineRules.sheet) {
        var element = document.createElement("style");
        element.id = "ldLineRules";
        document.head.appendChild(element);
        lineRules.sheet = element.sheet;
      }
      var name = "ld-l" + lineRules.names.size;
      // #docBody outranks docx-preview's class rules; inline styles still
      // win, as they did when these were inline.
      lineRules.sheet.insertRule("#docBody ." + name + " { " + property + ": " + value + "; }",
        lineRules.sheet.cssRules.length);
      lineRules.names.set(key, name);
    }
    return lineRules.names.get(key);
  }

  function firstFamily(fontFamily) {
    return (fontFamily.split(",")[0] || "").replace(/["']/g, "").trim();
  }

  // The browser's normal line height for an installed font, as a multiple of
  // the size; measured at 1000 px, where rounding to whole pixels does not
  // matter. NaN when the font is not installed: the browser then draws
  // another font, and its measure would be that font's.
  var lineMeasures = new Map();

  function installedLineHeight(family) {
    if (lineMeasures.has(family)) {
      return lineMeasures.get(family);
    }
    // The probe sits in a box with strict containment, so measuring it lays
    // out only the box. In the page's own flow each measure laid out the
    // whole document again: a 1,500-row table spent 3 seconds here.
    var box = document.createElement("div");
    box.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;" +
      "contain:strict;visibility:hidden";
    var probe = document.createElement("span");
    probe.style.cssText = "position:absolute;white-space:nowrap;" +
      "font-size:1000px;line-height:normal;display:inline-block";
    probe.textContent = "Hxgmilw0";
    box.appendChild(probe);
    document.body.appendChild(box);
    function measure(stack) {
      probe.style.fontFamily = stack;
      var box = probe.getBoundingClientRect();
      return { width: box.width, height: box.height };
    }
    var quoted = "\"" + family.replace(/"/g, "") + "\"";
    var installed = ["serif", "monospace"].some(function (generic) {
      var own = measure(quoted + ", " + generic);
      var other = measure(generic);
      return own.width !== other.width || own.height !== other.height;
    });
    var value = installed ? measure(quoted + ", serif").height / 1000 : NaN;
    document.body.removeChild(box);
    lineMeasures.set(family, value);
    return value;
  }

  // Each paragraph's single line is its font's, as in Word (see
  // Fixups.wordSingleLine): Calibri and Aptos lines are 1.22 times the size,
  // not the 1.15 of Times New Roman, and documents in them ran short. A
  // paragraph that inherits line-height: normal gets the same number, since
  // normal follows the font the browser draws, which for Aptos is another.
  function setSingleLines(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var found = [];
    container.querySelectorAll("p").forEach(function (paragraph) {
      var style = getComputedStyle(paragraph);
      if (firstFamily(style.fontFamily)) {
        found.push([paragraph, style.fontFamily, style.lineHeight === "normal"]);
      }
    });
    // Measured before any write, so the probe lays out a clean page.
    var singles = new Map();
    found.forEach(function (entry) {
      var stack = entry[1];
      if (singles.has(stack)) {
        return;
      }
      // A missing font is drawn in the first installed family after it (its
      // stand-in, Fixups.withFontFallback), which then sets the line.
      var measured = NaN;
      stack.split(",").some(function (name) {
        measured = installedLineHeight(name.replace(/["']/g, "").trim());
        return !isNaN(measured);
      });
      singles.set(stack, String(Fixups.wordSingleLine(firstFamily(stack), measured)));
    });
    var empty = [];
    found.forEach(function (entry) {
      var paragraph = entry[0];
      var single = singles.get(entry[1]);
      paragraph.classList.add(lineClass("--ld-line", single));
      if (entry[2]) {
        paragraph.classList.add(lineClass("line-height", single));
      }
      if (!/\S/.test(paragraph.textContent)) {
        empty.push(paragraph);
      }
    });
    // An empty paragraph is one line tall in Word. docx-preview gives it
    // 1em: an ACM template's footer of 17 empty 9 pt lines was 153 pt
    // where Word's is 176, and Word's first page held a line less.
    var heights = empty.map(function (paragraph) {
      return parseFloat(getComputedStyle(paragraph).lineHeight);
    });
    empty.forEach(function (paragraph, index) {
      if (heights[index] > 0) {
        paragraph.style.minHeight = heights[index] + "px";
      }
    });
  }

  // Runs set in an Aptos font that is not installed are drawn in Calibri
  // (or Carlito); letter spacing brings them to Aptos's average width (see
  // Fixups.standInSpacing). Lines in Arial, the old stand-in, were 5.6%
  // longer than Word's and Aptos documents ran pages long. Runs in a
  // missing monospaced font (Fixups.monoAdvance) are spaced by the
  // difference between its advance and the one of the stand-in drawn.
  function matchStandInWidths(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var calibri = !isNaN(installedLineHeight("Calibri")) || !isNaN(installedLineHeight("Carlito"));
    var changes = [];
    container.querySelectorAll("p, span").forEach(function (element) {
      if (!hasOwnText(element)) {
        return;
      }
      var style = getComputedStyle(element);
      var stack = style.fontFamily;
      var family = firstFamily(stack);
      var spacing = calibri ? Fixups.standInSpacing(family) : 0;
      var fallback = !calibri && family.toLowerCase() === "calibri" && style.letterSpacing === "normal" &&
        /[a-z]/i.test(element.textContent);
      if (spacing) {
        changes.push([element, family, spacing]);
      } else if (fallback || Fixups.monoAdvance(family)) {
        changes.push([element, family, stack]);
      }
    });
    // Probed before any write, so the probe lays out a clean page.
    var missing = new Map();
    var advances = new Map();
    changes.forEach(function (change) {
      if (!missing.has(change[1])) {
        missing.set(change[1], isNaN(installedLineHeight(change[1])));
      }
      if (typeof change[2] === "string" && missing.get(change[1]) && !advances.has(change[2])) {
        advances.set(change[2], measureStandInSpacing(change[1], change[2]));
      }
    });
    changes.forEach(function (change) {
      var spacing = typeof change[2] === "string" ? advances.get(change[2]) : change[2];
      if (missing.get(change[1]) && spacing) {
        change[0].classList.add(lineClass("letter-spacing", spacing + "em"));
      }
    });
  }

  // Measure the actual substitute once per stack in a contained box.
  // A separate canvas for Calibri added work before the first screen.
  function measureStandInSpacing(family, stack) {
    var box = document.createElement("div");
    box.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;" +
      "contain:strict;visibility:hidden";
    var probe = document.createElement("span");
    probe.style.cssText = "position:absolute;white-space:pre;font-size:1000px;display:inline-block";
    probe.style.fontFamily = stack;
    box.appendChild(probe);
    document.body.appendChild(box);
    if (family.toLowerCase() === "calibri") {
      // Without Calibri or Carlito, a generic sans face can be much wider.
      // Spread the difference from Word 365's 372 pt at 12 pt over the
      // sample from tests/reader/parity/word-widths.ps1, in em.
      var sample = "The quick brown fox jumps over the lazy dog, then reads 1234567890 pages.";
      probe.style.fontSize = "12pt";
      probe.textContent = sample;
      var width = probe.getBoundingClientRect().width * 0.75;
      document.body.removeChild(box);
      return (372 - width) / (12 * sample.length);
    }
    // Adjust a fixed advance only if the substitute is monospaced.
    probe.textContent = "0000000000";
    var digits = probe.getBoundingClientRect().width / 10000;
    probe.textContent = "iiiiiiiiii";
    var narrow = probe.getBoundingClientRect().width / 10000;
    document.body.removeChild(box);
    if (!(digits > 0) || Math.abs(digits - narrow) > 0.001) {
      return 0;
    }
    var spacing = Math.round((Fixups.monoAdvance(family) - digits) * 10000) / 10000;
    return Math.abs(spacing) >= 0.001 ? spacing : 0;
  }

  // A line that holds only pictures is as tall as its tallest picture in
  // Word. In CSS a picture sits on the baseline and the paragraph's font
  // adds its descent and half its leading below it: a Calibri line at 1.15
  // grew 5.6 px under each picture. Such a picture is aligned to the
  // bottom of its line instead. Lines with text keep the baseline.
  var PICTURE_LINE_CLASS = "ld-picture-line";

  function fitPictureLines(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var paragraphs = new Set();
    container.querySelectorAll("p img").forEach(function (image) {
      paragraphs.add(image.closest("p"));
    });
    paragraphs.forEach(function (paragraph) {
      if (!paragraph || /\S/.test(paragraph.textContent) ||
          paragraph.querySelector(ATOMIC_SELECTOR.replace("img, ", "") + ", br")) {
        return;
      }
      var pictures = [];
      var inline = Array.prototype.every.call(paragraph.querySelectorAll("img"), function (image) {
        var holder = image.parentElement;
        var picture = holder && holder.nodeName === "DIV" && holder.style.display === "inline-block" ? holder : image;
        if (picture.style.float || picture.style.position === "absolute" ||
            (picture !== image && (image.style.position === "absolute" || holder.parentElement.closest("p") !== paragraph))) {
          return false;
        }
        pictures.push(picture);
        return true;
      });
      if (inline && pictures.length) {
        pictures.forEach(function (picture) {
          picture.classList.add(PICTURE_LINE_CLASS);
        });
      }
    });
  }

  // Line heights and line breaks as Word makes them, before pages are split.
  function matchWordLines(container) {
    clipExactRows(container);
    fitPictureLines(container);
    matchStandInWidths(container);
    fitParagraphsToRuns(container);
    setSingleLines(container);
    // After the runs' sizes are read (fitParagraphsToRuns), so the smaller
    // capitals do not set a paragraph's size; before any line is measured.
    matchSmallCaps(container);
    alignLabels(container);
    // Before the tabs: setTabStops reads the layout this pass reads, so a
    // page with no wide equation is not laid out again. Read after the last
    // pass, it laid the 19-page paper's body out once more (6 MiB).
    wrapWideMaths(container);
    setTabStops(container);
    shrinkJustifiedSpaces(container);
  }

  // Word draws small capitals (w:smallCaps) at 80% of the run's size,
  // rounded to the nearest half point (11.5 pt runs get 9 pt letters), and
  // its spaces too; Chrome draws them at 70% and keeps the spaces whole. A
  // centred IEEE heading's first line was 3.7 pt narrower than Word's, took
  // one word more and moved its label 12 pt left. Each run of lower case
  // letters and spaces in small-capital text becomes a span of capitals at
  // that size (the text itself is kept, for copying and search). Digits,
  // punctuation and capitals stay at full size, as in Word's PDF. A run in
  // capitals as well (w:caps) is left alone: Word draws all of it in full
  // size capitals. A letter whose capital is two letters ("ß") stays as it
  // is, at the small size, as in Word.
  var SMALL_CAPS_CLASS = "ld-sc";
  var SMALL_CAPS_KEEP_CLASS = "ld-sc-keep";
  var smallCapsSelectors = new WeakMap();

  function smallCapsSelector() {
    var selectors = ['[style*="small-caps"]'];
    Array.prototype.forEach.call(document.styleSheets, function (sheet) {
      var found = smallCapsSelectors.get(sheet);
      if (!found) {
        found = [];
        var rules = null;
        try {
          rules = sheet.cssRules;
        } catch (error) {
          rules = null;
        }
        Array.prototype.forEach.call(rules || [], function (rule) {
          if (rule.selectorText && rule.style && /small-caps/.test(rule.style.fontVariant || rule.style.fontVariantCaps || "") &&
              rule.selectorText.indexOf("." + SMALL_CAPS_CLASS) < 0) {
            found.push(rule.selectorText);
          }
        });
        smallCapsSelectors.set(sheet, found);
      }
      selectors = selectors.concat(found);
    });
    return selectors.join(",");
  }

  // The small letters' size as a share of the run's: 80% of the size in
  // points, to the nearest half point.
  function smallCapsScale(fontSize) {
    var points = parseFloat(fontSize) * 0.75;
    return points > 0 ? Math.round(points * 1.6) / 2 / points : 0.8;
  }

  function smallCapsSpan(text, scale, keep) {
    var small = document.createElement("span");
    small.className = keep ? SMALL_CAPS_CLASS + " " + SMALL_CAPS_KEEP_CLASS : SMALL_CAPS_CLASS;
    small.style.fontSize = scale + "em";
    small.textContent = text;
    return small;
  }

  function matchSmallCaps(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var elements = [];
    container.querySelectorAll(smallCapsSelector()).forEach(function (element) {
      if (!hasOwnText(element)) {
        return;
      }
      var style = getComputedStyle(element);
      if (style.fontVariantCaps === "small-caps" && style.textTransform !== "uppercase") {
        elements.push({ element: element, scale: smallCapsScale(style.fontSize) });
      }
    });
    elements.forEach(function (item) {
      var element = item.element;
      Array.prototype.slice.call(element.childNodes).forEach(function (node) {
        if (node.nodeType !== 3 || !/[^\S\u00a0]|\p{Ll}/u.test(node.data)) {
          return;
        }
        var parts = node.data.split(/((?:[^\S\u00a0]|\p{Ll})+)/u);
        var fragment = document.createDocumentFragment();
        parts.forEach(function (part, index) {
          if (!part) {
            return;
          }
          if (!(index % 2)) {
            fragment.appendChild(document.createTextNode(part));
            return;
          }
          if (part.toUpperCase().length === part.length) {
            fragment.appendChild(smallCapsSpan(part, item.scale, false));
            return;
          }
          // Letters whose capital is more than one letter, apart.
          part.split(/(\p{Ll})/u).reduce(function (runs, piece) {
            if (piece) {
              var keep = piece.length === 1 && piece.toUpperCase().length > 1;
              var last = runs[runs.length - 1];
              if (last && last.keep === keep) {
                last.text += piece;
              } else {
                runs.push({ text: piece, keep: keep });
              }
            }
            return runs;
          }, []).forEach(function (run) {
            fragment.appendChild(smallCapsSpan(run.text, item.scale, run.keep));
          });
        });
        element.replaceChild(fragment, node);
      });
    });
  }

  // A numbering label Word centres (or right-aligns) on the indent
  // (Fixups.markTabs marks its paragraph): the label moves back by half (or
  // all) of its width, before the tab after it is sized. A heading numbered
  // "III." in a centred level started its label 6 pt right of Word's.
  function alignLabels(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var paragraphs = Array.prototype.slice.call(container.querySelectorAll("p.ld-lj-center, p.ld-lj-right"));
    var widths = paragraphs.map(function (paragraph) {
      return parseFloat(getComputedStyle(paragraph, "::before").width) || 0;
    });
    paragraphs.forEach(function (paragraph, index) {
      var share = paragraph.classList.contains("ld-lj-center") ? 0.5 : 1;
      paragraph.style.setProperty("--ld-lj", -widths[index] * share + "px");
    });
  }

  // Word's tab stops (Fixups.markTabs). A tab goes to the first stop past
  // it: one of the paragraph's own, the stop a hanging indent makes at the
  // left indent, or after the paragraph's last stop a default one every
  // documentTabInterval points. Stops are measured from the left edge of
  // the paragraph's column or cell. A right or centred stop ends or centres
  // the text after the tab on the stop. Each round sizes one tab of every
  // paragraph, the first tabs first: all positions are read, then all widths
  // written, so the document is laid out once a round, not once a tab.
  var documentTabInterval = 36;
  var TAB_LEADERS = { o: ".", m: "\u00b7", h: "-", u: "_" };
  var TAB_WIDTH_CLASS = /(^|\s)ld-l\d+(?=\s|$)/g;

  function tabParagraph(paragraph) {
    var style = getComputedStyle(paragraph);
    var box = paragraph.getBoundingClientRect();
    var width = parseFloat(style.width);
    if (style.direction === "rtl" || !(box.width > 0) || !(width > 0)) {
      return null;
    }
    // Rectangles are zoomed, computed lengths are not.
    var scale = box.width / width;
    var marginLeft = parseFloat(style.marginLeft) || 0;
    var indent = marginLeft * 0.75;
    var stops = Fixups.parseTabStops(paragraph.className);
    var last = 0;
    stops.forEach(function (stop) {
      last = Math.max(last, stop.position);
    });
    if ((parseFloat(style.textIndent) || 0) < 0) {
      stops.push({ kind: "l", position: indent, leader: "" });
    }
    stops.sort(function (a, b) {
      return a.position - b.position;
    });
    return { margin: marginLeft * scale, perPoint: scale * 4 / 3, stops: stops, last: last,
      right: (marginLeft + width) * 0.75, marginRight: parseFloat(style.marginRight) || 0,
      label: alignedLabel(paragraph, style, scale) };
  }

  // A label Word centres (or right-aligns) on the indent (alignLabels) sits
  // there in Word's own frame, and the tab after it goes to the first stop
  // past the label's right edge, wherever the line itself lands: in a
  // centred heading "I." ended 5.9 pt / 2 past the indent and the text
  // started at the style's 10.8 pt stop, 7.8 pt after the label. Measured
  // from the column, the label tab took 10.3 pt. Returns where the line
  // starts in that frame (points from the column) and how far past the
  // line's start the label ends (pixels), or null.
  function alignedLabel(paragraph, style, scale) {
    if (!paragraph.classList.contains("ld-lj-center") && !paragraph.classList.contains("ld-lj-right")) {
      return null;
    }
    var first = paragraph.querySelector("span." + Fixups.TAB_CLASS);
    if (!first) {
      return null;
    }
    var head = document.createRange();
    head.setStart(paragraph, 0);
    head.setEndBefore(first);
    if (/\S/.test(head.toString())) {
      return null;
    }
    var width = parseFloat(getComputedStyle(paragraph, "::before").width) || 0;
    var share = paragraph.classList.contains("ld-lj-center") ? 0.5 : 1;
    return { tab: first, start: ((parseFloat(style.marginLeft) || 0) + (parseFloat(style.textIndent) || 0)) * 0.75,
      past: width * (1 - share) * scale };
  }

  // Where a tab's line measures from: the left of the paragraph's fragment
  // that holds the line, less its left margin. A paragraph can move to the
  // other column between rounds, as earlier tabs get their widths, and one
  // split across columns has a fragment in each; measured from where it was
  // first, a heading's second tab in the right column took no width.
  function tabOrigin(item, line) {
    var rects = item.paragraph.getClientRects();
    var fragment = rects[0];
    for (var index = 0; index < rects.length; index += 1) {
      var rect = rects[index];
      if (line.top >= rect.top - 1 && line.bottom <= rect.bottom + 1 && line.left >= rect.left - 1 - item.info.margin &&
          line.left <= rect.right + 1) {
        fragment = rect;
        break;
      }
    }
    return fragment ? fragment.left - item.info.margin : 0;
  }

  // How far past the paragraph's right indent (in points) its furthest
  // right, centred or decimal stop lies. A tab passes every stop its line
  // has already passed, so one tab can reach the last.
  function overhang(info) {
    var reach = 0;
    info.stops.forEach(function (stop) {
      if (stop.kind !== "l") {
        reach = Math.max(reach, stop.position - info.right);
      }
    });
    return reach > TAB_SLACK ? reach : 0;
  }

  // A tab that already ends on a stop has passed it. Chrome places text in
  // 1/64 px steps and widths are rounded to 0.01 pt, so a tab sized to
  // reach 14.4 pt can end at 14.39 pt: the next tab then went 0.01 pt to
  // the same stop, and a heading's text sat 21.6 pt left of Word's.
  var TAB_SLACK = 0.06;
  function nextTabStop(info, x) {
    for (var index = 0; index < info.stops.length; index += 1) {
      if (info.stops[index].position > x + TAB_SLACK) {
        return info.stops[index];
      }
    }
    var interval = documentTabInterval;
    var position = (Math.floor(Math.max(info.last, 0) / interval) + 1) * interval;
    while (position <= x + TAB_SLACK) {
      position += interval;
    }
    return { kind: "l", position: position, leader: "" };
  }

  function widthOnLine(range, line) {
    var left = Infinity;
    var right = -Infinity;
    Array.prototype.forEach.call(range.getClientRects(), function (rect) {
      if (rect.width > 0 && rect.bottom > line.top + 1 && rect.top < line.bottom - 1) {
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
      }
    });
    return right > left ? right - left : 0;
  }

  // The width of a range's text laid on one line: the widths of the lines it
  // takes, added. Text after a centred or right tab that wraps would fit on
  // the line with a narrower tab, as Word sets it.
  function widthAcrossLines(range) {
    var lines = [];
    Array.prototype.forEach.call(range.getClientRects(), function (rect) {
      if (!(rect.width > 0)) {
        return;
      }
      var line = null;
      for (var index = 0; index < lines.length && !line; index += 1) {
        if (rect.top < lines[index].bottom - 1 && rect.bottom > lines[index].top + 1) {
          line = lines[index];
        }
      }
      if (line) {
        line.left = Math.min(line.left, rect.left);
        line.right = Math.max(line.right, rect.right);
      } else {
        lines.push({ top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right });
      }
    });
    return lines.reduce(function (sum, line) {
      return sum + line.right - line.left;
    }, 0);
  }

  // The width of the text after a tab up to the next tab, as if on one
  // line. A page field still holds its markers and keyword until the page is
  // numbered (Fixups.PAGE_FIELD_START, numberPageFields); they are not
  // printed, so their width is left out, and the field's own text is
  // reported so the tab can follow the number each page prints.
  function textAfterTab(tab, next, paragraph, line) {
    var range = document.createRange();
    range.setStartAfter(tab);
    if (next) {
      range.setEndBefore(next);
    } else {
      range.setEnd(paragraph, paragraph.childNodes.length);
    }
    var result = { width: widthAcrossLines(range), fieldChars: 0, fieldWidth: 0 };
    if (paragraph.textContent.indexOf(Fixups.PAGE_FIELD_START) < 0) {
      return result;
    }
    var part = document.createRange();
    var measure = function (node, start, end) {
      part.setStart(node, start);
      part.setEnd(node, end);
      return widthOnLine(part, line);
    };
    var walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      if (!range.intersectsNode(node)) {
        continue;
      }
      var text = node.nodeValue;
      var start = text.indexOf(Fixups.PAGE_FIELD_START);
      while (start >= 0) {
        var colon = text.indexOf(":", start);
        var end = colon < 0 ? -1 : text.indexOf(Fixups.PAGE_FIELD_END, colon);
        if (end < 0) {
          break;
        }
        result.width -= measure(node, start, colon + 1) + measure(node, end, end + 1);
        result.fieldChars += end - colon - 1;
        result.fieldWidth += measure(node, colon + 1, end);
        start = text.indexOf(Fixups.PAGE_FIELD_START, end);
      }
    }
    result.width = Math.max(0, result.width);
    return result;
  }

  var TAB_FIELD = "data-ld-tab-field";

  // A right or centred tab before a page number was sized for the number
  // Word saved; each page prints its own, which may have more or fewer
  // digits. Digits are equally wide in the fonts documents use, so the tab
  // gives up the width of the digits added, or half of it when centred,
  // without measuring the page again.
  function refitFieldTabs(paragraph, added) {
    paragraph.querySelectorAll("span[" + TAB_FIELD + "]").forEach(function (tab) {
      var parts = tab.getAttribute(TAB_FIELD).split(" ");
      var width = Number(parts[1]) - added * Number(parts[2]) * (parts[0] === "c" ? 0.5 : 1);
      tab.className = tab.className.replace(TAB_WIDTH_CLASS, "") + " " +
        lineClass("width", Math.max(0, Math.round(width * 100) / 100) + "pt");
    });
  }

  function setTabStops(container) {
    if (!container.querySelectorAll) {
      return;
    }
    var items = [];
    var byParagraph = new Map();
    container.querySelectorAll("span." + Fixups.TAB_CLASS).forEach(function (tab) {
      var paragraph = tab.closest("p");
      if (!paragraph) {
        return;
      }
      var item = byParagraph.get(paragraph);
      if (!item) {
        item = { paragraph: paragraph, tabs: [], info: undefined };
        byParagraph.set(paragraph, item);
        items.push(item);
      }
      item.tabs.push(tab);
    });
    // Word keeps a right, centred or decimal stop past the right indent, and
    // the line its tab is on reaches out to the stop. Here such a line
    // wrapped before its tabs had their widths: a contents page whose dotted
    // stop sat 5 pt past the indent took 18 pages to Word's 15. A paragraph
    // with a tab reaches out to such a stop.
    var reaches = items.map(function (item) {
      item.info = tabParagraph(item.paragraph);
      return item.info ? overhang(item.info) : 0;
    });
    items.forEach(function (item, index) {
      if (reaches[index] > 0) {
        item.paragraph.style.marginRight = Math.round((item.info.marginRight - reaches[index] * 4 / 3) * 100) / 100 + "px";
      }
    });
    for (var round = 0; items.length; round += 1) {
      var sizes = [];
      items.forEach(function (item) {
        if (!item.info) {
          return;
        }
        var tab = item.tabs[round];
        var line = tab.getBoundingClientRect();
        var label = item.info.label;
        var labelTab = label ? label.tab.getBoundingClientRect() : null;
        var x = labelTab && Math.abs(labelTab.top - line.top) < 1 ?
          label.start + (line.left - labelTab.left + label.past) / item.info.perPoint :
          (line.left - tabOrigin(item, line)) / item.info.perPoint;
        var stop = nextTabStop(item.info, x);
        // If the previous field reached the last right stop and the
        // next default stop leaves no room for text, the tab itself
        // wraps. Measure it from the new line, not the old field's end.
        if (item.lastRight && Math.abs(x - item.lastRight) <= TAB_SLACK &&
            stop.position >= item.info.right - TAB_SLACK) {
          x = item.info.margin / item.info.perPoint;
          stop = nextTabStop(item.info, x);
        }
        item.lastRight = stop.kind === "r" && stop.position === item.info.last ? stop.position : 0;
        var width = stop.position - x;
        var field = "";
        if (stop.kind !== "l") {
          var after = textAfterTab(tab, item.tabs[round + 1] || null, item.paragraph, line);
          var afterWidth = after.width / item.info.perPoint;
          width -= stop.kind === "c" ? afterWidth / 2 : afterWidth;
          if (after.fieldChars > 0 && stop.kind !== "d") {
            field = stop.kind + " " + Math.max(0, Math.round(width * 100) / 100) + " " +
              Math.round(after.fieldWidth / item.info.perPoint / after.fieldChars * 1000) / 1000;
          }
        }
        sizes.push({ tab: tab, width: Math.max(0, Math.round(width * 100) / 100), leader: stop.leader, field: field });
      });
      sizes.forEach(function (size) {
        var tab = size.tab;
        tab.className = tab.className.replace(TAB_WIDTH_CLASS, "") + " " + lineClass("width", size.width + "pt");
        if (size.field) {
          tab.setAttribute(TAB_FIELD, size.field);
        } else {
          tab.removeAttribute(TAB_FIELD);
        }
        if (size.leader && TAB_LEADERS[size.leader]) {
          tab.classList.add("ld-tab-leader");
          tab.textContent = new Array(Math.ceil(size.width / 2) + 2).join(TAB_LEADERS[size.leader]);
        }
      });
      items = items.filter(function (item) {
        return item.info && item.tabs.length > round + 1;
      });
    }
  }

  // The header and footer of a title-page section's later pages. docx-preview
  // renders a section's text as one page, with the first page's header and
  // footer (Fixups.markTitleSections); the pages split from it take these
  // instead. Each comes from rendering the section with no text and no
  // title page.
  function renderTitleChrome(parsed, sections, options, mathTrees) {
    return sections.reduce(function (promise, props) {
      return promise.then(function (list) {
        var doc = Object.create(parsed);
        var part = Object.create(parsed.documentPart);
        part.body = Object.assign({}, parsed.documentPart.body, {
          children: [],
          props: Object.assign({}, props, { titlePage: false })
        });
        doc.documentPart = part;
        var chromeOptions = Object.assign({}, options, {
          ignoreFonts: true, renderFootnotes: false, renderEndnotes: false, renderComments: false
        });
        return window.docx.renderDocument(doc, chromeOptions).then(function (nodes) {
          placeEquations(nodes, mathTrees);
          var page = null;
          nodes.forEach(function (node) {
            if (!page && node.querySelector) {
              page = node.nodeName === "SECTION" ? node : node.querySelector("section");
            }
          });
          list.push({
            header: page ? childrenNamed(page, "HEADER")[0] || null : null,
            footer: page ? childrenNamed(page, "FOOTER")[0] || null : null,
            blobUrls: collectBlobUrls(nodes),
            fitted: false
          });
          return list;
        }, function () {
          list.push(null);
          return list;
        });
      });
    }, Promise.resolve([]));
  }

  // Gives each page that starts a title-page section the header and footer
  // for the pages split from it.
  function markTitlePages(pages) {
    var pattern = new RegExp("(?:^|\\s)" + Fixups.TITLE_SECTION + "(\\d+)(?:\\s|$)");
    pages.forEach(function (page) {
      var article = childrenNamed(page, "ARTICLE")[0];
      var first = article && article.firstElementChild;
      var match = first && pattern.exec(typeof first.className === "string" ? first.className : "");
      var chrome = match ? titleChrome[Number(match[1])] : null;
      if (chrome) {
        page[CHROME] = chrome;
      }
    });
  }

  // A long document's pages get Word's lines when they come near the
  // window, not all at load. Reading a paragraph's style makes the browser
  // style its page, and doing that for every page took a 1,000-page report
  // from 2.2 to 7.5 seconds; the pages it skips are styled only when shown
  // (.ld-lazy). These pages are not split again (PROGRESSIVE_PAGES), so
  // their lines move nothing else.
  // An intersection observer finds them as the window moves; each scroll
  // also checks the waiting pages around the window, since a test runner on
  // a slow CI machine saw the observer miss a page scrolled to at once.
  var nearObserver = null;
  var nearPending = [];
  var NEAR = "__ldNear";

  function matchNearPage(page) {
    if (!page[NEAR]) {
      return;
    }
    page[NEAR] = false;
    if (nearObserver) {
      nearObserver.unobserve(page);
    }
    matchWordLines(page);
  }

  function matchWhenNear(pages) {
    if (typeof IntersectionObserver !== "function") {
      pages.forEach(matchWordLines);
      return;
    }
    if (!nearObserver) {
      nearObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            matchNearPage(entry.target);
          }
        });
      }, { root: elements.docScroller, rootMargin: "200% 0px" });
    }
    pages.forEach(function (page) {
      page[NEAR] = true;
      nearPending.push(page);
      nearObserver.observe(page);
    });
  }

  // Pages are in document order, so the first one near the window is found
  // by binary search; a scroll reads a few page positions, not all of them.
  function matchPagesNearWindow() {
    nearPending = nearPending.filter(function (page) {
      return page[NEAR];
    });
    if (!nearPending.length) {
      return;
    }
    var view = elements.docScroller.getBoundingClientRect();
    var margin = 2 * view.height;
    var low = 0;
    var high = nearPending.length;
    while (low < high) {
      var middle = (low + high) >> 1;
      if (nearPending[middle].getBoundingClientRect().bottom < view.top - margin) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    var near = [];
    for (var index = low; index < nearPending.length; index += 1) {
      if (nearPending[index].getBoundingClientRect().top > view.bottom + margin) {
        break;
      }
      near.push(nearPending[index]);
    }
    near.forEach(matchNearPage);
  }

  function stopMatchingNear() {
    if (nearObserver) {
      nearObserver.disconnect();
      nearObserver = null;
    }
    nearPending.forEach(function (page) {
      page[NEAR] = false;
    });
    nearPending = [];
  }

  // Text kept on its page at any zoom. Pages are split at 100%, and a
  // section of a split page keeps the height it was measured at; what does
  // not fit in that height goes to a column beside the section, past the
  // page's edge, which the page clips (reader.css). Drawn at another zoom,
  // lines and table rows can take a little more room: at 90% rows 35 to 60
  // of a long table went there and never showed. A section with text past
  // its edge grows until the text is back inside it, and its page grows
  // with it. Pages are looked at two frames after they come on screen, once
  // drawn, and the ones on screen again after each change of zoom. At 100%
  // nothing is looked at, and each grown section gets its measured height
  // back. The Android app's android-host.js does the same for its fit zoom.
  var KEPT = "__ldKept";
  var MEASURED_HEIGHT = "__ldMeasuredHeight";
  var ON_SCREEN = "__ldOnScreen";
  var KEEP_STEPS = 12;
  var keepPages = null;
  var keepGrown = [];
  var keepObserver = null;
  var keepZoom = 1;

  // Pages added to a document shown at a zoom other than 100% (split while
  // it loads) are kept on their page as the others are.
  function keepNewPages() {
    if (keepObserver) {
      keepObserver.disconnect();
      keepObserver = null;
    }
    keepPages = null;
    var zoom = keepZoom;
    keepZoom = 1;
    keepTextOnPages(zoom);
  }

  function stopKeepingOnPage() {
    if (keepObserver) {
      keepObserver.disconnect();
      keepObserver = null;
    }
    keepPages = null;
    keepGrown = [];
    keepZoom = 1;
  }

  // How far, in the section's own CSS pixels, its content reaches into
  // columns past its right edge, or 0. Boxes are compared with the
  // section's own box, so the zoom cancels out.
  function overflowPastEdge(article) {
    var box = article.getBoundingClientRect();
    if (!(box.height > 0) || !(box.width > 0)) {
      return 0;
    }
    var top = Infinity;
    var bottom = -Infinity;
    for (var node = article.lastElementChild; node; node = node.previousElementSibling) {
      var rects = node.getClientRects();
      var past = false;
      for (var index = 0; index < rects.length; index += 1) {
        var rect = rects[index];
        if (rect.width > 0 && rect.left >= box.right - 0.5) {
          past = true;
          top = Math.min(top, rect.top);
          bottom = Math.max(bottom, rect.bottom);
        }
      }
      if (!past) {
        break;
      }
    }
    if (!(bottom > top)) {
      return 0;
    }
    return (bottom - top) * article.offsetHeight / box.height;
  }

  function growToFit(article) {
    for (var step = 0; step < KEEP_STEPS; step += 1) {
      var over = overflowPastEdge(article);
      var height = parseFloat(article.style.height);
      if (!over || !(height > 0)) {
        return;
      }
      if (!(MEASURED_HEIGHT in article)) {
        article[MEASURED_HEIGHT] = article.style.height;
        keepGrown.push(article);
      }
      article.style.height = height + Math.ceil(over / columnCount(article)) + 1 + "px";
    }
  }

  function keepTextOnPage(page) {
    if (page[KEPT] || keepZoom === 1) {
      return;
    }
    page[KEPT] = true;
    for (var article = page.firstElementChild; article; article = article.nextElementSibling) {
      if (article.nodeName === "ARTICLE" && article.style.height) {
        growToFit(article);
      }
    }
  }

  function keepTextOnPageWhenDrawn(page) {
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        if (page[ON_SCREEN] && keepPages && keepPages.indexOf(page) >= 0) {
          keepTextOnPage(page);
        }
      });
    });
  }

  function keepTextOnPages(factor) {
    var zoom = Math.abs(factor - 1) < 0.001 ? 1 : factor;
    if (zoom === keepZoom) {
      return;
    }
    keepZoom = zoom;
    keepGrown.splice(0).forEach(function (article) {
      article.style.height = article[MEASURED_HEIGHT];
      delete article[MEASURED_HEIGHT];
    });
    if (zoom === 1 && !keepPages) {
      return;
    }
    if (!keepPages) {
      keepPages = Array.prototype.filter.call(elements.docBody.querySelectorAll(".docx-wrapper > section.docx"), function (page) {
        for (var child = page.firstElementChild; child; child = child.nextElementSibling) {
          if (child.nodeName === "ARTICLE" && child.style.height) {
            return true;
          }
        }
        return false;
      });
    }
    keepPages.forEach(function (page) {
      page[KEPT] = false;
    });
    if (zoom === 1 || !keepPages.length) {
      return;
    }
    if (typeof IntersectionObserver !== "function") {
      keepPages.forEach(keepTextOnPage);
      return;
    }
    if (!keepObserver) {
      keepObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          entry.target[ON_SCREEN] = entry.isIntersecting;
          if (entry.isIntersecting) {
            keepTextOnPageWhenDrawn(entry.target);
          }
        });
      }, { root: elements.docScroller });
      keepPages.forEach(function (page) {
        keepObserver.observe(page);
      });
      return;
    }
    keepPages.forEach(function (page) {
      if (page[ON_SCREEN]) {
        keepTextOnPageWhenDrawn(page);
      }
    });
  }

  // The observer can miss a page scrolled to at once (matchPagesNearWindow);
  // each scroll also looks at the waiting pages in the window.
  function keepPagesInWindow() {
    if (!keepObserver || keepZoom === 1) {
      return;
    }
    var view = null;
    keepPages.forEach(function (page) {
      if (page[KEPT]) {
        return;
      }
      view = view || elements.docScroller.getBoundingClientRect();
      var box = page.getBoundingClientRect();
      if (box.bottom > view.top && box.top < view.bottom) {
        page[ON_SCREEN] = true;
        keepTextOnPageWhenDrawn(page);
      }
    });
  }

  // docx-preview starts a page at a paragraph with "page break before" even
  // where the document starts or a page break comes just before it, and
  // leaves a page with nothing on it. Word starts no page there: the
  // paragraph is at the top of a page already, and a blank page showed
  // before it. The page goes, and its header and footer,
  // which docx-preview chose for its place (a section's first page, an even
  // page), go to the page after it.
  function dropEmptyPages(pages) {
    return pages.filter(function (page, index) {
      var next = pages[index + 1];
      var articles = childrenNamed(page, "ARTICLE");
      if (!next || !articles.length || articles.some(function (article) {
        return article.firstChild;
      })) {
        return true;
      }
      ["HEADER", "FOOTER"].forEach(function (name) {
        var own = childrenNamed(page, name)[0];
        var theirs = childrenNamed(next, name)[0];
        if (own && theirs) {
          next.replaceChild(own, theirs);
        } else if (own) {
          next.insertBefore(own, name === "HEADER" ? next.firstChild : null);
        } else if (theirs) {
          next.removeChild(theirs);
        }
      });
      page.parentNode.removeChild(page);
      return false;
    });
  }

  // `position` is where the document is to be shown (currentPosition,
  // hostPosition), or null for its top.
  function attachDocument(nodes, view, serial, hyphenate, position) {
    clearSearch();
    stopMatchingNear();
    stopKeepingOnPage();
    root.dataset.view = view;
    elements.docBody.toggleAttribute("data-ld-hyphenate", !!hyphenate);
    revokeBlobUrls(blobUrls);
    blobUrls = collectBlobUrls(nodes);
    titleChrome.forEach(function (chrome) {
      blobUrls = blobUrls.concat(chrome ? chrome.blobUrls : []);
    });
    var styles = [];
    var body = [];
    nodes.forEach(function (node) {
      (node.nodeName === "STYLE" ? styles : body).push(node);
    });
    body.forEach(fixMathTokens);
    body.forEach(liftFloats);
    body.forEach(hideCustomMarks);
    var wrapper = body.filter(function (node) {
      return node.classList && node.classList.contains("docx-wrapper");
    })[0];
    var pages = dropEmptyPages(wrapper ? Array.prototype.filter.call(wrapper.children, function (child) {
      return child.nodeName === "SECTION";
    }) : []);
    // Pages are split at the top of the document, where a first render splits
    // them: scrolled as the last view was, the split came out wrong. Asked for
    // with the pages in place, this would lay out all of them once more.
    elements.docBody.replaceChildren();
    elements.docScroller.scrollTop = 0;
    elements.docStyles.replaceChildren.apply(elements.docStyles, styles);
    markTitlePages(pages);
    held = null;
    var target = resolvePosition(position, pages);
    if (pages.length <= PROGRESSIVE_PAGES) {
      elements.docBody.replaceChildren.apply(elements.docBody, body);
      // Splitting measures the attached, unzoomed pages, before
      // prepareDocumentDom marks them lazy and numbers their page fields.
      var paginate = view === "page" && pages.length;
      if (!paginate) {
        body.forEach(matchWordLines);
      }
      var paginated = paginate ? paginateMeasurable(pages, serial, body) : Promise.resolve(pages);
      return paginated.then(function (final) {
        if (!final) {
          return null;
        }
        prepareDocumentDom(final.length ? final : [elements.docBody], 0, Math.max(1, final.length));
        return { target: target, movedWhileLoading: false };
      });
    }
    var later = pages.slice(FIRST_BATCH);
    later.forEach(function (page) {
      wrapper.removeChild(page);
    });
    elements.docBody.replaceChildren.apply(elements.docBody, body);
    body.forEach(matchWordLines);
    pages.slice(0, FIRST_BATCH).forEach(function (page) {
      page[MATCHED] = true;
    });
    // The first screen's pages may be split after it is shown.
    keepFieldSources = view === "page";
    prepareDocumentDom(pages.slice(0, FIRST_BATCH), 0, pages.length);
    keepFieldSources = false;
    showLoadingPages(current && current.report);
    // In the hidden pane every paragraph is 0 wide, so no tab got a width and
    // a contents page lost its leaders, and no equation could be measured.
    // Both passes run again once the pane is shown. Running all of
    // matchWordLines here instead cost about 10 MiB more on the 1,000-page
    // report in WebView2 (CI's M-04).
    body.forEach(function (node) {
      wrapWideMaths(node);
      setTabStops(node);
    });
    // The pages down to the place, and enough after it to fill the window.
    // Until they are there the document stays hidden: its first pages are not
    // what the reader asked for.
    var needed = target ? Math.min(pages.length, target.page + FIRST_BATCH) : 0;
    function showTarget() {
      needed = 0;
      holdPosition(position, target);
      // The pages in and near the window get Word's lines now, not after
      // they are seen.
      matchPagesNearWindow();
      showHeld();
      showDocumentBody();
    }
    if (target) {
      elements.docBody.style.visibility = "hidden";
    }
    var startTop = elements.docScroller.scrollTop;
    var next = 0;
    // Tall pages are split in `stage` (TALL_PAGE), the first screen's in the
    // first step, after it is shown; `added` counts the pages split off.
    var stage = null;
    var added = 0;
    var candidates = [];
    // Splits the tall pages of `batch` where they are (in the document, or
    // out of it) and returns the batch with the new pages after theirs.
    function splitBatch(batch) {
      var picked = candidates.length ? batch.filter(function (page) {
        return candidates.indexOf(page) >= 0;
      }) : [];
      if (!picked.length) {
        return batch;
      }
      if (!stage) {
        stage = wrapper.cloneNode(false);
        stage.style.cssText = "position: fixed; left: 0; top: 0; visibility: hidden;";
        stage.setAttribute("aria-hidden", "true");
      }
      var marks = picked.map(function (page) {
        var mark = document.createComment("");
        if (page.parentNode) {
          page.parentNode.insertBefore(mark, page);
        }
        return mark;
      });
      elements.docBody.appendChild(stage);
      splitTallPages(picked, stage);
      elements.docBody.removeChild(stage);
      var out = [];
      batch.forEach(function (page) {
        out.push(page);
        var at = picked.indexOf(page);
        if (at < 0) {
          return;
        }
        var mark = marks[at];
        page[SPLIT_PARTS].forEach(function (part) {
          out.push(part);
        });
        if (mark.parentNode) {
          [page].concat(page[SPLIT_PARTS]).forEach(function (node) {
            mark.parentNode.insertBefore(node, mark);
          });
          mark.parentNode.removeChild(mark);
        } else {
          stage.removeChild(page);
          page[SPLIT_PARTS].forEach(function (part) {
            stage.removeChild(part);
          });
        }
        page[SPLIT_PARTS] = null;
      });
      return out;
    }
    return new Promise(function (resolve) {
      function step() {
        if (serial !== renderSerial) {
          keepFieldSources = false;
          resolve(null);
          return;
        }
        var sliceStart = now();
        if (next === 0 && view === "page") {
          candidates = mayBeTallPages(pages);
          keepFieldSources = candidates.length > 0;
          var shown = pages.slice(0, FIRST_BATCH);
          if (!keepFieldSources) {
            shown.forEach(function (page) {
              page[PAGE_FIELDS] = null;
            });
          }
          var top = elements.docScroller.scrollTop;
          var lazy = shown.filter(function (page) {
            return candidates.indexOf(page) >= 0 && page.classList.contains("ld-lazy");
          });
          lazy.forEach(function (page) {
            page.classList.remove("ld-lazy");
          });
          var firstOut = splitBatch(shown);
          lazy.forEach(function (page) {
            page.classList.add("ld-lazy");
          });
          elements.docScroller.scrollTop = top;
          if (firstOut.length > shown.length) {
            added += firstOut.length - shown.length;
            prepareDocumentDom(firstOut, 0, pages.length + added);
          }
        }
        do {
          var batch = later.slice(next, next + BATCH);
          var out = splitBatch(batch);
          var fragment = document.createDocumentFragment();
          out.forEach(function (page) {
            fragment.appendChild(page);
          });
          wrapper.appendChild(fragment);
          matchWhenNear(out.filter(function (page) {
            return !page[MATCHED];
          }));
          prepareDocumentDom(out, FIRST_BATCH + next + added, pages.length + added);
          added += out.length - batch.length;
          // Lay out this batch now. WebKit lays out pages below the window
          // only when something asks, so without this the whole document was
          // laid out in one long task when the render finished.
          void wrapper.offsetHeight;
          next += batch.length;
          if (needed && FIRST_BATCH + next >= needed) {
            showTarget();
          }
        } while (next < later.length && now() - sliceStart < SLICE_MS);
        if (needed) {
          // Nothing to draw yet.
          window.setTimeout(step, 0);
        } else if (next < later.length) {
          window.requestAnimationFrame(function () {
            window.setTimeout(step, 0);
          });
        } else {
          if (added) {
            // Numbers for the pages the splits added, and their text kept on
            // the page at the zoom shown.
            childrenNamed(wrapper, "SECTION").forEach(function (page, index, all) {
              numberPageFields(page, index + 1, all.length);
            });
            keepNewPages();
          }
          keepFieldSources = false;
          resolve({ target: target, shown: !!target, movedWhileLoading: elements.docScroller.scrollTop !== startTop });
        }
      }
      window.requestAnimationFrame(function () {
        window.setTimeout(step, 0);
      });
    });
  }

  // The first pages of a long document, readable and scrollable while the
  // rest arrives. Find, zoom, and the view switch wait for the whole document.
  function showLoadingPages(report) {
    showDocumentBody();
    elements.statePane.hidden = true;
    elements.readerPane.hidden = false;
    delete elements.statePane.dataset.state;
    root.setAttribute("data-has-document", "");
    // The outline pane takes its place now, so the page width and the fit
    // zoom are final from the first batch: changing the zoom at the end
    // would lay out every page again.
    var outline = report && Array.isArray(report.outline) ? report.outline : [];
    elements.outline.hidden = outline.length === 0;
    applyZoom(false);
    focusDocumentIfIdle();
  }

  function finishRender(expected, position, started, firstRender, attached) {
    var pages = elements.docBody.querySelectorAll(".docx-wrapper > section.docx").length;
    expected.pages = pages;
    var size = formatBytes(expected.report.sourceBytes);
    var view = currentView;
    setIdentity(expected.fileName, function () {
      var meta = [];
      if (size) {
        meta.push(size);
      }
      if (view === "page") {
        meta.push(Wording ? Wording.pagesText(language, pages) : pages === 1 ? t("identity.onePage") : t("identity.pages", { count: pages }));
      } else {
        meta.push(t("identity.readingView"));
      }
      return meta.join(" · ");
    }, expected.displayPath);

    elements.statePane.hidden = true;
    elements.readerPane.hidden = false;
    showDocumentBody();
    delete elements.statePane.dataset.state;
    root.setAttribute("data-has-document", "");
    displayed = true;
    setControlsEnabled(true);
    updateViewButtons();
    buildOutline(expected.report);
    expected.fidelityReport = hasEquations(expected.report)
      ? withMissedEquations(expected.report, countMissedEquations()) : null;
    updateFidelity(firstRender);
    applyZoom(false);
    elements.docBody.setAttribute("aria-busy", "false");
    // A reader who scrolled the pages shown while the rest loaded keeps that
    // position.
    var ratio = position && !position.place ? position.ratio : 0;
    var keepPosition = attached.shown || (attached.movedWhileLoading && !ratio);
    if (attached.target && !attached.shown) {
      holdPosition(position, attached.target);
    }
    function show() {
      if (held && held.active) {
        showHeld();
      } else if (!keepPosition && !attached.target) {
        scrollToRatio(ratio);
      }
      if (!keepPosition) {
        lastTop = elements.docScroller.scrollTop;
      }
    }
    pendingPosition = null;
    if (!keepPosition) {
      elements.docScroller.scrollLeft = 0;
    }
    // The old document's height went, or the pages moved: no place of the
    // reader's. One who scrolled meanwhile has theirs saved below.
    window.clearTimeout(placeTimer);
    placeTimer = 0;
    show();
    window.requestAnimationFrame(function () {
      if (current === expected && displayed) {
        show();
        updateOutlineCurrent();
      }
    });
    if (keepPosition && !held) {
      schedulePlace();
    }
    if (elements.findInput.value.trim()) {
      runSearch(false);
    }
    root.dataset.renderState = "ready";
    root.dataset.pages = String(pages);
    focusDocumentIfIdle();
    post({
      type: "rendered",
      tab: expected.tab,
      generation: expected.generation,
      pages: pages,
      ms: Math.round(now() - started)
    });
  }

  // Page Down, Space, the arrows, Home, and End scroll whatever holds the
  // focus. A freshly opened document leaves it on the body, which does not
  // scroll, so the keyboard did nothing until the reader clicked the page.
  // The document takes the focus unless a control already has it.
  function focusDocumentIfIdle() {
    var active = document.activeElement;
    if (active && active !== document.body && active !== root) {
      return;
    }
    // Focus given by the reader, not by the keyboard, shows no ring: WebKit
    // and Chromium treat it as keyboard focus when nothing was clicked yet,
    // which framed every freshly opened document in blue.
    elements.docScroller.classList.add("quiet-focus");
    try {
      elements.docScroller.focus({ preventScroll: true });
    } catch (_error) {
      elements.docScroller.focus();
    }
  }

  // Links, anchors, and ids inside the rendered document

  var CSS_UNITS = { px: 1, pt: 96 / 72, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pc: 16 };

  function cssPixels(value) {
    var match = /^(-?[\d.]+)(px|pt|in|cm|mm|pc)$/.exec(String(value || "").trim());
    return match ? parseFloat(match[1]) * CSS_UNITS[match[2]] : NaN;
  }

  // A lazily laid-out page is sized by contain-intrinsic-size until it is
  // drawn. That size is the content box, so it is the page size less the page
  // margins docx-preview writes as padding. With the whole page size instead,
  // every page not yet drawn was 192 px too tall on Letter paper: the
  // scrollbar was wrong, and Home, End, and jumps landed short as pages laid
  // out during the scroll.
  function lazyPageSize(section) {
    var style = section.style;
    var width = cssPixels(style.width) - cssPixels(style.paddingLeft) - cssPixels(style.paddingRight);
    var height = cssPixels(style.minHeight) - cssPixels(style.paddingTop) -
      cssPixels(style.paddingBottom);
    if (!(width > 0) || !(height > 0)) {
      return "";
    }
    return "auto " + Math.round(width) + "px auto " + Math.round(height) + "px";
  }

  // PAGE, NUMPAGES, and SECTIONPAGES results arrive as markers (fixups.js
  // markPageFields); each page gets its own number here.
  // While a long document with pages that may be split loads
  // (keepFieldSources), each page keeps its fields' text with the markers,
  // so that its pages can be numbered again (splitTallPages).
  var PAGE_FIELDS = "__ldPageFields";
  var keepFieldSources = false;

  function numberPageFields(page, pageNumber, pageCount) {
    var fields = page[PAGE_FIELDS];
    if (!fields) {
      fields = [];
      var walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue.indexOf(Fixups.PAGE_FIELD_START) >= 0) {
          fields.push({ text: node, source: node.nodeValue });
        }
      }
      if (keepFieldSources) {
        page[PAGE_FIELDS] = fields;
      }
    }
    fields.forEach(function (field) {
      var text = field.text;
      var saved = field.source.replace(/\ue000[^:\ue001]*:/g, "").replace(/\ue001/g, "").length;
      text.nodeValue = Fixups.fillPageFields(field.source, pageNumber, pageCount);
      var paragraph = text.parentNode && text.parentNode.closest ? text.parentNode.closest("p") : null;
      if (paragraph && text.nodeValue.length !== saved) {
        refitFieldTabs(paragraph, text.nodeValue.length - saved);
      }
    });
  }

  // Puts a numbered page's fields back as docx-preview wrote them.
  function resetPageFields(page) {
    (page[PAGE_FIELDS] || []).forEach(function (field) {
      field.text.nodeValue = field.source;
      var paragraph = field.text.parentNode && field.text.parentNode.closest ? field.text.parentNode.closest("p") : null;
      if (paragraph) {
        refitFieldTabs(paragraph, 0);
      }
    });
    page[PAGE_FIELDS] = null;
  }

  // List numbers on lazy pages
  //
  // content-visibility brings style containment, which hides from a page the
  // counters that ran before it: every list would start again on every page.
  // docx-preview's counters follow three rules, so they can be followed here
  // and each part of a page given their values at its start. All of them start
  // at the values of one counter-reset list. A numbered paragraph sets the
  // counter one level below its own back to its start, then adds one to its
  // own (in its ::before, which a continued part does not have).
  var COUNTER = /(docx-num-([\w-]+)-(\d+)) (-?\d+)/g;
  var LIST_ITEM = /(?:^|\s)docx-num-([\w-]+)-(\d+)(?:\s|$)/;
  var lazyLists = !!(window.CSS && CSS.supports && CSS.supports("counter-set", "a 1"));
  var listCounters = null;

  // The document's counters at their start: list -> level -> { name, start, value }.
  function startListCounters() {
    listCounters = new Map();
    elements.docStyles.querySelectorAll("style").forEach(function (style) {
      var rule = /counter-reset:([^;}]*docx-num-[^;}]*)/.exec(style.textContent);
      ((rule && rule[1].match(COUNTER)) || []).forEach(function (text) {
        var fields = new RegExp(COUNTER.source).exec(text);
        if (!listCounters.has(fields[2])) {
          listCounters.set(fields[2], new Map());
        }
        listCounters.get(fields[2]).set(Number(fields[3]), {
          name: fields[1], start: Number(fields[4]), value: Number(fields[4])
        });
      });
    });
  }

  // Gives each part of `page` (its header, text, and notes) the counters of
  // the lists in it, and follows them to the end of the page.
  function carryListCounters(page, items) {
    var seen = new Map();
    var values = [];
    items.forEach(function (item) {
      var match = LIST_ITEM.exec(item.className);
      var levels = match && listCounters.get(match[1]);
      if (!levels) {
        return;
      }
      var part = item;
      while (part.parentNode !== page) {
        part = part.parentNode;
      }
      if (!seen.has(part)) {
        seen.set(part, new Set());
      }
      if (!seen.get(part).has(match[1])) {
        seen.get(part).add(match[1]);
        levels.forEach(function (counter) {
          values.push({ part: part, text: counter.name + " " + counter.value });
        });
      }
      var level = Number(match[2]);
      if (levels.has(level + 1)) {
        levels.get(level + 1).value = levels.get(level + 1).start;
      }
      if (levels.has(level) && !item.hasAttribute("data-ld-continued")) {
        levels.get(level).value += 1;
      }
    });
    seen.forEach(function (_lists, part) {
      part.style.counterReset = values.filter(function (value) {
        return value.part === part;
      }).map(function (value) {
        return value.text;
      }).join(" ");
    });
  }

  // Prepares newly attached pages: lazy layout, page numbers, document ids
  // moved aside, and links. `first` is the index of pages[0] in the document.
  function prepareDocumentDom(pages, first, pageCount) {
    // Pages come in order, or again from the first.
    if (first === 0) {
      startListCounters();
    }
    pages.forEach(function (page, offset) {
      var items = currentView === "page" && page.nodeName === "SECTION"
        ? page.querySelectorAll("p[class*='docx-num-']") : [];
      if (items.length && lazyLists) {
        carryListCounters(page, items);
      }
      if (currentView === "page" && page.nodeName === "SECTION" && (lazyLists || !items.length)) {
        var size = lazyPageSize(page);
        if (size) {
          page.style.containIntrinsicSize = size;
        }
        page.classList.add("ld-lazy");
      }
      numberPageFields(page, first + offset + 1, pageCount);
      // Document ids (bookmarks) move to a data attribute so they can never
      // collide with the reader's own element ids.
      page.querySelectorAll("[id]").forEach(function (node) {
        node.setAttribute("data-ld-anchor", node.id);
        node.removeAttribute("id");
      });
      page.querySelectorAll("a").forEach(prepareLink);
    });
  }

  function prepareLink(link) {
    link.removeAttribute("target");
    link.removeAttribute("download");
    link.removeAttribute("ping");
    var raw = link.getAttribute("href");
    if (raw === null) {
      return;
    }
    var target = Fixups.classifyHref(raw);
    if (target.kind === "external") {
      link.setAttribute("href", target.href);
      link.setAttribute("rel", "noopener noreferrer");
      link.setAttribute("title", target.href);
      link.dataset.ldLink = "external";
    } else if (target.kind === "internal") {
      link.setAttribute("href", "#" + target.anchor);
      link.dataset.ldLink = "internal";
    } else {
      // Anything else reads as plain text and cannot be activated.
      link.removeAttribute("href");
      link.dataset.ldLink = "none";
      link.setAttribute("title", t("link.blocked"));
    }
  }

  function findAnchor(name) {
    var candidates = elements.docBody.querySelectorAll("[data-ld-anchor]");
    for (var index = 0; index < candidates.length; index += 1) {
      if (candidates[index].getAttribute("data-ld-anchor") === name) {
        return candidates[index];
      }
    }
    return null;
  }

  function handleDocumentClick(event) {
    var link = event.target && event.target.closest ? event.target.closest("a") : null;
    if (!link || !elements.docBody.contains(link)) {
      return;
    }
    event.preventDefault();
    if (link.dataset.ldLink === "external") {
      post({ type: "link", href: link.getAttribute("href") });
    } else if (link.dataset.ldLink === "internal") {
      var target = findAnchor((link.getAttribute("href") || "").slice(1));
      var block = target && target.closest ? target.closest("p, td, li") || target : target;
      if (block) {
        releaseHeld();
        block.scrollIntoView({ block: "start" });
      }
    }
  }

  // Fidelity bar

  function documentKey(entry) {
    return idKey(entry.tab) + "\n" + entry.displayPath;
  }

  function updateFidelity(firstRender) {
    var report = current && (current.fidelityReport || current.report);
    var info = report ? Wording.describeFidelity(report, language) : null;
    if (!info) {
      elements.fidelityBar.hidden = true;
      return;
    }
    var collapsed = collapsedBars.get(idKey(current.tab)) === true;
    elements.fidelityBar.hidden = false;
    elements.fidelityText.textContent = collapsed ? info.summary : info.text;
    if (collapsed) {
      elements.fidelityBar.setAttribute("data-collapsed", "");
    } else {
      elements.fidelityBar.removeAttribute("data-collapsed");
    }
    elements.fidelityCollapse.setAttribute("aria-expanded", collapsed ? "false" : "true");
    elements.fidelityCollapse.setAttribute("aria-label",
      t(collapsed ? "fidelity.expandLabel" : "fidelity.collapseLabel"));
    elements.fidelityCollapse.title = t(collapsed ? "fidelity.expand" : "fidelity.collapse");
    elements.fidelityDetails.hidden = collapsed;
    labelFidelityDetails();

    var fragment = document.createDocumentFragment();
    info.items.forEach(function (item) {
      var row = document.createElement("li");
      row.dataset.code = item.code;
      var label = document.createElement("span");
      label.className = "feature-label";
      label.textContent = item.label;
      var count = document.createElement("span");
      count.className = "feature-count";
      count.textContent = String(item.count);
      var status = document.createElement("span");
      status.className = "feature-status";
      status.textContent = item.status;
      row.append(label, count, status);
      fragment.appendChild(row);
    });
    elements.fidelityList.replaceChildren(fragment);
    var expanded = elements.fidelityDetails.getAttribute("aria-expanded") === "true";
    elements.fidelityList.hidden = collapsed || !expanded;

    var key = documentKey(current);
    if (firstRender && !announcedDocuments.has(key)) {
      announcedDocuments.add(key);
      announce(info.text);
    }
  }

  function toggleFidelityCollapsed() {
    if (!current) {
      return;
    }
    var key = idKey(current.tab);
    collapsedBars.set(key, collapsedBars.get(key) !== true);
    updateFidelity(false);
  }

  function toggleFidelityDetails() {
    var expanded = elements.fidelityDetails.getAttribute("aria-expanded") === "true";
    elements.fidelityDetails.setAttribute("aria-expanded", expanded ? "false" : "true");
    labelFidelityDetails();
    elements.fidelityList.hidden = expanded;
  }

  function labelFidelityDetails() {
    var expanded = elements.fidelityDetails.getAttribute("aria-expanded") === "true";
    elements.fidelityDetails.textContent = t(expanded ? "fidelity.hideDetails" : "fidelity.details");
  }

  // Outline

  function bodyParagraphs() {
    return Array.prototype.slice.call(
      elements.docBody.querySelectorAll("section.docx > article p"));
  }

  function textMatches(node, text) {
    var expected = Fixups.normalizeText(text);
    if (!expected) {
      return true;
    }
    var actual = Fixups.normalizeText(node.textContent);
    if (!actual) {
      return false;
    }
    var probe = expected.slice(0, 40);
    return actual.indexOf(probe) === 0 || expected.indexOf(actual) === 0;
  }

  // Paragraphs by the core's paragraph index (class ld-pi-N), built once per
  // outline: a query per heading over a 1,000-page document took a second.
  function paragraphIndexMap() {
    var map = new Map();
    elements.docBody.querySelectorAll("p.ld-p").forEach(function (paragraph) {
      var match = /(?:^|\s)ld-pi-(\d+)(?:\s|$)/.exec(paragraph.className);
      if (match && !map.has(Number(match[1]))) {
        map.set(Number(match[1]), paragraph);
      }
    });
    return map;
  }

  function findOutlineTarget(entry, previous, paragraphs, indexMap) {
    var index = entry.paragraph;
    var candidate = Number.isInteger(index) && index >= 0
      ? indexMap.get(index) || null
      : null;
    if (candidate && textMatches(candidate, entry.text)) {
      return candidate;
    }
    // The index did not land on the heading: match by text, after the
    // previous entry when possible.
    var expected = Fixups.normalizeText(entry.text);
    if (!expected) {
      return candidate;
    }
    var fallback = null;
    for (var position = 0; position < paragraphs.length; position += 1) {
      var paragraph = paragraphs[position];
      if (Fixups.normalizeText(paragraph.textContent) !== expected) {
        continue;
      }
      if (!previous ||
          (previous.compareDocumentPosition(paragraph) & Node.DOCUMENT_POSITION_FOLLOWING)) {
        return paragraph;
      }
      fallback = fallback || paragraph;
    }
    return fallback || candidate;
  }

  function buildOutline(report) {
    var entries = report && Array.isArray(report.outline) ? report.outline : [];
    outlineEntries = [];
    currentOutlineIndex = -1;
    pinnedOutline = null;
    var fragment = document.createDocumentFragment();
    var previous = null;
    var paragraphs = null;
    var indexMap = entries.length ? paragraphIndexMap() : new Map();
    entries.slice(0, 2000).forEach(function (raw) {
      if (!raw || typeof raw !== "object") {
        return;
      }
      var paragraph = Number(raw.paragraph !== undefined ? raw.paragraph : raw.paragraphIndex);
      var entry = {
        level: Math.min(9, Math.max(1, Number(raw.level) || 1)),
        text: String(raw.text || "").trim(),
        paragraph: Number.isInteger(paragraph) ? paragraph : -1
      };
      var candidate = indexMap.get(entry.paragraph) || null;
      if (!candidate || !textMatches(candidate, entry.text)) {
        paragraphs = paragraphs || bodyParagraphs();
      }
      var target = findOutlineTarget(entry, previous, paragraphs || [], indexMap);
      if (target) {
        target.setAttribute("data-ld-target", String(outlineEntries.length));
        previous = target;
      }
      entry.target = target;
      var item = document.createElement("li");
      var link = document.createElement("a");
      link.href = "#";
      link.dataset.index = String(outlineEntries.length);
      link.dataset.level = String(entry.level);
      link.textContent = entry.text || t("outline.untitled");
      link.title = entry.text;
      item.appendChild(link);
      fragment.appendChild(item);
      entry.link = link;
      outlineEntries.push(entry);
    });
    elements.outlineList.replaceChildren(fragment);
    elements.outline.hidden = outlineEntries.length === 0;
  }

  function outlineTargetTop(entry, scrollerTop) {
    return entry.target.getBoundingClientRect().top - scrollerTop;
  }

  function updateOutlineCurrent() {
    scrollFrame = 0;
    if (!displayed || !outlineEntries.length) {
      return;
    }
    if (pinnedOutline !== null) {
      var moved = Math.abs(elements.docScroller.scrollTop - pinnedOutline.scrollTop);
      if (outlineEntries[pinnedOutline.index] && moved <= elements.docScroller.clientHeight / 2) {
        return;
      }
      pinnedOutline = null;
    }
    var withTargets = outlineEntries.filter(function (entry) {
      return entry.target && entry.target.isConnected;
    });
    var scrollerTop = elements.docScroller.getBoundingClientRect().top;
    var threshold = Math.max(48, elements.docScroller.clientHeight * 0.25);
    var low = 0;
    var high = withTargets.length - 1;
    var found = -1;
    while (low <= high) {
      var middle = (low + high) >> 1;
      if (outlineTargetTop(withTargets[middle], scrollerTop) <= threshold) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    var index = found >= 0 ? outlineEntries.indexOf(withTargets[found]) : 0;
    if (elements.docScroller.scrollTop <= 1) {
      index = 0;
    }
    if (index === currentOutlineIndex) {
      return;
    }
    if (currentOutlineIndex >= 0 && outlineEntries[currentOutlineIndex]) {
      outlineEntries[currentOutlineIndex].link.removeAttribute("aria-current");
    }
    currentOutlineIndex = index;
    var link = outlineEntries[index] && outlineEntries[index].link;
    if (link) {
      link.setAttribute("aria-current", "location");
      var list = elements.outlineList;
      var top = link.offsetTop - list.offsetTop;
      if (top < list.scrollTop || top + link.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = Math.max(0, top - list.clientHeight / 3);
      }
    }
  }

  function scheduleOutlineUpdate() {
    if (!scrollFrame) {
      scrollFrame = window.requestAnimationFrame(updateOutlineCurrent);
    }
  }

  // After a long jump (the scroll bar, Find, Home or End) the pages that come
  // into view are still skipped by content-visibility in the first frame, so
  // their headings report places they do not have yet, and the outline marked
  // a section several entries off with no later scroll to correct it. Once
  // scrolling stops, the current section is found again in the next frame.
  var OUTLINE_SETTLE_MS = 120;
  var outlineSettleTimer = 0;

  function scheduleOutlineSettle() {
    window.clearTimeout(outlineSettleTimer);
    outlineSettleTimer = window.setTimeout(function () {
      outlineSettleTimer = 0;
      scheduleOutlineUpdate();
    }, OUTLINE_SETTLE_MS);
  }

  function goToOutlineEntry(index) {
    var entry = outlineEntries[index];
    if (!entry || !entry.target) {
      return;
    }
    releaseHeld();
    entry.target.scrollIntoView({ block: "start" });
    entry.target.setAttribute("tabindex", "-1");
    try {
      entry.target.focus({ preventScroll: true });
    } catch (_error) {
      entry.target.focus();
    }
    pinnedOutline = null;
    updateOutlineCurrent();
    if (currentOutlineIndex !== index) {
      if (currentOutlineIndex >= 0 && outlineEntries[currentOutlineIndex]) {
        outlineEntries[currentOutlineIndex].link.removeAttribute("aria-current");
      }
      currentOutlineIndex = index;
      entry.link.setAttribute("aria-current", "location");
    }
    pinnedOutline = { index: index, scrollTop: elements.docScroller.scrollTop };
  }

  function labelOutlineToggle() {
    var label = t(elements.outline.hasAttribute("data-collapsed") ? "outline.show" : "outline.hide");
    elements.outlineToggle.setAttribute("aria-label", label);
    elements.outlineToggle.title = label;
  }

  function toggleOutline() {
    var collapsed = !elements.outline.hasAttribute("data-collapsed");
    if (collapsed) {
      elements.outline.setAttribute("data-collapsed", "");
    } else {
      elements.outline.removeAttribute("data-collapsed");
    }
    elements.outlineToggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
    labelOutlineToggle();
    if (zoomMode !== "fixed") {
      applyZoom(true);
    }
  }

  // Views and zoom

  // The page view lays out Word's page geometry, which an OpenDocument
  // file's package does not carry: such a file is shown in the reading view.
  function pageViewUnavailable() {
    return !!current && !current.fallback && !!current.report && current.report.kind === "odt";
  }

  // Sets the view for the document now in `current`, before it renders:
  // the reading view for an OpenDocument file, the user's view otherwise.
  function applyDocumentView() {
    var next = pageViewUnavailable() ? "reading" : userView;
    if (next !== currentView) {
      currentView = next;
      if (!displayed) {
        root.dataset.view = next;
      }
    }
    updateViewButtons();
  }

  function updateViewButtons() {
    var unavailable = pageViewUnavailable();
    elements.viewPage.setAttribute("aria-pressed", currentView === "page" ? "true" : "false");
    elements.viewReading.setAttribute("aria-pressed", currentView === "reading" ? "true" : "false");
    if (unavailable) {
      elements.viewPage.setAttribute("aria-disabled", "true");
      elements.viewPage.title = t("view.pageWordOnly");
    } else {
      elements.viewPage.removeAttribute("aria-disabled");
      elements.viewPage.title = shortcut(t("view.pageTitle"));
    }
    elements.settingsPanel.querySelectorAll('input[name="settings-view"]').forEach(function (input) {
      if (input.value === "page") {
        input.disabled = elements.viewReading.disabled || unavailable;
        input.parentNode.title = unavailable ? t("view.pageWordOnly") : "";
      }
    });
    updateSettingsPanel();
  }

  function setView(view, fromUser) {
    var next = view === "reading" ? "reading" : "page";
    if (pageViewUnavailable()) {
      // An OpenDocument file stays in the reading view. A saved view the
      // host sends applies to the next Word file; a click on the page
      // control says why it does nothing.
      if (!fromUser) {
        userView = next;
      } else if (next === "page") {
        showStatus(t("view.pageWordOnly"), "info");
      }
      updateViewButtons();
      return;
    }
    userView = next;
    if (next === currentView) {
      updateViewButtons();
      return;
    }
    // The page keeps its current layout until the new render replaces it.
    flushPlace();
    var position = displayed ? currentPosition() : pendingPosition;
    currentView = next;
    if (!displayed) {
      root.dataset.view = next;
    }
    updateViewButtons();
    if (fromUser) {
      post({ type: "setView", view: next });
    }
    rerender(position);
  }

  function pageWidthPixels() {
    var widest = 0;
    var sections = elements.docBody.querySelectorAll(".docx-wrapper > section.docx");
    for (var index = 0; index < sections.length && index < 64; index += 1) {
      var width = sections[index].style.width || "";
      var value = parseFloat(width);
      if (/pt$/.test(width)) {
        value = value * 96 / 72;
      } else if (!/px$/.test(width)) {
        value = 0;
      }
      widest = Math.max(widest, value || 0);
    }
    return widest || 816;
  }

  function fitFactor() {
    if (currentView === "reading") {
      return 1;
    }
    var available = elements.docScroller.clientWidth - 64;
    if (available <= 0) {
      return 1;
    }
    return Math.max(0.25, Math.min(3, available / pageWidthPixels()));
  }

  function effectiveZoom() {
    if (zoomMode === "fit") {
      return fitFactor();
    }
    if (zoomMode === "auto") {
      return Math.min(1, fitFactor());
    }
    return zoomFactor;
  }

  function updateZoomLabel(factor) {
    var percent = Math.round(factor * 100) + "%";
    elements.zoomValue.textContent = percent;
    elements.zoomValue.setAttribute("aria-label",
      t(zoomMode === "fit" ? "zoom.valueLabelFit" : "zoom.valueLabelAuto", { percent: percent }));
    elements.zoomValue.title = shortcut(t(zoomMode === "fit" ? "zoom.fitTitle" : "zoom.autoTitle"));
    elements.settingsZoomValue.textContent = percent;
    if (displayed) {
      elements.zoomOut.disabled = factor <= ZOOM_STEPS[0] + 0.001;
      elements.zoomIn.disabled = factor >= ZOOM_STEPS[ZOOM_STEPS.length - 1] - 0.001;
      elements.settingsZoomOut.disabled = elements.zoomOut.disabled;
      elements.settingsZoomIn.disabled = elements.zoomIn.disabled;
    }
    root.dataset.zoom = String(Math.round(factor * 100));
    root.dataset.zoomMode = zoomMode;
  }

  // Zoom steps that arrive together (Ctrl+wheel, a held key) are laid out
  // once, in the next frame. Each layout of a long document is a full one:
  // 182 to 210 ms for a 300-page report in WebKitGTK, and three steps in one
  // frame took half a second. The label and buttons follow each step at once.
  var zoomFrame = 0;

  function requestZoom() {
    updateZoomLabel(effectiveZoom());
    if (!zoomFrame) {
      root.setAttribute("data-zoom-pending", "");
      zoomFrame = window.requestAnimationFrame(function () {
        zoomFrame = 0;
        root.removeAttribute("data-zoom-pending");
        applyZoom(true);
      });
    }
  }

  function applyZoom(keepPosition) {
    var factor = effectiveZoom();
    var ratio = keepPosition ? scrollRatio() : 0;
    var wrapper = elements.docBody.querySelector(".docx-wrapper");
    // Pages being split are measured at 100 percent; finishRender applies the
    // zoom once they are final.
    if (wrapper && !measuring) {
      var identity = Math.abs(factor - 1) < 0.001;
      if (supportsZoom) {
        wrapper.style.zoom = identity ? "" : String(factor);
        keepTextOnPages(factor);
      } else {
        // Without CSS zoom: scale, and reserve the scaled size for scrolling.
        wrapper.style.transformOrigin = factor < 1 ? "50% 0" : "0 0";
        wrapper.style.transform = identity ? "" : "scale(" + factor + ")";
        elements.docBody.style.width = identity || factor < 1 ? "" : wrapper.offsetWidth * factor + "px";
        elements.docBody.style.height = identity ? "" : wrapper.offsetHeight * factor + "px";
      }
    }
    updateZoomLabel(factor);
    if (keepPosition) {
      scrollToRatio(ratio);
    }
    scheduleOutlineUpdate();
  }

  function stepZoom(direction) {
    if (!displayed) {
      return;
    }
    var factor = effectiveZoom();
    var next = factor;
    if (direction > 0) {
      for (var up = 0; up < ZOOM_STEPS.length; up += 1) {
        if (ZOOM_STEPS[up] > factor + 0.001) {
          next = ZOOM_STEPS[up];
          break;
        }
      }
    } else {
      for (var down = ZOOM_STEPS.length - 1; down >= 0; down -= 1) {
        if (ZOOM_STEPS[down] < factor - 0.001) {
          next = ZOOM_STEPS[down];
          break;
        }
      }
    }
    zoomMode = "fixed";
    zoomFactor = next;
    requestZoom();
  }

  function toggleFitWidth() {
    if (!displayed) {
      return;
    }
    if (zoomMode === "fit") {
      zoomMode = "fixed";
      zoomFactor = 1;
    } else {
      zoomMode = "fit";
    }
    requestZoom();
  }

  function fitWidth() {
    if (!displayed) {
      return;
    }
    zoomMode = "fit";
    applyZoom(true);
  }

  function resetZoom() {
    zoomMode = "auto";
    requestZoom();
  }

  // Find

  function clearSearch() {
    if (window.CSS && CSS.highlights) {
      CSS.highlights.delete("leandoc-find");
      CSS.highlights.delete("leandoc-find-current");
    }
    if (search.marks) {
      elements.docBody.querySelectorAll("mark.ld-find").forEach(function (mark) {
        var parent = mark.parentNode;
        while (mark.firstChild) {
          parent.insertBefore(mark.firstChild, mark);
        }
        parent.removeChild(mark);
        parent.normalize();
      });
    }
    search = { matches: [], index: -1, marks: false };
    elements.findCount.textContent = "";
  }

  function searchWalker() {
    return document.createTreeWalker(
      elements.docBody,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode: function (node) {
          if (node.nodeType === 1) {
            var name = node.nodeName;
            if (name === "HEADER" || name === "FOOTER" || name === "STYLE" ||
                name === "SCRIPT" || node.hasAttribute("data-ld-repeated")) {
              // A table's header rows repeated on later pages are found once.
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_SKIP;
          }
          return node.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
        }
      });
  }

  function lowered(text) {
    var lower = text.toLocaleLowerCase();
    if (lower.length === text.length) {
      return lower;
    }
    var result = "";
    for (var index = 0; index < text.length; index += 1) {
      var char = text.charAt(index).toLocaleLowerCase();
      result += char.length === 1 ? char : text.charAt(index);
    }
    return result;
  }

  // Matches are found per paragraph across text nodes, so a word split over
  // differently formatted runs is still found.
  function collectMatches(query) {
    var matches = [];
    var walker = searchWalker();
    var block = null;
    var segments = [];
    var text = "";

    function flush() {
      if (!text) {
        return;
      }
      var start = 0;
      while ((start = text.indexOf(query, start)) !== -1 && matches.length < MAX_MATCHES) {
        var end = start + query.length;
        var parts = [];
        for (var index = 0; index < segments.length; index += 1) {
          var segment = segments[index];
          var segmentEnd = segment.offset + segment.node.nodeValue.length;
          if (segmentEnd <= start || segment.offset >= end) {
            continue;
          }
          parts.push({
            node: segment.node,
            start: Math.max(0, start - segment.offset),
            end: Math.min(segment.node.nodeValue.length, end - segment.offset)
          });
        }
        if (parts.length) {
          matches.push(parts);
        }
        start = end;
      }
      segments = [];
      text = "";
    }

    var node;
    while ((node = walker.nextNode()) && matches.length < MAX_MATCHES) {
      var parent = node.parentNode;
      var nodeBlock = parent && parent.closest ? parent.closest("p, li, td, th") : null;
      if (nodeBlock !== block) {
        flush();
        block = nodeBlock;
      }
      segments.push({ node: node, offset: text.length });
      text += lowered(node.nodeValue);
    }
    flush();
    return matches;
  }

  function matchRange(parts) {
    var range = document.createRange();
    range.setStart(parts[0].node, parts[0].start);
    range.setEnd(parts[parts.length - 1].node, parts[parts.length - 1].end);
    return range;
  }

  function wrapMatches(matches) {
    // Reverse document order keeps earlier offsets valid while splitting.
    for (var match = matches.length - 1; match >= 0; match -= 1) {
      var marks = [];
      for (var part = matches[match].length - 1; part >= 0; part -= 1) {
        var piece = matches[match][part];
        var middle = piece.node.splitText(piece.start);
        middle.splitText(piece.end - piece.start);
        var mark = document.createElement("mark");
        mark.className = "ld-find";
        middle.parentNode.insertBefore(mark, middle);
        mark.appendChild(middle);
        marks.unshift(mark);
      }
      matches[match] = { marks: marks };
    }
  }

  function runSearch(resetIndex) {
    var previousIndex = search.index;
    clearSearch();
    var query = lowered(elements.findInput.value.trim());
    if (!query || !displayed) {
      return;
    }
    var matches = collectMatches(query);
    if (window.Highlight && window.CSS && CSS.highlights) {
      search.matches = matches.map(function (parts) {
        return { range: matchRange(parts) };
      });
      search.pages = matchesByPage(search.matches);
      search.all = new Highlight();
      CSS.highlights.set("leandoc-find", search.all);
    } else {
      wrapMatches(matches);
      search.matches = matches;
      search.marks = true;
    }
    if (search.matches.length) {
      var start = resetIndex ? 0 : Math.min(Math.max(previousIndex, 0), search.matches.length - 1);
      selectMatch(start);
    } else {
      elements.findCount.textContent = "0";
    }
  }

  function selectMatch(index) {
    var count = search.matches.length;
    if (!count) {
      return;
    }
    if (search.index >= 0 && search.marks && search.matches[search.index]) {
      search.matches[search.index].marks.forEach(function (mark) {
        mark.removeAttribute("data-current");
      });
    }
    search.index = (index + count) % count;
    var match = search.matches[search.index];
    var anchor;
    if (match.range) {
      var currentHighlight = new Highlight();
      currentHighlight.add(match.range);
      CSS.highlights.set("leandoc-find-current", currentHighlight);
      anchor = match.range.startContainer.parentElement;
    } else {
      match.marks.forEach(function (mark) {
        mark.setAttribute("data-current", "");
      });
      anchor = match.marks[0];
    }
    elements.findCount.textContent = (search.index + 1) + "/" + count;
    if (anchor) {
      releaseHeld();
      anchor.scrollIntoView({ block: "center", inline: "nearest" });
    }
    highlightNear();
  }

  // The engine goes through every highlighted range before each frame, so a
  // word on every page of a long document held each frame up. Matches get
  // their highlight when their page comes near the window.
  function matchesByPage(matches) {
    var pages = [];
    matches.forEach(function (match) {
      var page = match.range.startContainer.parentElement.closest("section.docx") || elements.docBody;
      var last = pages[pages.length - 1];
      if (last && last.page === page) {
        last.ranges.push(match.range);
      } else {
        pages.push({ page: page, ranges: [match.range] });
      }
    });
    return pages;
  }

  function highlightNear() {
    var pages = search.pages;
    if (!pages || !pages.length) {
      return;
    }
    var view = elements.docScroller.getBoundingClientRect();
    var scale = boxScale();
    var low = 0;
    var high = pages.length;
    while (low < high) {
      var middle = (low + high) >> 1;
      if (pages[middle].page.getBoundingClientRect().bottom * scale < view.top - 2 * view.height) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    var near = low;
    while (near < pages.length && pages[near].page.getBoundingClientRect().top * scale <= view.bottom + 2 * view.height) {
      pages[near].ranges.forEach(function (range) {
        search.all.add(range);
      });
      near += 1;
    }
    pages.splice(low, near - low);
  }

  function cancelPendingSearch() {
    if (!searchTimer) {
      return false;
    }
    window.clearTimeout(searchTimer);
    searchTimer = 0;
    return true;
  }

  function scheduleSearch() {
    cancelPendingSearch();
    if (!elements.findInput.value.trim()) {
      // Nothing to search for: the old matches go at once.
      runSearch(true);
      return;
    }
    searchTimer = window.setTimeout(function () {
      searchTimer = 0;
      runSearch(true);
    }, SEARCH_PAUSE_MS);
  }

  function moveSearch(direction) {
    if (elements.findInput.disabled) {
      return;
    }
    if (!elements.findInput.value.trim()) {
      elements.findInput.focus();
      return;
    }
    if (cancelPendingSearch()) {
      runSearch(true);
      // The new search has already selected its first match.
      if (!search.matches.length || direction > 0) {
        return;
      }
    }
    if (!search.matches.length) {
      runSearch(true);
      return;
    }
    selectMatch(search.index + direction);
  }

  // Copy

  function documentText() {
    var lines = [];
    // A paragraph the page view split across pages copies as one line.
    var split = -1;
    elements.docBody.querySelectorAll(".docx-wrapper > section.docx").forEach(function (section) {
      Array.prototype.forEach.call(section.children, function (child) {
        if (child.nodeName === "HEADER" || child.nodeName === "FOOTER") {
          return;
        }
        child.querySelectorAll("p").forEach(function (paragraph) {
          if (paragraph.parentElement && paragraph.parentElement.closest("p")) {
            return;
          }
          if (paragraph.hasAttribute("data-ld-continued") && split >= 0) {
            lines[split] += paragraph.textContent.replace(/ /g, "\t");
            return;
          }
          if (child.nodeName === "ARTICLE") {
            split = lines.length;
          }
          lines.push(paragraph.textContent.replace(/ /g, "\t"));
        });
      });
    });
    return lines.join("\n").trim();
  }

  function copyWithCommand(text) {
    var copied = false;
    function fill(event) {
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
      copied = true;
    }
    document.addEventListener("copy", fill);
    try {
      document.execCommand("copy");
    } finally {
      document.removeEventListener("copy", fill);
    }
    return copied ? Promise.resolve() : Promise.reject(new Error("Copy failed."));
  }

  function writeClipboardText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        return copyWithCommand(text);
      });
    }
    return copyWithCommand(text);
  }

  function copyAll() {
    if (!displayed) {
      return;
    }
    writeClipboardText(documentText()).then(function () {
      announce(t("copy.done"));
      showStatus(t("copy.done"), "info");
    }, function () {
      showStatus(t("copy.failed"), "error");
    });
  }

  // Tabs

  function tabLabel(tab, duplicateNames) {
    var name = tab.name || t("identity.untitled");
    if (!duplicateNames.has(tab.name.toLocaleLowerCase())) {
      return name;
    }
    var parts = tab.path.split(/[\\/]/).filter(Boolean);
    return parts.length > 1 ? name + " · " + parts[parts.length - 2] : name;
  }

  function renderTabs() {
    var visible = tabs.length > 1;
    elements.tabStrip.hidden = !visible;
    var seen = new Set();
    var duplicates = new Set();
    tabs.forEach(function (tab) {
      var key = tab.name.toLocaleLowerCase();
      if (seen.has(key)) {
        duplicates.add(key);
      }
      seen.add(key);
    });
    var fragment = document.createDocumentFragment();
    tabs.forEach(function (tab) {
      var selected = sameId(tab.id, activeTabId);
      var item = document.createElement("div");
      item.className = "tab";
      item.setAttribute("role", "tab");
      item.setAttribute("aria-selected", selected ? "true" : "false");
      item.setAttribute("aria-controls", "readerPane");
      item.tabIndex = selected ? 0 : -1;
      item.dataset.tabKey = idKey(tab.id);
      item.title = tab.path;
      var label = document.createElement("span");
      label.className = "tab-label";
      label.textContent = tabLabel(tab, duplicates);
      var close = document.createElement("span");
      close.className = "tab-close";
      // A tab may not contain a control (ARIA), so the close button is for
      // the pointer only; the keyboard closes a tab with Delete or Ctrl+W.
      close.title = shortcut(t("tabs.closeTitle"));
      close.setAttribute("aria-hidden", "true");
      item.setAttribute("aria-keyshortcuts", isMac ? "Delete Meta+W" : "Delete Control+W");
      item.append(label, close);
      fragment.appendChild(item);
    });
    elements.tabStrip.replaceChildren(fragment);
    var selectedTab = elements.tabStrip.querySelector('[aria-selected="true"]');
    if (visible && selectedTab) {
      selectedTab.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (focusTabAfterRender) {
        selectedTab.focus();
      }
    }
    focusTabAfterRender = false;
  }

  function receiveTabs(data) {
    tabs = (Array.isArray(data.tabs) ? data.tabs.slice(0, 1000) : [])
      .filter(function (tab) {
        return tab && idKey(tab.id) !== "";
      })
      .map(function (tab) {
        return {
          id: tab.id,
          name: String(tab.name || ""),
          path: String(tab.path || "")
        };
      });
    activeTabId = data.active === undefined ? null : data.active;
    var open = new Set(tabs.map(function (tab) {
      return idKey(tab.id);
    }));
    [savedScroll, collapsedBars].forEach(function (map) {
      map.forEach(function (_value, key) {
        if (!open.has(key)) {
          map.delete(key);
        }
      });
    });
    renderTabs();
  }

  function tabFrom(target) {
    var node = target && target.closest ? target.closest(".tab") : null;
    if (!node) {
      return null;
    }
    for (var index = 0; index < tabs.length; index += 1) {
      if (idKey(tabs[index].id) === node.dataset.tabKey) {
        return tabs[index];
      }
    }
    return null;
  }

  function tabIndex(id) {
    for (var index = 0; index < tabs.length; index += 1) {
      if (sameId(tabs[index].id, id)) {
        return index;
      }
    }
    return -1;
  }

  function selectTab(id, moveFocus) {
    if (idKey(id) === "" || sameId(id, activeTabId)) {
      return;
    }
    focusTabAfterRender = !!moveFocus;
    flushPlace();
    post({ type: "selectTab", id: id });
  }

  function closeTab(id) {
    if (idKey(id) !== "") {
      flushPlace();
      post({ type: "closeTab", id: id });
    }
  }

  function cycleTab(direction) {
    if (tabs.length < 2) {
      return;
    }
    var index = Math.max(0, tabIndex(activeTabId));
    selectTab(tabs[(index + direction + tabs.length) % tabs.length].id, false);
  }

  // Host messages

  function handleHostMessage(raw) {
    var data = raw;
    if (typeof raw === "string") {
      try {
        data = JSON.parse(raw);
      } catch (_error) {
        return;
      }
    }
    if (!data || typeof data !== "object") {
      return;
    }
    switch (data.type) {
      case "host":
        receiveHost(data);
        break;
      case "theme":
        applyTheme(data.theme);
        if (typeof data.pageColor === "string") {
          applyPageColor(data.pageColor);
        }
        if (data.view === "page" || data.view === "reading") {
          setView(data.view, false);
        }
        break;
      case "tabs":
        receiveTabs(data);
        break;
      case "document":
        receiveDocument(data);
        break;
      case "fallback":
        receiveFallback(data);
        break;
      case "empty":
        receiveEmpty(data);
        break;
      case "status":
        showStatus(Strings ? Strings.hostText(language, data.message) : String(data.message || ""), data.tone);
        break;
      case "update":
        receiveUpdate(data);
        break;
      case "savePlace":
        flushPlace();
        break;
      case "placesCleared":
        receivePlacesCleared(data);
        break;
      case "firstRun":
        receiveFirstRun(data);
        break;
      default:
        break;
    }
  }

  // Events

  elements.openButton.addEventListener("click", function () {
    post({ type: "open" });
  });
  // The host opens the release page it builds from the version it found;
  // the page never names a URL.
  elements.updateOpen.addEventListener("click", function () {
    if (pendingUpdate) {
      post({ type: "openRelease", version: pendingUpdate.version });
    }
  });
  elements.updateDismiss.addEventListener("click", dismissUpdate);
  elements.settingsDefaultAppButton.addEventListener("click", function () {
    if (defaultAppAvailable) {
      post({ type: "openDefaultApps" });
    }
  });
  elements.firstRunSave.addEventListener("click", function () {
    answerFirstRun("save");
  });
  elements.firstRunLater.addEventListener("click", function () {
    answerFirstRun("later");
  });
  elements.firstRunNever.addEventListener("click", function () {
    answerFirstRun("never");
  });
  elements.settingsUpdateCheck.addEventListener("change", function () {
    updateCheck.enabled = elements.settingsUpdateCheck.checked;
    post({ type: "setUpdateCheck", enabled: updateCheck.enabled });
    if (!updateCheck.enabled) {
      forgetUpdate();
    } else {
      dropFirstRunUpdatePart();
    }
  });
  elements.stateOpenButton.addEventListener("click", function () {
    post({ type: "open" });
  });
  [elements.editorButton, elements.fidelityEditor, elements.stateEditorButton]
    .forEach(function (button) {
      button.addEventListener("click", openInEditor);
    });
  elements.themeButton.addEventListener("click", cycleTheme);
  elements.viewPage.addEventListener("click", function () {
    setView("page", true);
  });
  elements.viewReading.addEventListener("click", function () {
    setView("reading", true);
  });
  elements.zoomIn.addEventListener("click", function () {
    stepZoom(1);
  });
  elements.zoomOut.addEventListener("click", function () {
    stepZoom(-1);
  });
  elements.zoomValue.addEventListener("click", toggleFitWidth);
  elements.fidelityCollapse.addEventListener("click", toggleFidelityCollapsed);
  elements.fidelityDetails.addEventListener("click", toggleFidelityDetails);
  elements.outlineToggle.addEventListener("click", toggleOutline);
  elements.outlineList.addEventListener("click", function (event) {
    var link = event.target && event.target.closest ? event.target.closest("a") : null;
    if (link) {
      event.preventDefault();
      goToOutlineEntry(Number(link.dataset.index));
    }
  });
  elements.recentList.addEventListener("click", function (event) {
    var button = event.target && event.target.closest ? event.target.closest(".recent-item") : null;
    if (button) {
      var message = { type: "openRecent", path: button.dataset.path };
      if (button.dataset.recentId !== undefined) {
        message.id = button.dataset.recentId;
      }
      post(message);
    }
  });
  elements.clearRecent.addEventListener("click", function () {
    post({ type: "clearRecent" });
    elements.recentList.replaceChildren();
    elements.recentSection.hidden = true;
  });

  elements.docBody.addEventListener("click", handleDocumentClick);
  elements.docBody.addEventListener("auxclick", function (event) {
    if (event.target && event.target.closest && event.target.closest("a")) {
      event.preventDefault();
    }
  });
  elements.docBody.addEventListener("dragstart", function (event) {
    if (event.target && event.target.closest && event.target.closest("a, img")) {
      event.preventDefault();
    }
  });
  elements.docScroller.addEventListener("scroll", scheduleOutlineUpdate, { passive: true });
  elements.docScroller.addEventListener("scroll", scheduleOutlineSettle, { passive: true });
  elements.docScroller.addEventListener("scroll", positionScrolled, { passive: true });
  elements.docScroller.addEventListener("scroll", matchPagesNearWindow, { passive: true });
  elements.docScroller.addEventListener("scroll", keepPagesInWindow, { passive: true });
  elements.docScroller.addEventListener("scroll", highlightNear, { passive: true });
  if (typeof ResizeObserver === "function") {
    // Zoom, the window's size, and pages laid out late.
    var matchObserver = new ResizeObserver(highlightNear);
    matchObserver.observe(elements.docBody);
    matchObserver.observe(elements.docScroller);
  }
  ["wheel", "pointerdown", "touchstart", "keydown"].forEach(function (type) {
    window.addEventListener(type, releaseHeld, { capture: true, passive: true });
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") {
      flushPlace();
    }
  });
  elements.settingsPlacesClear.addEventListener("click", clearPlaces);
  elements.docScroller.addEventListener("blur", function () {
    elements.docScroller.classList.remove("quiet-focus");
  });
  ["wheel", "pointerdown", "touchstart", "keydown"].forEach(function (type) {
    elements.docScroller.addEventListener(type, function () {
      if (pinnedOutline !== null) {
        pinnedOutline = null;
        scheduleOutlineUpdate();
      }
    }, { passive: true });
  });
  elements.docScroller.addEventListener("wheel", function (event) {
    if (!(event.ctrlKey || (isMac && event.metaKey)) || !displayed) {
      return;
    }
    event.preventDefault();
    wheelTotal += event.deltaY;
    if (Math.abs(wheelTotal) >= 40 || Math.abs(event.deltaY) >= 40) {
      stepZoom(wheelTotal < 0 ? 1 : -1);
      wheelTotal = 0;
    }
  }, { passive: false });

  elements.tabStrip.addEventListener("click", function (event) {
    var tab = tabFrom(event.target);
    if (!tab) {
      return;
    }
    if (event.target.closest(".tab-close")) {
      closeTab(tab.id);
    } else {
      selectTab(tab.id, false);
    }
  });
  elements.tabStrip.addEventListener("mousedown", function (event) {
    if (event.button === 1) {
      event.preventDefault();
    }
  });
  elements.tabStrip.addEventListener("auxclick", function (event) {
    var tab = event.button === 1 ? tabFrom(event.target) : null;
    if (tab) {
      event.preventDefault();
      closeTab(tab.id);
    }
  });
  elements.tabStrip.addEventListener("keydown", function (event) {
    var tab = tabFrom(event.target);
    var index = tab ? tabIndex(tab.id) : -1;
    if (index < 0) {
      return;
    }
    var entry = findShortcut(tabStripShortcuts, event);
    if (entry) {
      event.preventDefault();
      entry.run(event, tab.id, index);
    }
  });

  elements.findInput.addEventListener("input", scheduleSearch);
  elements.findInput.addEventListener("keydown", function (event) {
    var entry = findShortcut(findShortcuts, event);
    if (entry) {
      event.preventDefault();
      entry.run(event);
    }
  });

  // Tab past the last control (or Shift+Tab before the first) would move
  // the focus out of the web view to the native window, which has nothing
  // else to focus: the keyboard then reached nothing until a click. The
  // focus wraps around inside the page instead; every control stays
  // reachable, so this is no keyboard trap.
  var TABBABLE = "a[href], button, input, select, textarea, [tabindex]";

  function tabbableElements() {
    return Array.prototype.filter.call(document.querySelectorAll(TABBABLE), function (node) {
      if (node.disabled || node.tabIndex < 0 || node.closest("[hidden], [aria-hidden='true']")) {
        return false;
      }
      var style = window.getComputedStyle(node);
      return style.visibility !== "hidden" && style.display !== "none" && node.getClientRects().length > 0;
    });
  }

  function wrapTabFocus(event) {
    if (event.key !== "Tab" || event.ctrlKey || event.altKey || event.metaKey) {
      return false;
    }
    var list = tabbableElements();
    if (!list.length) {
      return false;
    }
    var active = document.activeElement;
    var index = list.indexOf(active);
    var target = null;
    if (event.shiftKey && (index === 0 || index < 0 && (!active || active === document.body))) {
      target = list[list.length - 1];
    } else if (!event.shiftKey && (index === list.length - 1 || index < 0 && (!active || active === document.body))) {
      target = list[0];
    }
    if (!target) {
      return false;
    }
    event.preventDefault();
    target.focus();
    return true;
  }

  // Keyboard shortcuts. Each table is what its key handler acts on and what
  // the settings panel lists, so the list cannot drift from the keys, as in
  // LeanMark. keys is the label in Windows and Linux terms; macOS shows Cmd
  // for Ctrl. Ctrl+Tab and Ctrl+Page Down use Ctrl on every platform.
  function keyName(event) {
    // Chromium sends keydown without a key for autofill; ignore those.
    return typeof event.key === "string" ? event.key.toLowerCase() : "";
  }

  function plainModifier(letter) {
    return function (event) {
      return modifier(event) && !event.altKey && !event.shiftKey && keyName(event) === letter;
    };
  }

  function shiftModifier(letter) {
    return function (event) {
      return modifier(event) && event.shiftKey && !event.altKey && keyName(event) === letter;
    };
  }

  function tabsAvailable() {
    return host.tabs;
  }

  function enoughTabs() {
    return tabs.length > 1;
  }

  var readerShortcuts = [
    { group: "group.reader", keys: "Ctrl+O", label: "shortcut.open",
      match: plainModifier("o"), run: function () { post({ type: "open" }); } },
    { group: "group.reader", keys: "Ctrl+F", label: "shortcut.find",
      match: plainModifier("f"),
      run: function () {
        if (!elements.findInput.disabled) {
          elements.findInput.focus();
          elements.findInput.select();
        }
      } },
    { group: "group.reader", keys: "F3", label: "shortcut.nextMatch",
      match: function (event) { return event.key === "F3" && !event.shiftKey; },
      run: function () { moveSearch(1); } },
    { group: "group.reader", keys: "Shift+F3", label: "shortcut.previousMatch",
      match: function (event) { return event.key === "F3" && event.shiftKey; },
      run: function () { moveSearch(-1); } },
    { group: "group.reader", keys: "F5", label: "shortcut.reload",
      match: function (event) { return event.key === "F5"; },
      run: function () { post({ type: "reload" }); } },
    { group: "group.reader", keys: "Ctrl+R", label: "shortcut.reload",
      match: plainModifier("r"), run: function () { post({ type: "reload" }); } },
    { group: "group.reader", keys: "Ctrl+Shift+V", label: "shortcut.switchView",
      // In the find box the keys paste as plain text.
      match: function (event) {
        return shiftModifier("v")(event) && event.target !== elements.findInput;
      },
      run: function () {
        if (displayed) {
          setView(currentView === "page" ? "reading" : "page", true);
        }
      } },
    { group: "group.reader", keys: "Ctrl+Shift+T", label: "shortcut.theme",
      match: shiftModifier("t"), run: cycleTheme },
    { group: "group.reader", keys: "Ctrl+Shift+E", label: "shortcut.editor",
      match: shiftModifier("e"), run: openInEditor },
    { group: "group.reader", keys: "Ctrl+Shift+C", label: "shortcut.copy",
      match: shiftModifier("c"), run: copyAll },
    { group: "group.reader", keys: "Ctrl++", label: "shortcut.zoomIn",
      match: function (event) {
        return modifier(event) && !event.altKey && (event.key === "+" || event.key === "=");
      },
      run: function () { stepZoom(1); } },
    { group: "group.reader", keys: "Ctrl+-", label: "shortcut.zoomOut",
      match: function (event) {
        return modifier(event) && !event.altKey && (event.key === "-" || event.key === "_");
      },
      run: function () { stepZoom(-1); } },
    { group: "group.reader", keys: "Ctrl+0", label: "shortcut.zoomReset",
      match: function (event) { return modifier(event) && !event.altKey && event.key === "0"; },
      run: resetZoom },
    { group: "group.reader", keys: "Ctrl+/", label: "shortcut.settings",
      match: function (event) { return modifier(event) && !event.altKey && event.key === "/"; },
      run: function () { openSettings(false); } },
    { group: "group.reader", keys: "F1", label: "shortcut.settings",
      match: function (event) { return event.key === "F1" && !modifier(event) && !event.altKey; },
      run: function () { openSettings(false); } },
    { group: "group.settings", keys: "Esc", label: "shortcut.closePanel",
      match: function (event) { return event.key === "Escape" && !elements.settingsPanel.hidden; },
      run: function () { closeSettings(true); } },
    { group: "group.tabs", keys: "Ctrl+Tab", label: "shortcut.nextTab", available: tabsAvailable,
      match: function (event) {
        return event.ctrlKey && !event.shiftKey && event.key === "Tab" && enoughTabs();
      },
      run: function () { cycleTab(1); } },
    { group: "group.tabs", keys: "Ctrl+Shift+Tab", label: "shortcut.previousTab", available: tabsAvailable,
      match: function (event) {
        return event.ctrlKey && event.shiftKey && event.key === "Tab" && enoughTabs();
      },
      run: function () { cycleTab(-1); } },
    { group: "group.tabs", keys: "Ctrl+Page Down", label: "shortcut.nextTab", available: tabsAvailable,
      match: function (event) { return event.ctrlKey && event.key === "PageDown" && enoughTabs(); },
      run: function () { cycleTab(1); } },
    { group: "group.tabs", keys: "Ctrl+Page Up", label: "shortcut.previousTab", available: tabsAvailable,
      match: function (event) { return event.ctrlKey && event.key === "PageUp" && enoughTabs(); },
      run: function () { cycleTab(-1); } },
    { group: "group.tabs", keys: "Ctrl+W", label: "shortcut.closeTab", available: tabsAvailable,
      match: function (event) {
        return plainModifier("w")(event) && host.tabs && idKey(activeTabId) !== "";
      },
      run: function () { closeTab(activeTabId); } },
    { group: "group.tabs", keys: "key.tabRange", label: "shortcut.tabByPosition",
      available: tabsAvailable,
      match: function (event) {
        return modifier(event) && !event.shiftKey && !event.altKey && /^[1-8]$/.test(event.key) &&
          enoughTabs();
      },
      run: function (event) {
        var target = tabs[Number(event.key) - 1];
        if (target) {
          selectTab(target.id, false);
        }
      } },
    { group: "group.tabs", keys: "Ctrl+9", label: "shortcut.lastTab", available: tabsAvailable,
      match: function (event) {
        return modifier(event) && !event.shiftKey && !event.altKey && event.key === "9" &&
          enoughTabs();
      },
      run: function () { selectTab(tabs[tabs.length - 1].id, false); } }
  ];

  var findShortcuts = [
    { group: "group.find", keys: "Enter", label: "shortcut.nextMatch",
      match: function (event) { return event.key === "Enter" && !event.shiftKey; },
      run: function () { moveSearch(1); } },
    { group: "group.find", keys: "Shift+Enter", label: "shortcut.previousMatch",
      match: function (event) { return event.key === "Enter" && event.shiftKey; },
      run: function () { moveSearch(-1); } },
    { group: "group.find", keys: "Esc", label: "shortcut.clearSearch",
      match: function (event) { return event.key === "Escape"; },
      run: function () {
        elements.findInput.value = "";
        clearSearch();
        elements.docScroller.focus();
      } }
  ];

  var tabStripShortcuts = [
    { group: "group.tabStrip", keys: "key.rightArrow", label: "shortcut.nextTab", available: tabsAvailable,
      match: function (event) { return event.key === "ArrowRight"; },
      run: function (_event, _id, index) { selectTab(tabs[(index + 1) % tabs.length].id, true); } },
    { group: "group.tabStrip", keys: "key.leftArrow", label: "shortcut.previousTab", available: tabsAvailable,
      match: function (event) { return event.key === "ArrowLeft"; },
      run: function (_event, _id, index) {
        selectTab(tabs[(index - 1 + tabs.length) % tabs.length].id, true);
      } },
    { group: "group.tabStrip", keys: "Home", label: "shortcut.firstTab", available: tabsAvailable,
      match: function (event) { return event.key === "Home"; },
      run: function () { selectTab(tabs[0].id, true); } },
    { group: "group.tabStrip", keys: "End", label: "shortcut.lastTabStrip", available: tabsAvailable,
      match: function (event) { return event.key === "End"; },
      run: function () { selectTab(tabs[tabs.length - 1].id, true); } },
    { group: "group.tabStrip", keys: "Delete", label: "shortcut.closeTab", available: tabsAvailable,
      match: function (event) { return event.key === "Delete"; },
      run: function (_event, id) { closeTab(id); } }
  ];

  // macOS handles these through its menu bar before the page sees them.
  var MAC_MENU_SHORTCUTS = [
    { keys: "Cmd+W", label: "shortcut.closeWindow" },
    { keys: "Cmd+M", label: "shortcut.minimize" },
    { keys: "Cmd+H", label: "shortcut.hide" },
    { keys: "Cmd+Q", label: "shortcut.quit" }
  ];

  function findShortcut(table, event) {
    for (var index = 0; index < table.length; index += 1) {
      if (table[index].match(event)) {
        return table[index];
      }
    }
    return null;
  }

  // The keys of a table entry: printed key names, or a key.* string for the
  // few with words in them ("Right arrow", "Ctrl+1 to Ctrl+8").
  function shortcutKeys(keys) {
    return shortcut(/^key\./.test(keys) ? t(keys) : keys);
  }

  // Every shortcut this window acts on, in the order the panel shows them.
  function listedShortcuts() {
    var listed = [];
    [readerShortcuts, findShortcuts, tabStripShortcuts].forEach(function (table) {
      table.forEach(function (entry) {
        if (!entry.available || entry.available()) {
          listed.push({ group: t(entry.group), keys: shortcutKeys(entry.keys), label: t(entry.label) });
        }
      });
    });
    if (isMac) {
      MAC_MENU_SHORTCUTS.forEach(function (entry) {
        listed.push({ group: t("group.menu"), keys: entry.keys, label: t(entry.label) });
      });
    }
    return listed;
  }

  function renderShortcutList() {
    var fragment = document.createDocumentFragment();
    var currentGroup = "";
    var list = null;
    listedShortcuts().forEach(function (entry) {
      if (entry.group !== currentGroup) {
        currentGroup = entry.group;
        var heading = document.createElement("h4");
        heading.textContent = entry.group;
        list = document.createElement("dl");
        fragment.appendChild(heading);
        fragment.appendChild(list);
      }
      var row = document.createElement("div");
      row.className = "shortcut-row";
      var keys = document.createElement("dt");
      var kbd = document.createElement("kbd");
      kbd.textContent = entry.keys;
      keys.appendChild(kbd);
      var label = document.createElement("dd");
      label.textContent = entry.label;
      row.appendChild(keys);
      row.appendChild(label);
      list.appendChild(row);
    });
    elements.shortcutList.replaceChildren(fragment);
  }

  // The settings panel sits beside the document, below the toolbar. It is
  // not modal: the reader keeps working, and Escape returns the focus.
  function updateSettingsPanel() {
    elements.settingsPanel.querySelectorAll('input[name="settings-theme"]').forEach(function (input) {
      input.checked = input.value === currentTheme;
    });
    elements.settingsPanel.querySelectorAll('input[name="settings-view"]').forEach(function (input) {
      input.checked = input.value === currentView;
    });
    elements.settingsPanel.querySelectorAll('input[name="settings-page"]').forEach(function (input) {
      input.checked = input.value === currentPageColor;
    });
    elements.settingsPanel.querySelectorAll('input[name="settings-language"]').forEach(function (input) {
      input.checked = input.value === languageSetting;
    });
    elements.settingsPanel.querySelectorAll('input[name="settings-web-editor"]').forEach(function (input) {
      input.checked = input.value === currentWebEditor;
    });
  }

  function placeSettingsPanel() {
    var chrome = document.getElementById("chrome");
    root.style.setProperty("--chrome-bottom", Math.round(chrome.getBoundingClientRect().bottom) + "px");
  }

  function settingsChangedWidth() {
    if (displayed && zoomMode !== "fixed") {
      applyZoom(true);
    }
  }

  function openSettings(fromButton) {
    if (elements.settingsPanel.hidden) {
      settingsReturnFocus = fromButton ? elements.settingsButton : document.activeElement;
      renderShortcutList();
      updateSettingsPanel();
      placeSettingsPanel();
      elements.settingsPanel.hidden = false;
      root.setAttribute("data-settings-open", "");
      elements.settingsButton.setAttribute("aria-expanded", "true");
      settingsChangedWidth();
    }
    var checked = elements.settingsPanel.querySelector('input[name="settings-theme"]:checked');
    (checked || elements.settingsClose).focus({ preventScroll: true });
  }

  function closeSettings(restoreFocus) {
    if (elements.settingsPanel.hidden) {
      return;
    }
    elements.settingsPanel.hidden = true;
    root.removeAttribute("data-settings-open");
    elements.settingsButton.setAttribute("aria-expanded", "false");
    settingsChangedWidth();
    var target = settingsReturnFocus && settingsReturnFocus.isConnected &&
      settingsReturnFocus !== document.body && settingsReturnFocus !== root
      ? settingsReturnFocus
      : elements.settingsButton;
    settingsReturnFocus = null;
    if (restoreFocus) {
      target.focus({ preventScroll: true });
    }
  }

  elements.settingsButton.addEventListener("click", function () {
    if (elements.settingsPanel.hidden) {
      openSettings(true);
    } else {
      closeSettings(true);
    }
  });
  elements.settingsClose.addEventListener("click", function () {
    closeSettings(true);
  });
  // The two links at the foot of Settings go to the host, which opens them in
  // the system browser under the same rule as a link in a document. The page
  // itself never navigates.
  function handleSettingsLink(event) {
    var link = event.target && event.target.closest ? event.target.closest("a.settings-link") : null;
    if (!link || !elements.settingsPanel.contains(link)) {
      return;
    }
    event.preventDefault();
    if (event.type === "click") {
      post({ type: "link", href: link.getAttribute("href") });
    }
  }
  elements.settingsPanel.addEventListener("click", handleSettingsLink);
  elements.settingsPanel.addEventListener("auxclick", handleSettingsLink);
  elements.settingsPanel.addEventListener("change", function (event) {
    var input = event.target;
    if (input.name === "settings-theme") {
      applyTheme(input.value);
      post({ type: "setTheme", theme: currentTheme });
    } else if (input.name === "settings-view") {
      setView(input.value, true);
    } else if (input.name === "settings-page") {
      applyPageColor(input.value);
      post({ type: "setPageColor", pageColor: currentPageColor });
    } else if (input.name === "settings-web-editor") {
      currentWebEditor = input.value === "google" ? "google" : "word";
      post({ type: "setWebEditor", webEditor: currentWebEditor });
    } else if (input.name === "settings-language") {
      chooseLanguage(input.value);
    }
  });
  elements.settingsZoomIn.addEventListener("click", function () {
    stepZoom(1);
  });
  elements.settingsZoomOut.addEventListener("click", function () {
    stepZoom(-1);
  });
  elements.settingsZoomFit.addEventListener("click", fitWidth);
  elements.settingsZoomReset.addEventListener("click", resetZoom);
  if (typeof ResizeObserver === "function") {
    // The toolbar grows with the tab strip and the fidelity bar.
    new ResizeObserver(function () {
      if (!elements.settingsPanel.hidden) {
        placeSettingsPanel();
      }
    }).observe(document.getElementById("chrome"));
  }

  document.addEventListener("keydown", function (event) {
    if (wrapTabFocus(event)) {
      return;
    }
    // A key a focused control already acted on, such as Escape in the find box.
    if (event.defaultPrevented) {
      return;
    }
    var entry = findShortcut(readerShortcuts, event);
    if (entry) {
      event.preventDefault();
      entry.run(event);
    }
  });

  // Fit and automatic zoom follow the window once a resize settles. Each zoom
  // lays out the whole document again: on every frame of a drag, a 62-page
  // document dropped to three or four frames a second.
  window.addEventListener("resize", function () {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      resizeTimer = 0;
      if (displayed && zoomMode !== "fixed") {
        applyZoom(true);
      }
    }, RESIZE_SETTLE_MS);
  });
  if (systemTheme.addEventListener) {
    systemTheme.addEventListener("change", function () {
      applyTheme(currentTheme);
    });
  }

  // Hosts deliver messages in any of three equivalent ways (see
  // tests/reader/README.md): a "leandoc-message" event whose detail is the
  // message, LeanDocHost.receive(message), or WebView2 PostWebMessageAsJson.
  window.addEventListener("leandoc-message", function (event) {
    handleHostMessage(event.detail);
  });
  if (webView2Bridge && webView2Bridge.addEventListener) {
    webView2Bridge.addEventListener("message", function (event) {
      handleHostMessage(event.data);
    });
  }
  window.LeanDocHost = Object.freeze({
    receive: function (message) {
      handleHostMessage(message);
    }
  });

  root.lang = language;
  if (language !== "en") {
    translateMarked();
  }
  applyTheme("system");
  updateShortcutTitles();
  setControlsEnabled(false);
  root.dataset.renderState = "empty";
  openStrictPackages();
  if (!window.docx || !Fixups || !Wording) {
    root.dataset.renderState = "failed";
    showStatus(t("status.rendererMissing"), "error");
  }
  post({ type: "ready" });
}());
