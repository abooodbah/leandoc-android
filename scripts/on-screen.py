#!/usr/bin/env python3
"""Measures when a document is on the screen, from screen captures.

    scripts/on-screen.py base=base.apk branch=branch.apk [--rounds 12]

The app's own "drawn" comes from the WebView, whose GPU process may still be
busy: the picture can follow later. This looks at the screen of a running
emulator (1080 x 2400) instead. The instrumented test APK must be installed
first; its fixture provider serves the files.

Every round starts each build once per document, after a warm-up start, and
the first build a second time as if it were another one: that gives the
noise. The order turns and flips round every round. Prints a Markdown table:

    first text   the first capture with half of the final picture's dark pixels
    settled      the first capture after which the picture does not change
    drawn        what the app itself reports, for comparison
"""

import argparse
import base64
import hashlib
import re
import statistics
import struct
import subprocess
import sys
import tempfile
import time
import zlib
from pathlib import Path

PACKAGE = "io.github.abooodbah.leandoc"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
DOCUMENTS = {"styles.docx": ("features/styles.docx", 12), "long-300-pages.docx": ("features/long-300-pages.docx", 18)}
DEVICE = "/data/local/tmp/on-screen"
WIDTH = 1080
# The scroll bar at the right edge fades out long after the document is there.
KEPT_COLUMNS = 1030
DARK = bytes(1 if value < 160 else 0 for value in range(256))
MEASURES = ("first text", "settled", "drawn")


def order(names, turn):
    """The builds in round `turn` (from 0): turned every second round, flipped every other."""
    shift = turn // 2 % len(names)
    turned = names[shift:] + names[:shift]
    return turned[::-1] if turn % 2 else turned


def shades(picture):
    """One byte a pixel, the green one, without the scroll bar's columns."""
    green = picture[1::4]
    return b"".join(green[row:row + KEPT_COLUMNS] for row in range(0, len(green), WIDTH))


def dark(shade):
    return int.from_bytes(shade.translate(DARK), "big")


def differs(one, other):
    changed = (int.from_bytes(one, "big") ^ int.from_bytes(other, "big")).to_bytes(len(one), "big")
    return len(changed) - changed.count(0) > 50


def read(captures, pictures):
    """(first text, settled) in ms from [(ms, name)] and {name: shades}."""
    final = pictures[captures[-1][1]]
    text = dark(final)
    if text.bit_count() < 300:
        raise ValueError("the last picture has no text")
    first = settled = None
    for at, name in captures:
        ink = dark(pictures[name])
        if first is None and (ink & text).bit_count() * 2 >= text.bit_count() and ink.bit_count() <= 2 * text.bit_count():
            first = at
        if differs(pictures[name], final):
            settled = None
        elif settled is None:
            settled = at
    return first, settled


def show(name, shade):
    """Prints a picture into the log as a grey PNG, with its checksum, to be looked at."""
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    rows = len(shade) // KEPT_COLUMNS
    lines = b"".join(b"\0" + shade[row * KEPT_COLUMNS:(row + 1) * KEPT_COLUMNS] for row in range(rows))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", KEPT_COLUMNS, rows, 8, 0, 0, 0, 0)) + \
        chunk(b"IDAT", zlib.compress(lines, 9)) + chunk(b"IEND", b"")
    text = base64.b64encode(png).decode()
    print(f"SHOT {name}.png {hashlib.sha256(png).hexdigest()}", file=sys.stderr)
    for at in range(0, len(text), 4000):
        print(text[at:at + 4000], file=sys.stderr)
    print("SHOT end", file=sys.stderr, flush=True)


def adb(*args):
    return subprocess.run(["adb", *args], check=True, capture_output=True, text=True).stdout


def start(document, seconds, pictured=None):
    adb("logcat", "-c")
    lines = adb("shell", "sh", f"{DEVICE}.sh", PACKAGE, f"content://{PACKAGE}.fixtures/{document}", DOCX, str(seconds), DEVICE)
    captures = [(int(at), name) for at, name in re.findall(r"^(\d+) (\w{8})\s*$", lines, re.M)]
    with tempfile.TemporaryDirectory() as folder:
        adb("pull", DEVICE, folder)
        pictures = {path.name: shades(path.read_bytes()) for path in Path(folder, "on-screen").iterdir() if path.name != "band"}
    first, settled = read(captures, pictures)
    if pictured:
        seen = dict(captures)
        show(f"{pictured}-first-text", pictures[seen[first]])
        show(f"{pictured}-settled", pictures[seen[settled]])
    match = re.search(r"Fully drawn \S+: \+(?:(\d+)s)?(\d+)ms", adb("logcat", "-d"))
    drawn = int(match[1] or 0) * 1000 + int(match[2]) if match else None
    gaps = [after[0] - before[0] for before, after in zip(captures, captures[1:])]
    return {"first text": first, "settled": settled, "drawn": drawn, "gap": statistics.median(gaps)}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("builds", nargs=2, metavar="NAME=APK")
    parser.add_argument("--rounds", type=int, default=12)
    args = parser.parse_args()
    apks = dict(build.split("=", 1) for build in args.builds)
    before, after = apks
    apks["again"] = apks[before]
    adb("push", str(Path(__file__).with_name("on-screen-device.sh")), f"{DEVICE}.sh")
    rows = []
    for turn in range(args.rounds):
        for place, name in enumerate(order(list(apks), turn)):
            adb("install", "-r", "-d", apks[name])
            start_quietly = f"am start-activity -W -n {PACKAGE}/.MainActivity -a android.intent.action.VIEW " \
                            f"-d content://{PACKAGE}.fixtures/features/styles.docx -t {DOCX} --grant-read-uri-permission"
            adb("shell", start_quietly)
            time.sleep(4)
            for document, (path, seconds) in DOCUMENTS.items():
                row = start(path, seconds, f"{name}-{document}" if turn == 0 and name != "again" else None)
                print(f"round {turn + 1} {document} {name} (place {place + 1}): {row}", file=sys.stderr, flush=True)
                rows.append({"document": document, "build": name, **row})

    def values(document, name, measure):
        return [row[measure] for row in rows if row["document"] == document and row["build"] == name and row[measure] is not None]

    print(f"\nFrom screen captures, {args.rounds} rounds, one every "
          f"{statistics.median(row['gap'] for row in rows):.0f} ms. Medians (lowest to highest), ms from the start command; "
          "\"drawn\" is the app's own, from its start.\n")
    print(f"| Document | Measure | {before} | {after} | Change | {before} again | Noise |")
    print("| --- | --- | ---: | ---: | ---: | ---: | ---: |")
    for document in DOCUMENTS:
        for measure in MEASURES:
            found = {name: values(document, name, measure) for name in apks}
            middle = {name: statistics.median(found[name]) for name in apks}
            text = {name: f"{middle[name]:.0f} ({min(found[name])} to {max(found[name])})" for name in apks}
            print(f"| {document} | {measure} | {text[before]} | {text[after]} | {(middle[after] / middle[before] - 1) * 100:+.1f}% | "
                  f"{text['again']} | {(middle['again'] / middle[before] - 1) * 100:+.1f}% |")
    return 0


if __name__ == "__main__":
    sys.exit(main())
