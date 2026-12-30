// Connects the desktop reader page (reader.js, unchanged) to the Android app.
//
// reader.js posts JSON text to its host through
// window.webkit.messageHandlers.leandoc, as on the desktop WebKit hosts, and
// receives through LeanDocHost.receive. Here both directions travel over a
// MessagePort that the app hands to the page once it has loaded. Messages
// posted before that wait in a queue.
(function () {
  "use strict";

  var port = null;
  var queue = [];

  // reader.js uses Element.replaceChildren, which WebView has from version 86.
  // The page needs WebView 80 for docx-preview; versions 80 to 85 get this
  // equivalent.
  if (!Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren = function () {
      while (this.firstChild) {
        this.removeChild(this.firstChild);
      }
      this.append.apply(this, arguments);
    };
  }

  // The app sends the label of the button that offers the file to other
  // apps in the interface language, from its own strings. The desktop's
  // wording reads a label it does not know as an editor's name, so "Open in
  // another app" would read "Open in {name}" with the name "another app" in
  // Chinese, Japanese or Russian. Here the page shows the app's label as it is.
  // fidelity.js sets window.LeanDocText after this file has run; the object
  // it sets is frozen, so a copy is kept.
  var pageText = null;
  Object.defineProperty(window, "LeanDocText", {
    configurable: true,
    enumerable: true,
    get: function () {
      return pageText;
    },
    set: function (api) {
      var copy = {};
      Object.keys(api || {}).forEach(function (key) {
        copy[key] = api[key];
      });
      copy.editorActionLabel = function (label) {
        return typeof label === "string" ? label.trim() : "";
      };
      pageText = Object.freeze(copy);
    }
  });

  function send(message) {
    var text = String(message);
    if (port) {
      port.postMessage(text);
    } else {
      queue.push(text);
    }
  }

  window.webkit = Object.freeze({
    messageHandlers: Object.freeze({
      leandoc: Object.freeze({ postMessage: send })
    })
  });

  // Messages for this file rather than the reader. The app sends this one
  // when the back gesture should close an open sheet.
  var CLOSE_SHEET = '{"type":"closeSheet"}';

  // This app's repository, for the settings sheet's "Source and issues".
  var SOURCE_URL = "https://github.com/abooodbah/leandoc-android";

  // The labels this file adds that the desktop has no words for, in the
  // interface language. The app sends them before each host message.
  var ANDROID_LABELS = '{"type":"androidLabels",';
  var labels = { actions: "Document actions" };

  // The system's light and dark setting as the app sees it. The page's
  // prefers-color-scheme follows the system only when the page is created,
  // so after a switch with the page kept, System would keep the old colours.
  // Then the page shows the matching Light or Dark tokens (data-theme), while
  // the reader's theme, its button and the app's choice stay System.
  var systemDark = null;
  var SYSTEM_DARK = '{"type":"systemScheme","dark":true}';
  var SYSTEM_LIGHT = '{"type":"systemScheme","dark":false}';
  var pageDark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function followSystem() {
    var swatch = document.getElementById("themeSwatch");
    var root = document.documentElement;
    if (systemDark === null || !swatch || swatch.dataset.swatch !== "system" || !pageDark) {
      return;
    }
    var wanted = pageDark.matches === systemDark ? null : (systemDark ? "dark" : "light");
    if (root.getAttribute("data-theme") !== wanted) {
      if (wanted) {
        root.setAttribute("data-theme", wanted);
      } else {
        root.removeAttribute("data-theme");
      }
    }
  }

  function receive(event) {
    if (event.data === SYSTEM_DARK || event.data === SYSTEM_LIGHT) {
      var started = window.performance ? performance.now() : 0;
      systemDark = event.data === SYSTEM_DARK;
      followSystem();
      if (started && window.requestAnimationFrame) {
        timeAction("scheme", started);
      }
    } else if (event.data === CLOSE_SHEET) {
      closeSheet(true);
    } else if (typeof event.data === "string" && event.data.indexOf(ANDROID_LABELS) === 0) {
      receiveLabels(event.data);
    } else if (window.LeanDocHost && typeof event.data === "string") {
      window.LeanDocHost.receive(event.data);
    }
  }

  function receiveLabels(text) {
    var data = null;
    try {
      data = JSON.parse(text);
    } catch (_error) {
      return;
    }
    if (data && typeof data.actions === "string") {
      labels.actions = data.actions;
    }
    relabel();
  }

  // The desktop's text for [key] in the page's language: its table names
  // these controls, though not for this file's sheets and buttons.
  function desktopText(key, english) {
    var strings = window.LeanDocText && window.LeanDocText.strings;
    if (!strings || !strings.hasKey(key)) {
      return english;
    }
    return strings.text(document.documentElement.lang || "en", key);
  }

  // Names the sheets and buttons this file adds, in the page's language.
  // It runs when the page is set up, after the reader has written a
  // translated page's first paint, and each time the app sends its labels,
  // which it does after each change of language: by then the reader has
  // written its own names over the settings button, which here holds the
  // settings only, without shortcuts.
  function relabel() {
    var settings = document.getElementById("settingsButton");
    if (settings) {
      var title = desktopText("settings.title", "Settings");
      settings.setAttribute("aria-label", title);
      settings.title = title;
    }
    var close = desktopText("native.menuClose", "Close");
    document.querySelectorAll(".android-sheet-close").forEach(function (button) {
      button.setAttribute("aria-label", close);
    });
    var label = document.getElementById("outlineLabel");
    var outline = label ? label.textContent.trim() : "";
    var button = document.getElementById("outlineButton");
    var heading = document.getElementById("outlineSheetTitle");
    if (outline && button && heading) {
      button.setAttribute("aria-label", outline);
      button.title = outline;
      heading.textContent = outline;
    }
    var actions = document.querySelector(".phone-actions");
    if (actions) {
      actions.setAttribute("aria-label", labels.actions);
    }
  }

  // The app posts exactly one port, right after the page loads. The page has
  // no frames and runs no document scripts, so nothing else can post here.
  window.addEventListener("message", function (event) {
    if (port || event.data !== "leandoc-port" || !event.ports ||
        event.ports.length !== 1) {
      return;
    }
    port = event.ports[0];
    port.onmessage = receive;
    queue.splice(0).forEach(function (message) {
      port.postMessage(message);
    });
  });

  // How long reader actions take to reach the screen, for scripts/measure.sh.
  // Each time runs from the key, tap or typed letter to the second animation
  // frame after it: by then the frame with the action's style and layout work
  // has been drawn. A resize, such as a rotation, is timed to the frame after
  // the reader applies the new zoom (it waits for the size to settle), or to
  // the frame after the resize when the zoom stays the same. View switches
  // are timed by the reader itself, in its "rendered" message.
  function afterNextFrame(callback) {
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(callback);
    });
  }

  function timeAction(action, started) {
    afterNextFrame(function () {
      send(JSON.stringify({
        type: "timing",
        action: action,
        ms: Math.round(performance.now() - started)
      }));
    });
  }

  function keyAction(event) {
    if (!event.ctrlKey || event.altKey) {
      return "";
    }
    var key = typeof event.key === "string" ? event.key.toLowerCase() : "";
    if (!event.shiftKey && (key === "+" || key === "=" || key === "-" || key === "_" || key === "0")) {
      return "zoom";
    }
    return event.shiftKey && key === "t" ? "theme" : "";
  }

  var CLICK_ACTIONS = { zoomIn: "zoom", zoomOut: "zoom", zoomValue: "zoom", themeButton: "theme" };

  if (window.performance && performance.now && window.requestAnimationFrame) {
    window.addEventListener("keydown", function (event) {
      var action = keyAction(event);
      if (action) {
        timeAction(action, performance.now());
      }
    }, true);
    window.addEventListener("click", function (event) {
      var button = event.target && event.target.closest ? event.target.closest("button") : null;
      var action = button ? CLICK_ACTIONS[button.id] : "";
      if (action) {
        timeAction(action, performance.now());
      }
    }, true);
    // The reader searches after a short pause in typing, so a letter is
    // timed to the frame after the match count changes.
    var findStarted = 0;
    window.addEventListener("input", function (event) {
      if (event.target && event.target.id === "findInput") {
        findStarted = performance.now();
      }
    }, true);
    document.addEventListener("DOMContentLoaded", function () {
      var count = document.getElementById("findCount");
      if (count && window.MutationObserver) {
        new MutationObserver(function () {
          if (findStarted) {
            var started = findStarted;
            findStarted = 0;
            timeAction("find", started);
          }
        }).observe(count, { childList: true, characterData: true, subtree: true });
      }
    });

    var resizeStarted = 0;
    var resizeDrawn = 0;
    var resizeTimer = 0;
    var finishResize = function (ms) {
      resizeStarted = 0;
      window.clearTimeout(resizeTimer);
      send(JSON.stringify({ type: "timing", action: "resize", ms: Math.round(ms) }));
    };
    window.addEventListener("resize", function () {
      if (resizeStarted) {
        return;
      }
      var started = performance.now();
      resizeStarted = started;
      resizeDrawn = 0;
      afterNextFrame(function () {
        if (resizeStarted === started) {
          resizeDrawn = performance.now();
        }
      });
      // The reader applies a new zoom 150 ms after the last resize event.
      // When the zoom stays the same, the time is the first frame's.
      resizeTimer = window.setTimeout(function () {
        if (resizeStarted === started) {
          finishResize((resizeDrawn || performance.now()) - started);
        }
      }, 1000);
    });
    if (window.MutationObserver) {
      new MutationObserver(function () {
        var started = resizeStarted;
        if (started) {
          // The zoom's layout may outlast the timer; this frame decides.
          window.clearTimeout(resizeTimer);
          afterNextFrame(function () {
            if (resizeStarted === started) {
              finishResize(performance.now() - started);
            }
          });
        }
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-zoom"] });
    }
  }

  // Text kept on its page at any zoom: the reader does it itself since
  // desktop 0.3.3, which took this file's fix (reader.js keepTextOnPage).
  // This file no longer grows sections too; with two copies, each saved the
  // height it found, which could be the other's grown height, and a section
  // could keep it at 100%.
  //
  // The reader looks at the pages on screen two frames after a change of
  // zoom, marks each page it looked at, and does not look at it again until
  // the next change. A change of zoom also gives the sections it grew their
  // measured height back. On WebView 113 (the API 34 emulator) the boxes the
  // page then reports can show the old heights for a few more frames: after
  // a turn to landscape and back, the reader found the text inside the
  // first page's edge two frames after the zoom, and two frames after that
  // the page reported it past the edge. So ten frames after a change of
  // zoom, the pages on screen are marked as not looked at, and a scroll
  // event (no scroll takes place) has the reader look at them again
  // (reader.js keepPagesInWindow). Only the reader changes heights, so a
  // section keeps one measured height.
  if (window.MutationObserver) {
    (function () {
      // The reader's names (reader.js KEPT and ON_SCREEN).
      var KEPT = "__ldKept";
      var ON_SCREEN = "__ldOnScreen";
      var LOOK_AGAIN_FRAMES = 10;
      var zoom = "";
      var change = 0;

      function lookAgain() {
        var scroller = document.getElementById("docScroller");
        if (!scroller) {
          return;
        }
        Array.prototype.forEach.call(document.querySelectorAll("#docBody .docx-wrapper > section.docx"), function (page) {
          if (page[ON_SCREEN] && page[KEPT]) {
            page[KEPT] = false;
          }
        });
        scroller.dispatchEvent(new Event("scroll"));
      }

      new MutationObserver(function () {
        var now = document.documentElement.dataset.zoom || "";
        if (now === zoom) {
          return;
        }
        zoom = now;
        change += 1;
        if (now === "100") {
          return;
        }
        var mine = change;
        var frames = 0;
        var wait = function () {
          if (mine !== change) {
            return;
          }
          frames += 1;
          if (frames < LOOK_AGAIN_FRAMES) {
            window.requestAnimationFrame(wait);
          } else {
            lookAgain();
          }
        };
        window.requestAnimationFrame(wait);
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-zoom"] });
    }());
  }

  // On a phone the desktop toolbar wraps to three rows under the file name.
  // Below 760 px the theme, settings, other-app and Open buttons move up
  // beside the file name (android.css lays out the two rows). The buttons
  // keep their ids and handlers; they move back into the toolbar when the
  // page is wider again, as in landscape on a tablet.
  //
  // The desktop page hides its outline below 760 px. On a phone the outline
  // button opens the same outline pane in a sheet from the bottom edge, so
  // the reader's highlight of the current section, and its scrolling of the
  // list to keep that entry in view, work there as in the pane. Android's
  // back gesture closes an open sheet first.
  var SVG = "http://www.w3.org/2000/svg";

  function icon(paths) {
    var svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    paths.forEach(function (d) {
      var path = document.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    });
    return svg;
  }

  var sheets = {
    open: null,
    returnFocus: null
  };

  function tellApp(open) {
    send(JSON.stringify({ type: "sheet", open: open }));
  }

  function closeSheet(restoreFocus) {
    var sheet = sheets.open;
    if (!sheet) {
      return;
    }
    sheets.open = null;
    sheet.element.hidden = true;
    sheet.scrim.hidden = true;
    sheet.button.setAttribute("aria-expanded", "false");
    delete document.documentElement.dataset.sheet;
    tellApp(false);
    var target = sheets.returnFocus;
    sheets.returnFocus = null;
    if (restoreFocus && target && target.isConnected) {
      target.focus({ preventScroll: true });
    }
  }

  function openSheet(sheet) {
    if (sheets.open === sheet) {
      return;
    }
    closeSheet(false);
    sheets.open = sheet;
    sheets.returnFocus = sheet.button;
    sheet.element.hidden = false;
    sheet.scrim.hidden = false;
    sheet.button.setAttribute("aria-expanded", "true");
    document.documentElement.dataset.sheet = sheet.name;
    tellApp(true);
    sheet.opened();
  }

  function makeSheet(name, title, button, opened) {
    var scrim = document.createElement("div");
    scrim.className = "android-scrim";
    scrim.hidden = true;
    var element = document.createElement("section");
    element.className = "android-sheet";
    element.id = name + "Sheet";
    element.hidden = true;
    element.setAttribute("role", "dialog");
    element.setAttribute("aria-modal", "true");
    var head = document.createElement("div");
    head.className = "android-sheet-head";
    var heading = document.createElement("h2");
    heading.id = name + "SheetTitle";
    heading.textContent = title;
    element.setAttribute("aria-labelledby", heading.id);
    var close = document.createElement("button");
    close.type = "button";
    close.className = "android-sheet-close";
    close.appendChild(icon(["M4 4l8 8M12 4l-8 8"]));
    head.appendChild(heading);
    head.appendChild(close);
    element.appendChild(head);
    document.body.appendChild(scrim);
    document.body.appendChild(element);
    var sheet = {
      name: name,
      element: element,
      scrim: scrim,
      heading: heading,
      button: button,
      opened: opened
    };
    scrim.addEventListener("click", function () {
      closeSheet(true);
    });
    close.addEventListener("click", function () {
      closeSheet(true);
    });
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", element.id);
    button.addEventListener("click", function () {
      if (sheets.open === sheet) {
        closeSheet(true);
      } else {
        openSheet(sheet);
      }
    });
    return sheet;
  }

  // Scrolls the outline list so the current entry sits a third of the way
  // down, as the reader does when the entry leaves the list's view.
  function showCurrentOutlineEntry(list) {
    var link = list.querySelector('a[aria-current="location"]');
    if (!link) {
      return null;
    }
    var top = link.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + link.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = Math.max(0, top - list.clientHeight / 3);
    }
    return link;
  }

  function setUpOutlineSheet(phone) {
    var outline = document.getElementById("outline");
    var list = document.getElementById("outlineList");
    var label = document.getElementById("outlineLabel");
    if (!outline || !list) {
      return;
    }
    var home = outline.parentNode;
    var next = outline.nextSibling;
    var title = label ? label.textContent.trim() : "Outline";
    var button = document.createElement("button");
    button.id = "outlineButton";
    button.type = "button";
    button.className = "android-outline-button";
    button.hidden = outline.hidden;
    button.appendChild(icon(["M2 4h12M2 8h12M2 12h8"]));
    // A floating round button at the bottom right (android.css), as in
    // LeanMark. The page leaves room at its end for it while it shows.
    document.body.appendChild(button);
    function markButton() {
      if (button.hidden) {
        delete document.documentElement.dataset.outlineButton;
      } else {
        document.documentElement.dataset.outlineButton = "";
      }
    }
    markButton();
    var sheet = makeSheet("outline", title, button, function () {
      var link = showCurrentOutlineEntry(list);
      var first = link || list.querySelector("a");
      (first || sheet.element.querySelector(".android-sheet-close")).focus({ preventScroll: true });
    });
    // The reader hides the outline when the document has no headings.
    new MutationObserver(function () {
      button.hidden = outline.hidden;
      markButton();
      if (outline.hidden && sheets.open === sheet) {
        closeSheet(false);
      }
    }).observe(outline, { attributes: true, attributeFilter: ["hidden"] });
    // A tapped entry: the reader has scrolled to it (its handler runs first,
    // as reader.js registered it first); the sheet gives way to the page.
    list.addEventListener("click", function (event) {
      if (sheets.open === sheet && event.target && event.target.closest && event.target.closest("a")) {
        closeSheet(false);
      }
    });
    function place() {
      if (phone.matches) {
        sheet.element.appendChild(outline);
      } else {
        if (sheets.open === sheet) {
          closeSheet(false);
        }
        home.insertBefore(outline, next && next.parentNode === home ? next : null);
        // Back in the pane, as after turning a phone to landscape: the list
        // starts at the top, so the current entry is brought into view.
        afterNextFrame(function () {
          showCurrentOutlineEntry(list);
        });
      }
    }
    place();
    return place;
  }

  // The desktop's settings panel. On a phone it rises from the bottom like
  // the outline sheet (android.css), without the keyboard shortcut list.
  // The app hears when it opens, so back closes it, and the button is named
  // for what it holds here (relabel).
  function setUpSettingsPanel() {
    var panel = document.getElementById("settingsPanel");
    var button = document.getElementById("settingsButton");
    if (!panel || !button) {
      return;
    }
    new MutationObserver(function () {
      tellApp(!panel.hidden);
      // The floating outline button gives way to the settings.
      if (panel.hidden) {
        delete document.documentElement.dataset.settings;
      } else {
        document.documentElement.dataset.settings = "";
      }
    }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
    // "Source and issues" opens this app's repository, where its issues go.
    // The desktop's page names the desktop's. The reader reads the link's
    // address when it is tapped and hands it to the app, which opens it in
    // another app.
    var source = document.getElementById("settingsSourceLink");
    if (source) {
      source.setAttribute("href", SOURCE_URL);
    }
  }

  function closeOpenSheet() {
    var panel = document.getElementById("settingsPanel");
    var close = document.getElementById("settingsClose");
    if (panel && close && !panel.hidden) {
      close.click();
    } else {
      closeSheet(true);
    }
  }

  // Escape closes an open sheet, and Tab goes round the sheet's controls
  // only: the page behind it is dimmed and out of reach, as for a finger.
  var FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])";

  document.addEventListener("keydown", function (event) {
    var sheet = sheets.open;
    if (!sheet) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeSheet(true);
    } else if (event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey) {
      var targets = Array.prototype.filter.call(sheet.element.querySelectorAll(FOCUSABLE), function (node) {
        return node.getClientRects().length > 0;
      });
      // A group of radio buttons is one stop; Tab reaches its checked one.
      targets = targets.filter(function (node) {
        return node.type !== "radio" || node.checked ||
          !sheet.element.querySelector('input[type="radio"][name="' + node.name + '"]:checked');
      });
      if (!targets.length) {
        return;
      }
      var index = targets.indexOf(document.activeElement);
      var next = event.shiftKey
        ? targets[index <= 0 ? targets.length - 1 : index - 1]
        : targets[index < 0 || index === targets.length - 1 ? 0 : index + 1];
      event.preventDefault();
      event.stopPropagation();
      next.focus();
    }
  }, true);

  document.addEventListener("DOMContentLoaded", function () {
    // After the reader applies a theme (it removes data-theme for System),
    // and when the page's own scheme changes.
    var swatch = document.getElementById("themeSwatch");
    if (swatch && window.MutationObserver) {
      new MutationObserver(followSystem).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      new MutationObserver(followSystem).observe(swatch, { attributes: true, attributeFilter: ["data-swatch"] });
    }
    if (pageDark && pageDark.addEventListener) {
      pageDark.addEventListener("change", followSystem);
    }
    var toolbar = document.querySelector(".toolbar");
    var identity = document.querySelector(".identity");
    var moved = ["themeButton", "settingsButton", "editorButton", "openButton"].map(function (id) {
      return document.getElementById(id);
    }).filter(Boolean);
    if (!toolbar || !identity || !window.matchMedia) {
      return;
    }
    var actions = document.createElement("div");
    actions.className = "phone-actions";
    actions.setAttribute("role", "group");
    var phone = window.matchMedia("(max-width: 760px)");
    var placeOutline = setUpOutlineSheet(phone);
    setUpSettingsPanel();
    function place() {
      if (phone.matches) {
        moved.forEach(function (button) { actions.appendChild(button); });
        if (!actions.parentNode) {
          identity.parentNode.insertBefore(actions, identity.nextSibling);
        }
      } else if (actions.parentNode) {
        moved.forEach(function (button) { toolbar.appendChild(button); });
        actions.parentNode.removeChild(actions);
      }
      if (placeOutline) {
        placeOutline();
      }
    }
    place();
    if (phone.addEventListener) {
      phone.addEventListener("change", place);
    } else if (phone.addListener) {
      phone.addListener(place);
    }
    relabel();
  });
}());
