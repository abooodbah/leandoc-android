#!/system/bin/sh
# Runs on the emulator, pushed there by on-screen.py: starts a file and takes
# screen captures for a while. Prints one line per capture: ms from the start
# command to the beginning of the capture, and a checksum of a band of the
# screen where the document's first lines are. One copy of every picture seen
# is kept in FOLDER. Nothing here asks the app; it is what a person would see.
#
#   sh on-screen-device.sh PACKAGE URI TYPE SECONDS FOLDER

# Android's sh counts in 32 bits, too few for the ms of a date: the time since
# the emulator started, which has two decimals, does.
now() {
  read -r up _ < /proc/uptime
  echo $((${up%.*} * 1000 + 1${up#*.} * 10 - 1000))
}

rm -rf "$5"
mkdir -p "$5"
am force-stop "$1"
sleep 1
begun=$(now)
am start-activity -n "$1/.MainActivity" -a android.intent.action.VIEW -d "$2" -t "$3" \
  --grant-read-uri-permission >/dev/null 2>&1 &
for _ in $(seq 1 1000); do
  at=$(($(now) - begun))
  # 16 bytes of header, then 1080 x 2400 pixels of 4 bytes: rows 400 to 1000.
  screencap | tail -c +1728017 | head -c 2592000 > "$5/band"
  band=$(md5sum < "$5/band" | cut -c1-8)
  [ -f "$5/$band" ] || cp "$5/band" "$5/$band"
  echo "$at $band"
  [ "$at" -gt $(($4 * 1000)) ] && break
  sleep 0.03
done
