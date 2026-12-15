#pragma once

// Internal to the core: OpenDocument text (.odt) for the reading view.
//
// The reader draws WordprocessingML. For an .odt the core writes a small
// WordprocessingML package from content.xml, styles.xml, meta.xml, and the
// pictures the document embeds, and that package then goes through the same
// sanitizer as a .docx (OpenDocumentBytes). Nothing the file points to
// outside the archive is read, and nothing in it is run.
//
// Shown: headings, paragraphs, bold, italic, underline, strikethrough,
// superscript and subscript, paragraph alignment and direction, bullet and
// numbered lists, tables (with spanned cells and header rows), embedded
// pictures, web and email links, footnotes and endnotes (as footnotes), and
// the text of text boxes (after their paragraph). Counted and left out:
// macros and scripts, embedded objects, shapes, comments, tracked changes
// (shown as accepted), remote pictures, and sections linked to other files.

#include <string>

#include "core/DocCore.h"
#include "core/Failure.h"
#include "core/Word.h"
#include "core/Zip.h"

namespace leandoc::core::detail {

// Writes the WordprocessingML package (a stored ZIP) for an opened ODF text
// archive whose entries were validated. Adds what the reader will not show
// to `tally`. Fails with the same error codes as a .docx (xml-doctype,
// xml-malformed, xml-too-deep, part-too-large, encrypted-entry, ...).
bool ConvertOpenDocumentText(
    ZipReader& zip,
    const Limits& limits,
    std::string& package,
    FeatureTally& tally,
    Failure& failure);

}  // namespace leandoc::core::detail
