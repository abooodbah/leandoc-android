# Progress

Updated with every merge. The next session starts here.

## Round 0.5.0

- Version 0.5.0 (versionCode 8): reading positions and Russian. The reader and
  core are pinned to desktop LeanDoc v0.8.0 (8abafa1). Notes: `docs/releases/v0.5.0.md`.

## Reopening a document where the reader stopped

- The reader and core come from desktop commit 74f6761, after 0.7.1. When the
  desktop release is tagged, run `scripts/update-reader-assets.sh` with the
  tag, so the first line of `third_party/reader-assets.sha256` names it.
- The rules are the desktop's (its docs/SPEC.md, section 5.4). Android gives a
  file's name, not its path, so an edited file opens at its old place only
  when the paragraph's text is still in it. The store is `places.txt` in the
  app's files folder; the core's rules run on its text, and Kotlin reads and
  writes the file.
- The desktop's update brought the Russian interface; the app offers it.
- Tests first: Russian failed in run 52722896254, the places in 52725231154.
  Mutations: `mutations/places.json`, 10 of 10 caught.
- Read from the screen (`scripts/on-screen.py`, run 52767102793, 12 rounds, a
  capture about every 130 ms, medians from the start command, 0.4.1 against
  this version, then 0.4.1 again for the noise):

  | Document | On the screen | 0.4.1 | Now | Change | Noise |
  | --- | --- | ---: | ---: | ---: | ---: |
  | `styles.docx` | first text, and settled | 2,590 ms | 2,655 ms | +2.5% | +1.9% |
  | 300 pages | first text | 2,460 ms | 2,465 ms | +0.2% | -1.6% |
  | 300 pages | settled, all pages ready | 4,165 ms | 2,820 ms | -32.3% | -0.6% |

  The app's own "drawn" came before the picture: in the same run it was
  1,958 ms for `styles.docx` in both, counted from a slightly later start.
- By the app's own "drawn", against 0.4.1 (API 34 emulator, medians,
  run 52750114684): the 300-page document is drawn 3,136 ms after a cold start
  instead of 4,667, and app and renderer use 155,063 KB instead of 161,834.
  All of the time is the desktop's 0.7.1 work: against a build with only that
  and Russian (run 52756680189) the document took 2,522 ms instead of 2,466,
  no gain, and memory 155,161 KB instead of 159,905. The same build against
  itself (run 52748134634) differed by 4.5% and 1.5%.
- No change shown for short documents: `styles.docx` was slower in four runs
  against 0.4.1 and faster in two, and the same build against itself differed
  by 227 ms of about 2,000. The sum over all documents went from -4.2% to
  +1.0%. None of these runs had a full store.
- Open, and older than this round: three tests that swipe fail now and then.
  Repeated 180 times each per app on API 34 (`repeat_on` in `ci.yml`,
  `scripts/repeat-tests.py`, run 52785579337, the apps in turn on each
  emulator, the count fixed before):

  | Failed of 180 | 0.4.1 | desktop 0.7.1 and Russian | with the places |
  | --- | ---: | ---: | ---: |
  | `ReaderTest.aLongDocumentRendersAndScrollsByTouch` | 0 | 1 | 0 |
  | `EquationTest.equationsStayDrawnAfterTurningAndScrolling` | 10 | 2 | 6 |
  | `OutlineSheetTest.aFlickByTouchMovesTheHighlight` | 7 | 1 | 2 |
  | All, of 540 | 17 | 4 | 8 |

  The places do not make it more frequent than in 0.4.1. Against the middle
  build, a rise from 0.7% to 3.2% would have been found four times in five. In
  all 29 failures the page followed the swipe, then the WebView's own fling ran
  back up; no script set the position after the touch. Why the fling turns is
  not known. The test sends its touches faster than their time stamps say,
  which could be it.
- `design-screenshots.yml` also runs by hand, against a base.

## Round 0.4.1 (December 2026)

The request, with LeanSlides and LeanBook: make the five Android Lean apps
look like one family. For LeanDoc, take the outline button out of the top
bar's second row and make it LeanMark's floating round button at the bottom
right.

- Pull request 53: the floating button (`android.css`, `android-host.js`), the
  tests (`FloatingOutlineButtonTest`, a changed `PhoneLayoutTest`), seven
  mutations in `mutations/phone.json`, and the design screenshots workflow.
  The tests were committed first and failed in CI (6 failures at API 34, run
  50543168388 on the closed pull request 51).
- Pull request 54: the site's image text and new store and site screenshots.
- The new tests skip on the API 26 image, whose WebView is below the
  docx-preview minimum, as the other reader tests do.
- A mutation that removes the room at the end of the document first survived;
  the end-of-document check was strengthened and now catches it.
- Measured: see `docs/releases/v0.4.1.md`. The commit to tag is the merge
  commit of the version pull request.

Left alone: the zoom steps are 28 px wide, under the 40 px top-bar target;
`LanguageTest.aSavedLanguageIsUsedFromTheFirstPaintAndKeptThroughScrollAndRotation`
failed once on a startup race and passed on a rerun.

## Round 0.4.0 (December 2026)

The request: bring LeanDoc for Android in line with LeanDoc desktop 0.6.1,
add the Simplified Chinese and Japanese interface with a Language choice,
show the app's version in the settings sheet, open `.odt` files, and release
0.4.0. The reader and core come from desktop tag v0.6.1 through
`scripts/update-reader-assets.sh`, as in 0.3.0.

### Desktop changes since Android 0.3.0

Android 0.3.0 carries the reader and core from desktop tag v0.3.2 (commit
a0e63d0, the first line of `third_party/reader-assets.sha256`). Desktop
releases after it: 0.3.3 (2026-11-19), 0.4.0 (2026-11-25), 0.4.1
(2026-11-28), 0.5.0 (2026-12-01), 0.6.0 (2026-12-07) and 0.6.1
(2026-12-09). Between v0.3.2 and v0.6.1 the desktop changed `reader.js`,
`fixups.js`, `fidelity.js`, `reader.css` and `reader.html`, added
`assets/math.js`, changed `src/core/DocCore`, `Word` and `Xml`, added
`src/core/Odt.cpp` and `Odt.h`, and added the core tests and fixtures for
them (`features/equations.docx`, `kinds/opendocument.odt`,
`security/odt-unsafe.odt`). docx-preview, JSZip, the fonts, miniz and
pugixml are unchanged. The core's other new headers (`FirstRun.h`,
`HostJson.h`, `InterfaceText.h`, `ReaderSettings.h`, `UpdateCheck.h`,
`WindowFrame.h`) are for the desktop hosts; the core itself and its tests
do not include them.

| Desktop change | Release | On a phone | Plan |
| --- | --- | --- | --- |
| Nothing cut off the bottom of a page at zooms other than 100% (Android's `android-host.js` fix, taken into the desktop reader) | 0.3.3 | Yes, already | Confirm only: `TextOnThePageTest` passes with the new reader. The desktop reader now grows such pages itself. Android's copy was planned to stay; #37 removed it, because the two copies together left a section at a grown height at 100% |
| Simplified Chinese and Japanese interface, following the system language (Traditional Chinese keeps English), and a Language choice in Settings (System, English, 简体中文, 日本語) saved with the settings | 0.4.0 | Yes | Own pull request; see the plan |
| File dialogs, Windows error messages and macOS menus in the interface language | 0.4.0 | No | Skipped: desktop hosts only. Android has no such dialogs; the app's own text goes in Android resources |
| A document whose pictures sit in a compatibility block opens with its pictures | 0.4.0 | Yes | Port; emulator test |
| A paragraph set to keep its lines together that is taller than a page is split across pages | 0.4.0 | Yes | Port; emulator test |
| Nonbreaking hyphens show as hyphens and keep the word together | 0.4.0 | Yes | Port (the desktop checks it in its unit tests of `fixups.js`) |
| Page breaks much closer to Word in long documents: saved row starts, style chains, keep with next, section and column breaks, chart frames, exact row heights, tabs and other spacing | 0.4.1 | Yes | Port; emulator tests with the desktop's test documents |
| In a document of more than 60 pages, a page that holds the text of several pages is split after the first screen | 0.4.1 | Yes | Port; emulator test; open time measured |
| A document with a drawing whose graphic data is missing opens, without that drawing | 0.4.1 | Yes | Port; emulator test |
| The version in Settings, as "LeanDoc X.Y.Z" | 0.5.0 | Yes | Comes with the reader: the app already sends its version. Emulator test at 320 dp |
| An optional check for a new version, once a day, off by default | 0.5.0 | No | Skipped: the app has no network access and no `INTERNET` permission, and Google Play handles updates. The app does not offer the check, so the reader hides it |
| A button that opens the Windows default apps page, and a first-run panel that asks about it and the update check | 0.5.0 | No | Skipped: Windows only, and the update check is skipped. Android's "Open with" choice belongs to the system |
| Equations drawn as MathML in page and reading view, with their real height; Word's italics, limits and centring; copying an equation copies its characters | 0.5.0 | Yes | Port; `math.js` is served to the page; emulator tests at phone width and the fit zoom |
| An equation in a tracked deletion is removed; an equation in a text box the page cannot draw no longer stops the document | 0.5.0 | Yes | Port (core and reader) |
| The README, site, security and privacy texts describe the update check | 0.5.0 | No | Skipped: Android has no update check |
| OpenDocument text (`.odt`) opens in the reading view; the core turns it into a Word package that is cleaned like a `.docx`; page view says it is for Word files | 0.6.0 | Yes | Port; then its own pull request for the `.odt` MIME type and extension in the intent filters and the file picker |
| Settings link to "Source and issues" and "Other Lean apps", opened in the browser | 0.6.0 | Yes | Comes with the reader. The page hands links to the app, which opens them in another app, as links in a document. "Source and issues" goes to this repository instead of the desktop's; own small pull request |
| A Linux AppImage | 0.6.0 | No | Skipped: Linux packaging |
| macOS opens the window where it was left | 0.6.1 | No | Skipped: macOS only |
| Store, winget, Scoop, Chocolatey, AUR and site changes of each release | 0.3.3 to 0.6.1 | No | Skipped: desktop packaging and site |

### Known differences to check

- `ReaderTest.theFidelityBarListsWhatIsNotShown` expects "equation" in the
  fidelity bar of `not-displayed.docx`. The desktop's fixture changed in
  0.5.0 (one equation there now holds a field, which the reader cannot
  draw); the test is checked against the new `expected.json`.
- Equations are MathML. Android System WebView draws MathML from version
  109; the CI emulator has 113. On WebView 80 to 108 an equation shows its
  characters in a row. Recorded as a known gap, not worked around.
- The app's 64 MB limit: the desktop's Chinese and Japanese pages say
  "256 MB" for the error code `too-large`, so the app's own size message
  needs a code the page does not translate. Checked in the language pull
  request.
- The editor button: the app sends "Open in another app" and the desktop
  reader reads "Open in X" as an editor called X, which in Chinese or
  Japanese would give a sentence with "another app" in English inside it.
  The page shows the app's label as sent. Checked in the language pull
  request.

### Plan

Pull requests, in order. Each one updates this file when it merges. Every
emulator number comes from the "Budgets on the emulator" job: release
builds of main and the branch on one API 34 emulator (pixel_6 profile,
SwiftShader, no GPU), taking turns.

1. This plan.
2. The budgets job also opens the `.odt` test files with their MIME type,
   and gives the lowest and highest time beside the median for the
   300-page document. Run on main against main first, for the noise.
3. The reader and core from desktop v0.6.1 through
   `scripts/update-reader-assets.sh`. The script also copies `math.js`,
   `Odt.cpp` and `Odt.h`, the CMake files build `Odt.cpp`, and the app
   serves `/math.js`. The script writes more of the desktop's reader test
   documents into `fixtures/reader/`: a picture in a compatibility block,
   a kept paragraph taller than a page, chart frames, a column break, saved
   row starts and a document of more than 60 pages. Failing emulator tests
   first, at phone width and the fit zoom: those documents, every equation
   of `features/equations.docx` drawn as MathML with nothing cut off, the
   `.odt` files in the reading view, the version in the settings sheet at
   320 dp with no update check, and the 300-page document. Then the port.
   Open time for main and the branch with the 300-page document and the
   fixtures in the pull request, several runs, median and range. Over 10%
   slower needs a reason and a fix where reasonable.
4. `.odt` files in "Open with": the MIME type
   `application/vnd.oasis.opendocument.text` in the VIEW and SEND filters,
   `.odt` in the filter that matches by name, and the file picker. Failing
   tests first: the manifest test, and emulator tests that ask Android
   which apps open an `.odt` and open the desktop's `.odt` files through
   `ACTION_VIEW` with a `content://` URI.
5. The Simplified Chinese and Japanese interface from desktop 0.4.0: the
   app's own text moves to `values/strings.xml`; `values-zh-rCN` (Android
   also uses it for zh-SG, zh-Hans and zh) and `values-ja` take the
   desktop's words where the desktop has the same sentence; every other
   string stays English and is listed in the pull request. The app sends
   the page its language setting and the language Android picked for it
   (`reader.html?lang=` for the first paint), saves the page's choice as
   `language` beside the theme, and keeps following the phone when 0.3.0
   settings have none: an English phone sees no change. `android-host.js`
   labels its sheets with the desktop's strings. Emulator tests in Chinese
   and Japanese: the settings sheet and the main screen fit at 320 dp with
   no text cut off; the choice is saved and used from the first paint;
   per-app languages on Android 13 and later.
6. "Source and issues" in the settings sheet opens this repository.
7. Version 0.4.0 (code 6): `CHANGELOG.md`, `README.md`, fastlane
   `changelogs/6.txt`, release notes in `docs/releases/v0.4.0.md`. Then
   the annotated tag v0.4.0 on the merge, the "Release files" workflow for
   it (APK, bundle, a `.sha256` for each, the notes), and the "Play bundle"
   workflow, if this session may push tags.
8. After the release, before the README and site: the budgets job run by
   hand on v0.4.0 with v0.3.0 as the base, on one emulator, for cold
   start, APK and bundle size, total PSS after the 300-page document and
   gfxinfo jank. The job gains a `base` input for this; per-PR numbers
   against a moving main do not add up to it. Then the README, the site
   and the screenshots up to date with 0.4.0, as #34 did for 0.3.0. The screenshots job runs only for
   branches that start with `store`; it is changed to also run for this
   session's branch names.
9. The Play description in `fastlane/metadata/android/en-US/` and its copy
   in `store/` for the new features. The Play listing itself is the
   maintainer's.

### Done in round 0.4.0

- #35: this plan.
- #36: the budgets job also opens the `.odt` test files with their MIME
  type and sums them apart from the Word files, and opens the 300-page
  document five times per build with the lowest and highest time. Main
  against main with the new script (run 49530267950): the sum over the
  30 Word documents differed by 1.3% (56,039 against 55,322 ms), the
  300-page document's median of 5 by 1.4% (3,511 against 3,461 ms), and
  single documents by up to 40% (tables.docx). Compare sums, not single
  documents.
- #38: the CI workflow run by hand takes a `base` (a tag, branch or
  commit). With one, the budgets job runs as for a pull request: the ref
  of the run is the branch and the base is built beside it, so
  `v0.4.0` against `v0.3.0` runs on one emulator. Both builds also make
  the release bundle, and the summary gives the two bundle sizes and the
  two commits. The base reaches the shell through the environment, not
  pasted into the script.
- #37: the reader and core from desktop v0.6.1 (desktop 0.4.0 to 0.6.1):
  pictures in a compatibility block, kept paragraphs taller than a page,
  page breaks closer to Word in long documents, chart frames, equations
  drawn as MathML (`math.js`, loaded only for a document with equations),
  the version in the settings sheet with no update check, and `.odt`
  files in the reading view. The desktop's test files and core tests
  came with it. Desktop 0.3.3, Android's own fix for text cut off at the
  bottom of a page when zooming, is in the new reader itself
  (`keepTextOnPage`). With Android's copy in `android-host.js` also in
  place, three of its six mutations no longer failed a test (run
  49540750740), and in one of five CI runs a section kept a grown height
  at 100% (1,082 against 866 px, run 49545315058): each copy saved the
  height it found, which could be the other's grown height. Android's copy
  is removed; `TextOnThePageTest` checks the reader's copy, and
  `mutations/text-on-page.json` breaks the reader's lines (5 of 6 caught,
  run 49549906280; the sixth stops looking at a page as it comes on
  screen, which the reader also does on each scroll).
  The settings sheet's "Source and issues" and "Other Lean apps" links go
  to another app through a VIEW intent and never load in the WebView
  (`ReaderTest`); the app still requests no permissions. The maintainer
  chose to keep both links. 25 emulator
  tests failed before the port (run 49532191608) and pass after it.
  Budgets on the merged head, run 49549854383 (API 34 emulator, main
  against the branch): release APK 1,568,933 against 1,874,752 bytes
  (+305,819, +19.5%; about 100 KB more native code per ABI for the `.odt`
  reader and equations, and 48 KB more compressed reader files); bundle
  1,507,013 against 1,847,080 bytes; styles.docx drawn, median of 9,
  1,761 against 1,569 ms; the 300-page document, median of 5, 3,411
  against 3,339 ms, total PSS after it 156,119 against 157,403 KB; the sum
  over the 38 Word documents 67,101 against 67,645 ms (+0.8%). Over the
  four runs of the branch, styles.docx moved between -10.9% and +8.2%,
  the 300-page document between -2.1% and +3.7%, and the sum between
  -0.4% and +6.6% (runs 49539339773, 49544011114, 49545315058,
  49549854383). An earlier run with the old script (49532737489) had
  styles.docx drawn 10.7% slower; no run since repeated it.
- #39: `.odt` files in "Open with". The VIEW and SEND filters take
  `application/vnd.oasis.opendocument.text`, the filter for generic binary
  or ZIP data matches `.odt` names, and the Open button's picker offers
  `.odt` files. On the emulator Android offers LeanDoc for an `.odt` sent
  with its type, as generic data or shared, and each opens in the reading
  view (`OpenWithTest`). The 8 JVM manifest mutations (3 new) and 4 new
  emulator mutations each fail a test (run 49555309578). Budgets, run
  49555270096 (main against the branch, on a slower runner than #37's):
  release APK 1,874,752 against 1,874,844 bytes; styles.docx drawn 1,965
  against 2,231 ms; the 300-page document 4,244 against 4,564 ms, total
  PSS after it 158,353 against 163,795 KB; the sum over the 38 Word
  documents 89,254 against 92,120 ms (+3.2%), over the two `.odt` files
  6,299 against 4,844 ms. The branch changes the manifest and the
  picker's types only; what draws a page is the same as main's, and
  single documents moved from -39.7% to +100.1% in this run. The run on
  the merged head (49560426832) had styles.docx 2,068 against 1,984 ms,
  the 300-page document 3,993 against 4,058 ms and the 38 Word documents
  79,230 against 79,041 ms (-0.2%).
- #41, a test that brings a page on screen with no scroll (turned to
  landscape and back), was closed unmerged: it failed on the emulator
  without a mutation. That failure was a regression, fixed in #42.
- #40: the Simplified Chinese and Japanese interface. The app's own text
  is in `values/strings.xml`, with `values-zh-rCN` and `values-ja` taking
  the desktop's words where the desktop has the same sentence; 12 strings
  that exist only on Android stay English there and are listed in the
  pull request. The settings sheet has the desktop's Language choice,
  saved as `language` beside the theme; with none, or a name 0.3.0 never
  wrote, the app follows the phone. The page opens as
  `reader.html?lang=`, so its first paint is in the chosen language, and
  `android-host.js` labels its sheets with the desktop's strings. The
  bundle keeps every language in the base APK, so a language chosen in
  the app is always there. Emulator tests in Chinese and Japanese, set in
  the app and as the phone's per-app language, check that the main screen
  and the settings sheet fit at 320 dp with nothing cut off. The stale
  entries of `phone.json` and `reader.json` are up to date and caught
  again. 16 of the 17 language mutations fail a test; the 17th is under
  Known gaps. Budgets, run 49559484234 (main against the branch): release
  APK 1,874,752 against 1,877,624 bytes, bundle 1,847,011 against
  1,853,263 bytes; styles.docx drawn 1,666 against 1,770 ms; the 300-page
  document 3,373 against 3,320 ms, total PSS after it 157,687 against
  157,572 KB; the 38 Word documents 64,249 against 65,759 ms (+2.4%).
  The app's memory after the 24 MB photo document was 79,484 against
  152,235 KB in that run; that measure is about 80 or about 150 MB from
  run to run for main and branches alike (base 152,687 KB in one #37
  run), so it is not the branch. Two more runs of 717e5a6 against main
  5e37d3b: 49589329474 had styles.docx 1,357 against 1,535 ms (+13.1%)
  and the 38 Word documents 59,450 against 63,299 ms (+6.5%);
  49594093728, started by hand, had 1,976 against 1,763 ms (-10.8%) and
  73,664 against 74,219 ms (+0.8%). The 300-page document took 3,276
  against 3,314 and 3,643 against 3,675 ms.
- #42: text kept on the page after a turn. The test from #41, turned to
  landscape and back at the top of the two-column paper with no scroll,
  passed on the emulator with v0.3.0 (run 49593510179) and with both
  copies of the fix (860d80f, run 49593523149), and failed on main
  (5e37d3b, run 49593534316): a regression from #37, which removed the
  app's copy. A timeline recorded on the emulator (run 49602678064) shows
  why. Coming back to 43%, the reader gave the first page's grown section
  its measured height back and looked at the page two frames later. On
  WebView 113 the page still reported the text where the grown section
  had it, inside the edge, so the reader grew nothing; two frames later
  the text was reported past the edge, and the reader does not look at a
  page twice at one zoom. Ten frames after each change of zoom,
  `android-host.js` now marks the pages on screen as not looked at and
  sends a scroll event, so the reader looks at them again with its own
  code (`keepPagesInWindow`). The app still sets no height itself. A JVM
  test checks that `reader.js` keeps the names this relies on.
  Budgets, main eb66894 against 47fb775: run 49607271917 had the 38 Word
  documents 85,524 against 88,835 ms (+3.9%) and the two `.odt` files
  3,859 against 4,882 ms (+26.5%); run 49612459577, started by hand, had
  86,382 against 86,032 ms (-0.4%) and 4,671 against 3,919 ms (-16.1%).
  `kinds/minimal.odt` swings by about a second from run to run in either
  build (1,989 against 2,932 ms, then 2,920 against 2,007 ms). The
  300-page document took 4,295 against 4,228 and 4,551 against 4,384 ms,
  total PSS after it 157,671 against 160,043 and 163,087 against 159,918
  KB. The APK grows by 660 bytes.
- #44: the budgets script (`scripts/measure.sh`) timed main before the
  branch in every round, so the branch was always the second start after
  an install. The order now flips every round: base then branch in odd
  rounds, branch then base in even rounds. The defaults are even: 6
  rounds of cold starts, 6 of the 300-page document (each after a warm-up
  start of `styles.docx`) and 4 of the test documents. The table adds the
  cold start's range and the medians from the rounds where each build was
  timed first and where it was timed second, for the cold starts, the
  300-page document and the sums over the test documents.
  `scripts/test-measure.sh` runs the script with a stand-in `adb` and
  checks the order; the build job runs it, and
  `mutations/measure-order.json` (11 entries, a new "script" suite in
  `scripts/mutations.py`) checks the test. The scrolling, the 24 MB photo
  document and the action times are still measured once per build, base
  first. Its own run (49621970564) compared two builds of the
  same app: `styles.docx` drawn 2,230 against 2,279 ms (median of 18),
  the 300-page document 4,549 against 4,505 ms, the 38 Word documents
  -0.1%. The old script on the same two apps (run 49621860341) had the
  branch, always timed second, +3.7%, +3.5% and +1.3%. The sum over the
  two `.odt` files was -20.1% and -24.9% on the same app: each file
  swings by about 1.2 s in some runs, so that sum cannot show a change
  smaller than about 25%.
- #43: "Source and issues" in the settings sheet opens this repository,
  https://github.com/abooodbah/leandoc-android, where the app's issues
  go; the desktop's page names the desktop's repository.
  `android-host.js` sets the link's address when it sets up the settings
  sheet, and the tap goes the same way as before. The owner kept both
  links, "Source and issues" and "Other Lean apps":
  `ReaderTest.theSettingsLinksGoToAnotherAppAndNeverLoadInThePage` taps
  each and checks that one `ACTION_VIEW` intent leaves the app with its
  address and that the WebView never asks for the page, and the build job
  checks that the release APK requests no permissions. Budgets against
  main eb66894 (run 49607494975): the 38 Word documents +0.6%, the
  300-page document 3,267 against 3,490 ms (+6.8%), `styles.docx` drawn
  1,646 against 1,564 ms; the APK grows by 184 bytes.
  Final run 49628662805, with the builds' order flipped every round: the
  38 Word documents +0.9%, the 300-page document 4,570 against 4,608 ms.
- #45: version 0.4.0 (code 6). CHANGELOG.md, `docs/releases/v0.4.0.md`,
  fastlane `changelogs/6.txt` and the README's current version. Before
  it, main's code (#43 and #44 merged, throwaway branch
  `ccr-48c57e88-pl43xg-prebump-budgets`) was measured against v0.3.0 by
  hand, three times, with the builds' order flipped every round:

  | Measure | Run 49622238899 | Run 49628890112 | Run 49634045873 |
  | --- | ---: | ---: | ---: |
  | Empty app, first frame (ms) | 583 | 442 | 566 |
  | `styles.docx` drawn, 0.3.0 against 0.4.0 (ms, median of 18) | 1,983 / 2,234 (+12.7%) | 1,417 / 1,435 (+1.3%) | 2,052 / 2,276 (+10.9%) |
  | The same, mean of 18 | +7.8% | +2.7% | +6.5% |
  | `styles.docx` in the test documents (median of 4) | +4.9% | +12.6% | +2.7% |
  | 38 Word documents, sum | +0.6% | +11.0% | +1.8% |
  | The same, rounds 1 and 3 / rounds 2 and 4 | +2.3% / -0.4% | +5.4% / +12.5% | +3.7% / +5.1% |
  | 300-page document drawn (ms, median of 6) | 4,405 / 4,234 (-3.9%) | 2,916 / 2,890 (-0.9%) | 4,293 / 4,440 (+3.4%) |
  | Total PSS after it (KB) | 157,030 / 159,457 | 157,606 / 159,172 | 158,224 / 160,117 |
  | Document sent to the page (ms from creation) | 790 / 784 | 537 / 534 | 772 / 814 |
  | Rendered | 1,702 / 1,742 | 1,099 / 1,097 | 1,704 / 1,779 |
  | Drawn | 1,810 / 2,012 | 1,256 / 1,289 | 1,862 / 2,065 |

  Small documents are drawn later with 0.4.0 in every run, by about 5 to
  8% on the means; two medians of `styles.docx` are over 10%. The two
  builds are equal up to the document message in runs 1 and 2, and the
  reader's own render time of `styles.docx` is not higher (96 against
  90, 61 against 54, 100 against 83 ms). The step from "rendered" to
  "drawn" differed as much on two builds of one app (165 against 330 ms,
  run 49621970564), so the rest is not traced to a cause, and nothing
  was changed for it. Splitting it by pull request needs several runs per
  commit. The APK grows from 1,568,933 to 1,878,568 bytes (+19.7%) and
  the bundle from 1,507,012 to 1,854,239 bytes (+23.0%): the `.odt`
  reader and the equations in the native core for three ABIs and the
  newer reader page (#37 has the parts). v0.3.0 shows its "cannot open"
  page for `.odt` files, so their times are not compared.
  #45 merged as 078a71d2725fde93446b7c6fe18b802a67ca66a2, first named
  as the commit to tag; #48 moved the tag to its own merge commit, which
  has the release notes it changed (the app's code is the same). This
  session cannot create tags: `git push origin v0.4.0` gave
  "error: RPC failed; HTTP 403 curl 22 The requested URL returned error:
  403", and the REST API (`POST repos/.../git/tags`) gave "Write access to
  this GitHub API path is not permitted through this proxy. (HTTP 403)".
  The tag, the release and the Play bundle run are left for the
  maintainer; the steps are under "Release 0.4.0 from a PC" below.
  The release commit against v0.3.0 on one runner, by hand (run
  49659158754, the budgets job with base v0.3.0 and the builds' order
  flipped every round), v0.3.0 / 0.4.0: `styles.docx` first frame 726 /
  712 ms and drawn 1,775 / 1,845 ms (+3.9%; mean of 18 +4.4%); the
  300-page document drawn 3,635 / 3,563 ms (-2.0%); total PSS after it
  158,249 / 157,663 KB; the 38 Word documents +4.9% (rounds 1 and 3
  +3.0%, rounds 2 and 4 +6.6%); janky frames 86.93% / 89.19% (software
  GPU); the APK 1,568,933 / 1,878,568 bytes and the bundle 1,507,018 /
  1,854,245 bytes. The empty app took 564 ms to its first frame.
- #47: the Play description in `fastlane/metadata/android/en-US/` and its
  copy in `store/` (step 9): `.odt` files, equations, the interface
  languages, the language and the version in the settings sheet, where
  its links open, and the WebView version equations need. The short
  description names OpenDocument files (78 characters). The Play listing
  itself is the maintainer's.
- #48: where the time goes when `styles.docx` opens, against 0.3.0,
  after a review of #45 asked about the two medians over 10%. No app code
  changes. Two throwaway branches build each version with the same
  change, so that it logs each step: `ccr-48c57e88-pl43xg-timing-030`
  (v0.3.0) and `ccr-48c57e88-pl43xg-timing-040` (main's app code).
  `timing.js`, loaded first by `reader.html`, and marker scripts between
  the reader's scripts log marks through the console, and the app logs
  them, with the core's start and end, in milliseconds from the
  activity's creation. The budgets job ran them with 30 cold starts per
  build, the order flipped every round, and logged every start's steps.
  Medians of 30 per build, v0.3.0 / 0.4.0, in runs 49672740844 and
  49678596565:

  | Step (ms from the activity's creation) | Run 49672740844 | Run 49678596565 |
  | --- | ---: | ---: |
  | The core has the package | 107 / 102 | 114 / 104 |
  | `reader.html` received | 272 / 244 | 256 / 250 |
  | `android-host.js` has run | 611 / 602 | 616 / 638 |
  | The page's load event | 709 / 702 | 710 / 723 |
  | Document sent to the page | 776 / 722 | 768 / 786 |
  | Drawn | 1,535 / 1,537 | 1,552 / 1,600 |
  | The five deferred scripts fetched (ms) | 42 / 50 | 56 / 48 |
  | The same scripts run, `jszip` to `reader.js` (ms) | 62 / 62 | 66 / 70 |
  | Document received to "rendered" in the page (ms, per start) | 72 / 80 | 73 / 87 |
  | Document sent to drawn (ms, per start) | 709 / 712 | 736 / 696 |
  | Cold start to document drawn (`am`, ms) | 1,733 / 1,775 (+2.4%) | 1,755 / 1,808 (+3.0%) |
  | The same, mean | 1,751 / 1,744 (-0.4%) | 1,742 / 1,782 (+2.3%) |

  Every asset the page loads for `styles.docx`, the same list in both
  (bytes, v0.3.0 / 0.4.0): `reader.html` 10,406 / 17,444, `reader.css`
  40,479 / 45,616, `android.css` 7,525 / 7,525, `android-host.js` 24,126
  / 25,287, `vendor/jszip.min.js` 97,781 / 97,781,
  `vendor/docx-preview.min.js` 75,527 / 75,527, `fixups.js` 111,699 /
  137,578, `fidelity.js` 8,705 / 66,880, `reader.js` 198,859 / 265,237,
  four fonts (IBM Plex Sans 400, 500 and 600, IBM Plex Serif 600) 91,540
  in both, and the core's package 30,494 in both. The scripts are
  516,697 / 668,290 bytes. `math.js` (36,671) is not loaded. The page
  also asks for `/favicon.ico`, which the app refuses.

  The app's part is not slower: the core has the package as early or
  earlier, and the document goes to the page 54 ms earlier to 24 ms
  later (medians, these two runs and run 49678593750 below). The reader
  page's own work, from the
  document to "rendered", is 8 and 14 ms more per start; its larger
  scripts fetch and run in the same time. Nothing is worth deferring
  without changing `reader.js`: the scripts run in 62 to 70 ms in both
  versions, `fidelity.js` (58 KB more, the Chinese and Japanese strings)
  runs in 1 to 2 ms, and the equation code already loads only for a
  document with an equation. The long-task API gave no entries in this
  WebView, so it was not available for this.

  The rest is the WebView laying out and drawing the page. Both versions
  have a pause of about 0.5 s in nearly every start, within its first
  1.5 s, while the page draws no frames and messages to the app wait.
  Where it falls, it holds up the document message, the
  package fetch (1 to 23 ms otherwise, 420 to 560 ms with it) or
  "rendered" reaching the app. Its cause is not found. In half to two
  thirds of the starts of both versions a frame of 150 to 250 ms comes
  after the app has "rendered", and drawn follows it. Split by that, the
  versions take about the same time (cold start to drawn, medians,
  v0.3.0 / 0.4.0):

  | Starts | Run 49672740844 | Run 49678596565 | Run 49678593750 |
  | --- | ---: | ---: | ---: |
  | With that frame after "rendered" (of 30) | 15 / 17 | 15 / 19 | 20 / 20 |
  | Their drawn (ms) | 1,896 / 1,828 | 1,862 / 1,868 | 2,460 / 2,444 |
  | The others' drawn (ms) | 1,588 / 1,639 | 1,652 / 1,651 | 2,063 / 2,044 |

  A median of 18 that falls among the starts with that frame for one
  version and among the others for the other moves by about 250 ms; the
  two medians over 10% were 251 and 224 ms apart.

  Run 49678593750 is the app as merged (branch
  `ccr-48c57e88-pl43xg-timing-plain`, main b08c174 with the budgets
  script set to 30 starts and every start's steps logged) against
  v0.3.0: `styles.docx` first frame 788 / 787 ms and drawn 2,402 / 2,407
  ms (+0.2%; mean 2,285 / 2,275, -0.4%), document sent to drawn 1,350 /
  1,354 ms, the 38 Word documents +0.0%, the 300-page document 4,477 /
  4,467 ms, total PSS after it 157,828 / 157,207 KB. The empty app took
  589 ms to its first frame there.

  How far two builds can differ: in run 49672744458, the timing build of
  0.4.0 and the same build without the second look after a change of
  zoom (`ccr-48c57e88-pl43xg-timing-040-nolook`) were 6.3% apart on the
  median and 4.6% on the mean of 30, the build without it the slower.
  Both do the same work until drawn: in the 60 starts of the timing
  build in runs 49672740844 and 49678596565, the second look never came
  before drawn; it was logged 103 to 191 ms after drawn in 7 of them,
  and after the script had read the log in the others.

  The 38 Word documents (median of 4 opens each): the reader's own
  render time differed by -3 to +18 ms on the 22 one-page documents and
  by 0 to +28 ms on the 14 longer ones (medians over the documents, in
  the seven runs above and before). The sums swing more because a few
  documents have the pause inside their render time. Two of the 38,
  `features/equations.docx` and `reader/alternate-picture.docx`, do not
  open in 0.3.0, which shows its message page sooner, so the sums are
  not like for like: those two add 118 to 2,042 ms to 0.4.0's sum in the
  five runs of the plain builds.

  The timing runs are red in other jobs, as expected for these
  branches: the build job's
  `ReaderAssetsTest.copiedFilesMatchTheirRecordedSums` (`reader.html`
  carries the markers) and, in run 49672744458, the API 34 job's
  `TextOnThePageTest.aPageThatComesOnScreenWithoutAScrollKeepsItsText`
  on the build without the second look, the case #42 fixed. Their
  budgets jobs passed.

  The release notes and CHANGELOG.md say this in place of "not traced to
  a cause". The commit to tag is now #48's merge commit,
  b43656a137c78c38978fdba57329e5751b9f5eaf (run 49684935101 green: JVM
  unit tests 47; API 34 142 tests, 0 failed, 1 skipped; API 26 142
  tests, 0 failed, 136 skipped).
- #49: "Release 0.4.0 from a PC" checks out #48's merge commit by its
  hash.
- #50: two more readings of the #48 runs, from the logs already there.
  How often the long frame comes after "rendered" (starts of 30,
  v0.3.0 / 0.4.0): 15 / 17 (run 49672740844), 15 / 19 (run
  49678596565) and 20 / 20 (run 49678593750). The four runs of 18 have
  only medians; "rendered" to drawn there was 108 / 270, 157 / 192, 158
  / 286 and 174 / 210 ms. Two builds that do the same work until drawn
  (run 49672744458) had 13 / 19, so one run says little. But 0.4.0 had
  at least as many such starts in the three runs that count them, and
  the longer median in the four that do not, so it likely gets that
  frame after "rendered" more often. The cause is not found. Within each
  group the two versions take the same time (#48).
  The reader's own render time per document, in the seven runs against
  v0.3.0 (median of 4 opens each), went up in all seven for
  `reader/saved-rows.docx` (+3 to +74 ms, median +52 on 200 ms; 3 pages
  in 0.3.0, 4 in 0.4.0),
  `reader/wide-tables.docx` (+2 to +154 ms, median +25 on 252 ms) and
  `reader/tall-equation.docx` (+1 to +226 ms, median +14 on 107 ms; its
  equation is drawn now). On the two builds that do the same work these
  moved -29, +44 and -56 ms. `reader/two-column-floats.docx` (median
  +323 on 476 ms, but -357 and -380 in two runs) and
  `reader/long-document.docx` (median +219 on 756 ms, +350 on the same
  work) move too much from run to run to say. That is the desktop
  reader's own work on those documents; `styles.docx` itself rendered
  in 54 to 90 ms with 0.4.0 against 61 to 100 ms with 0.3.0.

## Round 0.3.0 (November 2026)

The request: bring LeanDoc for Android in line with LeanDoc desktop 0.3.2,
add build provenance attestations to the release workflow, and release
0.3.0. The reader and core come from desktop tag v0.3.2 through
`scripts/update-reader-assets.sh`.

### Desktop changes since Android 0.2.0

Android 0.2.0 carries the reader from desktop main a5c1a73. Desktop 0.2.0
(tag v0.2.0, released 2026-11-06) has the same reader; only a timing record
(#34) came between. Desktop releases after 2026-11-06: 0.3.0 and 0.3.1
(2026-11-15) and 0.3.2 (2026-11-16). Desktop main after v0.3.2 adds build
provenance attestations (#46). Between a5c1a73 and v0.3.2 the desktop
changed `assets/reader.js`, `fixups.js` and `reader.css` only: `src/core/`,
`third_party/`, the core tests and `tests/fixtures/` are unchanged.

| Desktop change | Release | On a phone | Plan |
| --- | --- | --- | --- |
| Tables, figures and text boxes that Word floats at the top or foot of a page (wrapped top and bottom) are placed there, across the columns, and text no longer runs over them | 0.3.0 | Yes | Port; emulator tests at phone width |
| Two-column papers lay out in two columns; references keep two columns and a hanging indent | 0.3.0 | Yes | Port; emulator tests at phone width |
| Tab stops sized by the reader: contents pages keep dot leaders and right-aligned page numbers | 0.3.0 | Yes | Port; emulator test |
| Numbered headings take Word's indents and stops; centred labels | 0.3.0 | Yes | Port |
| A section without its own header takes the previous one; page number size and place | 0.3.0 | Yes | Port |
| A footnote with the author's own mark shows that mark | 0.3.0 | Yes | Port |
| An equation wider than its column wraps inside the column | 0.3.0 | Yes | Port |
| A page that starts inside a word ends with a hyphen | 0.3.0 | Yes | Port |
| Small capitals at Word's size, in the run's own font | 0.3.0 | Yes | Port |
| Strict OOXML files keep their styles, lists, notes and tab stops | 0.3.0 | Yes | Port; `kinds/strict.docx` is already a fixture |
| Some documents open more slowly (two-column papers 6 to 11%, Strict files 18% on the desktop) | 0.3.0 | Measure | Open time on the emulator for main and the branch, with the fixtures and the 300-page document, in the port's pull request |
| Fewer near-empty extra pages, also across a section boundary | 0.3.1 | Yes | Port |
| The Microsoft Store lists the app as "LeanDoc Word Viewer" | 0.3.2 | No | Skipped: the Android app keeps its name, package id and launcher label. The Play listing is the maintainer's |
| Store screenshots, the "open .docx without Word" site page, winget and Store manifests, AppStream metadata | 0.3.0 to 0.3.2 | No | Skipped: desktop packaging and site |
| Build provenance attestations for release files (#46) | main after 0.3.2 | Yes, for the release workflow | Own pull request: `release.yml` and a README line |

### Plan

Pull requests, in order. Each one updates this file when it merges.

1. This plan.
2. The budgets job times opening each test document from a cold start
   (the feature fixtures, the desktop's reader test documents once they are
   fixtures, the Strict OOXML file and the store document), for main and
   the branch, next to the 300-page document it already times.
3. The reader and core from desktop v0.3.2 through
   `scripts/update-reader-assets.sh`. The repository's own fixtures have no
   two-column page and no floating table, so the tests open the documents
   the desktop's reader tests build at test time (`tests/reader/make-*.mjs`),
   which the update script now writes into `fixtures/reader/` with the
   desktop's own generators. Failing emulator tests first, at the phone's
   width and fit zoom: a floating table at the top of its page and a figure
   at its foot, across both columns, with no text under them; two columns
   kept; references at their hanging indent; a contents line with its dot
   leader; wide tables inside the page; Word's page count where 0.3.1 fixed
   near-empty pages; Strict OOXML lists. Also on a small phone, in
   landscape and after scrolling by touch. Then the port. The open-time
   numbers for main and the branch go in the pull request; over 10% slower
   needs a reason and, where reasonable, a fix.
4. No text cut off at the fit zoom. In a headless Chromium 141 check at
   phone widths, the desktop's two-column test paper lost the last line of
   a column past the page's edge at 36%, 43% and 66% zoom with the main
   reader, and with the v0.3.2 reader a long table lost its last row at 31%
   to 66%: pages are split at 100% and drawn smaller, where lines take a
   little more room. The first try (#28, closed) put the tests before the
   port; on the CI emulator (WebView 113) the main reader did not lose
   those lines, and its tests failed only on a text box that the 0.2.0
   reader draws 3 px past the page, which the port fixes. So the tests and
   the fix come after the port.
5. Build provenance attestations in `release.yml` (actions/attest-build-provenance
   v4.2.2, pinned to 4d101475d8b20a2381f78447822ac1eab6504dd8) and the README
   line on `gh attestation verify`.
6. Version 0.3.0 (code 5): `CHANGELOG.md`, `README.md`, fastlane changelog
   `5.txt`, release notes in `docs/releases/v0.3.0.md`. The tag, the GitHub
   release and the Play bundle run are left to the maintainer: this session
   cannot push tags.

### Done in round 0.3.0

- #27: this plan.
- #29: the budgets job times opening each test document from a cold
  start, three times per build in turn, with page counts, the drawn time
  and the reader's render time. Run on two builds of the same app (run
  44318752309): the sum over 23 documents differed by 0.7% (41,895 against
  42,172 ms), single documents by up to 25% (notes-superscript.docx,
  1,511 against 1,890 ms). A second run of the same APKs (44322041344)
  differed by 2.7% in the sum. Compare sums, not single documents.
- #30: the reader from desktop v0.3.2 through
  `scripts/update-reader-assets.sh` (reader.js, fixups.js and reader.css;
  the core, its tests and the desktop fixtures were unchanged). The script
  also writes the documents the desktop's reader tests build at test time
  into `fixtures/reader/` (`scripts/desktop-test-documents.mjs`, the
  desktop's own generators; JSZip's clock-dated folder entries get the
  generator's date, so the bytes repeat). `PaperLayoutTest` checks, at the
  phone's fit zoom, on a 320 dp phone, in landscape and after swipes: the
  floating table at the top of its page and the figure at its foot across
  both columns with no text under them, the columns, the references'
  hanging indent, the contents leader, tables inside the page and their
  text inside the cells, Word's page count for the two 0.3.1 documents (2
  and 3 pages; main gave 3 and 4), Strict OOXML list numbers, the paper cut
  short, and the 300-page document. On the tests-only commit 11 of them
  failed (run 44319002438). The fixture provider serves names ending in
  `-cut` cut short. The phone test files gain the two-column paper.
  Measured in three budgets runs (44319086122, 44321116281, 44323772465),
  main against the branch: the APK 1,543,829 to 1,567,345 bytes (+1.5%);
  opening 30 test documents, sum of medians, +1.0%, +2.1% and +0.9%;
  `styles.docx` drawn minus the empty app 1,113 to 1,152, 1,207 to 1,250
  and 1,123 to 948 ms; the 300-page document drawn 3,246 to 3,253 and
  3,540 to 3,809 ms; total PSS after it 152,632 to 156,313, 152,750 to
  155,858 and 153,805 to 157,195 KB (+2.0 to 2.4%, the renderer about
  3.5 MB more). Single render times jump by about 500 ms at random in
  either build (the two-column paper: 204 to 843, 804 to 248, 864 to 860
  ms). The Strict files render 10 to 30 ms slower, as they now get their
  styles.
- #31: the release workflow records a build provenance attestation for
  the release APK and bundle (actions/attest-build-provenance v4.2.2,
  pinned to 4d101475d8b20a2381f78447822ac1eab6504dd8), after the signer
  check and the hashes and before the files are attached; the job has
  `id-token: write` and `attestations: write`. The README says how to
  check a download with `gh attestation verify`. `ReleaseWorkflowTest`
  reads `release.yml`; the repository had no workflow checks before. The
  workflow itself runs only for a tag, so its first run is the 0.3.0
  release.
- #32: no text cut off at the fit zoom. The reader splits pages at 100%
  and gives each section of a split page the height it was measured at;
  drawn smaller, a line or table row can take more room, and the last line
  of a column or row of a table went past the page's edge, where the page
  clips it. In headless Chromium 141 with Noto Serif for Times New Roman,
  the last row of the first page of `wide-tables.docx` was cut off at 31%
  to 66% zoom. `android-host.js` now grows such a section until its text
  is back inside, for each page once it is on screen, and again from the
  measured height after each zoom change. The emulator's WebView 113 lays
  these documents out without the overflow, so `TextOnThePageTest` also
  makes rows or paragraphs 2 px taller once the document is shown, as the
  newer WebView does in effect. Only pages with a section of fixed height
  are watched: watching all 300 pages of the long document made rotation
  56 and 62 ms slower; with the change it measured 418 against 553 ms.
  Opening 30 test documents: -0.8%, +6.0% and +0.1% in three runs; APK
  1,568,933 bytes.
- #33: version 0.3.0 (code 5): `CHANGELOG.md`, `docs/releases/v0.3.0.md`
  (the same notes), fastlane `changelogs/5.txt`, and a README line on
  both. No code changes.

## Round 0.2.0 (November 2026)

The request: make LeanDoc for Android look and work like the other Lean
Apps, with LeanMark desktop 0.6.0 as the reference design.

1. Efficiency review of what runs on open, scroll, find, zoom, view and
   theme switch and rotation; memory; dead code; dependencies; APK size.
   Numbers from release builds in CI. Clear wins in their own pull
   requests.
2. The section highlight on a phone, including the outline shown as a
   sheet, styled like LeanMark's in every theme.
3. The five themes (System, Light, Dark, Dim, Dusk) with LeanMark's
   colours, the theme button's coloured dot with its accessible name, and
   a settings button that opens a sheet with theme, zoom and view. Text
   width does not apply: page view keeps the document's page width, and
   reading view already fills a phone.
4. Port LeanDoc desktop's changes from this round once they are merged:
   themes, the page colour setting (white like paper, or follow the theme,
   remembered) and the highlight look. Reconcile with step 3.
5. Version 0.2.0: version bump, tag v0.2.0, GitHub pre-release with the
   APK, the bundle and their .sha256 files ("Release files" workflow), and
   the "Play bundle" workflow for the tag. Nothing goes to Google Play.

Pull requests, in order:

| Step | Pull request | State |
| --- | --- | --- |
| 1 | #15 Measure reader actions and a large document on the emulator | merged |
| 1 | #16 Export only the JNI entry point from the native library | merged |
| 1 | #17 Leave the Kotlin metadata files out of the APK | merged |
| 1 | #18 Let go of the package once the page has it | merged |
| 2 | #19 The outline as a sheet on phones; the highlight after a long jump | merged |
| 3 | #20 Five themes and the theme dot; settings button and sheet | merged |
| 4 | #21 Port LeanDoc desktop's merged reader changes (Dim and Dusk, settle pass, find, zoom and view fixes) | merged |
| 4 | #23 Port the desktop's theme dot, settings panel, toolbar, page colour and highlight look | merged |
| 5 | #24 Release 0.2.0: version 0.2.0 (code 4), CHANGELOG.md, store and site texts | merged; tag and pre-release from the maintainer's PC |

### Efficiency review

Measured in the "Budgets on the emulator" job: release builds of main and
the branch on one API 34 emulator (x86_64, SwiftShader, no GPU), taking
turns. The action times come from `android-host.js` (#15): from the key or
typed letter to the second animation frame after it. Run 41981911611 for
#15, 41982100237 for #16, 41982189190 for #17.

| Place | What it costs | Measured (main) | Proposed fix | State |
| --- | --- | --- | --- | --- |
| Native library: the C++ runtime is linked statically and all its symbols were exported | Exported code cannot be dropped by `--gc-sections` | 1,977 exported symbols; arm64 `libleandoc.so` 1,122,384 bytes; APK 3,352,010 bytes; arm64 download 735,329 bytes | Export only the JNI entry point (version script) | fixed in #16: 1 symbol; 426,032; 1,540,690; 535,974 |
| Kotlin compiler metadata in the APK | Files only kotlin-reflect reads | 13,728 bytes of the APK, 13,345 of the arm64 download | Leave them out | fixed in #17: 13,728 bytes less, measured on main before #16 |
| The app keeps the sanitized package after the page fetched it | The document's size in the Java heap for as long as it is open; the page keeps its own copy | Java heap 25,120 KB, app PSS 151,833 KB after the 22.5 MB `large-photos.docx` | Drop it once served; a new page reads the file again | fixed in #18: Java heap 1,352 KB |
| Open: WebView, page and document | Cold start to the first page | First frame 145 ms over the empty app; drawn 1,282 ms over its first frame (`styles.docx`); 300 pages drawn in 3,634 ms. WebView created at 211 ms, page loaded at 677, drawn at 1,597 | No clear win: the page's scripts load in about 470 ms and docx-preview renders in about 900. Budget is for a phone (under 1 s); see the phone test | for you to decide |
| Scroll | The reader's scroll handler filters the outline entries and reads page boxes on every scroll event | 87 to 90% janky frames on the software GPU, the same on main and branch | None measurable without a GPU | phone test |
| Find on every keystroke (desktop's known issue) | Searches the whole document per letter | 23 ms per letter (median of 7), slowest 32 ms, 300 pages | Small here; the desktop's fix (a 120 ms pause) came with the port | ported in #21 |
| Zoom step (desktop's known issue) | Lays out the document again | 34 ms to the frame (median of 4); pages out of view are skipped (content-visibility) | None needed on Android | none |
| View switch (desktop's known issue) | On Android the page keeps the package and parses it again; the app does not read the file again | 838 ms render (median of 2, page and reading view, 300 pages) | The desktop's fix (reuse the parsed document) came with the port | ported in #21 |
| Theme switch | Restyles the whole page | 84 ms to the frame (median of 3) | None | none |
| Rotation | The activity is kept; the fit zoom changes and the page is laid out again after the reader's 150 ms settle | 340 ms to the frame with the new zoom (median of 2) | None | none |
| System dark mode switch while reading | The activity is created again: the file is read and cleaned again, the page reloads, and the reading position is lost | 2,789 to 3,435 ms to the document drawn again (one sample per run) | Keep the WebView (uiMode in configChanges) | fixed in #22 |
| Memory while opening | The file, the core's copy and the package are in memory together | not measured separately | The core needs the bytes; none now | none |
| Dead code | The reader page is the desktop's file: tabs, recent files and keyboard shortcuts stay, unused on a phone | none removed | Keep the desktop file unchanged | none |
| Dependencies | The app has no runtime libraries; tests use JUnit, org.json and AndroidX Test | none unused | none | none |
| Fonts | IBM Plex Sans Arabic (88,536 bytes) is for Arabic file names in the toolbar | 88,564 bytes stored, about 6% of the APK after #16 | Keep (same look as desktop), or use the phone's Arabic font | for you to decide |

### Desktop releases after 2026-10-29

None yet: the newest desktop release is v0.1.4 (2026-10-28), and the
reader here is the desktop's 0.1.4 page. Desktop main after it has the
Chocolatey route, the Android closed test sign-up and site changes, none of
which touch the reader. LeanDoc desktop 0.2.0 is being made in this round;
its features are listed here when it is merged.

Desktop features from 0.1.4 that the app lacks, and why:

- Tabs and a later launch opening its files as tabs: Android shows one
  document per window; the system's recent apps list does the rest.
- Recent files: Android's file picker and the opening app keep that list.
- Reload when the file changes: a shared file comes with read access only,
  and no change notice.
- Drag and drop, `leandoc-inspect` and the command-line test hooks: desktop
  only.
- "Open in Word, then LibreOffice": the app offers the file to any other
  app instead.

## Done

- Releases 0.1.0, 0.1.1 and 0.1.2 (2026-10-29 and 30); 0.1.2 is signed with
  the stable release key.
- #15: the budgets job also times find, zoom, the theme and view switch and
  rotation on the 300-page document, and measures memory after a 22.5 MB
  document with two photo-sized pictures (`large-photos.docx`, made by the
  test file provider). The mutation workflow can run one suite.
- #16: the native library exports only its JNI entry point. The release
  APK went from 3,352,010 to 1,540,690 bytes, the arm64 library from
  1,122,384 to 426,032, and the arm64 download from 735,329 to 535,974.
  CI checks the exports (`scripts/check-native-exports.sh`).
- #17: the Kotlin compiler's metadata files are left out of the APK
  (13,728 bytes); CI checks it (`scripts/check-apk-extras.sh`).
- #18: the app lets go of the sanitized package once the page has it.
  After the 22.5 MB `large-photos.docx` the app's Java heap went from
  25,080 to 1,300 KB and the total PSS with the renderer from 221,846 to
  197,739 KB (run 41987890797). The app's PSS after that document varies by
  tens of MB between runs of the same build, so the Java heap is the steadier
  number. The time to draw that document is one sample per build and varied
  (2,112 and 3,143 ms in that run, 1,744 and 1,909 in an earlier one); not
  measured further.
- #19: on a phone the outline opens as a sheet from the bottom edge (the
  desktop page hides it below 760 px), with the current section highlighted
  and kept in view; a tapped entry jumps and closes it; back, the scrim,
  Escape and the close button close it; in landscape the pane returns with
  the current entry in view. After a long jump the highlight is checked
  again once scrolling stops (it stayed several sections off). On a phone
  "Open in another app" is an icon. The phone layout moved to `android.css`.
- #20: LeanMark's five themes (System, Light, Dark, Dim, Dusk) with
  LeanMark 0.6.0's colours for every shared token; the LeanDoc-only tokens
  as LeanDoc desktop's Dim and Dusk choose them (leandoc #27). The theme
  button shows LeanMark's dot and its name says the theme ("Theme: System
  (Dark)"). A settings button opens a sheet with the theme, view and zoom
  (on a phone from the bottom, above 760 px at the right edge). The
  current section is marked as LeanMark marks it. The system bars take the
  theme's toolbar colour. Tab stays inside an open sheet. On a phone the
  view switch is in the sheet and the controls take two rows down to
  320 dp. The reader's theme functions reach the desktop's reader.js
  through `scripts/android-reader.patch` until the desktop has them.
- #21: the reader page from LeanDoc desktop main c43cd1c: Dim and Dusk in
  reader.css (the same values as #20, so Android's copies went), the second
  look for the current section once scrolling stops (Android's workaround
  went), Find after a 120 ms pause in typing, zoom steps that arrive
  together laid out once, and a switch back to a view that reuses the
  parsed document. The patch now adds only the theme dot and its name.
- #22: the system's light and dark switch keeps the activity, the WebView,
  the document and the reading position. System recolours the page and the
  bars in place; a chosen theme does not change.
- #23: the reader page from LeanDoc desktop main a5c1a73: the theme dot
  (#28), the settings panel with theme, view, page colour and zoom (#29),
  the restyled toolbar (#30) and the page colour setting, white like paper
  or the theme's colours (#31), and the highlight look matched to LeanMark
  (#32), which replaces Android's copy. Android's own settings sheet and
  `scripts/android-reader.patch` went. On a phone the desktop's panel is a
  sheet at the bottom without the shortcut list, the document keeps its
  width, back closes it, and the file name and the theme dot stay in the
  toolbar. The app keeps the page colour (`pageColor`: `paper` or `theme`).

- Gradle project: Kotlin, classic Views, no AndroidX or other libraries in
  the app. compileSdk and targetSdk 36, minSdk 26.
- Manifest: no permissions; open-with filters for .docx, .dotx, .docm and
  .dotm (VIEW and SEND); WebView metrics and Safe Browsing off; backup off.
- Reader (PR #2): the desktop reader page from LeanDoc v0.1.4 (docx-preview
  0.4.1, JSZip 3.10.2) in the system WebView, with the desktop's C++ core
  checking and cleaning every document first: macros, ActiveX, OLE objects,
  external relationships, remote templates and images, embedded fonts and
  comments are removed, and tracked changes are accepted. Only the reader
  files and the current document's cleaned package are served; navigation
  is refused; content:// only; 64 MiB limit; legacy .doc files get the
  desktop fallback page with an action that offers them to other apps; a
  crashed renderer is replaced; WebView older than 80 gets a plain message.
- CI: lint, JVM tests, the desktop core's tests with the desktop fixtures,
  release APK and bundle, the permission check, instrumented tests on API 26
  (WebView 69) and API 34 (WebView 113), budgets against the base branch and
  an empty app, APK contents, the arm64 download size and a native-library
  breakdown. Mutation check: `mutations.yml` with `mutations/*.json`.
- Store texts, data safety, content rating, closed-test plan and light and
  dark screenshots in `store/`; signing steps in the README.

## In progress

- Round 0.4.0: steps 1 to 5 of the plan above are merged (see "Done in
  round 0.4.0"), the budgets job can compare two refs by hand (#38), and
  text stays on the page after a turn again (#42). The budgets job now
  flips the order of the builds every round (#44), and "Source and
  issues" opens this repository (#43). Version 0.4.0 is merged (#45) and
  the Play description is updated (#47). #48 traces where the start time
  of `styles.docx` goes against 0.3.0, and the release notes say so. The
  tag, the release and the
  Play bundle run are the maintainer's (below). #46 (step 8) is open: the
  README and the site name `.odt` files, equations, the three interface
  languages and where the settings sheet's links open, with new light and
  dark captures of 0.4.0 for `store/`, the Play listing and the site, and
  the screenshots job also runs for branches with `-store-` in their
  name. It merges after the release exists, because the Pages workflow
  publishes the site from `main`.
- Round 0.3.0 is done: v0.3.0 was tagged and released on 2026-11-18 from
  the maintainer's PC. The README, site and screenshots followed on
  2026-12-03 (#34).
- Round 0.2.0 is done: v0.2.0 was released on 2026-11-06 from the
  maintainer's PC.

## Remaining

- Round 0.4.0: the tag v0.4.0 on #48's merge commit (b43656a), the
  GitHub release and the Play bundle run, from the maintainer's PC
  (below); then merge #46.
- Translations of the 12 strings that exist only on Android (listed in
  #40); they show in English in Chinese and Japanese until then.
- Check one 0.3.0 download with `gh attestation verify`.
- The phone test below, on real hardware, now with the two-column paper:
  check that its floating table and figure, its columns and its last lines
  are all on the page at the fit zoom.
- Play Console setup and the closed test (see `store/closed-test.md`);
  these need the maintainer's account.

### Release 0.4.0 from a PC

This session could not push the tag (#45). The commit to tag is #48's
merge commit, b43656a137c78c38978fdba57329e5751b9f5eaf, which has the
final release notes; the app's code is the same as at #45 (078a71d).
From a clone of this repository, with the GitHub CLI signed in as the
maintainer:

```sh
git fetch origin
git checkout b43656a137c78c38978fdba57329e5751b9f5eaf
tail -n +3 docs/releases/v0.4.0.md > /tmp/v0.4.0-notes.txt
git tag -a v0.4.0 -F /tmp/v0.4.0-notes.txt --cleanup=whitespace
git push origin v0.4.0
gh release create v0.4.0 --title "LeanDoc for Android 0.4.0" \
  --notes-file docs/releases/v0.4.0.md --verify-tag
gh workflow run release.yml -f tag=v0.4.0
gh workflow run play-bundle.yml -f tag=v0.4.0
```

"Release files" uploads to the existing release: `LeanDoc-0.4.0.apk`,
`LeanDoc-0.4.0.aab`, `LeanDoc-0.4.0-debug.apk`, `empty-app.apk` and
`LeanDoc-0.4.0-phone-test-files.zip`, each with a `.sha256`. Check that
the release has all ten files before merging #46. The tag's message and
the release notes are the 0.4.0 entry of CHANGELOG.md.

### Start time against 0.1.2

One emulator run (run 42218047019, draft #25, closed), builds taking turns,
15 cold starts of `styles.docx` each, release builds. The empty app's first
frame: 448 ms (median of 15).

| Build | First frame (median) | Drawn (median) | Drawn minus the empty app | Drawn, lowest to highest |
| --- | ---: | ---: | ---: | --- |
| v0.1.2 | 505 ms | 1,406 ms | 958 ms | 834 to 1,944 ms |
| main 7a6ba41 | 508 ms | 1,368 ms | 920 ms | 1,184 to 1,784 ms, and one start at 2,283 |
| main again (same APK) | 517 ms | 1,364 ms | 916 ms | 777 to 1,508 ms |

Main is 4% faster than 0.1.2 to the drawn document, as close as main is to
itself. In earlier runs the starts fell into two groups about a second
apart; here 44 of 45 were in the fast group. The 1,674 against 1,512 ms in
the last port's budgets were main before and after that port, not 0.1.2.

## Known gaps

- On the emulator, a start of `styles.docx` with either version is drawn
  about 250 ms later when the WebView draws a long frame after the page
  has reported its pages (#48). 0.4.0 likely gets that frame more often:
  it had at least as many such starts in the three runs that count
  them, and a longer median from "rendered" to drawn in the other four
  (#50); why is not found. Two of seven runs
  against v0.3.0 had 0.4.0's median over 10% later; the three runs of
  30 starts per version had it 0.2 to 3.0% later. Both versions also
  have a pause of about 0.5 s early in each start whose cause is not
  found.

- Android draws Times New Roman in the phone's own serif font (Noto
  Serif), which is wider. The desktop's two-column test paper takes 5
  pages on the emulator where Word gives 4; the first line of one of its
  references has a 4.5 pt tab after its number instead of 9.8 pt; and
  its contents entry, nearly as long as the line in that font, wraps and
  ends its page number at 383 pt instead of the 450 pt stop, at 100%
  too: the desktop reader sizes the tab before the line wraps. The
  desktop's reader in headless Chromium 141 with Noto Serif in place of
  Times New Roman gives the same 5 pages and the same short tab; there
  the contents entry still fits on one line.
- The CI emulator has Android System WebView 113. Phones with current
  WebView lay text out a little differently; headless Chromium 141 with
  the same serif font is the closer check, and was used for it.

- Equations are drawn as MathML, which Chromium lays out from version
  109. The equation tests run on the API 34 emulator (WebView 113) and are
  skipped on older WebView; how equations look on WebView 80 to 108 was
  not checked.
- Images and documents linked from outside the file are not shown, by
  design: they would need the network.
- The desktop's 0.1.4 reader is not faster than 0.1.3 on the emulator for
  the 300-page document (6,776 against 6,313 ms in one comparison run);
  whether it is on a phone is part of the phone test.
- The emulator has no GPU, so start time and jank from CI are not the
  budget check, and in some runs the scrolling measure did not register
  frames at all. Start times on it are also bimodal: the same APK measured
  1,622 and 2,434 ms to the drawn document in one run (PR #14).
- On WebView before 128 (the API 34 emulator has 113), boxes inside the
  zoomed page are reported unzoomed (the phone layout and outline tests
  correct for it). The reader's highlight compares those boxes with the
  document area's edge as they are, so on such a WebView the highlight
  moves on later than the heading passes; by how much was not measured.
  Current WebView (128 and later) is not affected.
- The mutation "Do not look at a page that comes on screen" of
  `text-on-page.json` is not caught: the tests that scroll get the
  reader's look on each scroll, and the turn test of #42 gets its look
  after the change of zoom and the second one `android-host.js` asks for.
- On WebView 113 the boxes inside a page do not change between the
  reader's steps when it grows a section, so the section can grow more
  than it needs: 830 to 1,046 px in all 12 steps on the two-column paper,
  where the first step asked for 18 px (run 49602678064). The page then
  ends in blank space; no text is cut off. This is the desktop's
  `reader.js`. Whether current WebView does the same was not checked on
  a phone.
- On WebView before 128 the reader's look on each scroll compares boxes
  reported unzoomed with the document area's edge, so at the fit zoom it
  finds only the page at the top of the screen. The second look #42 asks
  for reaches that page only; a page lower on the screen gets only the
  reader's first look until a scroll brings it to the top of the screen.
- The mutation "Leave an error on screen in the old language" of
  `language.json` cannot fail a test yet: the page draws a failure again
  in the new language itself, and the app's sentences it sends are
  English in all four languages except the out-of-memory one, which a
  test cannot cause.

## Measured numbers

From the budgets job on an API 34 emulator (SwiftShader, no GPU), PR #2,
run 40845337523. The empty app took 1,718 ms to its first frame there.

| Measure | Value |
| --- | ---: |
| Release APK, all ABIs | 3,351,134 bytes |
| What Play delivers to an arm64-v8a phone | 1,527,669 bytes installed, 734,516 download |
| First frame minus the empty app, styles.docx | 229 ms |
| Document drawn minus the empty app's first frame, styles.docx | 3,779 ms |
| long-300-pages.docx drawn after a cold start | 8,497 ms |
| Total PSS after styles.docx, app and renderer | 122,461 KB |
| App PSS after long-300-pages.docx | 71,773 KB |
| WebView renderer PSS after long-300-pages.docx | 81,493 KB |
| Total PSS after long-300-pages.docx | 153,274 KB |

Where the start time goes with styles.docx (ms from the activity's
creation): WebView created 658, page loaded 2,259, document sent 2,270,
document drawn 5,031.

## Phone test

The emulator in CI has no GPU, so its start times and jank do not show what
a phone does. This is the check to run on a real phone. It takes about ten
minutes.

### Install

From the release page on GitHub, download onto the phone:

- `LeanDoc-0.1.0.apk`: the release build (minified), signed with a throwaway
  key. Use this one for timing.
- `LeanDoc-0.1.0-debug.apk`: the debug build, for comparison only. It is slower
  by design.
- `empty-app.apk`: an app with one empty screen, for the start-time
  baseline with adb (it has no launcher icon).
- `LeanDoc-0.1.0-phone-test-files.zip`: the files below. Unzip it into
  Downloads.

Open the APK from the browser's downloads or the Files app and allow the
install when Android asks. Both APKs have the same package name, so the
second replaces the first. To check a download, compare it with its
`.sha256` file.

### Start time

1. Settings > Apps > LeanDoc > Force stop.
2. Start a screen recording (Quick Settings > Screen record), then in the
   Files app tap `styles.docx` in Downloads and choose LeanDoc.
3. Stop the recording when the first page appears. Step through the recording frame
   by frame and note the time from the tap to the first page on screen.
4. Repeat steps 1 to 3 three times and keep the middle value.
5. Do the same with an app that does very little (for example the
   Calculator), and subtract its time: that difference is the number the
   budget means. The budget is under 1 second.

With a computer and adb the system measures it:

```sh
# Start from the launcher icon to the first frame (TotalTime, in ms):
adb shell am force-stop io.github.abooodbah.leandoc
adb shell am start-activity -W -n io.github.abooodbah.leandoc/.MainActivity

# Opening styles.docx: force-stop, clear the log, open the file from the
# Files app as in step 2, then read the time the app reports when the
# content is on screen:
adb shell am force-stop io.github.abooodbah.leandoc
adb logcat -c
adb logcat -d | grep "Fully drawn io.github.abooodbah.leandoc"
```

For the baseline, install `empty-app.apk` from the same release (one
empty screen, no libraries; the same app CI subtracts) and time it the same
way:

```sh
adb install empty-app.apk
adb shell am force-stop io.github.abooodbah.leandoc.baseline
adb shell am start-activity -W -n io.github.abooodbah.leandoc.baseline/.EmptyActivity
```

### Scrolling

1. Settings > System > Developer options > Profile HWUI rendering > On
   screen as bars. (Developer options appear after tapping Build number
   seven times in Settings > About phone.)
2. Open `long-300-pages.docx`. Scroll from the first page to page 50 of long-300-pages.docx with quick flicks.
3. Note how often bars cross the green line, and whether anything stutters
   or shows blank areas.

With adb: `adb shell dumpsys gfxinfo io.github.abooodbah.leandoc reset`, scroll,
then `adb shell dumpsys gfxinfo io.github.abooodbah.leandoc` and note "Janky
frames" and "90th percentile".

### Memory

After scrolling `long-300-pages.docx`: `adb shell dumpsys meminfo io.github.abooodbah.leandoc`
(TOTAL PSS), and for the WebView renderer `adb shell dumpsys meminfo | grep -A40 "Total PSS by process" | grep sandboxed_process`.

### What to send back

Phone model, Android version, the three start times and the empty-app time,
what the scrolling bars looked like, and the memory numbers if you used adb.
