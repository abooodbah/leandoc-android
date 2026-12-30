# Changelog

All notable changes to LeanDoc for Android. The project follows semantic
versioning. Each entry is also the text of that version's GitHub release.

## [Unreleased]

### Added

- LeanDoc opens a document where you stopped reading it, in page view and
  reading view, also after Android closed the app or the file was edited
  since. It remembers the last 1,000 documents on your phone only, without
  their names or text. **Forget all reading positions** in the settings
  sheet removes them.
- The interface in Russian, with the desktop's words. The settings sheet's
  Language choice has Русский, and a phone set to Russian gets it with
  System. As in Chinese and Japanese, the few sentences that only the Android
  app has are in English.

### Changed

- The reader and core are those of LeanDoc desktop 0.7.1. Page view follows
  Word's page breaks more often in long documents, with tables inside tables,
  merged columns, contents tabs and row heights.
- All pages of a very long document are ready sooner: a 300-page document after
  2.8 seconds instead of 4.2 on the test emulator, read from the screen. Its
  first page appears when it did before.
- Switching between page view and reading view keeps the line at the top of the
  window. Before, it kept the share of the document's height.
- Pages with numbered lists are laid out when they come near the window, as
  other pages are.
- Find highlights matches when their page comes near the window, so a word that
  is on every page of a long document no longer slows each frame.

### Fixed

- A document opened with the Open button while another was on screen started as
  far down as that one was scrolled.
- Switching back to page view from the middle of a document without saved page
  breaks could put the text of several pages on one page and hide most of it.

## [0.4.1] - 2026-12-20

LeanDoc for Android 0.4.1 moves the contents button to a round button at the
bottom right, where your thumb is. Nothing else in the reader changes. It is a
pre-release; on Google Play the app is in a closed test.

### Changed

- On a phone the contents (outline) button is a round button floating at the
  bottom right, 16 px from the edges, the same as in LeanMark. It opens the
  same sheet as before. It shows only when the document has headings, and it
  gives way while a sheet or the settings are open. The Find field now takes
  the space the button had in the top bar.
- The document leaves empty space at its end, so the last line and the last
  page scroll clear of the button, in page view and reading view, zoomed out
  and zoomed in.
- Tablets and wide screens keep their side outline and are unchanged.

### Measured

On an API 34 emulator without a GPU, release builds timed in CI with their
order flipped every round (runs 50548376451, 50555233167 and 50555234762):

- The release APK, all ABIs, is 236 bytes larger (1,878,568 to 1,878,804).
  Only the page's script and style files changed, so every ABI grows by the
  same 236 bytes. Sizes per ABI were not measured separately.
- Cold start to the first frame was 723 and 688 ms with 0.4.0 and 709 and
  682 ms with this version (medians of 18).
- Cold start to the one-page document drawn was 1671 and 1593 ms with 0.4.0
  and 1805 and 1742 ms with this version, 8.0% and 9.4% later. Two builds of
  this version that do the same work were 6.8% apart in the same kind of run
  (1510 and 1613 ms), so a difference of this size can come from the
  emulator alone.
- A 300-page document drawn after a cold start: 3482 and 3439 ms with 0.4.0
  and 3475 and 3460 ms with this version (medians of 6).

## [0.4.0] - 2026-12-15

LeanDoc for Android 0.4.0 has the reader and core of LeanDoc desktop 0.6.1.
It opens OpenDocument text files, draws equations, and has its interface in
Simplified Chinese and Japanese too. It is a pre-release; on Google Play the
app is in a closed test.

### Added

- OpenDocument text (`.odt`) files open in the reading view: headings,
  paragraphs, bold, italic, underline, lists, tables, embedded pictures,
  links and footnotes. LeanDoc is offered in "Open with" for `.odt` files
  from Files, Gmail and Drive, and the Open button's picker shows them.
  From LeanDoc desktop 0.6.0.
- The interface in Simplified Chinese and Japanese, with the desktop's
  words. The settings sheet has a Language choice (System, English,
  简体中文, 日本語), saved like the theme. With System, LeanDoc follows
  the phone: Simplified Chinese for Chinese in China, Singapore or
  Simplified script, Japanese for Japanese, and English for every other
  language. Settings saved by 0.3.0 follow the phone, so an English phone
  sees no change. On Android 13 and later the per-app language in the
  phone's settings works too. Some of the app's own messages have no
  desktop translation yet and stay in English.
- Equations in Word files are drawn, as in LeanDoc desktop 0.5.0, and take
  their real height on the page. The equation code loads only for a
  document that has an equation. Drawing them needs Android System WebView
  109 or later.
- The settings sheet names the version that is running. There is no update
  check.
- The settings sheet links to "Source and issues" (this app's repository)
  and "Other Lean apps". A tap hands the link to the browser; nothing
  loads inside the app, and the app still has no permissions.

### Changed

- Page view breaks pages much closer to where Word breaks them in long,
  complex documents, from LeanDoc desktop 0.4.1. In a document of more
  than 60 pages, a page that holds the text of several pages is split
  after the first screen is shown.
- The 0.3.0 fix that keeps the last line of a column on its page at the
  fit zoom is now done by the desktop's reader page, which took it in
  desktop 0.3.3. The app's own copy is gone. After each change of zoom,
  such as a turn of the phone, the app has the reader check the pages on
  screen once more, because Android System WebView can report a page's
  old layout for a few frames.

### Fixed

- From LeanDoc desktop 0.4.0 and 0.4.1, files that failed to open now open:
  pictures kept inside a compatibility block, as some files saved by
  older Mac versions of Word have, and drawings whose picture data is
  missing (shown without that drawing). A paragraph set to keep its lines
  together that is taller than a page is split across pages. Word's
  nonbreaking hyphens show.

### Measured

On an API 34 emulator without a GPU, release builds of 0.3.0 and 0.4.0
taking turns, their order flipped every round:

- A one-page document (`styles.docx`) drawn after a cold start: in three
  runs of 18 starts per version, 0.4.0 was 12.7%, 1.3% and 10.9% later
  (medians; the means 7.8%, 2.7% and 6.5% later). In a run of 30 starts
  per version it was 0.2% later, and the mean 0.4% earlier. Two builds
  of 0.4.0 that do the same work until the document is drawn were 6.3%
  apart in the same kind of run, so a difference of this size can come
  from the emulator alone.
- Where the time goes, from builds of both versions that log each step
  (two runs of 30 starts per version): 0.4.0 hands the document to the
  reader page at about the same time as 0.3.0 (54 ms earlier to 18 ms
  later). The reader page's own work, from the document to its first
  pages, took 72 and 73 ms with 0.3.0 and 80 and 87 ms with 0.4.0
  (medians). Its scripts are larger, 668 KB against 517 KB, but load in
  42 to 56 ms and run in 62 to 70 ms in both versions. The rest, about
  0.6 s in these runs, is the system WebView laying out and drawing the
  page, the same in both versions.
- Opening 38 Word test documents took 0.0% to 11.0% more time in all, in
  five runs; two of them do not open in 0.3.0, which shows its message
  page sooner. The reader's own time per document was 3 ms less to 18 ms
  more for one-page documents and up to 28 ms more for longer ones
  (medians over the documents).
- The 300-page document was drawn 3.9%, 0.9% and 0.2% faster and 3.4%
  slower. Memory after it is 0.4% lower to 1.5% higher.
- The APK is about 1.88 MB, 310 KB (19.7%) more than 0.3.0, and the bundle
  about 347 KB (23%) more: the `.odt` reader and the equations in the
  native core, for each of the three processor types, and the newer reader
  page. A phone that installs from Google Play gets one processor type:
  on an arm64 phone that is about 97 KB more native code and 48 KB more
  reader files.
- 0.3.0 cannot open `.odt` files, so their times are not compared.
- Start time, scrolling and memory on a real phone were not measured; the
  phone test is in PROGRESS.md.

### Known gaps

- Android draws Times New Roman in the phone's own serif font, which is
  wider, so a page can hold less than in Word: the desktop's two-column test
  paper takes 5 pages where Word gives 4.
- A contents entry that nearly fills its line can wrap, and its page number
  then stops short of the right edge.
- On Android System WebView older than 128 the outline's marked section can
  move on later than the heading passes. After a turn of the phone, only
  the page at the top of the screen is checked a second time for text past
  its edge; a page below it is checked again when a scroll brings it to
  the top. On WebView 113 a page that grew to hold its text can end in
  more blank space than it needs.
- How equations look on Android System WebView before 109 was not
  checked.
- 12 of the app's own messages are in English in the Chinese and Japanese
  interface until they are translated.
- The keyboard shortcut list of the desktop is not shown; a hardware
  keyboard's shortcuts still work.

## [0.3.0] - 2026-11-18

LeanDoc for Android 0.3.0 lays pages out as LeanDoc desktop 0.3.2 does,
closer to Microsoft Word. It is a pre-release; on Google Play the app is in a
closed test.

### Changed

- From LeanDoc desktop 0.3.0: tables, figures and text boxes that Word floats
  at the top or foot of a page sit there, across the columns, and text no
  longer runs over them.
- Two-column papers keep their two columns, and their references keep a
  hanging indent.
- Contents pages keep their dot leaders and right-aligned page numbers.
- Numbered headings take Word's indents. A section without a header of its
  own takes the previous one. A footnote with its own mark shows that mark.
  Long equations wrap inside their column. A page that starts inside a word
  ends with a hyphen. Small capitals are drawn at Word's size.
- Files saved in Word's Strict format keep their styles, lists and notes.
- From LeanDoc desktop 0.3.1: fewer near-empty extra pages.

### Fixed

- At the zoom that fits a page to the phone, the last line of a column or
  the last row of a table could be cut off at the page's edge. The page now
  grows to hold it.

### Added

- The APK and the bundle of each release carry a build provenance
  attestation. Check a download with
  `gh attestation verify <file> --repo abooodbah/leandoc-android`. It shows
  where a file was built; it is not code signing.

### Measured

On an API 34 emulator without a GPU, release builds taking turns. With the
desktop 0.3.2 reader, against 0.2.0: opening 30 test documents took between
0.5% less and 2.1% more time in four runs (two runs of one build differ by
up to 2.7%), and memory after the 300-page document is about 3 MB (2%)
higher. Keeping text on the page added nothing measurable (0.8% less and
0.1% more in two runs). The APK is 1,568,933 bytes, 25,104 more than 0.2.0. Start time,
scrolling and memory on a real phone were not measured; the phone test is
in PROGRESS.md.

### Known gaps

- Android draws Times New Roman in the phone's own serif font, which is
  wider, so a page can hold less than in Word: the desktop's two-column test
  paper takes 5 pages where Word gives 4.
- A contents entry that nearly fills its line can wrap, and its page number
  then stops short of the right edge.
- On Android System WebView older than 128 the outline's marked section can
  move on later than the heading passes.
- The keyboard shortcut list of the desktop is not shown; a hardware
  keyboard's shortcuts still work.

## [0.2.0] - 2026-11-06

LeanDoc for Android 0.2.0 looks and works like the other Lean Apps, with
LeanMark's five themes and a settings sheet. It is a pre-release; on Google
Play the app is in a closed test.

### Added

- Five themes: System, Light, Dark, Dim and Dusk, with LeanMark's colours.
  Dim and Dusk are softer dark themes for long reading. The theme button
  shows a dot in the theme's colour, and its name says the theme, for
  example "Theme: System (Dark)".
- A settings button that opens a sheet with the theme, the view, the page
  colour and the zoom.
- The page colour: white like paper (as before), or the theme's colours.
  LeanDoc remembers the choice.
- On a phone the outline opens as a sheet from the bottom edge, with the
  section you are reading marked and kept in view. Before, a phone in
  portrait had no outline. In landscape the outline pane returns.
- Back closes an open sheet before it closes the app.

### Fixed

- When the system switched between light and dark while a document was
  open, LeanDoc read the file again and lost your place. It now keeps the
  document and the place, and only the colours of System change: on the
  emulator 0.3 to 0.4 s to the new colours, against 2.8 to 3.4 s.
- After a long jump through the document the outline marked a section
  several entries away.
- The download from Google Play to an arm64 phone is about 541 KB instead
  of 735 KB, and the APK on GitHub is 1.5 MB instead of 3.4 MB.
- The app no longer keeps a second copy of the open document: about 24 MB
  less memory for a 22.5 MB document full of photos.
- From LeanDoc desktop: Find waits for a pause in typing, zoom steps are
  laid out once, and switching back to a view reuses the parsed document.

### Measured

On an API 34 emulator without a GPU, release builds. Start time, scrolling
and memory on a real phone were not measured; the phone test is in
PROGRESS.md.

### Known gaps

- On Android System WebView older than 128 the outline's marked section can
  move on later than the heading passes.
- The keyboard shortcut list of the desktop is not shown; a hardware
  keyboard's shortcuts still work.

## [0.1.2] - 2026-10-30

- The APK is signed with a release key that stays the same from now on.
  The app itself is unchanged.

## [0.1.1] - 2026-10-29

- A Letter or A4 page fits the phone's width when a document opens, and
  the controls take two rows on a phone.

## [0.1.0] - 2026-10-29

- First pre-release: Word documents (.docx, .dotx, .docm, .dotm) shown with
  LeanDoc desktop 0.1.4's reader, checked and cleaned by the desktop's core.
  No permissions and no network.
