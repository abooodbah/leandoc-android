// LeanDoc's equations: Office Math (OMML) drawn as MathML by the web view.
// The reader loads this file only for a document whose report counts
// equations, so a document without one never runs or even fetches it.
//
// The core (src/core/Word.cpp) moves every equation this file can draw into
// a carrier run of the sanitized package:
//
//   <w:r><w:rPr><w:rStyle w:val="LeanDocEquation<k>"/></w:rPr>
//     <mc:AlternateContent><mc:Choice Requires="ldmath">(the m:oMath or
//     m:oMathPara)</mc:Choice><mc:Fallback><w:t>[Equation]</w:t></mc:Fallback>
//     </mc:AlternateContent></w:r>
//
// docx-preview reads only the fallback, so it draws "[Equation]" and never
// sees the equation itself. prepare() finds each carrier in the part's XML by
// its number <k>, converts the equation into a plain tree, and turns the
// carrier's run in docx-preview's model into a placeholder. place() swaps each
// rendered placeholder for MathML built from the tree, before the pages are
// laid out, so an equation takes its real height. If anything here fails, the
// placeholder keeps its "[Equation]" text and the rest of the document
// renders as usual.
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.LeanDocMath = api;
  }
}(this, function () {
  "use strict";

  var MATHML = "http://www.w3.org/1998/Math/MathML";
  var M_NAMESPACES = ["http://schemas.openxmlformats.org/officeDocument/2006/math",
    "http://purl.oclc.org/ooxml/officeDocument/math"];
  var W_NAMESPACES = ["http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "http://purl.oclc.org/ooxml/wordprocessingml/main"];
  var CARRIER_STYLE = /^LeanDocEquation(\d+)$/;
  var PLACEHOLDER_PREFIX = "ld-math-";

  function isM(element) {
    return !!element && M_NAMESPACES.indexOf(element.namespaceURI) >= 0;
  }

  function isW(element) {
    return !!element && W_NAMESPACES.indexOf(element.namespaceURI) >= 0;
  }

  function elementChildren(element) {
    var result = [];
    for (var node = element ? element.firstChild : null; node; node = node.nextSibling) {
      if (node.nodeType === 1) {
        result.push(node);
      }
    }
    return result;
  }

  function mChild(element, localName) {
    var children = elementChildren(element);
    for (var index = 0; index < children.length; index += 1) {
      if (isM(children[index]) && children[index].localName === localName) {
        return children[index];
      }
    }
    return null;
  }

  function mChildren(element, localName) {
    return elementChildren(element).filter(function (child) {
      return isM(child) && child.localName === localName;
    });
  }

  function wChild(element, localName) {
    var children = elementChildren(element);
    for (var index = 0; index < children.length; index += 1) {
      if (isW(children[index]) && children[index].localName === localName) {
        return children[index];
      }
    }
    return null;
  }

  // m:val, or a plain val, as OMML writers differ.
  function valueOf(element) {
    if (!element || !element.attributes) {
      return null;
    }
    for (var index = 0; index < element.attributes.length; index += 1) {
      var attribute = element.attributes[index];
      if ((attribute.localName || attribute.name) === "val") {
        return attribute.value;
      }
    }
    return null;
  }

  // A property of an OMML object, read from its <name>Pr element: the m:val
  // of the property's element, or undefined when the property is not set.
  function property(element, name) {
    var properties = mChild(element, element.localName + "Pr");
    var found = properties ? mChild(properties, name) : null;
    if (!found) {
      return undefined;
    }
    var value = valueOf(found);
    return value === null ? "" : value;
  }

  // An on/off property: present without a value, or with 1, on, or true.
  function flag(element, name, fallback) {
    var value = property(element, name);
    if (value === undefined) {
      return !!fallback;
    }
    return value === "" || /^(1|on|true)$/i.test(value);
  }

  // A character property. An empty m:val means no character (a delimiter
  // without its closing bracket); a missing property means the default.
  function character(element, name, fallback) {
    var value = property(element, name);
    if (value === undefined) {
      return fallback;
    }
    var properties = mChild(element, element.localName + "Pr");
    var found = properties ? mChild(properties, name) : null;
    return found && valueOf(found) === null ? fallback : value;
  }

  // Trees: { tag, attrs, style, text, children }. Tags are MathML unless
  // html is set. Plain objects, so a parsed document keeps them through
  // structuredClone, and LeanDocFixups.colorPalette finds their colours.
  function node(tag, children, attrs, style) {
    var result = { tag: tag, children: children || [] };
    if (attrs) {
      result.attrs = attrs;
    }
    if (style) {
      result.style = style;
    }
    return result;
  }

  function token(tag, text, attrs, style) {
    var result = { tag: tag, text: text };
    if (attrs) {
      result.attrs = attrs;
    }
    if (style) {
      result.style = style;
    }
    return result;
  }

  function row(children) {
    return children.length === 1 ? children[0] : node("mrow", children);
  }

  // Characters an OMML run sets as operators. Brackets typed into a run do
  // not stretch in Word.
  var NON_STRETCHY = /^[()[\]{}|\u2016\u2308-\u230b\u27e8\u27e9]$/;
  var UPRIGHT_GREEK = /^[\u0391-\u03a9]$/;
  var LETTER = /^\p{L}$/u;
  var MARK = /^\p{M}$/u;
  var DIGITS = /^[0-9]+(?:\.[0-9]+)?/;

  // m:scr, as the Unicode mathematical letters it draws: [capital A,
  // small a, digit 0] offsets, and the letters that sit elsewhere.
  var SCRIPTS = {
    "script": [0x1d49c, 0x1d4b6, 0, { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112,
      M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 }],
    "fraktur": [0x1d504, 0x1d51e, 0, { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 }],
    "double-struck": [0x1d538, 0x1d552, 0x1d7d8, { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a,
      R: 0x211d, Z: 0x2124 }],
    "sans-serif": [0x1d5a0, 0x1d5ba, 0x1d7e2, {}],
    "monospace": [0x1d670, 0x1d68a, 0x1d7f6, {}]
  };

  function scriptCharacter(char, script) {
    var table = SCRIPTS[script];
    if (!table) {
      return char;
    }
    if (table[3][char]) {
      return String.fromCodePoint(table[3][char]);
    }
    var code = char.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      return String.fromCodePoint(table[0] + code - 65);
    }
    if (code >= 97 && code <= 122) {
      return String.fromCodePoint(table[1] + code - 97);
    }
    if (code >= 48 && code <= 57 && table[2]) {
      return String.fromCodePoint(table[2] + code - 48);
    }
    return char;
  }

  // The look of a run: m:sty, m:scr, m:nor, and from w:rPr the colour, size,
  // and weight.
  function runStyle(run) {
    var result = { sty: null, script: null, normal: false, style: null, lineBreak: false };
    var mathProperties = mChild(run, "rPr");
    if (mathProperties) {
      var sty = mChild(mathProperties, "sty");
      result.sty = sty ? valueOf(sty) : null;
      var scr = mChild(mathProperties, "scr");
      result.script = scr ? valueOf(scr) : null;
      var nor = mChild(mathProperties, "nor");
      result.normal = !!nor && !/^(0|off|false)$/i.test(valueOf(nor) || "");
      result.lineBreak = !!mChild(mathProperties, "brk");
    }
    var wordProperties = wChild(run, "rPr");
    if (wordProperties) {
      var style = {};
      var color = wChild(wordProperties, "color");
      var colorValue = color ? valueOf(color) : null;
      if (colorValue && /^[0-9a-f]{6}$/i.test(colorValue)) {
        style.color = "#" + colorValue.toLowerCase();
      }
      var size = wChild(wordProperties, "sz");
      var points = size ? parseFloat(valueOf(size)) / 2 : NaN;
      if (points > 0 && points < 1000) {
        style["font-size"] = points + "pt";
      }
      var bold = wChild(wordProperties, "b");
      if (bold && !/^(0|off|false)$/i.test(valueOf(bold) || "")) {
        style["font-weight"] = "bold";
      }
      result.style = Object.keys(style).length ? style : null;
    }
    if (result.sty === "b" || result.sty === "bi") {
      result.style = Object.assign({}, result.style || {}, { "font-weight": "bold" });
    }
    return result;
  }

  function withStyle(style) {
    return style ? Object.assign({}, style) : undefined;
  }

  // The text of a run, as MathML tokens: digits as numbers, letters as
  // identifiers (italic one by one, upright as a word for m:sty="p" or in a
  // function name), and every other character as an operator.
  function runTokens(text, look, context) {
    if (look.normal) {
      return text ? [token("mtext", text, null, withStyle(look.style))] : [];
    }
    var chars = Array.from(text);
    var tokens = [];
    var upright = look.sty === "p" || look.sty === "b" || context.functionName;
    var index = 0;
    while (index < chars.length) {
      var char = chars[index];
      var digits = !look.script && /[0-9]/.test(char) ? DIGITS.exec(chars.slice(index, index + 64).join("")) : null;
      if (digits) {
        tokens.push(token("mn", digits[0], null, withStyle(look.style)));
        index += Array.from(digits[0]).length;
        continue;
      }
      if (/\s/.test(char)) {
        tokens.push({ tag: "mspace", attrs: { width: "0.2222em" } });
        index += 1;
        continue;
      }
      if (LETTER.test(char) || (look.script && /[0-9]/.test(char))) {
        var end = index + 1;
        // A letter keeps the combining marks that follow it.
        while (end < chars.length && MARK.test(chars[end])) {
          end += 1;
        }
        if (upright && !look.script) {
          while (end < chars.length && (LETTER.test(chars[end]) || MARK.test(chars[end]))) {
            end += 1;
          }
        }
        var word = chars.slice(index, end).map(function (letter) {
          return look.script ? scriptCharacter(letter, look.script) : letter;
        }).join("");
        var attrs = upright || look.script || UPRIGHT_GREEK.test(word) ? { mathvariant: "normal" } : null;
        tokens.push(token("mi", word, attrs, withStyle(look.style)));
        index = end;
        continue;
      }
      var operatorAttrs = NON_STRETCHY.test(char) ? { stretchy: "false" } : null;
      tokens.push(token("mo", char, operatorAttrs, withStyle(look.style)));
      index += 1;
    }
    return tokens;
  }

  // The text a run holds. A deleted run (w:delText) is gone once tracked
  // changes are accepted.
  function runText(run) {
    var text = "";
    elementChildren(run).forEach(function (child) {
      var name = child.localName;
      if (name === "t" && (isM(child) || isW(child))) {
        text += child.textContent;
      } else if (isW(child) && (name === "tab" || name === "br" || name === "cr")) {
        text += " ";
      } else if (isW(child) && name === "noBreakHyphen") {
        text += "\u2011";
      } else if (isW(child) && name === "sym") {
        text += symbolText(child);
      }
    });
    return text;
  }

  // A w:sym character (Symbol, Wingdings) as the Unicode character it
  // shows, by the reader's own table when the page has it.
  function symbolText(sym) {
    var code = parseInt(attributeNamed(sym, "char") || "", 16);
    if (!(code > 0)) {
      return "";
    }
    var raw = String.fromCharCode(code < 0xf000 ? code + 0xf000 : code);
    var fixups = typeof window !== "undefined" ? window.LeanDocFixups : null;
    if (fixups && fixups.mapSymbolText && fixups.symbolFontKey) {
      return fixups.mapSymbolText(raw, fixups.symbolFontKey(attributeNamed(sym, "font") || "")).text;
    }
    return String.fromCharCode(raw.charCodeAt(0) - 0xf000);
  }

  function attributeNamed(element, localName) {
    for (var index = 0; index < element.attributes.length; index += 1) {
      var attribute = element.attributes[index];
      if ((attribute.localName || attribute.name) === localName) {
        return attribute.value;
      }
    }
    return null;
  }

  // Elements whose content is drawn as if they were not there.
  var W_CONTAINERS = /^(ins|moveTo|smartTag|customXml|hyperlink|sdtContent|fldSimple)$/;

  // At most this many tokens and objects in one equation. A larger one is
  // not drawn: it keeps its marker, and the reader counts it in the
  // fidelity bar. The recursion depth needs no bound of its own: the core
  // refuses XML nested deeper than its limit.
  var MAXIMUM_NODES = 20000;

  function spend(context, count) {
    context.budget.left -= count;
    if (context.budget.left < 0) {
      throw new Error("The equation is too large to draw.");
    }
  }

  function append(target, items) {
    for (var index = 0; index < items.length; index += 1) {
      target.push(items[index]);
    }
  }

  // The content of an argument (m:e, m:num, m:sub, ...) or of m:oMath, as a
  // list of trees.
  function content(element, context) {
    var result = [];
    elementChildren(element).forEach(function (child) {
      var name = child.localName;
      if (isM(child)) {
        if (/Pr$/.test(name)) {
          return;
        }
        if (name === "r") {
          var look = runStyle(child);
          if (look.lineBreak && context.lines && result.length) {
            context.lines.push(result.splice(0, result.length));
          }
          var text = runText(child);
          spend(context, text.length);
          append(result, runTokens(text, look, context));
          return;
        }
        spend(context, 1);
        var converted = convertObject(child, context);
        if (converted) {
          result.push(converted);
        }
        return;
      }
      if (isW(child)) {
        if (name === "r") {
          // A text run inside an equation is plain text, as in Word.
          var plain = runText(child);
          spend(context, 1);
          if (plain) {
            result.push(token("mtext", plain, null, withStyle(runStyle(child).style)));
          }
        } else if (W_CONTAINERS.test(name)) {
          append(result, content(child, context));
        } else if (name === "sdt") {
          var inner = wChild(child, "sdtContent");
          if (inner) {
            append(result, content(inner, context));
          }
        }
        // w:del, w:moveFrom, and place markers draw nothing.
      }
    });
    return result;
  }

  function argument(element, name, context) {
    var found = mChild(element, name);
    return row(found ? content(found, context) : []);
  }

  function hasContent(element, name) {
    var found = mChild(element, name);
    return !!found && elementChildren(found).some(function (child) {
      return !(isM(child) && /Pr$/.test(child.localName));
    });
  }

  function operator(char, attrs) {
    return token("mo", char, attrs || null);
  }

  // Combining accents drawn above a base, as the spacing characters MathML
  // places there.
  var ACCENTS = {
    "\u0300": "`", "\u0301": "\u00b4", "\u0302": "\u02c6", "\u0303": "\u02dc", "\u0304": "\u00af",
    "\u0305": "\u00af", "\u0306": "\u02d8", "\u0307": "\u02d9", "\u0308": "\u00a8", "\u030a": "\u02da",
    "\u030c": "\u02c7", "\u20d0": "\u21bc", "\u20d1": "\u21c0", "\u20d6": "\u2190", "\u20d7": "\u2192",
    "\u20e1": "\u2194", "\u20db": "\u22ef"
  };
  var STRETCHY_ACCENTS = /^[\u2190-\u21ff\u23b4\u23b5\u23dc-\u23e1\u00af\u203e]$/;

  var INTEGRALS = /^[\u222b-\u2233\u2a0b-\u2a1c]$/;

  function equationArray(element, context) {
    // Rows of an equation array, each cut at its alignment marks (&) into
    // cells that alternate right and left alignment, as Word aligns them.
    var rows = mChildren(element, "e").map(function (entry) {
      var cells = [[]];
      content(entry, context).forEach(function (item) {
        if (item.tag === "mo" && item.text === "&") {
          cells.push([]);
        } else {
          cells[cells.length - 1].push(item);
        }
      });
      return cells;
    });
    var aligned = rows.some(function (cells) {
      return cells.length > 1;
    });
    return node("mtable", rows.map(function (cells) {
      return node("mtr", cells.map(function (cell, index) {
        var align = !aligned ? "center" : index % 2 === 0 ? "right" : "left";
        return node("mtd", [row(cell)], { columnalign: align }, { "text-align": align });
      }));
    }), { displaystyle: "true" }, { "border-spacing": "0 0.25em" });
  }

  function matrix(element, context) {
    var properties = mChild(element, "mPr");
    var aligns = [];
    var columns = properties ? mChild(properties, "mcs") : null;
    mChildren(columns, "mc").forEach(function (column) {
      var columnProperties = mChild(column, "mcPr");
      var count = columnProperties ? parseInt(valueOf(mChild(columnProperties, "count")) || "1", 10) : 1;
      var justification = columnProperties ? valueOf(mChild(columnProperties, "mcJc")) : null;
      for (var index = 0; index < Math.min(Math.max(count, 1), 64); index += 1) {
        aligns.push(/^(left|right)$/.test(justification || "") ? justification : "center");
      }
    });
    return node("mtable", mChildren(element, "mr").map(function (matrixRow) {
      return node("mtr", mChildren(matrixRow, "e").map(function (cell, index) {
        var align = aligns[index] || "center";
        return node("mtd", [row(content(cell, context))], { columnalign: align }, { "text-align": align });
      }));
    }));
  }

  function nary(element, context) {
    var char = character(element, "chr", "\u222b");
    var location = property(element, "limLoc");
    if (location === undefined) {
      location = INTEGRALS.test(char) ? context.integralLimits : context.naryLimits;
    }
    var sub = !flag(element, "subHide") && hasContent(element, "sub") ? argument(element, "sub", context) : null;
    var sup = !flag(element, "supHide") && hasContent(element, "sup") ? argument(element, "sup", context) : null;
    var symbol = operator(char || "\u222b", { largeop: "true", movablelimits: "false" });
    var under = location === "subSup" ? "msub" : "munder";
    var over = location === "subSup" ? "msup" : "mover";
    var both = location === "subSup" ? "msubsup" : "munderover";
    var head = sub && sup ? node(both, [symbol, sub, sup])
      : sub ? node(under, [symbol, sub])
        : sup ? node(over, [symbol, sup])
          : symbol;
    return node("mrow", [head, argument(element, "e", context)]);
  }

  function delimiter(element, context) {
    var stretchy = flag(element, "grow", true) ? "true" : "false";
    var begin = character(element, "begChr", "(");
    var separator = character(element, "sepChr", "|");
    var end = character(element, "endChr", ")");
    var children = [];
    if (begin) {
      children.push(operator(begin, { fence: "true", form: "prefix", stretchy: stretchy, symmetric: "true" }));
    }
    mChildren(element, "e").forEach(function (entry, index) {
      if (index > 0 && separator) {
        children.push(operator(separator, { separator: "true", stretchy: stretchy, symmetric: "true" }));
      }
      children.push(row(content(entry, context)));
    });
    if (end) {
      children.push(operator(end, { fence: "true", form: "postfix", stretchy: stretchy, symmetric: "true" }));
    }
    return node("mrow", children);
  }

  // A line above or below the base (m:bar), and the box around it
  // (m:borderBox), are CSS borders: they need no stretchy character, so they
  // span the base with any font.
  var RULE = "0.06em solid currentColor";

  function borderBox(element, context) {
    var style = { padding: "0.1em 0.15em" };
    [["hideTop", "border-top"], ["hideBot", "border-bottom"], ["hideLeft", "border-left"],
      ["hideRight", "border-right"]].forEach(function (pair) {
      if (!flag(element, pair[0])) {
        style[pair[1]] = RULE;
      }
    });
    var strikes = [];
    if (flag(element, "strikeH")) {
      strikes.push("linear-gradient(to bottom, transparent calc(50% - 0.03em), currentColor calc(50% - 0.03em), currentColor calc(50% + 0.03em), transparent calc(50% + 0.03em))");
    }
    if (flag(element, "strikeV")) {
      strikes.push("linear-gradient(to right, transparent calc(50% - 0.03em), currentColor calc(50% - 0.03em), currentColor calc(50% + 0.03em), transparent calc(50% + 0.03em))");
    }
    if (flag(element, "strikeBLTR")) {
      strikes.push("linear-gradient(to top left, transparent calc(50% - 0.04em), currentColor calc(50% - 0.04em), currentColor calc(50% + 0.04em), transparent calc(50% + 0.04em))");
    }
    if (flag(element, "strikeTLBR")) {
      strikes.push("linear-gradient(to top right, transparent calc(50% - 0.04em), currentColor calc(50% - 0.04em), currentColor calc(50% + 0.04em), transparent calc(50% + 0.04em))");
    }
    if (strikes.length) {
      style["background-image"] = strikes.join(", ");
    }
    return node("mrow", [argument(element, "e", context)], null, style);
  }

  function phantom(element, context) {
    var base = argument(element, "e", context);
    var shown = flag(element, "show", true);
    var inner = shown ? base : node("mphantom", [base]);
    var attrs = {};
    if (flag(element, "zeroWid")) {
      attrs.width = "0";
    }
    if (flag(element, "zeroAsc")) {
      attrs.height = "0";
    }
    if (flag(element, "zeroDesc")) {
      attrs.depth = "0";
    }
    return Object.keys(attrs).length ? node("mpadded", [inner], attrs) : inner;
  }

  // One OMML object, or null for one that draws nothing. A line break
  // (m:brk) counts only between the top-level parts of a display equation.
  function convertObject(element, outer) {
    var context = outer.lines ? Object.assign({}, outer, { lines: null }) : outer;
    var name = element.localName;
    switch (name) {
      case "acc": {
        var accent = character(element, "chr", "\u0302") || "\u0302";
        var shown = ACCENTS[accent] || accent;
        return node("mover", [argument(element, "e", context),
          operator(shown, { accent: "true", stretchy: STRETCHY_ACCENTS.test(shown) ? "true" : "false" })],
        { accent: "true" });
      }
      case "bar": {
        var top = property(element, "pos") === "top";
        return node("mrow", [argument(element, "e", context)], null,
          top ? { "border-top": RULE, "padding-top": "0.08em" } : { "border-bottom": RULE, "padding-bottom": "0.08em" });
      }
      case "borderBox":
        return borderBox(element, context);
      case "box":
        return node("mrow", [argument(element, "e", context)]);
      case "d":
        return delimiter(element, context);
      case "eqArr":
        return equationArray(element, context);
      case "f": {
        var type = property(element, "type");
        var numerator = argument(element, "num", context);
        var denominator = argument(element, "den", context);
        if (type === "lin" || type === "skw") {
          return node("mrow", [numerator, operator("/", { stretchy: "false" }), denominator]);
        }
        return node("mfrac", [numerator, denominator], type === "noBar" ? { linethickness: "0" } : null);
      }
      case "func": {
        var nameContext = Object.assign({}, context, { functionName: true, lines: null });
        var functionName = mChild(element, "fName");
        return node("mrow", [row(functionName ? content(functionName, nameContext) : []),
          { tag: "mspace", attrs: { width: "0.1667em" } }, argument(element, "e", context)]);
      }
      case "groupChr": {
        var group = character(element, "chr", "\u23df") || "\u23df";
        var above = property(element, "pos") === "top";
        return node(above ? "mover" : "munder", [argument(element, "e", context),
          operator(group, { stretchy: "true" })]);
      }
      case "limLow":
        return node("munder", [argument(element, "e", context), argument(element, "lim", context)]);
      case "limUpp":
        return node("mover", [argument(element, "e", context), argument(element, "lim", context)]);
      case "m":
        return matrix(element, context);
      case "nary":
        return nary(element, context);
      case "phant":
        return phantom(element, context);
      case "rad": {
        var base = argument(element, "e", context);
        if (flag(element, "degHide") || !hasContent(element, "deg")) {
          return node("msqrt", [base]);
        }
        return node("mroot", [base, argument(element, "deg", context)]);
      }
      case "sPre":
        return node("mmultiscripts", [argument(element, "e", context), node("mprescripts"),
          argument(element, "sub", context), argument(element, "sup", context)]);
      case "sSub":
        return node("msub", [argument(element, "e", context), argument(element, "sub", context)]);
      case "sSup":
        return node("msup", [argument(element, "e", context), argument(element, "sup", context)]);
      case "sSubSup":
        return node("msubsup", [argument(element, "e", context), argument(element, "sub", context),
          argument(element, "sup", context)]);
      case "oMath":
        return row(content(element, context));
      default:
        // An argument element out of place (m:e directly in m:oMath, say):
        // its content still shows.
        return /^(e|num|den|sub|sup|deg|lim|fName)$/.test(name) ? row(content(element, context)) : null;
    }
  }

  // Equations in a paragraph of their own (m:oMathPara) are display maths:
  // full-size fractions and limits, one equation per line, aligned by
  // m:jc (m:defJc in the document's maths settings, else centred).
  var JUSTIFICATION = { left: "left", right: "right", center: "center", centerGroup: "center" };

  function mathElement(children, display) {
    return node("math", children, display ? { displaystyle: "true" } : null);
  }

  function convertEquation(element, settings) {
    var context = {
      budget: { left: MAXIMUM_NODES },
      integralLimits: settings.integralLimits || "subSup",
      naryLimits: settings.naryLimits || "undOvr",
      functionName: false,
      lines: null
    };
    if (element.localName !== "oMathPara") {
      return mathElement(content(element, context), false);
    }
    var paragraphProperties = mChild(element, "oMathParaPr");
    var jc = paragraphProperties ? valueOf(mChild(paragraphProperties, "jc")) : null;
    var lineTrees = [];
    mChildren(element, "oMath").forEach(function (equation) {
      var broken = [];
      var lineContext = Object.assign({}, context, { lines: broken });
      var last = content(equation, lineContext);
      broken.concat([last]).forEach(function (line) {
        if (lineTrees.length) {
          lineTrees.push({ tag: "br", html: true });
        }
        lineTrees.push(mathElement(line, true));
      });
    });
    var result = node("span", lineTrees, { "class": "ld-math-para" });
    result.html = true;
    result.align = JUSTIFICATION[jc || settings.justification] || "center";
    return result;
  }

  // m:mathPr in the settings part: where limits go and how display maths is
  // aligned when an equation does not say.
  function readSettings(doc) {
    var settings = {};
    var part = doc && doc.settingsPart;
    var xml = part && part._xmlDocument;
    var rootElement = xml && (xml.documentElement || xml.firstElementChild);
    var properties = null;
    elementChildren(rootElement).forEach(function (child) {
      if (isM(child) && child.localName === "mathPr") {
        properties = child;
      }
    });
    if (properties) {
      settings.integralLimits = valueOf(mChild(properties, "intLim")) || undefined;
      settings.naryLimits = valueOf(mChild(properties, "naryLim")) || undefined;
      settings.justification = valueOf(mChild(properties, "defJc")) || undefined;
    }
    return settings;
  }

  // A carrier's style sits in the w:rPr of a w:r that no equation holds.
  // The core writes no other; one inside an equation, which a document
  // could hold, never names a carrier.
  function isCarrierStyle(rStyle) {
    var properties = rStyle.parentNode;
    var run = properties && properties.parentNode;
    if (!isW(properties) || properties.localName !== "rPr" || !isW(run) || run.localName !== "r") {
      return false;
    }
    for (var ancestor = run.parentNode; ancestor && ancestor.nodeType === 1; ancestor = ancestor.parentNode) {
      if (isM(ancestor) && (ancestor.localName === "oMath" || ancestor.localName === "oMathPara")) {
        return false;
      }
    }
    return true;
  }

  function carrierEquation(rStyle) {
    var runProperties = rStyle.parentNode;
    var run = runProperties && runProperties.parentNode;
    var alternate = null;
    elementChildren(run).forEach(function (child) {
      if (child.localName === "AlternateContent") {
        alternate = child;
      }
    });
    var choice = elementChildren(alternate).filter(function (child) {
      return child.localName === "Choice";
    })[0];
    return elementChildren(choice).filter(function (child) {
      return isM(child) && (child.localName === "oMath" || child.localName === "oMathPara");
    })[0] || null;
  }

  function modelRoots(part) {
    var roots = [];
    if (part.body) {
      roots.push(part.body);
    }
    if (part.rootElement) {
      roots.push(part.rootElement);
    }
    (Array.isArray(part.notes) ? part.notes : []).forEach(function (note) {
      roots.push(note);
    });
    return roots;
  }

  // A paragraph that holds nothing but one display equation takes the
  // equation's alignment, as Word sets it.
  function alignParagraph(paragraph, run, align) {
    if (!paragraph || paragraph.type !== "paragraph") {
      return;
    }
    var alone = (paragraph.children || []).every(function (child) {
      return child === run || !child || (child.type !== "run" && child.type !== "hyperlink") ||
        (child.type === "run" && !(child.children || []).some(function (item) {
          return item && item.type === "text" && /\S/.test(item.text || "");
        }));
    });
    if (alone) {
      paragraph.cssStyle = Object.assign({}, paragraph.cssStyle || {}, { "text-align": align });
    }
  }

  // Finds the carriers in every part docx-preview parsed (their XML is kept
  // by keepOrigin until LeanDocFixups.prepareModel drops it), converts each
  // equation, and turns its run into a placeholder that renders as
  // <span id="ld-math-<n>">[Equation]</span>. Returns the trees, by <n>.
  function prepare(doc) {
    var trees = [];
    var settings = readSettings(doc);
    (doc && Array.isArray(doc.parts) ? doc.parts : []).forEach(function (part) {
      var xml = part && part._xmlDocument;
      if (!xml || !xml.getElementsByTagNameNS) {
        return;
      }
      var equations = {};
      var found = false;
      W_NAMESPACES.forEach(function (namespace) {
        Array.prototype.forEach.call(xml.getElementsByTagNameNS(namespace, "rStyle"), function (rStyle) {
          var match = CARRIER_STYLE.exec(valueOf(rStyle) || "");
          if (match && !(match[1] in equations) && isCarrierStyle(rStyle)) {
            equations[match[1]] = carrierEquation(rStyle);
            found = true;
          }
        });
      });
      if (!found) {
        return;
      }
      var stack = modelRoots(part).map(function (item) {
        return { element: item, parent: null };
      });
      while (stack.length) {
        var entry = stack.pop();
        var element = entry.element;
        if (!element || typeof element !== "object") {
          continue;
        }
        var match = element.type === "run" && typeof element.styleName === "string"
          ? CARRIER_STYLE.exec(element.styleName) : null;
        if (match && equations[match[1]]) {
          var tree = null;
          try {
            tree = convertEquation(equations[match[1]], settings);
          } catch (_error) {
            tree = null;
          }
          if (tree) {
            element.styleName = null;
            element.id = PLACEHOLDER_PREFIX + trees.length;
            element.ldMath = tree;
            if (tree.align) {
              alignParagraph(entry.parent, element, tree.align);
            }
            trees.push(tree);
          }
          continue;
        }
        (Array.isArray(element.children) ? element.children : []).forEach(function (child) {
          stack.push({ element: child, parent: element });
        });
      }
    });
    return trees;
  }

  function build(tree, documentObject) {
    if (typeof tree.text === "string" && tree.tag !== "br") {
      var tokenElement = documentObject.createElementNS(MATHML, tree.tag);
      tokenElement.textContent = tree.text;
      applyAttributes(tokenElement, tree);
      return tokenElement;
    }
    var element = tree.html ? documentObject.createElement(tree.tag) : documentObject.createElementNS(MATHML, tree.tag);
    applyAttributes(element, tree);
    (tree.children || []).forEach(function (child) {
      element.appendChild(build(child, documentObject));
    });
    return element;
  }

  function applyAttributes(element, tree) {
    Object.keys(tree.attrs || {}).forEach(function (name) {
      element.setAttribute(name, tree.attrs[name]);
    });
    Object.keys(tree.style || {}).forEach(function (name) {
      element.style.setProperty(name, tree.style[name]);
    });
  }

  // Replaces every placeholder in freshly rendered nodes with its equation.
  // Returns how many were drawn.
  function place(nodes, trees, documentObject) {
    var drawn = 0;
    var target = documentObject || (typeof document !== "undefined" ? document : null);
    if (!target || !trees || !trees.length) {
      return 0;
    }
    (nodes || []).forEach(function (rendered) {
      if (!rendered || !rendered.querySelectorAll) {
        return;
      }
      var placeholders = rendered.querySelectorAll("span[id^=\"" + PLACEHOLDER_PREFIX + "\"]");
      Array.prototype.forEach.call(placeholders, function (placeholder) {
        var tree = trees[Number(placeholder.id.slice(PLACEHOLDER_PREFIX.length))];
        if (!tree || !placeholder.parentNode) {
          return;
        }
        try {
          placeholder.parentNode.replaceChild(build(tree, target), placeholder);
          drawn += 1;
        } catch (_error) {
          // The placeholder keeps its "[Equation]" text.
        }
      });
    });
    return drawn;
  }

  // The text to copy for a selection that holds part of an equation, or
  // null when it holds none. A web view copies MathML as one line per token,
  // in the italic letters it draws; this copies an equation as the
  // characters it holds, as find reads them, each block and line break on a
  // line of its own, and leaves out what the document hides.
  var BLOCK = /^(P|LI|TR|DIV|TABLE|SECTION|ARTICLE|HEADER|FOOTER|H[1-6]|OL|UL)$/;

  function copyText(node, lines) {
    if (node.nodeType === 3) {
      lines[lines.length - 1] += node.nodeValue;
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) {
      return;
    }
    if (node.nodeType === 1 && (node.hasAttribute("hidden") || (node.style && node.style.display === "none"))) {
      return;
    }
    if (node.nodeName === "BR") {
      lines.push("");
      return;
    }
    var block = node.nodeType === 1 && BLOCK.test(node.nodeName);
    if (block && lines[lines.length - 1] !== "") {
      lines.push("");
    }
    for (var child = node.firstChild; child; child = child.nextSibling) {
      copyText(child, lines);
    }
    if (block && lines[lines.length - 1] !== "") {
      lines.push("");
    }
  }

  function selectionText(range) {
    var container = range && range.commonAncestorContainer;
    var element = container && (container.nodeType === 1 ? container : container.parentNode);
    if (!element || !element.querySelectorAll) {
      return null;
    }
    var inside = element.closest ? element.closest("math") : null;
    var touched = inside || Array.prototype.some.call(element.querySelectorAll("math"), function (math) {
      return range.intersectsNode(math);
    });
    if (!touched) {
      return null;
    }
    var lines = [""];
    copyText(range.cloneContents(), lines);
    while (lines.length > 1 && lines[lines.length - 1] === "") {
      lines.pop();
    }
    return lines.join("\n");
  }

  return {
    CARRIER_STYLE: CARRIER_STYLE,
    PLACEHOLDER_PREFIX: PLACEHOLDER_PREFIX,
    convertEquation: convertEquation,
    prepare: prepare,
    build: build,
    place: place,
    selectionText: selectionText
  };
}));
