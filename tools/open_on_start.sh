#!/bin/bash
# Opens NewOS whenever the TV turns on. Runs on a Mac on the same network, while the Mac is awake.
# bash open_on_start.sh TV_IP            try it in this window (Ctrl+C stops it)
# bash open_on_start.sh TV_IP install    keep it running in the background, also after a restart
# bash open_on_start.sh TV_IP remove     stop and remove it
TV="$1"; MODE="${2:-try}"
APP=NewOSTV001.NewOS
API="http://$TV:8001/api/v2"
HOME_DIR="$HOME/Library/Application Support/NewOS"
AGENT="$HOME/Library/LaunchAgents/newos.open-on-start.plist"
PAUSE="${NEWOS_PAUSE:-3}"
[[ "$TV" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+(:[0-9]+)?$ ]] || { echo "Add the TV's IP address, for example: bash open_on_start.sh 192.168.1.20"; exit 1; }
[ -n "$NEWOS_API" ] && API="$NEWOS_API"

say() { echo "$(date '+%H:%M:%S')  $1"; }
get() { curl -s -m 5 "$@" 2>/dev/null; }
router_ok() {                          # if the Mac itself is offline, silence from the TV means nothing
  [ -n "$NEWOS_API" ] && return 0
  local r; r=$(route -n get default 2>/dev/null | awk '/gateway/{print $2}')
  [ -n "$r" ] || return 1
  ping -c1 -t2 "$r" >/dev/null 2>&1 || get http://captive.apple.com >/dev/null
}
tv_state() {
  local info; info=$(get "$API/")
  if [ -z "$info" ]; then router_ok && echo off || echo unknown
  elif echo "$info" | grep -qE '"PowerState" *: *"standby"'; then echo off
  else echo on; fi
}
showing() { get "$API/applications/$APP" | grep -qE '"visible" *: *true'; }
open_newos() {
  local try i answer
  for try in 1 2 3 4 5 6 7 8; do       # the TV often ignores the first requests while it starts
    if showing; then say "NewOS is open"; return 0; fi
    answer=$(get -m 10 -X POST "$API/applications/$APP")
    say "asked the TV to open NewOS: ${answer:-no answer}"
    if echo "$answer" | grep -q true; then
      for i in 1 2 3 4 5 6 7 8 9 10; do   # it can take 15 seconds to load just after the TV starts
        sleep "$PAUSE"
        if showing; then say "NewOS is open"; return 0; fi
      done
      say "the TV said yes but does not show NewOS: $(get "$API/applications/$APP")"
      return 1
    fi
    sleep "$PAUSE"
  done
  say "the TV did not open NewOS"; return 1
}

case "$MODE" in
  install)
    mkdir -p "$HOME_DIR" "$HOME/Library/LaunchAgents" && cp "$0" "$HOME_DIR/open_on_start.sh" || exit 1
    cat > "$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>newos.open-on-start</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$HOME_DIR/open_on_start.sh</string><string>$TV</string><string>run</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict></plist>
PLIST
    launchctl unload "$AGENT" 2>/dev/null
    if launchctl load "$AGENT"; then echo "DONE. NewOS will open when the TV turns on, while this Mac is awake."; else echo "STOPPED: the Mac did not accept it"; exit 1; fi
    exit;;
  remove)
    launchctl unload "$AGENT" 2>/dev/null
    rm -f "$AGENT" "$HOME_DIR/open_on_start.sh"; echo "REMOVED."; exit;;
  try)
    INFO=$(get "$API/")
    if [ -z "$INFO" ]; then say "the TV does not answer. Is it on?"; else
      say "the TV answers. Power state: $(echo "$INFO" | grep -oE '"PowerState" *: *"[a-z]*"' || echo 'not reported')"
      open_newos
    fi
    echo; echo "Now turn the TV off, wait 30 seconds, and turn it on. Ctrl+C stops this.";;
  run) ;;
  *) echo "Unknown word: $MODE"; exit 1;;
esac

WAS=unknown; OFF=0; LAST=$(date +%s)
while :; do
  NOW=$(date +%s)
  if [ $((NOW - LAST)) -gt 40 ]; then WAS=unknown; OFF=0; fi     # the Mac slept: don't interrupt what is on
  LAST=$NOW
  STATE=$(tv_state)
  case "$STATE" in
    off) OFF=$((OFF + 1)); if [ "$OFF" -eq 2 ]; then WAS=off; [ "$MODE" = try ] && say "the TV is off"; fi;;
    on)  if [ "$WAS" = off ]; then [ "$MODE" = try ] && say "the TV is on"; open_newos; LAST=$(date +%s); fi
         [ "$WAS" = unknown ] && [ "$MODE" = try ] && say "watching the TV"
         WAS=on; OFF=0;;
    unknown) WAS=unknown; OFF=0;;
  esac
  sleep "$PAUSE"
done
