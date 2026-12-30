// LeanDoc reader fixes applied around docx-preview. Pure functions, usable in
// the page (window.LeanDocFixups) and in Node for unit tests.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.LeanDocFixups = api;
  }
}(this, function () {
  "use strict";

  // Symbol, Wingdings, and Webdings are fonts whose glyphs sit at byte codes
  // (0x20 to 0xFF), and Word stores them as U+F020 to U+F0FF. Systems without
  // those fonts draw nothing or a box, so each character is mapped to the
  // Unicode character it shows.
  function fill(table, start, text) {
    var chars = Array.from(text);
    for (var index = 0; index < chars.length; index += 1) {
      if (chars[index] !== "\u0000") {
        table[start + index] = chars[index];
      }
    }
    return table;
  }

  var SYMBOL = {};
  fill(SYMBOL, 0x20,
    " !∀#∃%&∋()∗+,−./0123456789:;<=>?" +
    "≅ΑΒΧΔΕΦΓΗΙϑ" +
    "ΚΛΜΝΟΠΘΡΣΤΥ" +
    "ςΩΞΨΖ[∴]⊥_‾αβχ" +
    "δεφγηιϕκλμν" +
    "οπθρστυϖωξψ" +
    "ζ{|}∼");
  fill(SYMBOL, 0xa0,
    "€ϒ′≤⁄∞ƒ♣♦♥♠" +
    "↔←↑→↓°±″≥×∝" +
    "∂•÷≠≡≈…⏐⎯↵ℵ" +
    "ℑℜ℘⊗⊕∅∩∪⊃⊇⊄" +
    "⊂⊆∈∉∠∇®©™∏√" +
    "⋅¬∧∨⇔⇐⇑⇒⇓◊〈" +
    "®©™∑⎛⎜⎝⎡⎢⎣⎧" +
    "⎨⎩⎪\u0000〉∫⌠⎮⌡⎞⎟" +
    "⎠⎤⎥⎦⎫⎬⎭");

  // Wingdings: the characters Word uses for bullets and check boxes, plus
  // common arrows, stars, and circled numbers. Others stay unmapped.
  var WINGDINGS = {};
  fill(WINGDINGS, 0x20, " \u0000✂\u0000\u0000\u0000\u0000\u0000☎");
  fill(WINGDINGS, 0x3f, "✍");
  fill(WINGDINGS, 0x45, "☜☞☝☟✋☺\u0000☹");
  fill(WINGDINGS, 0x51, "✈");
  fill(WINGDINGS, 0x54, "❄");
  fill(WINGDINGS, 0x6c,
    "●❍■□\u0000❑❒⬧⧫◆❖" +
    "⬥⌧\u0000⌘❀✿❝❞");
  fill(WINGDINGS, 0x80,
    "⓪①②③④⑤⑥⑦⑧⑨⑩" +
    "⓿❶❷❸❹❺❻❼❽❾❿");
  fill(WINGDINGS, 0x9e,
    "·•▪○\u0000\u0000◉◎\u0000▪◻" +
    "\u0000✦★✶✴✹✵\u0000⌖\u0000\u0000" +
    "\u0000✪✰");
  fill(WINGDINGS, 0xd5, "⌫⌦\u0000➢");
  fill(WINGDINGS, 0xe8, "➔");
  fill(WINGDINGS, 0xef,
    "⇦⇨⇧⇩⬄⇳\u0000\u0000\u0000\u0000\u0000" +
    "\u0000✗✓☒☑");

  // Webdings has no settled Unicode table. Its bullets fall back to "•".
  var WEBDINGS = {};

  var TABLES = { symbol: SYMBOL, wingdings: WINGDINGS, webdings: WEBDINGS };

  // Used for every replaced character. The first family covers "•" and "▪";
  // the rest cover arrows and check marks on each platform.
  var SYMBOL_FONT_STACK =
    "Arial, \"Segoe UI Symbol\", \"Apple Symbols\", \"DejaVu Sans\", " +
    "\"Noto Sans Symbols 2\", sans-serif";

  function firstFamily(value) {
    if (typeof value !== "string") {
      return "";
    }
    var first = value.split(",")[0] || "";
    return first.replace(/["']/g, "").trim().toLowerCase();
  }

  function symbolFontKey(fontFamily) {
    var name = firstFamily(fontFamily);
    if (name === "symbol") {
      return "symbol";
    }
    if (/^wingdings( [23])?$/.test(name)) {
      return name === "wingdings" ? "wingdings" : "wingdings-other";
    }
    if (name === "webdings") {
      return "webdings";
    }
    return "";
  }

  function isPrivateUse(code) {
    return code >= 0xf020 && code <= 0xf0ff;
  }

  function hasPrivateUse(text) {
    return /[-]/.test(text || "");
  }

  // Returns the mapped text and whether every symbol character was mapped.
  function mapSymbolText(text, fontKey) {
    var table = TABLES[fontKey] || null;
    var result = "";
    var complete = true;
    var changed = false;
    var chars = Array.from(String(text || ""));
    for (var index = 0; index < chars.length; index += 1) {
      var code = chars[index].codePointAt(0);
      var base = isPrivateUse(code) ? code - 0xf000 : code;
      var symbolic = isPrivateUse(code) || (table !== null && code <= 0xff);
      if (!symbolic) {
        result += chars[index];
        continue;
      }
      var mapped = table ? table[base] : undefined;
      if (mapped === undefined && !table) {
        mapped = SYMBOL[base] === "•" ? "•" : WINGDINGS[base];
      }
      if (mapped === undefined) {
        complete = false;
        result += chars[index];
      } else {
        if (mapped !== chars[index]) {
          changed = true;
        }
        result += mapped;
      }
    }
    return { text: result, complete: complete, changed: changed };
  }

  // Numbering level text such as "\uf0b7" in Symbol. Placeholders like "%1"
  // are kept, and in numbered levels only private-use characters are mapped.
  // A symbol character without a mapping becomes "\u2022", so a list never
  // shows an empty or boxed marker.
  function mapBulletText(levelText, fontKey) {
    var text = String(levelText || "");
    var numbered = /%\d/.test(text);
    var table = TABLES[fontKey] || null;
    return text.split(/(%\d)/).map(function (part) {
      if (/^%\d$/.test(part)) {
        return part;
      }
      return Array.from(part).map(function (char) {
        var code = char.codePointAt(0);
        var privateUse = isPrivateUse(code);
        if (!privateUse && (numbered || !fontKey || code > 0xff)) {
          return char;
        }
        var base = privateUse ? code - 0xf000 : code;
        var mapped;
        if (table) {
          mapped = table[base];
        } else if (!fontKey) {
          mapped = SYMBOL[base] === "\u2022" ? "\u2022" : WINGDINGS[base];
        }
        return mapped === undefined ? "\u2022" : mapped;
      }).join("");
    }).join("");
  }

  // Families that are often missing outside Windows, with metric-compatible
  // or generic fallbacks. The document's own family stays first.
  var FONT_FALLBACKS = {
    "calibri": "Carlito, sans-serif",
    "calibri light": "Carlito, sans-serif",
    "cambria": "Caladea, serif",
    "cambria math": "Caladea, serif",
    "arial": "\"Liberation Sans\", Arimo, Helvetica, sans-serif",
    "helvetica": "\"Liberation Sans\", Arimo, sans-serif",
    "times new roman": "\"Liberation Serif\", Tinos, Times, serif",
    "courier new": "\"Liberation Mono\", Cousine, Courier, monospace",
    "aptos": "Calibri, Carlito, sans-serif",
    "aptos display": "Calibri, Carlito, sans-serif",
    "aptos narrow": "Calibri, Carlito, sans-serif",
    "segoe ui": "system-ui, sans-serif",
    "verdana": "\"DejaVu Sans\", sans-serif",
    "tahoma": "\"DejaVu Sans\", sans-serif",
    "trebuchet ms": "sans-serif",
    "century gothic": "sans-serif",
    "georgia": "serif",
    "garamond": "serif",
    "book antiqua": "serif",
    "palatino linotype": "Palatino, serif",
    "consolas": "\"DejaVu Sans Mono\", monospace",
    "lucida console": "monospace",
    "traditional arabic": "\"Noto Naskh Arabic\", serif",
    "simplified arabic": "\"Noto Naskh Arabic\", serif",
    "arabic typesetting": "\"Noto Naskh Arabic\", serif",
    "sakkal majalla": "\"Noto Naskh Arabic\", serif",
    "andalus": "serif"
  };

  // Office's cloud fonts are not installed outside Office, so the browser
  // draws Calibri in their place (FONT_FALLBACKS). Calibri is narrower than
  // Aptos and wider than Aptos Display and Narrow; letter spacing, in em,
  // brings its average width to Word's. Measured in Word 365 on a 73-letter
  // line at 12 pt (tests/reader/parity/word-widths.ps1): Aptos 388.5 pt,
  // Aptos Display 366, Aptos Narrow 359.25, Calibri 372.
  var STAND_IN_SPACING = {
    "aptos": 0.0188,
    "aptos display": -0.0068,
    "aptos narrow": -0.0145
  };

  function standInSpacing(family) {
    var key = String(family || "").replace(/^['"]|['"]$/g, "").trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(STAND_IN_SPACING, key) ? STAND_IN_SPACING[key] : 0;
  }

  // The advance of every character of a monospaced family, in em, from the
  // font's own metrics: Consolas is 1126 units of 2048. Its stand-ins are
  // wider (DejaVu Sans Mono and Liberation Mono 0.6 em, 9.5% more), so code
  // lines wrapped where Word's did not. The reader measures the stand-in it
  // draws and spaces its letters by the difference.
  var MONO_ADVANCES = {
    "consolas": 1126 / 2048
  };

  function monoAdvance(family) {
    var key = String(family || "").replace(/^['"]|['"]$/g, "").trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(MONO_ADVANCES, key) ? MONO_ADVANCES[key] : 0;
  }

  // Stand-ins the document's font table names (w:altName), which Word uses
  // when a font is missing: an ACM template's Linux Libertine O names Times
  // New Roman, and the browser had drawn the next family in the list, a
  // Japanese one. Read by prepareModel for each document.
  var documentFallbacks = {};
  var GENERIC_FAMILY = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui)$/;

  function readFontTable(doc) {
    documentFallbacks = {};
    var fonts = doc && doc.fontTablePart && doc.fontTablePart.fonts;
    (Array.isArray(fonts) ? fonts : []).forEach(function (font) {
      var name = font && typeof font.name === "string" ? font.name.trim().toLowerCase() : "";
      var alt = font && typeof font.altName === "string" ? font.altName.replace(/["']/g, "").trim() : "";
      if (name && alt && alt.toLowerCase() !== name && !FONT_FALLBACKS[name]) {
        var known = FONT_FALLBACKS[alt.toLowerCase()];
        documentFallbacks[name] = "\"" + alt + "\"" + (known ? ", " + known : "");
      }
    });
    return Object.keys(documentFallbacks).length;
  }

  function withFontFallback(value) {
    if (typeof value !== "string" || !value || /\bvar\(/.test(value) ||
        /(serif|monospace|system-ui)\s*$/.test(value)) {
      return value;
    }
    var key = firstFamily(value);
    var fallback = FONT_FALLBACKS[key] || documentFallbacks[key];
    if (!fallback) {
      return value;
    }
    // The fallbacks go right after the document's family, ahead of the
    // families it lists for other scripts; a generic family goes last.
    var families = value.split(",").map(function (family) {
      return family.trim();
    });
    var named = [];
    var generic = [];
    fallback.split(",").forEach(function (family) {
      family = family.trim();
      (GENERIC_FAMILY.test(family) ? generic : named).push(family);
    });
    return [families[0]].concat(named, families.slice(1), generic).join(", ");
  }

  // Word stores jc="left" and jc="right" relative to the paragraph direction
  // (Transitional "left" is "start"). docx-preview writes physical left and
  // right, which flips right-to-left paragraphs. Logical values fix that and
  // change nothing for left-to-right text.
  function logicalTextAlign(value) {
    if (value === "left") {
      return "start";
    }
    if (value === "right") {
      return "end";
    }
    return value;
  }

  // Rebuilds a mailto link from its addresses and only the subject, body, cc,
  // and bcc parameters, so parameters such as attach= never reach a mail
  // client. The hosts apply the same rule (src/core/Links.h).
  var MAILTO_PARAMETERS = ["subject", "body", "cc", "bcc"];

  // Percent-encodes what the URL parser leaves raw in an opaque path but the
  // hosts refuse: spaces, controls, non-ASCII, quotes, backslashes, angle
  // brackets, and backticks.
  function encodeForHost(text) {
    return text.replace(/[\u0000-\u0020\u007f-\uffff"\\<>`]/g, function (character) {
      try {
        return encodeURIComponent(character);
      } catch (_error) {
        return "";
      }
    });
  }

  function cleanMailto(parsed) {
    var serialized = parsed.href;
    var rest = serialized.slice("mailto:".length).split("#")[0];
    var question = rest.indexOf("?");
    var addresses = question < 0 ? rest : rest.slice(0, question);
    var kept = [];
    var recipient = addresses.length > 0;
    if (question >= 0) {
      rest.slice(question + 1).split("&").forEach(function (pair) {
        var equals = pair.indexOf("=");
        var key = (equals < 0 ? pair : pair.slice(0, equals)).toLowerCase();
        if (MAILTO_PARAMETERS.indexOf(key) < 0) {
          return;
        }
        if ((key === "cc" || key === "bcc") && equals >= 0 && pair.length > equals + 1) {
          recipient = true;
        }
        kept.push(pair);
      });
    }
    if (!recipient) {
      return "";
    }
    return encodeForHost("mailto:" + addresses + (kept.length ? "?" + kept.join("&") : ""));
  }

  function classifyHref(raw) {
    var href = typeof raw === "string" ? raw.trim() : "";
    if (!href) {
      return { kind: "blocked" };
    }
    if (href.charAt(0) === "#") {
      var anchor = href.slice(1);
      try {
        anchor = decodeURIComponent(anchor);
      } catch (_error) {
        // Keep the raw anchor name.
      }
      return anchor ? { kind: "internal", anchor: anchor } : { kind: "blocked" };
    }
    var parsed;
    try {
      parsed = new URL(href);
    } catch (_error) {
      return { kind: "blocked" };
    }
    var scheme = parsed.protocol.toLowerCase();
    if ((scheme === "http:" || scheme === "https:") && parsed.hostname) {
      return { kind: "external", href: parsed.href };
    }
    if (scheme === "mailto:") {
      var mail = cleanMailto(parsed);
      return mail ? { kind: "external", href: mail } : { kind: "blocked" };
    }
    return { kind: "blocked" };
  }

  function normalizeText(text) {
    return String(text || "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  function eachModelElement(rootElements, visit) {
    var stack = [];
    for (var index = rootElements.length - 1; index >= 0; index -= 1) {
      if (rootElements[index]) {
        stack.push(rootElements[index]);
      }
    }
    while (stack.length) {
      var element = stack.pop();
      visit(element);
      var children = element.children;
      if (Array.isArray(children)) {
        for (var child = children.length - 1; child >= 0; child -= 1) {
          if (children[child] && typeof children[child] === "object") {
            stack.push(children[child]);
          }
        }
      }
    }
  }

  // docx-preview's block grammar: the body holds p, tbl, and sdt (whose
  // sdtContent is read like the body); a table holds tr, a row holds tc, and a
  // cell holds p and tbl. The model lists paragraphs and tables in exactly
  // this order, which lets the XML and the model be paired one to one.
  function xmlBlocks(container, inCell, paragraphs, tables) {
    var children = container ? container.children || [] : [];
    for (var index = 0; index < children.length; index += 1) {
      var element = children[index];
      var name = element.localName;
      if (name === "p") {
        paragraphs.push(element);
      } else if (name === "tbl") {
        tables.push(element);
        var rows = element.children || [];
        for (var row = 0; row < rows.length; row += 1) {
          if (rows[row].localName !== "tr") {
            continue;
          }
          var cells = rows[row].children || [];
          for (var cell = 0; cell < cells.length; cell += 1) {
            if (cells[cell].localName === "tc") {
              xmlBlocks(cells[cell], true, paragraphs, tables);
            }
          }
        }
      } else if (name === "sdt" && !inCell) {
        var content = childNamed(element, "sdtContent");
        if (content) {
          xmlBlocks(content, false, paragraphs, tables);
        }
      }
    }
  }

  // The blocks of a body, listed once: walking the XML is the slow part of
  // pairing it, and nothing here changes it.
  var blocksOfBody = new WeakMap();
  function bodyBlocks(xmlBody) {
    var blocks = blocksOfBody.get(xmlBody);
    if (!blocks) {
      blocks = { paragraphs: [], tables: [] };
      xmlBlocks(xmlBody, false, blocks.paragraphs, blocks.tables);
      blocksOfBody.set(xmlBody, blocks);
    }
    return blocks;
  }

  function modelBlocks(children, paragraphs, tables) {
    for (var index = 0; index < (children || []).length; index += 1) {
      var element = children[index];
      if (!element) {
        continue;
      }
      if (element.type === "paragraph") {
        paragraphs.push(element);
      } else if (element.type === "table") {
        tables.push(element);
        (element.children || []).forEach(function (row) {
          (row.children || []).forEach(function (cell) {
            modelBlocks(cell.children, paragraphs, tables);
          });
        });
      }
    }
  }

  function childNamed(element, localName) {
    var children = element.children || [];
    for (var index = 0; index < children.length; index += 1) {
      if (children[index].localName === localName) {
        return children[index];
      }
    }
    return null;
  }

  function getAttr(element, localName) {
    if (!element || !element.attributes) {
      return null;
    }
    for (var index = 0; index < element.attributes.length; index += 1) {
      var attribute = element.attributes[index];
      if ((attribute.localName || attribute.name) === localName) {
        return attribute.value;
      }
    }
    return null;
  }

  function isOn(element) {
    var value = getAttr(element, "val");
    return value === null || !/^(0|false|off)$/i.test(value);
  }

  // The core's paragraph index: every w:p under the body in document order,
  // table cells included, text box content and mc:Fallback content excluded.
  function coreParagraphIndexes(body) {
    var indexes = new Map();
    var next = 0;
    (function visit(element) {
      var children = element.children || [];
      for (var index = 0; index < children.length; index += 1) {
        var child = children[index];
        if (child.localName === "txbxContent" || child.localName === "Fallback") {
          continue;
        }
        if (child.localName === "p") {
          indexes.set(child, next);
          next += 1;
        }
        visit(child);
      }
    }(body));
    return indexes;
  }

  function addClass(element, className) {
    element.className = element.className
      ? element.className + " " + className
      : className;
  }

  var BORDER_STYLES = {
    dashed: "dashed", dashSmallGap: "dashed", dotted: "dotted", dotDash: "dotted",
    dotDotDash: "dotted", double: "double", triple: "double", doubleWave: "double",
    inset: "inset", outset: "outset"
  };

  function cssBorder(element) {
    var type = getAttr(element, "val");
    if (!type || type === "nil" || type === "none") {
      return "none";
    }
    var size = parseInt(getAttr(element, "sz"), 10);
    var color = getAttr(element, "color");
    return (size > 0 ? size / 8 : 0.5) + "pt " + (BORDER_STYLES[type] || "solid") + " " +
      (color && /^[0-9a-f]{6}$/i.test(color) ? "#" + color : "black");
  }

  function modelChildren(element, type) {
    return (element.children || []).filter(function (child) {
      return child && child.type === type;
    });
  }

  // The grid column each cell of a row starts at.
  function cellColumns(row) {
    var column = row.gridBefore || 0;
    return modelChildren(row, "cell").map(function (cell) {
      var start = column;
      column += cell.span || 1;
      return start;
    });
  }

  // The last row a cell covers, following a vertical merge down.
  function lastMergedRow(rows, columns, from, column) {
    var last = from;
    for (var row = from + 1; row < rows.length; row += 1) {
      var cells = modelChildren(rows[row], "cell");
      var at = columns[row].indexOf(column);
      var cell = at >= 0 ? cells[at] : null;
      if (!cell || !cell.verticalMerge || cell.verticalMerge === "restart") {
        break;
      }
      last = row;
    }
    return last;
  }

  // docx-preview copies a table's own borders (w:tblBorders) to every cell
  // and reads no inside borders, so a table ruled only above, below, and
  // under its header printed a rule under every row. Word draws the top
  // border above the first row, the bottom one below the last, the left and
  // right ones on the outer columns, and insideH and insideV between cells.
  // A cell's own borders still win.
  function placeTableBorders(table, properties) {
    var borders = properties && childNamed(properties, "tblBorders");
    if (!borders || !table.cellStyle) {
      return false;
    }
    var edge = {};
    ["top", "bottom", "left", "right", "start", "end", "insideH", "insideV"].forEach(function (name) {
      var element = childNamed(borders, name);
      if (element) {
        edge[name] = cssBorder(element);
      }
    });
    edge.left = edge.left || edge.start;
    edge.right = edge.right || edge.end;
    ["border-top", "border-bottom", "border-left", "border-right"].forEach(function (name) {
      delete table.cellStyle[name];
    });
    var rows = modelChildren(table, "row");
    var columns = rows.map(cellColumns);
    rows.forEach(function (row, rowIndex) {
      var cells = modelChildren(row, "cell");
      cells.forEach(function (cell, cellIndex) {
        var style = cell.cssStyle || (cell.cssStyle = {});
        var bottomRow = lastMergedRow(rows, columns, rowIndex, columns[rowIndex][cellIndex]);
        var sides = {
          "border-top": rowIndex === 0 ? edge.top : edge.insideH,
          "border-bottom": bottomRow === rows.length - 1 ? edge.bottom : edge.insideH,
          "border-left": cellIndex === 0 ? edge.left : edge.insideV,
          "border-right": cellIndex === cells.length - 1 ? edge.right : edge.insideV
        };
        Object.keys(sides).forEach(function (name) {
          if (sides[name] && !style[name]) {
            style[name] = sides[name];
          }
        });
      });
    });
    return true;
  }

  // Rows the reader's pages treat as Word does: the leading rows marked
  // w:tblHeader repeat at the top of each page a table runs onto
  // (ld-header-row), and a row marked w:cantSplit moves whole to the next
  // page (ld-cant-split), as does a row of exact height (w:hRule="exact"):
  // Word moves such a row whole to the next page, where the page view had
  // split it between its lines. Other rows break across pages between
  // lines.
  function markRows(modelTable, xmlTable, result) {
    var modelRows = modelChildren(modelTable, "row");
    var xmlRows = Array.prototype.filter.call(xmlTable.children || [], function (child) {
      return child.localName === "tr";
    });
    if (modelRows.length !== xmlRows.length) {
      return;
    }
    var leading = true;
    xmlRows.forEach(function (row, index) {
      var properties = childNamed(row, "trPr");
      var header = properties && childNamed(properties, "tblHeader");
      var cantSplit = properties && childNamed(properties, "cantSplit");
      var height = properties && childNamed(properties, "trHeight");
      if (leading && header && isOn(header)) {
        addClass(modelRows[index], "ld-header-row");
        result.headerRows += 1;
      } else {
        leading = false;
      }
      if (getAttr(height, "hRule") === "exact") {
        // The reader cuts its cells off at its height (clipExactRows).
        addClass(modelRows[index], "ld-exact-row");
      }
      if ((cantSplit && isOn(cantSplit)) || getAttr(height, "hRule") === "exact") {
        addClass(modelRows[index], "ld-cant-split");
        result.cantSplitRows += 1;
      }
    });
  }

  // Pairs body paragraphs and tables of the parsed model with the XML so that
  // each rendered paragraph carries the core's index (class ld-pi-N) and each
  // table with w:bidiVisual carries ld-bidi-visual.
  function annotateBody(modelBody, xmlBody) {
    var modelParagraphs = [];
    var modelTables = [];
    modelBlocks(modelBody ? modelBody.children : [], modelParagraphs, modelTables);
    var result = {
      paragraphs: modelParagraphs.length,
      paired: false,
      bidiVisualTables: 0,
      borderedTables: 0,
      headerRows: 0,
      cantSplitRows: 0
    };
    var xmlParagraphs = xmlBody ? bodyBlocks(xmlBody).paragraphs : [];
    var xmlTables = xmlBody ? bodyBlocks(xmlBody).tables : [];
    var indexes = xmlBody ? coreParagraphIndexes(xmlBody) : null;
    result.paired = !!indexes && xmlParagraphs.length === modelParagraphs.length;
    modelParagraphs.forEach(function (paragraph, position) {
      var index = result.paired ? indexes.get(xmlParagraphs[position]) : position;
      addClass(paragraph, "ld-p ld-pi-" + index);
    });
    if (xmlTables.length === modelTables.length) {
      xmlTables.forEach(function (table, position) {
        var properties = childNamed(table, "tblPr");
        var bidi = properties && childNamed(properties, "bidiVisual");
        // A right-to-left table keeps docx-preview's borders: which of its
        // sides w:left names has not been checked against Word.
        if (bidi && isOn(bidi)) {
          addClass(modelTables[position], "ld-bidi-visual");
          result.bidiVisualTables += 1;
        } else if (placeTableBorders(modelTables[position], properties)) {
          result.borderedTables += 1;
        }
        markRows(modelTables[position], table, result);
      });
    }
    return result;
  }

  function mapNumberFormat(format) {
    if (format === "hindiNumbers") {
      return "arabic-indic";
    }
    if (format === "arabicAlpha") {
      return "ld-arabic-alpha";
    }
    if (format === "arabicAbjad") {
      return "ld-arabic-abjad";
    }
    return format;
  }

  // Word's "single" line spacing is the font's own line height: Word prints
  // 10 pt Times New Roman single spaced at 11.52 pt, and Arial the same.
  // docx-preview writes w:lineRule="auto" spacing as a plain multiple of the
  // font size, so single spacing printed 13 percent tighter than Word and a
  // paper fit on fewer pages. Multiples scale that single line instead.
  // line-height: normal would follow each font, but Chrome rounds the
  // font's ascent and descent to whole pixels: 16 px lines for 10 pt Times.
  var SINGLE_LINE = 1.152;

  // A single line in Word is as tall as the font's ascent, descent and line
  // gap, which differs by font: 1.22 times the size for Calibri and Aptos,
  // 1.15 for Times New Roman. The reader sets --ld-line on each paragraph and
  // run to its font's single line (wordSingleLine); without it the line is
  // SINGLE_LINE. Spacing multiples scale that single line.
  var SINGLE_LINE_VAR = "var(--ld-line, " + SINGLE_LINE + ")";

  // Word's single-spaced line pitch over the font size, measured in Word 365
  // at 10 and 12 pt (tests/reader/parity/word-line-pitch.ps1). Times New
  // Roman and Arial keep SINGLE_LINE, measured on Word's PDF. Office's cloud
  // fonts (Aptos, the default since 2023, and its family) are not installed
  // in Windows, so the browser cannot measure them; it draws another font in
  // their place.
  var WORD_SINGLE_LINES = {
    "times new roman": SINGLE_LINE,
    "arial": SINGLE_LINE,
    "aptos": 1.2212,
    "aptos display": 1.22,
    "aptos narrow": 1.2201,
    "aptos serif": 1.3304,
    "aptos mono": 1.22,
    "arial nova": 1.2098,
    "avenir next lt pro": 1.2121,
    "bierstadt": 1.25,
    "book antiqua": 1.2433,
    "calibri": 1.2207,
    "calibri light": 1.2207,
    "cambria": 1.1731,
    "consolas": 1.1701,
    "courier new": 1.133,
    "garamond": 1.125,
    "georgia": 1.1362,
    "grandview": 1.345,
    "seaford": 1.4225,
    "segoe ui": 1.3304,
    "skeena": 1.22,
    "tahoma": 1.2076,
    "tenorite": 1.2475,
    "verdana": 1.2157
  };

  // The single line for a font family: Word's measured value when known,
  // else the browser's own measure of an installed font (which matched Word
  // for every installed font measured), else SINGLE_LINE.
  function wordSingleLine(family, measured) {
    var key = String(family || "").replace(/^['"]|['"]$/g, "").trim().toLowerCase();
    if (Object.prototype.hasOwnProperty.call(WORD_SINGLE_LINES, key)) {
      return WORD_SINGLE_LINES[key];
    }
    return measured > 0.5 && measured < 3 ? Math.round(measured * 10000) / 10000 : SINGLE_LINE;
  }

  // w:lineRule="atLeast" makes a line as tall as its text or the given
  // height, whichever is more. docx-preview writes it as calc(100% + Npt),
  // the font size plus the height: 10 pt text "at least 12 pt" got 22 pt
  // lines, and a 19-page two-column paper showed as 27 pages.
  var AT_LEAST = /^calc\(100% \+ (\d+(?:\.\d+)?)pt\)$/;

  function wordLineHeight(value) {
    if (typeof value !== "string") {
      return value;
    }
    var atLeast = AT_LEAST.exec(value.trim());
    if (atLeast) {
      return "max(calc(" + SINGLE_LINE_VAR + " * 1em), " + atLeast[1] + "pt)";
    }
    if (!/^\d+(\.\d+)?$/.test(value.trim())) {
      return value;
    }
    return "calc(" + SINGLE_LINE_VAR + " * " + parseFloat(value) + ")";
  }

  function fixStyleValues(values, target) {
    if (!values) {
      return;
    }
    if (values["line-height"]) {
      values["line-height"] = wordLineHeight(values["line-height"]);
    }
    if (values["font-family"]) {
      values["font-family"] = withFontFallback(values["font-family"]);
    }
    if (target !== "table" && values["text-align"]) {
      values["text-align"] = logicalTextAlign(values["text-align"]);
    }
  }

  function fixRun(run, stats) {
    var style = run.cssStyle || {};
    var key = symbolFontKey(style["font-family"]);
    if (key) {
      var complete = true;
      var texts = (run.children || []).filter(function (child) {
        return child && child.type === "text";
      });
      var mapped = texts.map(function (child) {
        var result = mapSymbolText(child.text, key);
        complete = complete && result.complete;
        return result.text;
      });
      if (complete) {
        texts.forEach(function (child, index) {
          child.text = mapped[index];
        });
        style["font-family"] = SYMBOL_FONT_STACK;
        stats.symbols += texts.length;
        return;
      }
    }
    if (style["font-family"]) {
      style["font-family"] = withFontFallback(style["font-family"]);
    }
  }

  function fixSymbolElement(element, stats) {
    var key = symbolFontKey(element.font);
    var code = Number(element.char);
    if (!key && !isPrivateUse(code)) {
      return;
    }
    var mapped = mapSymbolText(String.fromCharCode(code), key);
    if (mapped.complete && mapped.text.length === 1) {
      element.char = mapped.text.charCodeAt(0);
      element.font = SYMBOL_FONT_STACK;
      stats.symbols += 1;
    }
  }

  var EMPTY_IMAGE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

  // Images resolve only to blob: or data: URLs. A relationship whose target
  // is missing from the package would otherwise leave src="null", which the
  // web runtime requests from the app origin. Fonts and imported HTML chunks
  // are never loaded.
  function guardResources(doc) {
    if (!doc || doc.leandocGuarded) {
      return;
    }
    doc.leandocGuarded = true;
    ["loadDocumentImage", "loadNumberingImage"].forEach(function (name) {
      var original = doc[name];
      if (typeof original !== "function") {
        return;
      }
      doc[name] = function () {
        var pending;
        try {
          pending = Promise.resolve(original.apply(doc, arguments));
        } catch (_error) {
          pending = Promise.resolve(null);
        }
        return pending.then(function (url) {
          return typeof url === "string" && /^(blob:|data:image\/)/.test(url) ? url : EMPTY_IMAGE;
        }, function () {
          return EMPTY_IMAGE;
        });
      };
    });
    doc.loadFont = function () {
      return Promise.resolve(null);
    };
    doc.loadAltChunk = function () {
      return Promise.resolve("");
    };
  }

  // Runs on docx-preview's parsed model before it renders. Changing the model
  // is more robust than patching the generated CSS text: numbering, symbol
  // runs, and fonts are typed fields here, and the renderer escapes them.
  // docx-preview 0.4.1 renders the children of a run with direct
  // superscript or subscript (w:vertAlign) twice and keeps the second copy.
  // A footnote or endnote reference counts itself on every render, so such
  // a reference was numbered one too high and its note listed twice. The
  // reference already renders as <sup>, so the run's own vertical alignment
  // is dropped and its children render once.
  function fixNoteReferenceRun(run, stats) {
    if (!run.verticalAlign || !Array.isArray(run.children)) {
      return;
    }
    var hasReference = run.children.some(function (child) {
      return child && (child.type === "footnoteReference" || child.type === "endnoteReference");
    });
    if (hasReference) {
      delete run.verticalAlign;
      stats.noteReferences += 1;
    }
  }

  // Word prints a footnote at the foot of the page that refers to it.
  // docx-preview renders the reference as a bare <sup> and the note as an
  // <li> of its page, so both get a bookmark the reader can find when it
  // splits pages (reader.js placeNotes).
  var NOTE_REFERENCE_ANCHOR = "ld-fnref-";
  var NOTE_ANCHOR = "ld-fn-";

  function markNoteReferences(run) {
    if (!Array.isArray(run.children)) {
      return;
    }
    for (var index = run.children.length - 1; index >= 0; index -= 1) {
      var child = run.children[index];
      if (child && child.type === "footnoteReference" && child.id !== undefined) {
        run.children.splice(index, 0, { type: "bookmarkStart", name: NOTE_REFERENCE_ANCHOR + child.id });
      }
    }
  }

  // Footnotes whose reference says a mark of the author's own follows it
  // (w:customMarkFollows): Word prints that mark, not a number, before the
  // note and in it. The reader hides the number docx-preview gives them
  // (reader.js hideCustomMarks).
  function customMarkNotes(xmlBody) {
    var ids = [];
    function take(child) {
      var follows = getAttr(child, "customMarkFollows");
      var id = getAttr(child, "id");
      if (follows !== null && !/^(0|false|off)$/i.test(follows) && id !== null && ids.indexOf(id) < 0) {
        ids.push(id);
      }
    }
    // The parser's own index: walking a 1,000-page body took 13 ms.
    if (xmlBody && xmlBody.getElementsByTagNameNS) {
      Array.prototype.forEach.call(xmlBody.getElementsByTagNameNS("*", "footnoteReference"), take);
      return ids;
    }
    (function visit(element) {
      var children = (element && element.children) || [];
      for (var index = 0; index < children.length; index += 1) {
        var child = children[index];
        if (child.localName === "footnoteReference") {
          take(child);
        } else {
          visit(child);
        }
      }
    }(xmlBody));
    return ids;
  }

  // Notes whose text carries the note's own reference mark (w:footnoteRef).
  // Word prints the note's number there even when the reference in the text
  // says a mark of the author's own follows: a heading whose reference had
  // no mark after it showed nothing in the text and "1" in the note.
  function notesWithReferenceMark(notesRoot) {
    var ids = [];
    Array.prototype.forEach.call((notesRoot && notesRoot.children) || [], function (note) {
      var id = getAttr(note, "id");
      if (id === null) {
        return;
      }
      (function visit(element) {
        var children = (element && element.children) || [];
        for (var index = 0; index < children.length && ids[ids.length - 1] !== id; index += 1) {
          if (children[index].localName === "footnoteRef") {
            ids.push(id);
          } else {
            visit(children[index]);
          }
        }
      }(note));
    });
    return ids;
  }

  function markNotes(part) {
    (part && Array.isArray(part.notes) ? part.notes : []).forEach(function (note) {
      if (note && note.id !== undefined && Array.isArray(note.children)) {
        note.children.unshift({ type: "bookmarkStart", name: NOTE_ANCHOR + note.id });
      }
    });
  }

  // PAGE, NUMPAGES, and SECTIONPAGES fields differ on every page, but
  // docx-preview shows the result Word cached once, and it renders the same
  // header and footer model on every page, so every footer read "page 1".
  // Their result text becomes a marker that the reader replaces with the
  // page's own number once the pages exist (reader.js numberPageFields).
  var PAGE_FIELD_START = "\ue000";
  var PAGE_FIELD_END = "\ue001";

  function pageFieldKeyword(instruction) {
    var match = /^\s*([A-Za-z]+)/.exec(instruction || "");
    var word = match ? match[1].toUpperCase() : "";
    return word === "PAGE" || word === "NUMPAGES" || word === "SECTIONPAGES" ? word : "";
  }

  function paragraphRuns(paragraph) {
    var runs = [];
    eachModelElement(paragraph.children || [], function (element) {
      if (element.type === "run") {
        runs.push(element);
      }
    });
    return runs;
  }

  // Word sets an updated field's result in the format of the field code's
  // first character, unless the code asks to keep the result's own
  // (\* MERGEFORMAT or \* CHARFORMAT). A header's PAGE result saved at 7 pt
  // after a 10 pt code printed at 10 pt in Word and at 7 pt here.
  var FIELD_KEEPS_FORMAT = /\\\*\s*(MERGEFORMAT|CHARFORMAT)/i;
  function takeCodeFormat(run, code) {
    run.cssStyle = Object.assign({}, code.cssStyle || {});
    run.styleName = code.styleName;
    run.verticalAlign = code.verticalAlign;
  }

  function markPageFields(paragraph, stats) {
    var fields = [];
    paragraphRuns(paragraph).forEach(function (run) {
      var children = Array.isArray(run.children) ? run.children : [];
      if (run.fieldRun) {
        children.forEach(function (child) {
          if (child.type === "complexField" && child.charType === "begin") {
            fields.push({ instruction: "", result: false, marked: false, code: null });
          } else if (child.type === "complexField" && child.charType === "separate" && fields.length) {
            fields[fields.length - 1].result = true;
          } else if (child.type === "complexField" && child.charType === "end") {
            fields.pop();
          } else if (child.type === "instruction" && fields.length) {
            fields[fields.length - 1].instruction += child.text || "";
            fields[fields.length - 1].code = fields[fields.length - 1].code || run;
          }
        });
        return;
      }
      var field = fields[fields.length - 1];
      var keyword = field && field.result ? pageFieldKeyword(field.instruction) : "";
      if (!keyword) {
        return;
      }
      if (field.code && !FIELD_KEEPS_FORMAT.test(field.instruction)) {
        takeCodeFormat(run, field.code);
      }
      children.forEach(function (child) {
        if (child.type !== "text") {
          return;
        }
        if (field.marked) {
          child.text = "";
          return;
        }
        child.text = PAGE_FIELD_START + keyword + ":" + String(child.text || "") + PAGE_FIELD_END;
        field.marked = true;
        stats.pageFields += 1;
      });
    });
  }

  // Replaces each marker in `text` with the number for its page; the cached
  // value stays when a number is unknown.
  function fillPageFields(text, pageNumber, pageCount) {
    return String(text).replace(/\ue000(PAGE|NUMPAGES|SECTIONPAGES):([^\ue001]*)\ue001/g,
      function (_match, keyword, cached) {
        var value = keyword === "PAGE" ? pageNumber : pageCount;
        return value > 0 ? String(value) : cached;
      });
  }

  // A table of automatic width whose cells set no width is fitted to its
  // content by Word: pandoc writes equal grid columns, and Word prints a
  // narrow "Dimension" column beside wide description columns. docx-preview
  // fixed every column at the grid width, which wrapped the long cells and
  // made such a table twice as tall. Without the grid widths the browser
  // fits the columns to the content, as Word does.
  function fitAutoTable(table) {
    var style = table.cssStyle || {};
    if (!Array.isArray(table.columns) || (style.width && style.width !== "auto") ||
        style["table-layout"] === "fixed") {
      return false;
    }
    var sized = (table.children || []).some(function (row) {
      return row && row.type === "row" && (row.children || []).some(function (cell) {
        return cell && cell.type === "cell" && cell.cssStyle && cell.cssStyle.width;
      });
    });
    if (sized) {
      return false;
    }
    delete table.columns;
    return true;
  }

  var SILENT_TYPES =/^(run|bookmarkStart|bookmarkEnd|commentRangeStart|commentRangeEnd)$/;

  function isEmptyParagraph(paragraph) {
    if (paragraph.numbering) {
      return false;
    }
    var empty = true;
    eachModelElement(paragraph.children || [], function (element) {
      if (element.type === "text") {
        empty = empty && !element.text;
      } else if (!SILENT_TYPES.test(element.type || "")) {
        empty = false;
      }
    });
    return empty;
  }

  // An empty paragraph is a line of its mark's font (w:pPr/w:rPr/w:rFonts)
  // in Word; docx-preview reads only the mark's size, so an empty line whose
  // mark is 8 pt Consolas was drawn in its style's 11 pt Calibri, 5 px
  // taller. Body paragraphs only, paired with the XML.
  function applyEmptyMarkFonts(modelBody, xmlBody, slots) {
    var modelParagraphs = [];
    var xmlParagraphs = xmlBody ? bodyBlocks(xmlBody).paragraphs : [];
    modelBlocks(modelBody ? modelBody.children : [], modelParagraphs, []);
    if (!xmlBody || xmlParagraphs.length !== modelParagraphs.length) {
      return 0;
    }
    var count = 0;
    xmlParagraphs.forEach(function (element, index) {
      var model = modelParagraphs[index];
      if (!isEmptyParagraph(model)) {
        return;
      }
      var properties = childNamed(element, "pPr");
      var mark = properties && childNamed(properties, "rPr");
      var fonts = mark && childNamed(mark, "rFonts");
      if (!fonts) {
        return;
      }
      var name = getAttr(fonts, "ascii") || getAttr(fonts, "hAnsi");
      var theme = getAttr(fonts, "asciiTheme") || getAttr(fonts, "hAnsiTheme");
      var family = name ? (/\s/.test(name) ? "'" + name.replace(/'/g, "") + "'" : name)
        : theme ? resolveThemeFonts("var(--docx-" + theme + "-font)", slots) : "";
      if (!family || /var\(/.test(family)) {
        return;
      }
      model.cssStyle = model.cssStyle || {};
      model.cssStyle["font-family"] = withFontFallback(family);
      count += 1;
    });
    return count;
  }

  // Runs Word sets in the complex-script font: those marked w:rtl or w:cs.
  // Word takes their font from w:rFonts/@w:cs (or @w:cstheme) and their size
  // from w:szCs; docx-preview reads neither, so right-to-left text in a
  // style of 11 pt Times New Roman with a complex-script size of 15 pt was
  // set at 11 pt. Each value is resolved as Word does: the run, its character style, the paragraph's
  // style, then the document defaults. Body paragraphs only, paired with the
  // XML; a paragraph whose runs do not pair one to one is left alone.
  var RUN_CONTAINERS = /^(hyperlink|smartTag|ins|del|sdt|sdtContent)$/;

  function xmlRuns(container, out) {
    Array.prototype.forEach.call(container.children || [], function (child) {
      if (child.localName === "r") {
        out.push(child);
      } else if (RUN_CONTAINERS.test(child.localName)) {
        xmlRuns(child, out);
      }
    });
    return out;
  }

  function modelRuns(element, out) {
    (element.children || []).forEach(function (child) {
      if (!child || typeof child !== "object") {
        return;
      }
      if (child.type === "run") {
        out.push(child);
      } else if (!/^(paragraph|table|drawing|vmlPicture|image)$/.test(child.type || "")) {
        modelRuns(child, out);
      }
    });
    return out;
  }

  function complexScriptRuns(modelBody, xmlBody, stylesRoot, slots, defaultId) {
    // A document that marks no run rtl or cs has nothing to do.
    var marked = [xmlBody, stylesRoot].some(function (root) {
      return !!root && (!root.getElementsByTagNameNS ||
        root.getElementsByTagNameNS("*", "rtl").length + root.getElementsByTagNameNS("*", "cs").length > 0);
    });
    if (!marked) {
      return 0;
    }
    var modelParagraphs = [];
    var xmlParagraphs = xmlBody ? bodyBlocks(xmlBody).paragraphs : [];
    modelBlocks(modelBody ? modelBody.children : [], modelParagraphs, []);
    if (!xmlBody || xmlParagraphs.length !== modelParagraphs.length) {
      return 0;
    }
    var byId = {};
    elementsNamed(stylesRoot, "style").forEach(function (style) {
      byId[getAttr(style, "styleId")] = style;
    });
    var docDefaults = stylesRoot ? childNamed(stylesRoot, "docDefaults") : null;
    var rPrDefault = docDefaults ? childNamed(docDefaults, "rPrDefault") : null;
    var defaults = rPrDefault ? childNamed(rPrDefault, "rPr") : null;
    function fromStyle(id, read, depth) {
      var style = id ? byId[id] : null;
      if (!style || depth > 32) {
        return null;
      }
      var value = read(childNamed(style, "rPr"));
      var base = childNamed(style, "basedOn");
      return value !== null ? value : base ? fromStyle(getAttr(base, "val"), read, depth + 1) : null;
    }
    function resolve(rPr, runStyle, paragraphStyle, read) {
      var value = read(rPr);
      if (value === null) {
        value = fromStyle(runStyle, read, 0);
      }
      if (value === null) {
        value = fromStyle(paragraphStyle, read, 0);
      }
      return value !== null ? value : read(defaults);
    }
    function flag(name) {
      return function (rPr) {
        var element = rPr ? childNamed(rPr, name) : null;
        return element ? isOn(element) : null;
      };
    }
    function size(rPr) {
      var element = rPr ? childNamed(rPr, "szCs") : null;
      var value = element ? parseFloat(getAttr(element, "val")) : NaN;
      return value > 0 ? value / 2 : null;
    }
    function font(rPr) {
      var fonts = rPr ? childNamed(rPr, "rFonts") : null;
      var name = fonts ? getAttr(fonts, "cs") : null;
      if (name) {
        return /\s/.test(name) ? "'" + name.replace(/'/g, "") + "'" : name;
      }
      var theme = fonts ? getAttr(fonts, "cstheme") : null;
      return theme ? resolveThemeFonts("var(--docx-" + theme + "-font)", slots) : null;
    }
    var count = 0;
    xmlParagraphs.forEach(function (paragraph, index) {
      var properties = childNamed(paragraph, "pPr");
      var name = properties && childNamed(properties, "pStyle");
      var paragraphStyle = (name && getAttr(name, "val")) || defaultId || "";
      var sources = xmlRuns(paragraph, []);
      var runs = modelRuns(modelParagraphs[index], []);
      if (!sources.length || sources.length !== runs.length) {
        return;
      }
      sources.forEach(function (source, position) {
        var rPr = childNamed(source, "rPr");
        var styleElement = rPr ? childNamed(rPr, "rStyle") : null;
        var runStyle = styleElement ? getAttr(styleElement, "val") : null;
        if (!resolve(rPr, runStyle, paragraphStyle, flag("rtl")) && !resolve(rPr, runStyle, paragraphStyle, flag("cs"))) {
          return;
        }
        var run = runs[position];
        var points = resolve(rPr, runStyle, paragraphStyle, size);
        var family = resolve(rPr, runStyle, paragraphStyle, font);
        run.cssStyle = run.cssStyle || {};
        if (points) {
          run.cssStyle["font-size"] = points + "pt";
        }
        if (family && !/var\(/.test(family)) {
          run.cssStyle["font-family"] = withFontFallback(family);
        }
        count += 1;
      });
    });
    return count;
  }

  // Word gives no height to an empty paragraph that only carries the break
  // into a continuous section: in Word's own PDF of a pandoc-style paper the
  // heading after the title, the table after a two-column section, and the
  // text after the table sit where they would without it. docx-preview drew
  // a blank line for each, and pandoc writes one at every section break.
  function hideSectionBreakParagraphs(body) {
    var breaks = ((body && body.children) || []).filter(function (block) {
      return block && block.type === "paragraph" && block.sectionProps;
    });
    var hidden = 0;
    breaks.forEach(function (paragraph, index) {
      var next = index + 1 < breaks.length ? breaks[index + 1].sectionProps : body.props;
      if (next && next.type === "continuous" && isEmptyParagraph(paragraph)) {
        paragraph.cssStyle = paragraph.cssStyle || {};
        paragraph.cssStyle.display = "none";
        hidden += 1;
      }
    });
    return hidden;
  }

  // Word ends the page at a column break (w:br w:type="column") in a section
  // of one column; docx-preview drew nothing for it, so a heading that
  // starts with one ran on from the text before it. A column break in a
  // section with columns is left as it is.
  function columnBreaksAsPages(body) {
    var section = [];
    var count = 0;
    function close(props) {
      var columns = props && props.columns && props.columns.numberOfColumns;
      if (!(columns > 1)) {
        eachModelElement(section, function (element) {
          if (element.type === "break" && element.break === "column") {
            element.break = "page";
            count += 1;
          }
        });
      }
      section = [];
    }
    ((body && body.children) || []).forEach(function (block) {
      section.push(block);
      if (block && block.type === "paragraph" && block.sectionProps) {
        close(block.sectionProps);
      }
    });
    close(body && body.props);
    return count;
  }

  // VML lengths in points ("466.3pt", "6in", ".4pt").
  var VML_UNITS = { pt: 1, in: 72, px: 0.75, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12 };

  function vmlLength(style, name) {
    var match = new RegExp("(?:^|;)\\s*" + name + "\\s*:\\s*(\\d*\\.?\\d+)(pt|in|px|cm|mm|pc)", "i").exec(style || "");
    return match ? parseFloat(match[1]) * VML_UNITS[match[2].toLowerCase()] : 0;
  }

  // The w:pict elements docx-preview reads from an XML paragraph, in order:
  // its own, and those in an mc:Fallback whose mc:Choice it cannot read.
  function paragraphPictures(element, out) {
    Array.prototype.forEach.call(element.children || [], function (child) {
      if (child.localName === "pict") {
        out.push(child);
      } else if (child.localName === "Choice" || child.localName === "txbxContent") {
        return;
      } else {
        paragraphPictures(child, out);
      }
    });
    return out;
  }

  // A VML picture docx-preview cannot draw, a group (v:group) above all, came
  // out as an empty box: the space Word gives it went missing, and the pages
  // of a 55-page survey whose figures are VML groups held more text than
  // Word's. Such a picture, when it sits in the line (not absolutely
  // positioned), keeps its size as an empty drawing.
  function reserveVmlSpace(modelBody, xmlBody) {
    var modelParagraphs = [];
    var xmlParagraphs = xmlBody ? bodyBlocks(xmlBody).paragraphs : [];
    modelBlocks(modelBody ? modelBody.children : [], modelParagraphs, []);
    if (!xmlBody || xmlParagraphs.length !== modelParagraphs.length) {
      return 0;
    }
    var reserved = 0;
    modelParagraphs.forEach(function (paragraph, index) {
      var pictures = [];
      eachModelElement(paragraph.children || [], function (element) {
        if (element.type === "vmlPicture") {
          pictures.push(element);
        }
      });
      if (!pictures.length) {
        return;
      }
      var sources = paragraphPictures(xmlParagraphs[index], []);
      if (sources.length !== pictures.length) {
        return;
      }
      pictures.forEach(function (picture, position) {
        if ((picture.children || []).length) {
          return;
        }
        var shape = (sources[position].children || [])[0];
        var style = shape ? getAttr(shape, "style") || "" : "";
        var width = vmlLength(style, "width");
        var height = vmlLength(style, "height");
        if (/position\s*:\s*absolute/i.test(style) || !(width > 0) || !(height > 0)) {
          return;
        }
        picture.children = [{
          type: "drawing",
          children: [],
          cssStyle: { width: width + "pt", height: height + "pt", display: "inline-block" }
        }];
        reserved += 1;
      });
    });
    return reserved;
  }

  // A VML text box that Word places on the page with text above and below
  // it (w10:wrap type="topAndBottom"), as an IEEE paper places a figure or
  // table across both columns at the top of a page. docx-preview drew it as
  // an absolutely positioned SVG at its anchor's line: in a two-column paper
  // the tables printed over the text of both columns, and their cells took
  // the anchoring heading's small capitals. Such a box becomes a plain block
  // that the page view places at the top or the foot of the page that holds
  // its anchor, across every column (reader.js placeFloats), and the reading
  // view shows before its anchor's paragraph.
  var FLOAT_CLASS = "ld-float";

  function vmlStyleValue(style, name) {
    var match = new RegExp("(?:^|;)\\s*" + name + "\\s*:\\s*([^;]*)", "i").exec(style || "");
    return match ? match[1].trim().toLowerCase() : "";
  }

  // v:textbox inset: left, top, right, bottom. A bare number is in EMU; a
  // missing value keeps VML's default of 0.1 in at the sides and 0.05 in at
  // the top and bottom.
  function vmlPoints(value, fallback) {
    var match = /^\s*(-?\d*\.?\d+)\s*(pt|in|px|cm|mm|pc)?\s*$/i.exec(value || "");
    if (!match) {
      return fallback;
    }
    return match[2] ? parseFloat(match[1]) * VML_UNITS[match[2].toLowerCase()] : parseFloat(match[1]) / 12700;
  }

  function vmlInset(value) {
    var inset = [7.2, 3.6, 7.2, 3.6];
    String(value || "").split(",").forEach(function (part, index) {
      if (index < 4) {
        inset[index] = vmlPoints(part, inset[index]);
      }
    });
    return inset;
  }

  var VML_COLOR = /^(#[0-9a-f]{6}|#[0-9a-f]{3}|black|white|red|green|blue|yellow|gray|silver)$/i;

  function vmlColor(value, fallback) {
    var first = String(value || "").trim().split(/\s+/)[0];
    return VML_COLOR.test(first) ? first.toLowerCase() : fallback;
  }

  function isOff(value) {
    return /^(f|false|0|off)$/i.test(String(value || ""));
  }

  // Word sets no text beside a box wrapped square (or tight, or through)
  // where the column leaves less than this on both of its sides, in points;
  // such a box takes its lines whole, as one wrapped top and bottom does.
  var MIN_WRAP_ROOM = 72;

  // The width of the text of each body paragraph, in points, from the
  // section the paragraph is in (w:pgSz, w:pgMar); null in a section of
  // several columns or one whose page is not given.
  function columnWidths(xmlBody, xmlParagraphs) {
    function width(sectPr) {
      var size = sectPr && childNamed(sectPr, "pgSz");
      var margins = sectPr && childNamed(sectPr, "pgMar");
      var columns = sectPr && childNamed(sectPr, "cols");
      var page = parseFloat(getAttr(size, "w"));
      if (!(page > 0) || !margins || (parseInt(getAttr(columns, "num"), 10) || 1) > 1) {
        return null;
      }
      return (page - (parseFloat(getAttr(margins, "left")) || 0) - (parseFloat(getAttr(margins, "right")) || 0) -
        (parseFloat(getAttr(margins, "gutter")) || 0)) / 20;
    }
    var widths = new Array(xmlParagraphs.length);
    var last = width(childNamed(xmlBody, "sectPr"));
    var current = last;
    for (var index = xmlParagraphs.length - 1; index >= 0; index -= 1) {
      var properties = childNamed(xmlParagraphs[index], "pPr");
      var sectPr = properties && childNamed(properties, "sectPr");
      if (sectPr && xmlParagraphs[index].parentNode === xmlBody) {
        current = width(sectPr);
      }
      widths[index] = current;
    }
    return widths;
  }

  // Whether a box wrapped square leaves no room for text beside it in a
  // section whose text is `column` points wide.
  function fillsColumn(style, width, column) {
    if (!(column > 0)) {
      return false;
    }
    var relative = vmlStyleValue(style, "mso-position-horizontal-relative") || "text";
    if (!/^(text|margin|char)$/.test(relative)) {
      return false;
    }
    var horizontal = vmlStyleValue(style, "mso-position-horizontal");
    var left = horizontal === "center" ? (column - width) / 2
      : horizontal === "right" || horizontal === "outside" ? column - width
      : horizontal === "left" || horizontal === "inside" ? 0
      : vmlLength(style, "margin-left") * (/margin-left\s*:\s*-/i.test(style) ? -1 : 1);
    var right = column - left - width;
    return Math.max(left, right) < MIN_WRAP_ROOM;
  }

  // How a VML shape floats, or null when it is not a text box Word wraps
  // top and bottom. "top" and "bottom" boxes are positioned against the
  // page or its margins; any other box sits in the text at its anchor. A
  // box wrapped square that fills its column (MIN_WRAP_ROOM) floats as one
  // wrapped top and bottom. Such a box had taken no space, and the text
  // after it was set under the box's text.
  function floatPlacement(shape, column) {
    var style = shape ? getAttr(shape, "style") || "" : "";
    if (!/position\s*:\s*absolute/i.test(style)) {
      return null;
    }
    var wrap = childNamed(shape, "wrap");
    var textbox = childNamed(shape, "textbox");
    var type = wrap ? getAttr(wrap, "type") : null;
    if (!type || !textbox || !childNamed(textbox, "txbxContent")) {
      return null;
    }
    var width = vmlLength(style, "width");
    if (!(width > 0)) {
      return null;
    }
    if (type !== "topAndBottom" && !(/^(square|tight|through)$/.test(type) && fillsColumn(style, width, column))) {
      return null;
    }
    var relative = vmlStyleValue(style, "mso-position-vertical-relative") || "text";
    var vertical = vmlStyleValue(style, "mso-position-vertical");
    var place = /^(margin|page|top-margin-area|bottom-margin-area)$/.test(relative)
      ? (vertical === "bottom" || relative === "bottom-margin-area" ? "bottom" : "top")
      : "inline";
    var inset = vmlInset(getAttr(textbox, "inset"));
    var css = {
      width: width + "pt",
      "box-sizing": "border-box",
      padding: inset[1] + "pt " + inset[2] + "pt " + inset[3] + "pt " + inset[0] + "pt",
      "margin-top": vmlLength(style, "mso-wrap-distance-top") + "pt",
      "margin-bottom": vmlLength(style, "mso-wrap-distance-bottom") + "pt"
    };
    // A box that fits its text (mso-fit-shape-to-text) takes the height of
    // its text: Word refits it when it lays the page out, and a box of two
    // tables saved at 422.8 pt stood 372.9 pt tall in Word, 50 pt less.
    // Any other box keeps the height Word saved and grows if the reader's
    // text runs taller.
    if (!/mso-fit-shape-to-text\s*:\s*t/i.test(getAttr(textbox, "style") || "")) {
      css["min-height"] = vmlLength(style, "height") + "pt";
    }
    var horizontal = vmlStyleValue(style, "mso-position-horizontal");
    if (horizontal === "center") {
      css["margin-left"] = "auto";
      css["margin-right"] = "auto";
    } else if (horizontal === "right" || horizontal === "outside") {
      css["margin-left"] = "auto";
      css["margin-right"] = "0pt";
    } else if (horizontal === "left" || horizontal === "inside") {
      css["margin-left"] = "0pt";
    } else {
      css["margin-left"] = vmlLength(style, "margin-left") + "pt";
    }
    // A shape is stroked and filled unless it says otherwise: a 0.75 pt
    // black line and a white fill.
    var stroke = childNamed(shape, "stroke");
    if (!isOff(getAttr(shape, "stroked")) && !(stroke && isOff(getAttr(stroke, "on")))) {
      css.border = vmlPoints(getAttr(shape, "strokeweight"), 0.75) + "pt solid " +
        vmlColor(getAttr(shape, "strokecolor"), "black");
    }
    var fill = childNamed(shape, "fill");
    if (!isOff(getAttr(shape, "filled")) && !(fill && isOff(getAttr(fill, "on")))) {
      css["background-color"] = vmlColor(getAttr(shape, "fillcolor"), "white");
    }
    return { place: place, css: css };
  }

  function vmlShape(pict) {
    var children = (pict && pict.children) || [];
    for (var index = 0; index < children.length; index += 1) {
      if (/^(shape|rect|roundrect)$/.test(children[index].localName)) {
        return children[index];
      }
    }
    return null;
  }

  function textBoxContent(picture) {
    var content = null;
    eachModelElement(picture.children || [], function (element) {
      if (!content && element.tagName === "foreignObject" && Array.isArray(element.children)) {
        content = element.children;
      }
    });
    return content;
  }

  function floatTextBoxes(modelBody, xmlBody) {
    // A body with no VML picture has no text box to float; pairing its
    // paragraphs took 6 ms on a 1,000-page report.
    if (xmlBody && xmlBody.getElementsByTagNameNS && !xmlBody.getElementsByTagNameNS("*", "pict").length) {
      return 0;
    }
    var modelParagraphs = [];
    var xmlParagraphs = xmlBody ? bodyBlocks(xmlBody).paragraphs : [];
    modelBlocks(modelBody ? modelBody.children : [], modelParagraphs, []);
    if (!xmlBody || xmlParagraphs.length !== modelParagraphs.length) {
      return 0;
    }
    var floated = 0;
    var columns = null;
    modelParagraphs.forEach(function (paragraph, index) {
      var pictures = [];
      eachModelElement(paragraph.children || [], function (element) {
        if (element.type === "vmlPicture") {
          pictures.push(element);
        }
      });
      if (!pictures.length) {
        return;
      }
      var sources = paragraphPictures(xmlParagraphs[index], []);
      if (sources.length !== pictures.length) {
        return;
      }
      columns = columns || columnWidths(xmlBody, xmlParagraphs);
      pictures.forEach(function (picture, position) {
        var placement = floatPlacement(vmlShape(sources[position]), columns[index]);
        var content = placement ? textBoxContent(picture) : null;
        if (!content || !content.length) {
          return;
        }
        picture.children = [{
          type: "drawing",
          className: FLOAT_CLASS + " " + FLOAT_CLASS + "-" + placement.place,
          cssStyle: placement.css,
          children: content
        }];
        floated += 1;
      });
    });
    return floated;
  }

  // Word gives a section that names no header or footer of a kind the one
  // of the section before it. docx-preview showed none, and a paper whose
  // page numbers are in the first section's header lost them after page 1.
  function inheritHeaderFooters(body) {
    if (!body) {
      return 0;
    }
    var sections = (body.children || []).filter(function (block) {
      return block && block.type === "paragraph" && block.sectionProps;
    }).map(function (block) {
      return block.sectionProps;
    });
    if (body.props) {
      sections.push(body.props);
    }
    var previous = { headerRefs: [], footerRefs: [] };
    var inherited = 0;
    sections.forEach(function (props) {
      ["headerRefs", "footerRefs"].forEach(function (key) {
        var own = (props[key] || []).filter(Boolean);
        var refs = own.slice();
        previous[key].forEach(function (ref) {
          var named = own.some(function (mine) {
            return (mine.type || "default") === (ref.type || "default");
          });
          if (!named) {
            refs.push(ref);
            inherited += 1;
          }
        });
        if (refs.length !== own.length) {
          props[key] = refs;
        }
        previous[key] = refs;
      });
    });
    return inherited;
  }

  // Tabs. docx-preview set each tab's width half a second after it rendered,
  // from its own rule: it counted the paragraph's indent twice and knew
  // nothing of the stop Word makes at a hanging indent. The widths changed
  // after the page view had split the pages, so the IEEE reference list of
  // a paper ("[4]", a tab, then the text at the hanging indent) gained a
  // wide gap after each number and ran into a third column past the page.
  // Each tab becomes a span the reader sizes before it lays out the pages
  // (reader.js setTabStops), and each paragraph with stops of its own lists
  // them in a class: TAB_STOPS, then kind, position in twips and leader per
  // stop, as in "ld-ts-r10280" or "ld-ts-l400_r9360o".
  var TAB_CLASS = "ld-tab";
  var TAB_STOPS = "ld-ts-";
  var TAB_KINDS = { left: "l", start: "l", num: "l", right: "r", end: "r", center: "c", decimal: "d" };
  var TAB_LEADERS = { dot: "o", middleDot: "m", hyphen: "h", underscore: "u", heavy: "u" };

  function mergeTabStops(stops, tabs) {
    (tabs || []).forEach(function (tab) {
      var position = tab ? parseFloat(tab.position) : NaN;
      if (!isFinite(position)) {
        return;
      }
      var twips = Math.round(position * 20);
      stops = stops.filter(function (stop) {
        return stop.twips !== twips;
      });
      // A cleared stop stays listed ("x"), so that it also clears a stop
      // of a layer below this one (a numbering level's).
      var kind = tab.style === "clear" ? "x" : TAB_KINDS[tab.style || "left"];
      if (kind) {
        stops.push({ twips: twips, kind: kind, leader: TAB_LEADERS[tab.leader] || "" });
      }
    });
    return stops;
  }

  // `upper`'s stops over `lower`'s: one at the same position replaces or
  // clears the lower one.
  function overlayTabStops(lower, upper) {
    return lower.filter(function (stop) {
      return !upper.some(function (over) {
        return over.twips === stop.twips;
      });
    }).concat(upper);
  }

  function tabStopsToken(stops) {
    stops = stops.filter(function (stop) {
      return stop.kind !== "x";
    });
    return stops.length ? TAB_STOPS + stops.slice().sort(function (a, b) {
      return a.twips - b.twips;
    }).map(function (stop) {
      return stop.kind + stop.twips + stop.leader;
    }).join("_") : "";
  }

  function parseTabStops(className) {
    var match = new RegExp("(?:^|\\s)" + TAB_STOPS + "(\\S+)").exec(className || "");
    if (!match) {
      return [];
    }
    return match[1].split("_").map(function (part) {
      var stop = /^([lrcd])(-?\d+)([omhu]?)$/.exec(part);
      return stop ? { kind: stop[1], position: parseInt(stop[2], 10) / 20, leader: stop[3] } : null;
    }).filter(Boolean);
  }

  // The numbering levels whose label Word follows with a tab (w:suff is
  // "tab" or absent), by "id:level", each with every model level it names.
  function tabbedLevels(numberings) {
    var levels = {};
    (numberings || []).forEach(function (num) {
      if (num && !num.bullet && typeof num.levelText === "string" && num.levelText !== "" &&
          (num.suff === undefined || num.suff === "tab")) {
        var key = num.id + ":" + num.level;
        (levels[key] || (levels[key] = [])).push(num);
      }
    });
    return levels;
  }

  // The tab stops each numbering level sets in its own w:pPr, by
  // "numId:ilvl", as docx-preview's tabs ({ style, leader, position } in
  // points). docx-preview keeps a level's indents but not its stops, and
  // Word sends the label's tab to them: a heading numbered "I." had its
  // text at the 36 pt default stop instead of the level's 28.8 pt.
  function numberingTabs(part) {
    var xml = part && part._xmlDocument;
    var root = xml && (xml.documentElement || xml);
    var result = {};
    if (!root || !root.children) {
      return result;
    }
    var abstracts = {};
    var nums = [];
    Array.prototype.forEach.call(root.children, function (child) {
      if (child.localName === "abstractNum") {
        abstracts[getAttr(child, "abstractNumId")] = child;
      } else if (child.localName === "num") {
        nums.push(child);
      }
    });
    function levelStops(level) {
      var props = level ? childNamed(level, "pPr") : null;
      var tabs = props ? childNamed(props, "tabs") : null;
      return Array.prototype.filter.call(tabs ? tabs.children : [], function (tab) {
        return tab.localName === "tab";
      }).map(function (tab) {
        return { style: getAttr(tab, "val") || "left", leader: getAttr(tab, "leader") || "",
          position: (parseFloat(getAttr(tab, "pos")) || 0) / 20 };
      });
    }
    // The label's alignment (w:lvlJc), which docx-preview drops, rides on
    // the list as "jc".
    function levelInfo(level) {
      var stops = levelStops(level);
      var jc = childNamed(level, "lvlJc");
      stops.jc = jc ? getAttr(jc, "val") || "" : "";
      return stops;
    }
    nums.forEach(function (num) {
      var id = getAttr(num, "numId");
      var abstractId = childNamed(num, "abstractNumId");
      var abstract = abstractId ? abstracts[getAttr(abstractId, "val")] : null;
      Array.prototype.forEach.call(abstract ? abstract.children : [], function (level) {
        if (level.localName === "lvl") {
          result[id + ":" + (getAttr(level, "ilvl") || "0")] = levelInfo(level);
        }
      });
      // A w:lvlOverride with a w:lvl of its own replaces the level.
      Array.prototype.forEach.call(num.children, function (override) {
        var level = override.localName === "lvlOverride" ? childNamed(override, "lvl") : null;
        if (level) {
          result[id + ":" + (getAttr(override, "ilvl") || "0")] = levelInfo(level);
        }
      });
    });
    return result;
  }

  var INDENT_KEYS = ["text-indent", "margin-inline-start", "margin-inline-end", "margin-left", "margin-right"];
  var LABEL_JC = { center: "ld-lj-center", right: "ld-lj-right", end: "ld-lj-right" };

  function markTabs(roots, styles, numberings, levelTabs) {
    var levels = tabbedLevels(numberings);
    levelTabs = levelTabs || {};
    var byId = {};
    (styles || []).forEach(function (style) {
      if (style && style.id && style.target === "p") {
        byId[style.id] = style;
      }
    });
    var chains = {};
    function styleStops(id) {
      if (!id || !byId[id]) {
        return [];
      }
      if (!chains[id]) {
        chains[id] = [];
        var style = byId[id];
        var base = style.basedOn && style.basedOn !== id ? styleStops(style.basedOn) : [];
        chains[id] = mergeTabStops(base, style.paragraphProps && style.paragraphProps.tabs);
      }
      return chains[id];
    }
    var marked = 0;
    // A paragraph's own runs, not those of a text box paragraph inside it.
    function replaceTabs(parent) {
      var found = false;
      (parent.children || []).forEach(function (child, index) {
        if (!child || typeof child !== "object") {
          return;
        }
        if (child.type === "tab") {
          // A tab alone should not raise the line above the text size
          // set by fitParagraphsToRuns. Keep smaller tabs and mixed runs.
          var size = parent.cssStyle && parent.cssStyle["font-size"];
          if (parent.type === "run" && parent.children.length === 1 && /^\d+(?:\.\d+)?pt$/.test(size)) {
            parent.cssStyle["font-size"] = "min(1em, " + size + ")";
          }
          parent.children[index] = { type: "run", className: TAB_CLASS, children: [{ type: "text", text: "\u2003" }] };
          found = true;
          marked += 1;
        } else if (!/^(paragraph|table|drawing|vmlPicture|vmlElement)$/.test(child.type || "")) {
          found = replaceTabs(child) || found;
        }
      });
      return found;
    }
    // docx-preview prints a numbering label before the paragraph's text,
    // with the tab after it as a space, so the text started right after the
    // label: Word starts it at the next stop, mostly the hanging indent. The
    // tab becomes the paragraph's first, which the reader sizes like any
    // other. A heading numbered "A." whose text starts with a tab of its own
    // put that text one stop short of Word's, 22 pt to the left.
    var numbered = [];
    // A style's w:numPr may name no level; docx-preview later takes the one
    // whose w:pStyle names the style, as Word does.
    var styleLevels = {};
    (numberings || []).forEach(function (num) {
      if (num && num.pStyleName) {
        styleLevels[num.id + ":" + num.pStyleName] = num.level;
      }
    });
    function numberingKey(element) {
      if (element.numbering) {
        return element.numbering.id + ":" + element.numbering.level;
      }
      var style = byId[element.styleName];
      var numbering = style && style.paragraphProps && style.paragraphProps.numbering;
      if (!numbering) {
        return "";
      }
      var level = numbering.level;
      if (level === undefined || level === null) {
        level = styleLevels[numbering.id + ":" + element.styleName];
      }
      return numbering.id + ":" + level;
    }
    // A style that numbers its paragraphs keeps its own indents: Word lets
    // the level's indents (docx-preview's later p.docx-num-* rule) win only
    // over the styles below it. A heading style with w:ind w:firstLine="0"
    // over a level's 10.8 pt first line put the label 10.8 pt right of Word's.
    function linkedIndents(id) {
      var found = {};
      for (var depth = 0; id && byId[id] && depth < 20; depth += 1) {
        var style = byId[id];
        (style.styles || []).forEach(function (sub) {
          if (sub && sub.target === "p" && sub.values) {
            INDENT_KEYS.forEach(function (name) {
              if (sub.values[name] !== undefined && found[name] === undefined) {
                found[name] = sub.values[name];
              }
            });
          }
        });
        if (style.paragraphProps && style.paragraphProps.numbering) {
          return found;
        }
        id = style.basedOn;
      }
      return {};
    }
    function cancelsStyleNumbering(element) {
      if (!element.numbering || element.numbering.id !== "0") {
        return false;
      }
      var style = byId[element.styleName];
      var numbering = style && style.paragraphProps && style.paragraphProps.numbering;
      return !!(numbering && numbering.id && numbering.id !== "0");
    }
    // Whether a paragraph's text starts with a tab of its own.
    function startsWithTab(parent) {
      var children = parent.children || [];
      for (var index = 0; index < children.length; index += 1) {
        var child = children[index];
        if (!child || typeof child !== "object" || /^(paragraph|table)$/.test(child.type || "")) {
          continue;
        }
        if (child.type === "tab") {
          return true;
        }
        if (child.type === "text" ? /\S/.test(child.text || "") : /^(drawing|vmlPicture|image|symbol)$/.test(child.type || "")) {
          return false;
        }
        var found = startsWithTab(child);
        if (found !== null) {
          return found;
        }
      }
      return null;
    }
    // A level with a paragraph whose text starts with a tab of its own
    // gets the label's tab, on each of its paragraphs (the label's suffix
    // belongs to the level). A plain numbered list keeps docx-preview's
    // label: a tab run per item cost a 300-page report about 4 MiB.
    // A level whose label Word centres or right-aligns gets the tab too: the
    // reader shifts that label as an inline block (alignLabels), where the
    // tab and space after "I." collapsed, and "I.Introduction" lost the
    // 7.8 pt Word leaves (the text goes to the next stop past the label).
    var ownTab = {};
    // A compound label without explicit stops tabs to the hanging
    // indent. A space after 12.3.1 let an extra word fit. Levels with
    // explicit stops need their own stop selection and keep the rules
    // below.
    Object.keys(levels).forEach(function (key) {
      var level = levels[key][0];
      if (!(levelTabs[key] && levelTabs[key].length) && /%[1-9][^%]*%[1-9]/.test(level.levelText) &&
          parseFloat((level.pStyle || {})["text-indent"]) < 0) {
        ownTab[key] = true;
      }
    });
    eachModelElement(roots, function (element) {
      if (element.type === "paragraph") {
        var key = numberingKey(element);
        var aligned = key && levelTabs[key] && LABEL_JC[levelTabs[key].jc];
        if (key && levels[key] && (aligned || startsWithTab(element))) {
          ownTab[key] = true;
        }
      }
    });
    eachModelElement(roots, function (element) {
      if (element.type !== "paragraph") {
        return;
      }
      var key = numberingKey(element);
      if (cancelsStyleNumbering(element)) {
        // w:numId 0 under a style that numbers: Word drops the style's left
        // and first-line indents with its numbering (Word 16, COM: both 0),
        // and a leading tab goes to the first stop. The paragraph's own
        // indents still apply: a 0 margin-left after the paragraph's own
        // margin-inline-start of 14.4 pt overrode it, and its text started
        // 21.6 pt left of Word's.
        var css = element.cssStyle = element.cssStyle || {};
        if (css["text-indent"] === undefined) {
          css["text-indent"] = "0pt";
        }
        if (css["margin-inline-start"] === undefined && css["margin-left"] === undefined) {
          css["margin-inline-start"] = "0pt";
        }
      } else if (key && !element.numbering) {
        var indents = linkedIndents(element.styleName);
        // The paragraph's own indents still win, each on its own.
        Object.keys(indents).forEach(function (name) {
          element.cssStyle = element.cssStyle || {};
          if (element.cssStyle[name] === undefined) {
            element.cssStyle[name] = indents[name];
          }
        });
      }
      var info = key && levelTabs[key];
      if (info && LABEL_JC[info.jc] && levels[key]) {
        addClass(element, LABEL_JC[info.jc]);
      }
      var tabbed = key && ownTab[key] ? levels[key] || null : null;
      if (tabbed) {
        element.children = [{ type: "run", children: [{ type: "tab" }] }].concat(element.children || []);
        tabbed.forEach(function (level) {
          if (numbered.indexOf(level) < 0) {
            numbered.push(level);
          }
        });
      }
      if (!replaceTabs(element)) {
        return;
      }
      // A level's stops rank below the style's when the style numbers the
      // paragraph (a heading style's w:tab w:val="clear" removes one), and
      // above them when the paragraph numbers itself.
      var ownLevel = mergeTabStops([], key && levelTabs[key] ? levelTabs[key] : []);
      var styled = styleStops(element.styleName);
      var stops = mergeTabStops(element.numbering ? overlayTabStops(styled, ownLevel) : overlayTabStops(ownLevel, styled),
        element.tabs);
      // Word takes the first applicable direct stop in file order.
      // A nearer left stop listed after a right stop cannot win. The
      // hanging indent is still an implicit stop in tabParagraph.
      if (element.tabs && element.tabs.length === 2 && element.tabs[0].style === "right" &&
          element.tabs[1].style === "left" && stops.length === 2 &&
          stops[0].kind === "r" && stops[1].kind === "l" && stops[0].twips > stops[1].twips) {
        stops.pop();
      }
      var token = tabStopsToken(stops);
      if (token) {
        addClass(element, token);
      }
    });
    numbered.forEach(function (level) {
      level.suff = "nothing";
    });
    // Any other label Word follows with a tab keeps docx-preview's place
    // for its text, a space's width after it, but not its line break: the
    // tab, printed as a space, let a word longer than the line (a long URL)
    // move to the line after its bullet, which stood alone. Word breaks such a word on the label's line. A no-break space
    // (w:suff "space" in docx-preview) keeps the word there.
    Object.keys(levels).forEach(function (key) {
      levels[key].forEach(function (level) {
        if (level.suff === undefined || level.suff === "tab") {
          level.suff = "space";
        }
      });
    });
    return marked;
  }

  // A section that sets no page size or margins (pandoc writes neither)
  // gets Word's: a US Letter page with 1-inch margins and headers and
  // footers half an inch from the edge, what Word showed for such a paper.
  // Without a page height the reader had nothing to fill, and a 19-page
  // paper showed as one long page.
  var WORD_PAGE_SIZE = { width: "612pt", height: "792pt", orientation: null };
  var WORD_PAGE_MARGINS = { left: "72pt", right: "72pt", top: "72pt", bottom: "72pt",
    header: "36pt", footer: "36pt", gutter: "0pt" };

  function fillPageSetup(section) {
    if (!section) {
      return false;
    }
    var filled = false;
    var size = section.pageSize || (section.pageSize = {});
    ["width", "height"].forEach(function (name) {
      if (!size[name]) {
        size[name] = WORD_PAGE_SIZE[name];
        filled = true;
      }
    });
    if (!section.pageMargins) {
      section.pageMargins = Object.assign({}, WORD_PAGE_MARGINS);
      filled = true;
    }
    return filled;
  }

  function fillDocumentPageSetup(body) {
    if (!body) {
      return 0;
    }
    var filled = 0;
    body.props = body.props || {};
    if (fillPageSetup(body.props)) {
      filled += 1;
    }
    (body.children || []).forEach(function (block) {
      if (block && block.type === "paragraph" && block.sectionProps && fillPageSetup(block.sectionProps)) {
        filled += 1;
      }
    });
    return filled;
  }

  // Sections with their own first-page header or footer (w:titlePg).
  // docx-preview renders a section's text as one page, so the reader copied
  // that first page's header and footer to every page it split from it: an
  // ACM template's first-page footer of 17 empty lines took 46 pt from every
  // page, and 50-page manuscripts ran two and three pages long. Marks the
  // first block of each such section (TITLE_SECTION + index) and returns the
  // sections' properties, from which the reader renders the header and
  // footer of the pages after the first.
  var TITLE_SECTION = "ld-title-section-";

  function hasFirstPageChrome(props) {
    return [props.headerRefs, props.footerRefs].some(function (refs) {
      return (refs || []).some(function (ref) {
        return ref && ref.type === "first";
      });
    });
  }

  function markTitleSections(body) {
    var sections = [];
    if (!body) {
      return sections;
    }
    var first = null;
    function close(props) {
      if (first && props && props.titlePage && hasFirstPageChrome(props)) {
        addClass(first, TITLE_SECTION + sections.length);
        sections.push(props);
      }
      first = null;
    }
    (body.children || []).forEach(function (block) {
      if (!block) {
        return;
      }
      if (!first && (block.type === "paragraph" || block.type === "table")) {
        first = block;
      }
      if (block.type === "paragraph" && block.sectionProps) {
        close(block.sectionProps);
      }
    });
    close(body.props);
    return sections;
  }

  function partRoot(part) {
    var xml = part && part._xmlDocument;
    return xml ? xml.documentElement || xml.firstElementChild : null;
  }

  function elementsNamed(parent, localName) {
    return Array.prototype.filter.call(parent ? parent.children || [] : [], function (child) {
      return child.localName === localName;
    });
  }

  // Theme fonts docx-preview leaves undefined. It defines only
  // --docx-majorHAnsi-font and --docx-minorHAnsi-font, so a run in
  // w:asciiTheme="majorBidi" fell back to the paragraph's font. Word takes
  // the theme's complex-script typeface, and when that is empty, the
  // theme's font for the script of the w:themeFontLang w:bidi language:
  // Times New Roman for Arabic in Office's own themes.
  var BIDI_SCRIPTS = { ar: "Arab", fa: "Arab", ur: "Arab", ps: "Arab", sd: "Arab", ug: "Arab",
    he: "Hebr", yi: "Hebr" };

  function themeFontSlots(doc) {
    var theme = partRoot(doc.themePart);
    var elements = theme ? childNamed(theme, "themeElements") : null;
    var scheme = elements ? childNamed(elements, "fontScheme") : null;
    var settings = partRoot(doc.settingsPart);
    var language = settings ? childNamed(settings, "themeFontLang") : null;
    var script = BIDI_SCRIPTS[(getAttr(language, "bidi") || "").split("-")[0].toLowerCase()] || "";
    var slots = {};
    ["major", "minor"].forEach(function (kind) {
      var font = scheme ? childNamed(scheme, kind + "Font") : null;
      var typeface = font ? getAttr(childNamed(font, "cs"), "typeface") || "" : "";
      if (font && !typeface && script) {
        elementsNamed(font, "font").forEach(function (entry) {
          if (getAttr(entry, "script") === script) {
            typeface = getAttr(entry, "typeface") || "";
          }
        });
      }
      if (typeface) {
        slots[kind + "Bidi"] = typeface;
      }
    });
    return slots;
  }

  function resolveThemeFonts(value, slots) {
    if (typeof value !== "string" || value.indexOf("var(--docx-") < 0) {
      return value;
    }
    return value.replace(/var\(--docx-(\w+)-font\)/g, function (whole, slot) {
      return Object.prototype.hasOwnProperty.call(slots, slot)
        ? "\"" + slots[slot].replace(/["\\]/g, "") + "\"" : whole;
    });
  }

  // docx-preview reads w:tblLayout from a w:val attribute, but Word writes
  // w:type="fixed", so every fixed table was laid out to fit its content.
  // Narrow columns wrapped their text and made the rows taller than Word's.
  function fixTableLayouts(modelBody, xmlBody) {
    var modelTables = [];
    var xmlTables = xmlBody ? bodyBlocks(xmlBody).tables : [];
    modelBlocks(modelBody ? modelBody.children : [], [], modelTables);
    if (xmlTables.length !== modelTables.length) {
      return 0;
    }
    var fixed = 0;
    xmlTables.forEach(function (table, position) {
      var properties = childNamed(table, "tblPr");
      if (getAttr(properties && childNamed(properties, "tblLayout"), "type") === "fixed") {
        modelTables[position].cssStyle = modelTables[position].cssStyle || {};
        modelTables[position].cssStyle["table-layout"] = "fixed";
        // Fixed columns cannot widen when body text is unkerned. Keep
        // their previous pair spacing so a near-full line stays put.
        if (modelBody.cssStyle && modelBody.cssStyle["font-kerning"] === "none") {
          modelTables[position].cssStyle["font-kerning"] = "auto";
        }
        fixed += 1;
      }
    });
    return fixed;
  }

  // Word ignores the spacing before a paragraph with w:contextualSpacing when
  // the paragraph above is in the same style, and the spacing after it when
  // the paragraph below is. docx-preview ignored the setting, so a list of
  // references in such a style had a gap between every two entries.
  var NON_BLOCKS = /^(bookmarkStart|bookmarkEnd|proofErr|permStart|permEnd|commentRangeStart|commentRangeEnd)$/;

  function contextualStyles(stylesRoot) {
    var byId = {};
    elementsNamed(stylesRoot, "style").forEach(function (style) {
      if (getAttr(style, "type") === "paragraph") {
        byId[getAttr(style, "styleId")] = style;
      }
    });
    var known = {};
    return function contextual(id, depth) {
      if (Object.prototype.hasOwnProperty.call(known, id)) {
        return known[id];
      }
      var style = byId[id];
      var properties = style && childNamed(style, "pPr");
      var flag = properties && childNamed(properties, "contextualSpacing");
      var base = style && childNamed(style, "basedOn");
      var result = flag ? isOn(flag)
        : !!base && (depth || 0) < 32 && contextual(getAttr(base, "val"), (depth || 0) + 1);
      known[id] = result;
      return result;
    };
  }

  // A paragraph property as Word resolves it: the paragraph's own pPr, then
  // its style and the styles it is based on, then the document defaults.
  // Returns true, false, or null when nothing sets it.
  function paragraphFlagResolver(stylesRoot, name) {
    var byId = {};
    elementsNamed(stylesRoot, "style").forEach(function (style) {
      if (getAttr(style, "type") === "paragraph") {
        byId[getAttr(style, "styleId")] = style;
      }
    });
    var defaults = stylesRoot ? childNamed(stylesRoot, "docDefaults") : null;
    var pPrDefault = defaults ? childNamed(defaults, "pPrDefault") : null;
    var defaultProperties = pPrDefault ? childNamed(pPrDefault, "pPr") : null;
    var defaultFlag = defaultProperties ? childNamed(defaultProperties, name) : null;
    var fallback = defaultFlag ? isOn(defaultFlag) : null;
    var known = {};
    function fromStyle(id, depth) {
      if (Object.prototype.hasOwnProperty.call(known, id)) {
        return known[id];
      }
      var style = byId[id];
      var properties = style && childNamed(style, "pPr");
      var flag = properties && childNamed(properties, name);
      var base = style && childNamed(style, "basedOn");
      var result = flag ? isOn(flag)
        : base && depth < 32 ? fromStyle(getAttr(base, "val"), depth + 1) : fallback;
      known[id] = result;
      return result;
    }
    return function (element, styleId) {
      var properties = childNamed(element, "pPr");
      var flag = properties && childNamed(properties, name);
      return flag ? isOn(flag) : fromStyle(styleId || "", 0);
    };
  }

  // Word's page-break rules for a paragraph, as classes the pagination
  // reads: ld-widow-off where widow and orphan control is off (Word keeps it
  // on when nothing sets it, though the schema's default is off: a 45-page
  // survey whose references set nothing moved a three-line reference whole
  // rather than leave its first line at a page's foot), ld-keep-lines where
  // the paragraph is not split, ld-keep-next where it stays with the next.
  function markPageBreakRules(modelBody, xmlBody, stylesRoot, defaultId, fixedHeadings) {
    var counts = { widowOff: 0, keepLines: 0, keepNext: 0 };
    var modelParagraphs = [];
    var xmlParagraphs = xmlBody ? bodyBlocks(xmlBody).paragraphs : [];
    modelBlocks(modelBody ? modelBody.children : [], modelParagraphs, []);
    if (!xmlBody || xmlParagraphs.length !== modelParagraphs.length) {
      return counts;
    }
    var outline, before, auto;
    var widow = paragraphFlagResolver(stylesRoot, "widowControl");
    var keepLines = paragraphFlagResolver(stylesRoot, "keepLines");
    var keepNext = paragraphFlagResolver(stylesRoot, "keepNext");
    xmlParagraphs.forEach(function (element, index) {
      var properties = childNamed(element, "pPr");
      var name = properties && childNamed(properties, "pStyle");
      var style = (name && getAttr(name, "val")) || defaultId || "";
      var model = modelParagraphs[index];
      if (widow(element, style) === false) {
        addClass(model, "ld-widow-off");
        counts.widowOff += 1;
      }
      if (keepLines(element, style) === true) {
        addClass(model, "ld-keep-lines");
        counts.keepLines += 1;
      }
      if (keepNext(element, style) === true) {
        addClass(model, "ld-keep-next");
        counts.keepNext += 1;
        if (fixedHeadings && firstPageBreak(model)) {
          if (!outline) {
            outline = spacingAttributeResolver(stylesRoot, "val", "outlineLvl");
            before = spacingAttributeResolver(stylesRoot, "before");
            auto = spacingAttributeResolver(stylesRoot, "beforeAutospacing");
          }
          if (parseInt(outline(element, style), 10) < 9 && parseInt(before(element, style), 10) > 0 &&
              !isOnValue(auto(element, style))) {
            fixedHeadings.add(model);
          }
        }
      }
    });
    return counts;
  }

  function neighbourParagraph(element, step) {
    var sibling = step < 0 ? element.previousElementSibling : element.nextElementSibling;
    while (sibling && NON_BLOCKS.test(sibling.localName)) {
      sibling = step < 0 ? sibling.previousElementSibling : sibling.nextElementSibling;
    }
    return sibling && sibling.localName === "p" ? sibling : null;
  }

  function applyContextualSpacing(modelBody, xmlBody, stylesRoot, defaultId) {
    var modelParagraphs = [];
    var xmlParagraphs = xmlBody ? bodyBlocks(xmlBody).paragraphs : [];
    modelBlocks(modelBody ? modelBody.children : [], modelParagraphs, []);
    if (!xmlBody || xmlParagraphs.length !== modelParagraphs.length) {
      return 0;
    }
    var styleIsContextual = contextualStyles(stylesRoot);
    var paired = new Set(xmlParagraphs);
    function styleOf(element) {
      var properties = childNamed(element, "pPr");
      var name = properties && childNamed(properties, "pStyle");
      return (name && getAttr(name, "val")) || defaultId || "";
    }
    var dropped = 0;
    xmlParagraphs.forEach(function (element, index) {
      var properties = childNamed(element, "pPr");
      var flag = properties && childNamed(properties, "contextualSpacing");
      var style = styleOf(element);
      if (!(flag ? isOn(flag) : styleIsContextual(style))) {
        return;
      }
      [[-1, "margin-top"], [1, "margin-bottom"]].forEach(function (side) {
        var neighbour = neighbourParagraph(element, side[0]);
        if (neighbour && paired.has(neighbour) && styleOf(neighbour) === style) {
          var model = modelParagraphs[index];
          model.cssStyle = model.cssStyle || {};
          model.cssStyle[side[1]] = "0pt";
          dropped += 1;
        }
      });
    });
    return dropped;
  }

  // An attribute of a paragraph's w:spacing as Word resolves it: each
  // attribute on its own, from the paragraph, then its style chain, then the
  // document defaults. Returns the attribute's text, or null.
  function spacingAttributeResolver(stylesRoot, attribute, property) {
    var byId = {};
    elementsNamed(stylesRoot, "style").forEach(function (style) {
      if (getAttr(style, "type") === "paragraph") {
        byId[getAttr(style, "styleId")] = style;
      }
    });
    function own(properties) {
      var spacing = properties && childNamed(properties, property || "spacing");
      return spacing ? getAttr(spacing, attribute) : null;
    }
    var defaults = stylesRoot ? childNamed(stylesRoot, "docDefaults") : null;
    var pPrDefault = defaults ? childNamed(defaults, "pPrDefault") : null;
    var fallback = own(pPrDefault ? childNamed(pPrDefault, "pPr") : null);
    var known = {};
    function fromStyle(id, depth) {
      if (Object.prototype.hasOwnProperty.call(known, id)) {
        return known[id];
      }
      var style = byId[id];
      var value = style ? own(childNamed(style, "pPr")) : null;
      var base = style && childNamed(style, "basedOn");
      var result = value !== null ? value
        : base && depth < 32 ? fromStyle(getAttr(base, "val"), depth + 1) : fallback;
      known[id] = result;
      return result;
    }
    return function (element, styleId) {
      var value = own(childNamed(element, "pPr"));
      return value !== null ? value : fromStyle(styleId || "", 0);
    };
  }

  // The list a paragraph is in (its w:numId, from the paragraph or its
  // style chain), or "" when it is not numbered.
  function numberingResolver(stylesRoot) {
    var byId = {};
    elementsNamed(stylesRoot, "style").forEach(function (style) {
      if (getAttr(style, "type") === "paragraph") {
        byId[getAttr(style, "styleId")] = style;
      }
    });
    function own(properties) {
      var numbering = properties && childNamed(properties, "numPr");
      var id = numbering && childNamed(numbering, "numId");
      return id ? getAttr(id, "val") || "" : null;
    }
    function fromStyle(id, depth) {
      var style = byId[id];
      var value = style ? own(childNamed(style, "pPr")) : null;
      var base = style && childNamed(style, "basedOn");
      return value !== null ? value
        : base && depth < 32 ? fromStyle(getAttr(base, "val"), depth + 1) : "";
    }
    return function (element, styleId) {
      var value = own(childNamed(element, "pPr"));
      value = value !== null ? value : fromStyle(styleId || "", 0);
      return value === "0" ? "" : value;
    };
  }

  // HTML auto spacing (w:beforeAutospacing, w:afterAutospacing), which Word
  // saves for the Normal (Web) style and for text pasted from web pages.
  // Word then spaces the paragraph by 14 pt and ignores w:before and
  // w:after, which hold the 5 pt other applications use. As in a web page,
  // the space is dropped above the first paragraph of a table cell and below
  // the last, and between the paragraphs of one list. With w:doNotUseHTMLParagraphAutoSpacing Word uses w:before and
  // w:after, which docx-preview already does.
  var HTML_AUTO_SPACING = "14pt";

  function isOnValue(value) {
    return value !== null && !/^(0|false|off)$/i.test(value);
  }

  // Whether any w:spacing under `root` turns auto spacing on. Most documents
  // set none, and one pass over their w:spacing elements saves pairing
  // every paragraph of a long document with the XML.
  function hasAutoSpacing(root) {
    if (!root) {
      return false;
    }
    if (!root.getElementsByTagNameNS) {
      return true;
    }
    var spacings = root.getElementsByTagNameNS("*", "spacing");
    for (var index = 0; index < spacings.length; index += 1) {
      if (isOnValue(getAttr(spacings[index], "beforeAutospacing")) ||
          isOnValue(getAttr(spacings[index], "afterAutospacing"))) {
        return true;
      }
    }
    return false;
  }

  function applyAutoSpacing(modelBody, xmlBody, stylesRoot, settingsRoot, defaultId) {
    var fixed = settingsRoot && childNamed(settingsRoot, "compat");
    fixed = fixed && childNamed(fixed, "doNotUseHTMLParagraphAutoSpacing");
    if (!xmlBody || (fixed && isOn(fixed)) || (!hasAutoSpacing(stylesRoot) && !hasAutoSpacing(xmlBody))) {
      return 0;
    }
    var modelParagraphs = [];
    var xmlParagraphs = bodyBlocks(xmlBody).paragraphs;
    modelBlocks(modelBody ? modelBody.children : [], modelParagraphs, []);
    if (xmlParagraphs.length !== modelParagraphs.length) {
      return 0;
    }
    var before = spacingAttributeResolver(stylesRoot, "beforeAutospacing");
    var after = spacingAttributeResolver(stylesRoot, "afterAutospacing");
    var outline = spacingAttributeResolver(stylesRoot, "val", "outlineLvl");
    var list = numberingResolver(stylesRoot);
    function styleOf(element) {
      var properties = childNamed(element, "pPr");
      var name = properties && childNamed(properties, "pStyle");
      return (name && getAttr(name, "val")) || defaultId || "";
    }
    var auto = new Map();
    xmlParagraphs.forEach(function (element, index) {
      var style = styleOf(element);
      var top = isOnValue(before(element, style));
      var bottom = isOnValue(after(element, style));
      if (top || bottom) {
        var level = outline(element, style);
        auto.set(element, { model: modelParagraphs[index], top: top, bottom: bottom, list: list(element, style),
          heading: level !== null && parseInt(level, 10) < 9 });
      }
    });
    if (!auto.size) {
      return 0;
    }
    auto.forEach(function (entry, element) {
      var cell = element.parentNode && element.parentNode.localName === "tc";
      if (entry.top && cell && !previousBlock(element)) {
        entry.top = "0pt";
      }
      if (entry.bottom && cell && !nextBlock(element)) {
        entry.bottom = "0pt";
      }
      var previous = neighbourParagraph(element, -1);
      var prior = previous && auto.get(previous);
      if (entry.top && entry.list && prior && prior.list === entry.list) {
        entry.top = "0pt";
        if (prior.bottom) {
          prior.bottom = "0pt";
        }
      }
    });
    var count = 0;
    auto.forEach(function (entry) {
      var model = entry.model;
      model.cssStyle = model.cssStyle || {};
      if (entry.top) {
        if (entry.top === true && !entry.heading) {
          addClass(model, "ld-auto-top");
        }
        model.cssStyle["margin-top"] = entry.top === true ? HTML_AUTO_SPACING : entry.top;
      }
      if (entry.bottom) {
        model.cssStyle["margin-bottom"] = entry.bottom === true ? HTML_AUTO_SPACING : entry.bottom;
      }
      count += 1;
    });
    return count;
  }

  // The block before or after a paragraph in its container, skipping
  // bookmarks and the like and a cell's w:tcPr.
  function previousBlock(element) {
    var sibling = element.previousElementSibling;
    while (sibling && (NON_BLOCKS.test(sibling.localName) || sibling.localName === "tcPr")) {
      sibling = sibling.previousElementSibling;
    }
    return sibling;
  }

  function nextBlock(element) {
    var sibling = element.nextElementSibling;
    while (sibling && NON_BLOCKS.test(sibling.localName)) {
      sibling = sibling.nextElementSibling;
    }
    return sibling;
  }

  // In CSS every line of a paragraph is at least as tall as the paragraph's
  // own font; in Word a line is as tall as the text on it, and the paragraph
  // mark counts on the last line. References at 10 pt in a 12 pt style were
  // spaced as 12 pt, and an empty paragraph whose mark is 1 pt took a 12 pt
  // line. A paragraph takes its mark's size (w:pPr/w:rPr/w:sz) when the mark
  // is smaller than its style's size, or when the paragraph is empty.
  function paragraphStyleSize(styleName, byId, fallback) {
    for (var depth = 0, style = byId[styleName]; style && depth < 32; depth += 1) {
      var own = (style.styles || []).filter(function (entry) {
        return entry.target === "p" && entry.values && entry.values["font-size"];
      })[0];
      if (own) {
        return parseFloat(own.values["font-size"]);
      }
      style = byId[style.basedOn];
    }
    return fallback;
  }

  function applyMarkSize(paragraph, byId, defaultSize) {
    var mark = paragraph.runProps && paragraph.runProps.fontSize;
    var size = parseFloat(mark);
    if (!(size > 0) || !/pt$/.test(mark)) {
      return false;
    }
    var styleSize = paragraphStyleSize(paragraph.styleName, byId, defaultSize);
    if (!(size < styleSize) && !(isEmptyParagraph(paragraph) && size !== styleSize)) {
      return false;
    }
    paragraph.cssStyle = paragraph.cssStyle || {};
    paragraph.cssStyle["font-size"] = mark;
    return true;
  }

  // Word saves a w:lastRenderedPageBreak where each page started when it last
  // laid the document out, and docx-preview starts a page at each one. Where
  // a page started for that reason only, a bookmark marks it, so the reader
  // can let text that runs past the page before it continue there
  // (reader.js flowInto). A saved start at a page or section break adds
  // nothing; one in the first line of a page that starts anyway made a page
  // that held only an empty line, and is dropped.
  var SAVED_PAGE_START = "ld-saved-page-";

  function styleBreaksBefore(styleName, byId) {
    for (var depth = 0, style = byId[styleName]; style && depth < 32; depth += 1) {
      var properties = style.paragraphProps;
      if (properties && properties.pageBreakBefore !== undefined) {
        return !!properties.pageBreakBefore;
      }
      style = byId[style.basedOn];
    }
    return false;
  }

  // The break docx-preview splits a paragraph at (splitBySection): the first
  // page break or saved page start among the children of its runs.
  function firstPageBreak(paragraph) {
    var children = paragraph.children || [];
    for (var index = 0; index < children.length; index += 1) {
      var inner = Array.isArray(children[index].children) ? children[index].children : [];
      for (var at = 0; at < inner.length; at += 1) {
        var element = inner[at];
        if (element && element.type === "break" &&
            (element.break === "page" || element.break === "lastRenderedPageBreak")) {
          return { child: index, inner: inner, at: at, kind: element.break };
        }
      }
    }
    return null;
  }

  var SHOWN_TYPES = /^(text|tab|symbol|drawing|image|vmlPicture|footnoteReference|endnoteReference|mmlMath|mmlMathParagraph)$/;

  function shows(elements) {
    var found = false;
    eachModelElement(elements, function (element) {
      if (SHOWN_TYPES.test(element.type || "") && !(element.type === "text" && !element.text)) {
        found = true;
      } else if (element.type === "break" && element.break !== "lastRenderedPageBreak") {
        found = true;
      }
    });
    return found;
  }

  // A saved start in the first cell of a table row, before any text of the
  // cell, is where Word's page began at that row. docx-preview draws no page
  // there (it splits only the body's own paragraphs), so the row is marked
  // for the reader's pagination (ld-saved-row), which starts a page at it.
  // A saved start after text in a cell is in a row Word split across pages
  // (ld-saved-split). Each saved start in such a row gets a bookmark: one
  // after text (SAVED_LINE) marks the line Word's page began at, where the
  // reader splits the row too; one before a cell's text (SAVED_CELL) marks a
  // cell that went on to the next page whole. The row after it holds a saved
  // start again in its first cell, though Word's page began in the row
  // before. Marked as a start, it had made a page of its own of the split
  // row wherever the reader could not split that row (its cells are merged
  // down), so the split row stood alone on a page. It stays marked
  // (ld-saved-after) for when the reader cannot split the row where Word
  // did, and the reader lets a page continue past it right below the split
  // row (reader.js continueAtSavedRow). A row after one with only saved
  // starts before text is not marked.
  var SAVED_ROW = "ld-saved-row";
  var SAVED_SPLIT = "ld-saved-split";
  var SAVED_AFTER = "ld-saved-after";
  var SAVED_LINE = "ld-saved-line-";
  var SAVED_CELL = "ld-saved-cell-";

  function markSavedLines(cell, counter) {
    var shown = false;
    (function visit(list) {
      for (var index = 0; index < list.length; index += 1) {
        var element = list[index];
        if (!element || typeof element !== "object") {
          continue;
        }
        if (element.type === "break" && element.break === "lastRenderedPageBreak") {
          list.splice(index + 1, 0, { type: "bookmarkStart", name: (shown ? SAVED_LINE : SAVED_CELL) + counter.next });
          counter.next += 1;
          index += 1;
        } else if (element.type === "break" ||
            (SHOWN_TYPES.test(element.type || "") && !(element.type === "text" && !element.text))) {
          shown = true;
        }
        if (Array.isArray(element.children)) {
          visit(element.children);
        }
      }
    }(cell.children || []));
  }

  // Where a cell's saved starts lie: before any of its text, after some.
  function cellSavedStarts(cell) {
    var found = { first: false, later: false };
    var shown = false;
    eachModelElement(cell.children || [], function (element) {
      if (element.type === "break" && element.break === "lastRenderedPageBreak") {
        found[shown ? "later" : "first"] = true;
      } else if (element.type === "break" ||
          (SHOWN_TYPES.test(element.type || "") && !(element.type === "text" && !element.text))) {
        shown = true;
      }
    });
    return found;
  }

  function markSavedRows(body) {
    var count = 0;
    var counter = { next: 0 };
    ((body && body.children) || []).forEach(function (block) {
      if (!block || block.type !== "table") {
        return;
      }
      var previous = false;
      var previousSplit = false;
      modelChildren(block, "row").forEach(function (row) {
        var first = false;
        var later = false;
        var any = false;
        modelChildren(row, "cell").forEach(function (cell, index) {
          var found = cellSavedStarts(cell);
          first = first || (index === 0 && found.first);
          later = later || found.later;
          any = any || found.first || found.later;
        });
        if (first && !later && (!previous || previousSplit)) {
          addClass(row, previous ? SAVED_ROW + " " + SAVED_AFTER : SAVED_ROW);
          count += 1;
        } else if (later) {
          addClass(row, SAVED_SPLIT);
          modelChildren(row, "cell").forEach(function (cell) {
            markSavedLines(cell, counter);
          });
        }
        previous = any;
        previousSplit = later;
      });
    });
    return count;
  }

  function markSavedPageStarts(body, styles, fixedHeadings) {
    var byId = {};
    (styles || []).forEach(function (style) {
      if (style && style.id) {
        byId[style.id] = style;
      }
    });
    var stats = { marked: 0, dropped: 0, sectionBreaks: 0 };
    var afterSection = false;
    var afterPageBreak = false;
    var pending = null;
    // A section break starts a page unless the section after it is
    // continuous. A saved start after a continuous break is where Word's
    // text reached the bottom, as anywhere else: unmarked, the empty first
    // part of a figure's paragraph made a page of its own in a two-column
    // paper.
    var nextSectionType = new Map();
    var following = body && body.props;
    var blocks = (body && body.children) || [];
    for (var back = blocks.length - 1; back >= 0; back -= 1) {
      if (blocks[back] && blocks[back].type === "paragraph" && blocks[back].sectionProps) {
        nextSectionType.set(blocks[back], following ? following.type : undefined);
        following = blocks[back].sectionProps;
      }
    }
    function breaksBefore(block) {
      return !!block && block.type === "paragraph" &&
        (!!block.pageBreakBefore || styleBreaksBefore(block.styleName, byId));
    }
    blocks.forEach(function (block, index) {
      if (pending && block && block.type === "paragraph") {
        block.children = [pending].concat(block.children || []);
      }
      pending = null;
      if (!block || block.type !== "paragraph") {
        afterSection = false;
        afterPageBreak = false;
        return;
      }
      var newPage = afterPageBreak || breaksBefore(block);
      var newSection = afterSection;
      var found = firstPageBreak(block);
      var children = block.children || [];
      afterSection = !!block.sectionProps && nextSectionType.get(block) !== "continuous";
      afterPageBreak = !!found && found.kind === "page" &&
        !shows(found.inner.slice(found.at + 1).concat(children.slice(found.child + 1)));
      // docx-preview copies a paragraph onto the next page if a run
      // follows its manual break. Formatting alone needs no new line.
      if (afterPageBreak && found.child + 1 < children.length && found.at === found.inner.length - 1 &&
          children.slice(found.child + 1).every(function (run) {
            return run.type === "run" && !(run.children && run.children.length);
          })) {
        children.length = found.child + 1;
      }
      // docx-preview has already ended the page at the break. A line
      // for the break alone can overflow onto a second, empty page.
      if (afterPageBreak && children.length === 1 && found.inner.length === 1 &&
          !block.numbering && !block.sectionProps && children[0].type === "run") {
        block.cssStyle = block.cssStyle || {};
        block.cssStyle.display = "none";
        // For a directly spaced, unnumbered title the standalone
        // break already separates it from the previous text. Leave
        // list spacing, inherited margins and inline breaks alone.
        var title = blocks[index + 1];
        if (title && title.type === "paragraph" && !title.numbering && title.cssStyle &&
            parseFloat(title.cssStyle["margin-top"]) > 0 && /\bld-keep-next\b/.test(title.className) &&
            /\bld-keep-lines\b/.test(title.className) && !/\bld-auto-top\b/.test(title.className)) {
          title.cssStyle["margin-top"] = "0pt";
        }
      }
      // docx-preview starts a page at a section break only where the page
      // size changes; in Word every section but a continuous one starts on a
      // new page, so such sections ran on from each other. A page break at
      // the end of the section's last paragraph starts it, unless the
      // paragraph breaks already or the next one starts a page itself.
      if (afterSection && !found && !breaksBefore(blocks[index + 1])) {
        block.children = children.concat([{ type: "run", children: [{ type: "break", break: "page" }] }]);
        afterPageBreak = true;
        stats.sectionBreaks += 1;
      }
      if (!found || found.kind !== "lastRenderedPageBreak") {
        return;
      }
      if (newPage && !shows(children.slice(0, found.child).concat(found.inner.slice(0, found.at)))) {
        found.inner.splice(found.at, 1);
        stats.dropped += 1;
      } else if (!newPage && !newSection) {
        // Word drops fixed space before a heading at a soft page top.
        // Keep the margin if earlier text flows onto this page.
        if (fixedHeadings.has(block) && !shows(children.slice(0, found.child).concat(found.inner.slice(0, found.at)))) {
          addClass(block, "ld-soft-heading");
        }
        pending = { type: "bookmarkStart", name: SAVED_PAGE_START + stats.marked };
        stats.marked += 1;
        // The bookmark goes where docx-preview starts the next page, without
        // changing where it splits: after the break inside its run, after
        // the run, or at the start of the next paragraph.
        if (found.at < found.inner.length - 1) {
          found.inner.splice(found.at + 1, 0, pending);
          pending = null;
        } else if (found.child < children.length - 1) {
          children.splice(found.child + 1, 0, pending);
          pending = null;
        }
      }
    });
    return stats;
  }

  // Word hyphenates only when the document turns on automatic hyphenation;
  // docx-preview's own style sheet hyphenates every document. An empty
  // <w:autoHyphenation/> reads as null and means on.
  function documentHyphenates(doc) {
    var settings = doc.settingsPart && doc.settingsPart.settings;
    return !!settings && Object.prototype.hasOwnProperty.call(settings, "autoHyphenation") &&
      settings.autoHyphenation !== false;
  }

  // The page colour setting. Every colour the document names (text, borders,
  // shading, highlights) is written as var(--ldc-N, <the colour>), so with no
  // variable set the page draws exactly the colour it named; when the page
  // follows a dark theme, the reader sets each variable to the colour mapped
  // onto that theme (darkPageColor). Each colour gets one variable per role:
  // "fill" for backgrounds, "line" for text, borders, and underlines.
  var COLOR_PROPERTY = /^(color|background(-color)?|border(-(top|right|bottom|left))?(-color)?|outline(-color)?|text-decoration(-color)?|column-rule(-color)?)$/;
  // Only colours CSS knows: darkYellow and none are dropped by the browser
  // today, and a variable would change that.
  var COLOR_LITERAL = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|\b(?:black|white|red|green|blue|yellow|cyan|magenta|lightGray|darkBlue|darkCyan|darkGray|darkGreen|darkMagenta|darkRed)\b/g;
  var COLOR_NAMES = {
    black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff",
    yellow: "#ffff00", cyan: "#00ffff", magenta: "#ff00ff", lightgray: "#d3d3d3",
    darkblue: "#00008b", darkcyan: "#008b8b", darkgray: "#a9a9a9", darkgreen: "#006400",
    darkmagenta: "#8b008b", darkred: "#8b0000"
  };
  var PART_SKIP = { _package: true, _documentParser: true, _xmlDocument: true, rels: true, path: true };
  var PAGE_COLOR_PREFIX = "--ldc-";

  function colorPalette(doc) {
    var palette = [];
    var byKey = {};
    var seen = new Set();
    function route(value, role) {
      return value.replace(COLOR_LITERAL, function (literal) {
        var color = literal.toLowerCase();
        var key = role + " " + color;
        if (!(key in byKey)) {
          byKey[key] = palette.length;
          palette.push({ color: color, role: role });
        }
        return "var(" + PAGE_COLOR_PREFIX + byKey[key] + ", " + literal + ")";
      });
    }
    function visit(node, isPart) {
      if (!node || typeof node !== "object" || seen.has(node)) {
        return;
      }
      seen.add(node);
      Object.keys(node).forEach(function (key) {
        if (isPart && PART_SKIP[key]) {
          return;
        }
        var value = node[key];
        if (typeof value === "string") {
          if (COLOR_PROPERTY.test(key) && value.indexOf("var(" + PAGE_COLOR_PREFIX) < 0) {
            node[key] = route(value, /^background/.test(key) ? "fill" : "line");
          }
        } else if (value && typeof value === "object") {
          visit(value, false);
        }
      });
    }
    (doc && Array.isArray(doc.parts) ? doc.parts : []).forEach(function (part) {
      visit(part, true);
    });
    return palette;
  }

  // Colour arithmetic in OKLab (Björn Ottosson's), where lightness is close
  // to what the eye sees.
  function parseColor(text) {
    var value = String(text || "").trim().toLowerCase();
    value = COLOR_NAMES[value] || value;
    var match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value);
    if (!match) {
      return null;
    }
    var hex = match[1].length === 3 ? match[1].replace(/./g, "$&$&") : match[1];
    return [0, 2, 4].map(function (at) {
      return parseInt(hex.slice(at, at + 2), 16);
    });
  }

  function toLinear(channel) {
    var c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function fromLinear(value) {
    var c = value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
    return c * 255;
  }

  function toLab(rgb) {
    var r = toLinear(rgb[0]);
    var g = toLinear(rgb[1]);
    var b = toLinear(rgb[2]);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s2 = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s2,
      1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s2,
      0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s2
    ];
  }

  function labToLinear(lab) {
    var l = Math.pow(lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2], 3);
    var m = Math.pow(lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2], 3);
    var s2 = Math.pow(lab[0] - 0.0894841775 * lab[1] - 1.2914855480 * lab[2], 3);
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s2,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s2,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s2
    ];
  }

  // Back to sRGB, giving up colourfulness, never lightness, to stay in gamut.
  function fromLab(lab) {
    var current = lab.slice();
    for (var attempt = 0; attempt < 40; attempt += 1) {
      var linear = labToLinear(current);
      if (linear.every(function (c) { return c >= -0.0005 && c <= 1.0005; }) || attempt === 39) {
        return linear.map(function (c) {
          return Math.round(Math.min(255, Math.max(0, fromLinear(Math.min(1, Math.max(0, c))))));
        });
      }
      current[1] *= 0.9;
      current[2] *= 0.9;
    }
    return [0, 0, 0];
  }

  function relativeLuminance(rgb) {
    return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
  }

  function contrastRatio(a, b) {
    var x = relativeLuminance(a);
    var y = relativeLuminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  // A document colour on a dark page: lightness turns around, so white is
  // the page and black is the theme's text, and the colour keeps its hue.
  // Text, borders, and underlines stay at 4.5:1 or more against the page;
  // fills stay dark enough for the theme's text on them at 4.5:1 or more.
  function darkPageColor(color, role, paper, ink) {
    var rgb = parseColor(color);
    var paperRgb = parseColor(paper);
    var inkRgb = parseColor(ink);
    if (!rgb || !paperRgb || !inkRgb) {
      return color;
    }
    var lab = toLab(rgb);
    var paperLab = toLab(paperRgb);
    var inkLab = toLab(inkRgb);
    var turn = Math.min(1, Math.max(0, 1 - lab[0]));
    var neutral = Math.abs(lab[1]) < 1e-4 && Math.abs(lab[2]) < 1e-4;
    var out;
    if (neutral && turn < 1e-6) {
      out = paperRgb;
    } else if (neutral && turn > 1 - 1e-6) {
      out = inkRgb;
    } else {
      var mapped = [0, 1, 2].map(function (index) {
        return paperLab[index] + turn * (inkLab[index] - paperLab[index]) + (index ? lab[index] : 0);
      });
      out = fromLab(mapped);
      for (var step = 0; step < 100; step += 1) {
        var enough = role === "fill"
          ? contrastRatio(inkRgb, out) >= 4.5
          : contrastRatio(out, paperRgb) >= 4.5;
        if (enough) {
          break;
        }
        mapped[0] = Math.min(1, Math.max(0, mapped[0] + (role === "fill" ? -0.01 : 0.01)));
        out = fromLab(mapped);
      }
    }
    return "rgb(" + out.join(", ") + ")";
  }

  function prepareModel(doc) {
    var stats = { bullets: 0, symbols: 0, paragraphs: 0, paired: false, bidiVisualTables: 0,
      noteReferences: 0, pageFields: 0, autoHyphenation: false, sectionBreakParagraphs: 0, columnBreakPages: 0, fittedTables: 0,
      fixedTables: 0, markSizes: 0, emptyMarkFonts: 0, complexScriptRuns: 0, contextualSpacing: 0, savedPageStarts: 0, droppedPageStarts: 0,
      widowControlOff: 0, keepLines: 0, keepNext: 0, defaultPageSetups: 0, reservedPictures: 0,
      fontStandIns: 0, floats: 0, inheritedHeaders: 0, tabs: 0, defaultTabStop: 36, customMarkNotes: [], numberedCustomMarkNotes: [] };
    if (!doc) {
      return stats;
    }
    stats.autoHyphenation = documentHyphenates(doc);
    stats.fontStandIns = readFontTable(doc);
    guardResources(doc);
    var slots = themeFontSlots(doc);
    var numberings = doc.numberingPart && doc.numberingPart.domNumberings;
    (numberings || []).forEach(function (numbering) {
      numbering.format = mapNumberFormat(numbering.format);
      var rStyle = numbering.rStyle || (numbering.rStyle = {});
      if (rStyle["font-family"]) {
        rStyle["font-family"] = resolveThemeFonts(rStyle["font-family"], slots);
      }
      if (typeof numbering.levelText === "string") {
        var key = symbolFontKey(rStyle["font-family"]);
        if (key || hasPrivateUse(numbering.levelText)) {
          numbering.levelText = mapBulletText(numbering.levelText, key);
          rStyle["font-family"] = SYMBOL_FONT_STACK;
          stats.bullets += 1;
        } else if (rStyle["font-family"]) {
          rStyle["font-family"] = withFontFallback(rStyle["font-family"]);
        }
      }
      fixStyleValues(numbering.pStyle, "p");
    });

    // docx-preview adds a style's linked style to its rules, so a heading
    // took the run size of its "Heading 1 Char" style (20 pt in pandoc's
    // reference document) over its own 10 pt. Word applies the linked
    // character style only to runs that name it, never to the paragraphs of
    // the paragraph style, so paragraph styles drop the link.
    var styles = doc.stylesPart && doc.stylesPart.styles;
    (styles || []).forEach(function (style) {
      if (style && style.target === "p" && style.linked) {
        style.linked = null;
      }
      (style.styles || []).forEach(function (entry) {
        if (entry.values && entry.values["font-family"]) {
          entry.values["font-family"] = resolveThemeFonts(entry.values["font-family"], slots);
        }
        fixStyleValues(entry.values, entry.target);
        // suppressAutoHyphens="0" only allows the document's hyphenation.
        if (entry.values && entry.values.hyphens === "auto" && !stats.autoHyphenation) {
          delete entry.values.hyphens;
        }
      });
    });

    // Word spaces a line by the text on it. In CSS every line of a paragraph
    // is also as tall as the paragraph's own font, and a style's run size
    // reaches only its spans, so a 9 pt abstract in a 10 pt document was
    // spaced as 10 pt and ran two lines longer than Word's. A paragraph style
    // that sets a run size gives it to its paragraphs too. A style without a
    // run size takes both sizes from its base style. The run font goes with
    // it: an empty paragraph is a line of its mark's font, and the 17 empty
    // lines of an ACM footer in 9 pt Linux Libertine (Times New Roman in
    // Word) were drawn in the theme's Calibri, 0.6 pt taller each.
    (styles || []).forEach(function (style) {
      if (!style || style.target !== "p" || !Array.isArray(style.styles)) {
        return;
      }
      var run = style.styles.filter(function (entry) {
        return entry.target === "span" && entry.values &&
          (entry.values["font-size"] || entry.values["font-family"]);
      })[0];
      if (!run) {
        return;
      }
      var own = style.styles.filter(function (entry) {
        return entry.target === "p";
      })[0];
      if (!own) {
        own = { target: "p", values: {} };
        style.styles.push(own);
      }
      own.values = own.values || {};
      ["font-size", "font-family"].forEach(function (name) {
        if (run.values[name] && !own.values[name]) {
          own.values[name] = run.values[name];
        }
      });
    });

    // docDefaults run fonts apply to spans only. Paragraphs take them too, so
    // list markers and empty paragraphs use the document's font, not the
    // reader's.
    var defaults = (styles || []).filter(function (style) {
      return style && !style.id && !style.target && Array.isArray(style.styles);
    })[0];
    if (defaults) {
      var runDefaults = defaults.styles.filter(function (entry) {
        return entry.target === "span";
      })[0];
      var paragraphDefaults = defaults.styles.filter(function (entry) {
        return entry.target === "p";
      })[0];
      if (runDefaults && runDefaults.values) {
        if (!paragraphDefaults) {
          paragraphDefaults = { target: "p", values: {} };
          defaults.styles.push(paragraphDefaults);
        }
        paragraphDefaults.values = paragraphDefaults.values || {};
        ["font-family", "font-size"].forEach(function (name) {
          if (runDefaults.values[name] && !paragraphDefaults.values[name]) {
            paragraphDefaults.values[name] = runDefaults.values[name];
          }
        });
      }
    }

    var fontScheme = doc.themePart && doc.themePart.theme &&
      doc.themePart.theme.fontScheme;
    if (fontScheme) {
      ["majorFont", "minorFont"].forEach(function (name) {
        var font = fontScheme[name];
        if (font && font.latinTypeface) {
          font.latinTypeface = withFontFallback(font.latinTypeface);
        }
      });
    }

    var roots = [];
    if (doc.documentPart && doc.documentPart.body) {
      roots.push(doc.documentPart.body);
    }
    (doc.parts || []).forEach(function (part) {
      if (part && part.rootElement) {
        roots.push(part.rootElement);
      }
    });
    [doc.footnotesPart, doc.endnotesPart].forEach(function (part) {
      if (part && Array.isArray(part.notes)) {
        roots.push.apply(roots, part.notes);
      }
    });
    // A paragraph that names no style is in the default paragraph style.
    // docx-preview writes that style's run rules as ".docx p, p.<style> span",
    // so the text of such a paragraph matched only the docDefaults rule for
    // spans: body text in a pandoc document printed at 12 pt, not Normal's 10.
    // Naming the style gives the paragraph its class, and its runs the rule.
    var defaultParagraph = (styles || []).filter(function (style) {
      return style && style.target === "p" && style.isDefault && style.id;
    })[0];
    var xmlDocument = doc.documentPart && doc.documentPart._xmlDocument;
    var xmlRoot = xmlDocument && (xmlDocument.documentElement || xmlDocument.firstElementChild);
    var xmlBody = xmlRoot ? childNamed(xmlRoot, "body") : null;
    var modelBody = doc.documentPart && doc.documentPart.body;
    // Word leaves pairs unkerned unless w:kern supplies a size threshold.
    // Chrome's automatic kerning can pull a word onto the previous line.
    // Leave documents with explicit run or style thresholds alone.
    function hasKerning(part) {
      var root = partRoot(part);
      return root && root.getElementsByTagNameNS("*", "kern")[0];
    }
    if (modelBody && xmlBody && doc.parts && !doc.parts.some(function (part) {
      return part !== doc.numberingPart && hasKerning(part);
    })) {
      modelBody.cssStyle = modelBody.cssStyle || {};
      modelBody.cssStyle["font-kerning"] = "none";
      // Numbering run properties apply to the generated labels only.
      if (hasKerning(doc.numberingPart)) {
        (numberings || []).forEach(function (level) {
          level.rStyle["font-kerning"] = "auto";
        });
      }
    }
    stats.fixedTables = fixTableLayouts(modelBody, xmlBody);
    // The mark's size reaches only the paragraph's own font, and so its runs
    // keep theirs only when a docDefaults rule sizes every span.
    var styleById = {};
    (styles || []).forEach(function (style) {
      if (style && style.id && style.target === "p") {
        styleById[style.id] = style;
      }
    });
    var defaultSize = paragraphDefaults && paragraphDefaults.values
      ? parseFloat(paragraphDefaults.values["font-size"]) : NaN;
    var spansSized = !!(defaults && defaults.styles.some(function (entry) {
      return entry.target === "span" && entry.values && entry.values["font-size"];
    }));
    eachModelElement(roots, function (element) {
      if (element.type === "paragraph") {
        if (!element.styleName && defaultParagraph) {
          element.styleName = defaultParagraph.id;
        }
        if ((spansSized || isEmptyParagraph(element)) && applyMarkSize(element, styleById, defaultSize)) {
          stats.markSizes += 1;
        }
        if (element.cssStyle && element.cssStyle.hyphens === "auto" && !stats.autoHyphenation) {
          delete element.cssStyle.hyphens;
        }
        if (element.cssStyle && element.cssStyle["line-height"]) {
          element.cssStyle["line-height"] = wordLineHeight(element.cssStyle["line-height"]);
        }
        if (element.cssStyle && element.cssStyle["text-align"]) {
          element.cssStyle["text-align"] = logicalTextAlign(element.cssStyle["text-align"]);
        }
        markPageFields(element, stats);
      } else if (element.type === "run") {
        if (element.cssStyle && element.cssStyle["font-family"]) {
          element.cssStyle["font-family"] = resolveThemeFonts(element.cssStyle["font-family"], slots);
        }
        fixRun(element, stats);
        fixNoteReferenceRun(element, stats);
        markNoteReferences(element);
      } else if (element.type === "noBreakHyphen") {
        // The renderer otherwise emits an empty word-break opportunity.
        element.type = "text";
        element.text = "\u2011";
      } else if (element.type === "symbol") {
        fixSymbolElement(element, stats);
      } else if (element.type === "table" && fitAutoTable(element)) {
        stats.fittedTables += 1;
      }
    });
    // Every paragraph now names its style. docx-preview also writes the
    // default style's rules for every paragraph (".docx p"), where Word gives
    // a style only the styles it is based on and the document defaults, so
    // paragraphs in a style based on another style, and not on Normal, took
    // Normal's line spacing.
    // Styles based on the default style have its rules already, merged in.
    if (defaultParagraph) {
      defaultParagraph.isDefault = false;
    }

    var annotation = annotateBody(modelBody, xmlBody);
    stats.paragraphs = annotation.paragraphs;
    stats.paired = annotation.paired;
    stats.bidiVisualTables = annotation.bidiVisualTables;
    stats.borderedTables = annotation.borderedTables;
    stats.emptyMarkFonts = applyEmptyMarkFonts(modelBody, xmlBody, slots);
    stats.complexScriptRuns = complexScriptRuns(modelBody, xmlBody, partRoot(doc.stylesPart), slots,
      defaultParagraph && defaultParagraph.id);
    stats.autoSpacing = applyAutoSpacing(modelBody, xmlBody, partRoot(doc.stylesPart), partRoot(doc.settingsPart),
      defaultParagraph && defaultParagraph.id);
    stats.contextualSpacing = applyContextualSpacing(modelBody, xmlBody, partRoot(doc.stylesPart),
      defaultParagraph && defaultParagraph.id);
    var fixedHeadings = new Set();
    var rules = markPageBreakRules(modelBody, xmlBody, partRoot(doc.stylesPart),
      defaultParagraph && defaultParagraph.id, fixedHeadings);
    stats.widowControlOff = rules.widowOff;
    stats.keepLines = rules.keepLines;
    stats.keepNext = rules.keepNext;
    stats.floats = floatTextBoxes(modelBody, xmlBody);
    stats.reservedPictures = reserveVmlSpace(modelBody, xmlBody);
    var saved = markSavedPageStarts(modelBody, styles, fixedHeadings);
    stats.savedPageStarts = saved.marked;
    stats.droppedPageStarts = saved.dropped;
    stats.sectionPageBreaks = saved.sectionBreaks;
    stats.savedRows = markSavedRows(modelBody);
    markNotes(doc.footnotesPart);
    stats.customMarkNotes = customMarkNotes(xmlBody);
    if (stats.customMarkNotes.length) {
      var referenced = notesWithReferenceMark(partRoot(doc.footnotesPart));
      stats.numberedCustomMarkNotes = stats.customMarkNotes.filter(function (id) {
        return referenced.indexOf(id) >= 0;
      });
    }
    stats.sectionBreakParagraphs = hideSectionBreakParagraphs(doc.documentPart && doc.documentPart.body);
    stats.columnBreakPages = columnBreaksAsPages(doc.documentPart && doc.documentPart.body);
    stats.defaultPageSetups = fillDocumentPageSetup(doc.documentPart && doc.documentPart.body);
    stats.inheritedHeaders = inheritHeaderFooters(doc.documentPart && doc.documentPart.body);
    stats.titleSections = markTitleSections(doc.documentPart && doc.documentPart.body);
    stats.tabs = markTabs(roots, styles, numberings, numberingTabs(doc.numberingPart));
    var interval = parseFloat(doc.settingsPart && doc.settingsPart.settings && doc.settingsPart.settings.defaultTabStop);
    if (interval > 0) {
      stats.defaultTabStop = interval;
    }

    // keepOrigin kept the XML only for the pairing above.
    (doc.parts || []).forEach(function (part) {
      if (part) {
        delete part._xmlDocument;
      }
    });
    stats.palette = colorPalette(doc);
    var scheme = doc.themePart && doc.themePart.theme && doc.themePart.theme.colorScheme;
    stats.themeColors = scheme && scheme.colors && typeof scheme.colors === "object"
      ? Object.assign({}, scheme.colors) : {};
    return stats;
  }

  // Word lets the spaces of a justified line shrink to three quarters of
  // their width before it moves a word to the next line. CSS justification
  // only ever widens spaces, so LeanDoc put fewer words on most justified
  // lines than Word: the owner's 45-page survey ran to 47 pages. Each run of
  // a justified paragraph gets a negative word spacing of a quarter of its
  // own space: the browser then breaks lines where Word does, and
  // justification widens the spaces back to fill each line.
  var JUSTIFY_SPACE_SHRINK = 0.25;

  function justifiedWordSpacing(spaceWidth) {
    if (!(spaceWidth > 0)) {
      return 0;
    }
    return -Math.round(JUSTIFY_SPACE_SHRINK * spaceWidth * 1000) / 1000;
  }

  // Strict OOXML (Word's "Strict Open XML Document") names its parts and
  // elements in the purl.oclc.org namespaces and writes lengths with units
  // ("14.40pt"). docx-preview reads only the transitional names: it found no
  // styles, numbering or notes part in such a document and dropped every
  // paragraph and run property, so a paper saved as Strict lost its body
  // style's first-line indent, spacing, justification and tab stops. Its
  // parts are rewritten to the transitional form as the package opens.
  var STRICT_NAMESPACES = [
    ["http://purl.oclc.org/ooxml/officeDocument/relationships/extendedProperties",
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties"],
    ["http://purl.oclc.org/ooxml/officeDocument/relationships/customProperties",
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties"],
    ["http://purl.oclc.org/ooxml/officeDocument/relationships",
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships"],
    ["http://purl.oclc.org/ooxml/officeDocument/extendedProperties",
      "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"],
    ["http://purl.oclc.org/ooxml/officeDocument/customProperties",
      "http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"],
    ["http://purl.oclc.org/ooxml/officeDocument/docPropsVTypes",
      "http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"],
    ["http://purl.oclc.org/ooxml/officeDocument/sharedTypes",
      "http://schemas.openxmlformats.org/officeDocument/2006/sharedTypes"],
    ["http://purl.oclc.org/ooxml/officeDocument/math",
      "http://schemas.openxmlformats.org/officeDocument/2006/math"],
    ["http://purl.oclc.org/ooxml/wordprocessingml/main",
      "http://schemas.openxmlformats.org/wordprocessingml/2006/main"],
    ["http://purl.oclc.org/ooxml/drawingml/",
      "http://schemas.openxmlformats.org/drawingml/2006/"]
  ];
  var STRICT_MARK = "http://purl.oclc.org/ooxml/";
  var POINTS_PER_UNIT = { pt: 1, pc: 12, pi: 12, "in": 72, cm: 72 / 2.54, mm: 72 / 25.4 };
  // Strict lengths in the units transitional readers expect: half points for
  // font sizes and run positions, eighths of a point for a border's width,
  // points for a border's spacing, twips for everything else.
  var HALF_POINT_VALUES = { sz: true, szCs: true, kern: true, position: true };

  function transitionalLength(element, attribute, points) {
    if (attribute === "val" && HALF_POINT_VALUES[element]) {
      return Math.round(points * 2);
    }
    if (attribute === "sz") {
      return Math.round(points * 8);
    }
    if (attribute === "space" && element !== "cols") {
      return Math.round(points);
    }
    return Math.round(points * 20);
  }

  // A Strict namespace in a tag's attribute values (namespace declarations,
  // relationship types, a drawing's uri) in its transitional form. Text
  // between tags, and a relationship's Target, are kept as written: a
  // document whose text spelled a Strict namespace showed the transitional
  // one.
  function transitionalNamespaces(tag) {
    return tag.replace(/(\s([\w:.-]+)\s*=\s*)("[^"]*"|'[^']*')/g, function (whole, before, name, value) {
      if (name === "Target") {
        return whole;
      }
      STRICT_NAMESPACES.forEach(function (pair) {
        value = value.split(pair[0]).join(pair[1]);
      });
      return before + value;
    });
  }

  function transitionalXml(text) {
    if (typeof text !== "string" || text.indexOf(STRICT_MARK) < 0) {
      return text;
    }
    text = text.replace(/<[^<>]*purl\.oclc\.org[^<>]*>/g, transitionalNamespaces);
    return text.replace(/<w:([A-Za-z]+)(\s[^<>]*?)(\/?)>/g, function (tag, element, attributes, close) {
      if (!/="-?\d*\.?\d+(?:pt|pc|pi|in|cm|mm|%)"/.test(attributes)) {
        return tag;
      }
      attributes = attributes.replace(/(\sw:)([A-Za-z]+)="(-?\d*\.?\d+)(pt|pc|pi|in|cm|mm|%)"/g,
        function (whole, prefix, attribute, number, unit) {
          var value = parseFloat(number);
          if (unit === "%") {
            // Table and cell widths count fiftieths of a percent; a text
            // scale counts whole percent.
            return prefix + attribute + '="' + Math.round(attribute === "w" ? value * 50 : value) + '"';
          }
          return prefix + attribute + '="' + transitionalLength(element, attribute, value * POINTS_PER_UNIT[unit]) + '"';
        });
      return "<w:" + element + attributes + close + ">";
    });
  }

  // A JSZip package as docx-preview opens it: a Strict one's XML parts are
  // replaced by their transitional form; any other is left as it is.
  function transitionalPackage(zip) {
    var rels = zip && zip.files && zip.files["_rels/.rels"];
    if (!rels) {
      return Promise.resolve(zip);
    }
    return rels.async("string").then(function (text) {
      if (text.indexOf(STRICT_MARK) < 0) {
        return zip;
      }
      var names = Object.keys(zip.files).filter(function (name) {
        return !zip.files[name].dir && /\.(xml|rels)$/i.test(name);
      });
      return Promise.all(names.map(function (name) {
        return zip.files[name].async("string").then(function (part) {
          var converted = transitionalXml(part);
          if (converted !== part) {
            zip.file(name, converted);
          }
        });
      })).then(function () {
        return zip;
      });
    });
  }

  return Object.freeze({
    SYMBOL: SYMBOL,
    WINGDINGS: WINGDINGS,
    SYMBOL_FONT_STACK: SYMBOL_FONT_STACK,
    symbolFontKey: symbolFontKey,
    hasPrivateUse: hasPrivateUse,
    mapSymbolText: mapSymbolText,
    mapBulletText: mapBulletText,
    withFontFallback: withFontFallback,
    standInSpacing: standInSpacing,
    monoAdvance: monoAdvance,
    logicalTextAlign: logicalTextAlign,
    mapNumberFormat: mapNumberFormat,
    classifyHref: classifyHref,
    fillPageFields: fillPageFields,
    PAGE_FIELD_START: PAGE_FIELD_START,
    PAGE_FIELD_END: PAGE_FIELD_END,
    NOTE_REFERENCE_ANCHOR: NOTE_REFERENCE_ANCHOR,
    NOTE_ANCHOR: NOTE_ANCHOR,
    SAVED_PAGE_START: SAVED_PAGE_START,
    SAVED_LINE: SAVED_LINE,
    SAVED_CELL: SAVED_CELL,
    normalizeText: normalizeText,
    annotateBody: annotateBody,
    guardResources: guardResources,
    EMPTY_IMAGE: EMPTY_IMAGE,
    coreParagraphIndexes: coreParagraphIndexes,
    JUSTIFY_SPACE_SHRINK: JUSTIFY_SPACE_SHRINK,
    markPageBreakRules: markPageBreakRules,
    justifiedWordSpacing: justifiedWordSpacing,
    SINGLE_LINE: SINGLE_LINE,
    wordSingleLine: wordSingleLine,
    TITLE_SECTION: TITLE_SECTION,
    markTitleSections: markTitleSections,
    colorPalette: colorPalette,
    darkPageColor: darkPageColor,
    PAGE_COLOR_PREFIX: PAGE_COLOR_PREFIX,
    FLOAT_CLASS: FLOAT_CLASS,
    floatTextBoxes: floatTextBoxes,
    inheritHeaderFooters: inheritHeaderFooters,
    customMarkNotes: customMarkNotes,
    notesWithReferenceMark: notesWithReferenceMark,
    TAB_CLASS: TAB_CLASS,
    markTabs: markTabs,
    numberingTabs: numberingTabs,
    parseTabStops: parseTabStops,
    transitionalXml: transitionalXml,
    transitionalPackage: transitionalPackage,
    prepareModel: prepareModel
  });
}));
