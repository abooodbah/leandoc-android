#!/usr/bin/env bash
# Checks scripts/measure.sh without an emulator. A stand-in adb answers each
# call with output of the right shape and records the installs and the files
# opened. The builds must take turns with their order flipped every round,
# for the cold starts, for the 300-page document and for the test documents;
# each 300-page start must follow a warm-up start after the install; and the
# table must give the medians of the starts timed first and second.
#
#   bash scripts/test-measure.sh
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# One file in each place measure.sh lists test documents from.
mkdir -p "$work/bin" "$work/fixtures/features" "$work/fixtures/reader" "$work/fixtures/kinds" "$work/fixtures/store"
for doc in features/one.docx reader/two.docx kinds/strict.docx store/three.docx kinds/four.odt; do
  : > "$work/fixtures/$doc"
done

cat > "$work/bin/adb" <<'STUB'
#!/usr/bin/env bash
calls=$STUB_DIR/calls
case "$*" in
  "install "*) echo "install $(basename "${*: -1}" .apk)" >> "$calls" ;;
  *"am start-activity -W -n "*".baseline/"*) echo "TotalTime: 600" ;;
  *"am start-activity"*)
    echo "open $(grep -o 'fixtures/[^ ]*' <<<"$*" | cut -d/ -f2-)" >> "$calls"
    echo "TotalTime: 800" ;;
  "logcat -d -v raw -s LeanDocTiming:I")
    printf 'phase drawn 1000 ms\nrendered 3 pages in 500 ms\nrendered 3 pages in 480 ms\n'
    printf 'action zoom 30 ms\naction theme 50 ms\naction find 150 ms\naction resize 350 ms\n' ;;
  "logcat -d") echo "Fully drawn io.github.abooodbah.leandoc/.MainActivity: +1s200ms" ;;
  "shell dumpsys meminfo io.github.abooodbah.leandoc") printf '  Java Heap: 1300\nTOTAL PSS: 70000 TOTAL RSS: 1\n' ;;
  "shell dumpsys meminfo") printf 'Total PSS by process:\n    88,000K: sandboxed_process0 (pid 1)\n\n' ;;
  "shell ps -A -o NAME") echo "sandboxed_process0" ;;
  "shell dumpsys window") echo "mCurrentFocus=Window{1 u0 io.github.abooodbah.leandoc/.MainActivity}" ;;
  "shell dumpsys gfxinfo io.github.abooodbah.leandoc") printf 'Total frames rendered: 120\nJanky frames: 100 (83.33%%)\n90th percentile: 110ms\n' ;;
esac
exit 0
STUB
printf '#!/bin/sh\nexit 0\n' > "$work/bin/sleep"
chmod +x "$work/bin/adb" "$work/bin/sleep"
for name in empty base branch; do echo "$name" > "$work/$name.apk"; done

STUB_DIR=$work PATH="$work/bin:$PATH" ROUNDS=2 STARTS_PER_ROUND=1 LARGE_ROUNDS=2 OPEN_ROUNDS=2 \
  FIXTURE_DIR="$work/fixtures" \
  bash "$here/measure.sh" empty="$work/empty.apk" base="$work/base.apk" branch="$work/branch.apk" \
  > "$work/table.md" 2> "$work/log"

calls=$(tr '\n' ' ' < "$work/calls")
failed=0
expect() {
  if [[ "$calls" != *"$2"* ]]; then
    echo "FAIL: $1"
    failed=1
  fi
}
row() {
  if ! grep -qE "^\| $1 \| [0-9][^|]* \| [0-9][^|]* \|$" "$work/table.md"; then
    echo "FAIL: no row with a number for each build: ${1//\\/}"
    failed=1
  fi
}

small=features/styles.docx
large=features/long-300-pages.docx
docs="open features/one.docx open kinds/strict.docx open reader/two.docx open store/three.docx open kinds/four.odt "
# Cold starts: install, a warm-up start, then one timed start per round.
expect "cold starts: base then branch in round 1, branch then base in round 2" \
  "install base open $small open $small install branch open $small open $small install branch open $small open $small install base open $small open $small "
expect "the 300-page document: base then branch in round 1, branch then base in round 2, each after a warm-up start" \
  "install base open $small open $large install branch open $small open $large install branch open $small open $large install base open $small open $large "
expect "the test documents: base then branch in round 1, branch then base in round 2" \
  "$(for build in base branch branch base; do printf 'install %s open %s %s' "$build" "$small" "$docs"; done)"
row "Cold start to document drawn, styles.docx, lowest to highest \(ms\)"
row "long-300-pages.docx drawn after a cold start \(ms, median of 2\)"
row "long-300-pages.docx drawn, lowest to highest \(ms\)"
row "\*\*Total PSS, app and renderer\*\* \(KB, median of 2\)"
row "All 4 Word documents, timed first"
row "All 4 Word documents, timed second"
row "All 1 OpenDocument files, timed first"
row "All 1 OpenDocument files, timed second"
# "The same, timed first/second in its round", under the cold starts and
# under the 300-page document: two rows each, with a number for each build.
for when in first second; do
  if [ "$(grep -cE "^\| The same, timed $when in its round \(ms, median of 1\) \| [0-9][^|]* \| [0-9][^|]* \|$" "$work/table.md")" != 2 ]; then
    echo "FAIL: the medians of the starts timed $when are not given for the cold starts and the 300-page document"
    failed=1
  fi
done

# Each build is timed first in half of the rounds only if they are even.
for name in ROUNDS LARGE_ROUNDS OPEN_ROUNDS; do
  if ! grep -qE "^$name=\\\$\\{$name:-[0-9]*[02468]\\}$" "$here/measure.sh"; then
    echo "FAIL: $name does not default to an even number"
    failed=1
  fi
done

if [ "$failed" != 0 ]; then
  echo "Calls: $calls"
  cat "$work/table.md"
  exit 1
fi
echo "measure.sh: builds alternate in every round; the table has the first and second medians."
