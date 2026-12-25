#!/bin/bash
# Sets up the Mac helper: opens NewOS when the TV turns on, and adds a power button to the phone page.
# Usage: bash mac_helper.sh TV_IP      or: bash mac_helper.sh remove
DIR="$HOME/Library/Application Support/NewOS"
AGENT="$HOME/Library/LaunchAgents/newos.open-on-start.plist"
ZIP="https://codeload.github.com/xcellagency-design/TVNEWOS/zip/${NEWOS_REF:-refs/heads/claude/practical-einstein-7fpufa}"
stop() { echo; echo "STOPPED: $1"; exit 1; }

if [ "$1" = remove ]; then
  launchctl unload "$AGENT" 2>/dev/null
  rm -rf "$AGENT" "$DIR"; echo "REMOVED."; exit
fi
[ -n "$1" ] || stop "add the TV's IP address, for example: bash mac_helper.sh 192.168.1.20"

echo "1. Finding Node"
NODE=""
for n in "$DIR/node" "$HOME/.tizen-extension-platform/server/runtime/node" "$(command -v node)"; do
  [ -f "$n" ] && "$n" -e 'process.exit(typeof WebSocket === "function" && +process.versions.node.split(".")[0] >= 22 ? 0 : 1)' 2>/dev/null && { NODE="$n"; break; }
done
[ -n "$NODE" ] || stop "Node 22 was not found. Install it from https://nodejs.org and run this again"
echo "$NODE"

echo "2. Downloading the helper"
mkdir -p "$DIR" "$HOME/Library/LaunchAgents" || stop "could not create $DIR"
TMP=$(mktemp -d) || stop "could not create a folder"
curl -fsSL "$ZIP" -o "$TMP/newos.zip" && unzip -q "$TMP/newos.zip" -d "$TMP" || stop "the download failed"
SRC=$(dirname "$(find "$TMP" -maxdepth 2 -name config.xml | head -1)")
[ -f "$SRC/mac/helper.js" ] || stop "the helper is missing from the download"
rm -rf "$DIR/new"
mkdir -p "$DIR/new" && cp -R "$SRC/mac" "$SRC/js" "$DIR/new/" || stop "could not copy the helper"
rm -rf "$TMP"
[ "$NODE" = "$DIR/node" ] || cp "$NODE" "$DIR/node" || stop "could not copy Node"

echo "3. Connecting to the TV"
"$DIR/node" "$DIR/new/mac/helper.js" setup "$1" || { echo "Nothing was changed. You can run this again."; exit 1; }

echo "4. Starting it"
launchctl unload "$AGENT" 2>/dev/null
rm -rf "$DIR/app" "$DIR/open_on_start.sh"
mv "$DIR/new" "$DIR/app" || stop "could not put the helper in place"
cat > "$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>newos.open-on-start</string>
  <key>ProgramArguments</key><array><string>$DIR/node</string><string>$DIR/app/mac/helper.js</string><string>run</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$DIR/log.txt</string>
  <key>StandardErrorPath</key><string>$DIR/log.txt</string>
</dict></plist>
PLIST
launchctl load "$AGENT" || stop "the Mac did not accept the helper"
open "$DIR/pair.html"
echo; echo "DONE. Scan the code on the Mac's screen with your phone."
