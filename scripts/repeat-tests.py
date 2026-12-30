#!/usr/bin/env python3
"""Repeats the tests that swipe on several builds, to compare how often they fail.

    scripts/repeat-tests.py --tests test.apk --rounds 18 NAME=APK NAME=APK ...

One emulator runs every build in turn, all with the same test APK, so only the
app differs. The order turns and flips round every round (18 is a multiple of
six, so each of three builds comes in each place equally often). A failed test
is not run again: it counts, and its record is printed whole. The tests write
the record (argument "record", see ReaderRule.kt): every touch, every scroll,
and each time a script sets the scroll position, with the script's name.
"""

import argparse
import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path

PACKAGE = "io.github.abooodbah.leandoc"
TESTS = (
    "ReaderTest#aLongDocumentRendersAndScrollsByTouch",
    "EquationTest#equationsStayDrawnAfterTurningAndScrolling",
    "OutlineSheetTest#aFlickByTouchMovesTheHighlight",
)
OUTCOMES = {"0": "passed", "-1": "failed", "-2": "failed", "-3": "skipped", "-4": "skipped"}

spec = importlib.util.spec_from_file_location("on_screen", Path(__file__).with_name("on-screen.py"))
on_screen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(on_screen)


def outcomes(output):
    """{test: (outcome, stack)} from `am instrument -r`."""
    found, values, key = {}, {}, None
    for line in output.replace("\r", "").splitlines():
        status = re.match(r"INSTRUMENTATION_STATUS: (\w+)=(.*)", line)
        code = re.match(r"INSTRUMENTATION_STATUS_CODE: (-?\d+)", line)
        if status:
            key = status[1]
            values[key] = status[2]
        elif code:
            if code[1] in OUTCOMES:
                name = values["class"].rsplit(".", 1)[-1] + "#" + values["test"]
                found[name] = (OUTCOMES[code[1]], values.get("stack", ""))
            values, key = {}, None
        elif key:
            values[key] += "\n" + line
    return found


def records(log):
    """{test: [record lines]} from the log of one run."""
    found, current = {}, None
    for line in log.splitlines():
        started = re.search(r"TestRunner.*: started: (\w+)\(.*\.(\w+)\)", line)
        if started:
            current = found.setdefault(f"{started[2]}#{started[1]}", [])
        elif current is not None and " REC " in line:
            current.append(line.split(" REC ", 1)[1].rsplit(" (", 1)[0])
    return found


def movement(lines):
    """Where the document was before the first touch, its furthest and last place, and the scripts that moved it since."""
    touched = next((at for at, line in enumerate(lines) if " touchstart at " in line), None)
    if touched is None:
        return {"touches": 0}
    before = int(lines[touched].split(" at ")[1].split()[0])
    tops = [int(match[1]) for match in (re.search(r" scroll (\d+) of", line) for line in lines[touched:]) if match]
    moved = [line for line in lines[touched:] if (match := re.search(r" SET (\d+) to (\d+) by", line)) and match[1] != match[2]]
    return {"touches": sum(" touchstart at " in line for line in lines), "before": before,
            "furthest": max(tops, default=before), "last": tops[-1] if tops else before, "moved by scripts": moved}


def adb(*args, check=True):
    return subprocess.run(["adb", *args], check=check, capture_output=True, text=True, errors="replace").stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("builds", nargs="+", metavar="NAME=APK")
    parser.add_argument("--tests", required=True)
    parser.add_argument("--rounds", type=int, required=True)
    args = parser.parse_args()
    apks = dict(build.split("=", 1) for build in args.builds)
    adb("install", "-r", "-t", args.tests)
    adb("logcat", "-G", "8M")
    names = ",".join(f"{PACKAGE}.{test}" for test in TESTS)
    for turn in range(args.rounds):
        for place, build in enumerate(on_screen.order(list(apks), turn)):
            adb("install", "-r", "-d", "-t", apks[build])
            adb("logcat", "-c")
            output = adb("shell", "am", "instrument", "-w", "-r", "-e", "record", "1", "-e", "class", names,
                         f"{PACKAGE}.test/androidx.test.runner.AndroidJUnitRunner", check=False)
            log = adb("logcat", "-d", "-v", "brief", "LeanDocPage:D", "TestRunner:I", "*:S")
            found, recorded = outcomes(output), records(log)
            for test in TESTS:
                outcome, stack = found.get(test, ("no result", output[-1500:]))
                lines = recorded.get(test, [])
                print("RESULT " + json.dumps({"round": turn + 1, "place": place + 1, "build": build, "test": test,
                                              "outcome": outcome, **movement(lines)}), flush=True)
                if outcome != "passed":
                    print(f"FAILURE {build} round {turn + 1} {test}\n{stack[:1500]}")
                    print("\n".join(f"  {line}" for line in lines[-400:]) + "\nFAILURE end", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
