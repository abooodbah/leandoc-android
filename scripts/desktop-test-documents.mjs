// Writes the documents that the desktop's reader tests build at test time,
// so the emulator tests can open the same files. Each one comes from the
// desktop's own generator in tests/reader/, with the settings its test
// uses, and is written as the generator made it, with one change: JSZip dates the
// folder entries it adds ("word/") by the clock, so they take the date the
// generator gave its files. The same desktop commit then always gives the
// same bytes.
//
//   node scripts/desktop-test-documents.mjs /path/to/leandoc OUT_DIR
//
// The desktop checkout needs `npm ci` first: the generators use its JSZip.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [desktop, out] = process.argv.slice(2);
if (!desktop || !out) {
  console.error("usage: node scripts/desktop-test-documents.mjs /path/to/leandoc OUT_DIR");
  process.exit(2);
}

async function generator(file) {
  return import(pathToFileURL(path.resolve(desktop, "tests/reader", file)).href);
}

const { makeFloatsDocx } = await generator("make-floats-docx.mjs");
const { makeColumnsDocx, makeKeptParagraphDocx, makeTablesDocx } = await generator("make-columns-docx.mjs");
const { makeNumberedDocx, makeCancelledNumberingDocx } = await generator("make-numbered-docx.mjs");
const { makeFigureSectionDocx, makeMarginSectionsDocx } = await generator("make-section-flow-docx.mjs");
const { makeAlternatePictureDocx } = await generator("make-alternate-picture-docx.mjs");
const { makeChartFrameDocx } = await generator("make-chart-frame-docx.mjs");
const { makeColumnBreakDocx } = await generator("make-column-break-docx.mjs");
const { makeLongDocx } = await generator("make-page-rules-docx.mjs");
const { makeSavedRowsDocx } = await generator("make-saved-pages-docx.mjs");
const { makeTallEquationDocx } = await generator("make-math-docx.mjs");

// File name, then what the desktop's tests check in it.
const documents = {
  // A two-column paper as Word saves an IEEE paper: a table floated to the
  // top of page 2 across both columns, a figure floated to the foot of page
  // 3, and references at a hanging indent.
  "two-column-floats.docx": () => makeFloatsDocx(),
  // Two-column sections around a full-width table, as pandoc writes a paper.
  "two-column-sections.docx": () => makeColumnsDocx(),
  // A four-column table of long text, and a table that runs over pages.
  "wide-tables.docx": () => makeTablesDocx(),
  // Numbered headings, and a contents line with a dot leader to a
  // right-aligned page number.
  "contents-leaders.docx": () => makeNumberedDocx(),
  // Two lines of a two-column section past page 1, before a one-column
  // figure section that starts page 2 where Word saved it. Word gives 2
  // pages.
  "figure-section.docx": () => makeFigureSectionDocx({ extra: 2 }),
  // A title section, then two columns with another top margin after a
  // continuous break. Word gives 3 pages.
  "margin-sections.docx": () => makeMarginSectionsDocx(),
  // A Strict OOXML file with list paragraphs, some of whose numbers are
  // cancelled.
  "strict-lists.docx": () => makeCancelledNumberingDocx({ strict: true }),
  // One paragraph of 40 lines kept together, on pages of 16 lines. Word
  // splits it over 3 pages.
  "kept-lines.docx": () => makeKeptParagraphDocx(),
  // A header picture and a body picture whose fill sits in an
  // mc:AlternateContent inside pic:pic, as older Mac Word files save it.
  "alternate-picture.docx": () => makeAlternatePictureDocx(),
  // Two charts LeanDoc does not draw. Each keeps its frame, 432 by 252 pt.
  "chart-frame.docx": () => makeChartFrameDocx(),
  // A column break before a heading in a one-column section, then a
  // section whose first column ends with a column break. Word gives 2 pages.
  "column-break.docx": () => makeColumnBreakDocx(),
  // 61 pages that Word started, then 100 lines with no saved page start.
  // Word gives 64 pages.
  "long-document.docx": () => makeLongDocx(),
  // A 100-row table that Word broke every 30 rows: 4 pages.
  "saved-rows.docx": () => makeSavedRowsDocx({ rows: 100, perPage: 30 }),
  // A page of filler lines, then an equation five matrix rows tall, which
  // Word moves to page 2. Plain Office Math, as a file holds it, so the
  // app's own core prepares it.
  "tall-equation.docx": () => makeTallEquationDocx({ raw: true })
};

// Gives every folder entry the DOS time and date of the first file entry,
// in the central directory and in its local header.
function fixFolderDates(bytes) {
  const data = Buffer.from(bytes);
  let end = data.length - 22;
  while (end >= 0 && data.readUInt32LE(end) !== 0x06054b50) {
    end -= 1;
  }
  if (end < 0) {
    throw new Error("no end of central directory");
  }
  const count = data.readUInt16LE(end + 10);
  let entry = data.readUInt32LE(end + 16);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    if (data.readUInt32LE(entry) !== 0x02014b50) {
      throw new Error("bad central directory entry");
    }
    const nameLength = data.readUInt16LE(entry + 28);
    const name = data.toString("utf8", entry + 46, entry + 46 + nameLength);
    entries.push({ entry, name, local: data.readUInt32LE(entry + 42) });
    entry += 46 + nameLength + data.readUInt16LE(entry + 30) + data.readUInt16LE(entry + 32);
  }
  const file = entries.find((item) => !item.name.endsWith("/"));
  const time = data.readUInt16LE(file.entry + 12);
  const date = data.readUInt16LE(file.entry + 14);
  for (const item of entries.filter((each) => each.name.endsWith("/"))) {
    data.writeUInt16LE(time, item.entry + 12);
    data.writeUInt16LE(date, item.entry + 14);
    data.writeUInt16LE(time, item.local + 10);
    data.writeUInt16LE(date, item.local + 12);
  }
  return data;
}

mkdirSync(out, { recursive: true });
for (const [name, make] of Object.entries(documents)) {
  // Some generators give the bytes, others the bytes and a report.
  const made = await make();
  const bytes = fixFolderDates(Buffer.isBuffer(made) ? made : made.bytes);
  writeFileSync(path.join(out, name), bytes);
  console.log(`${name} ${bytes.length} bytes`);
}
