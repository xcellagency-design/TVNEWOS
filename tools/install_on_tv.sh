#!/bin/bash
# Puts NewOS on the TV from a Mac: download, package, sign, install, open.
# Usage: bash install_on_tv.sh TV_IP [certificate profile, default NewOS]
# Needs Samsung's Tizen extension for VS Code, a Samsung certificate that includes this TV,
# and Developer Mode on the TV.
TV="$1"; PROFILE="${2:-NewOS}"
SDK="${TIZEN_SDK:-$HOME/.tizen-extension-platform}"
WORK="$HOME/NewOS-install"
ZIP="https://codeload.github.com/xcellagency-design/TVNEWOS/zip/refs/heads/claude/practical-einstein-7fpufa"
stop() { echo; echo "STOPPED: $1"; exit 1; }
first() { find "$@" 2>/dev/null | head -1; }

[ -n "$TV" ] || stop "add the TV's IP address, for example: bash install_on_tv.sh 192.168.1.20"
TZ_TOOL=$(first "$SDK" -type f -name tz)
SDB=$(first "$SDK" -type f -name sdb)
PROFILES=$(first "$SDK" -type f -name profiles.xml)
[ -n "$PROFILES" ] || PROFILES=$(first "$HOME/tizen-studio-data" "$HOME/.tizen-extension-platform-data" -type f -name profiles.xml)
echo "tz:       ${TZ_TOOL:-not found}"
echo "sdb:      ${SDB:-not found}"
echo "profiles: ${PROFILES:-not found}"
[ -n "$SDB" ] || stop "Samsung's sdb tool was not found in $SDK"
[ -n "$TZ_TOOL" ] || stop "Samsung's tz tool was not found in $SDK"

echo; echo "1. Downloading NewOS"
mkdir -p "$WORK" || stop "could not create $WORK"
SRC=$(mktemp -d "$WORK/build.XXXXXX") || stop "could not create a build folder"
curl -fsSL "$ZIP" -o "$SRC/newos.zip" || stop "the download failed"
unzip -q "$SRC/newos.zip" -d "$SRC" || stop "the download could not be opened"
APP=$(first "$SRC" -maxdepth 2 -name config.xml); APP=$(dirname "$APP")
[ -f "$APP/config.xml" ] || stop "config.xml is missing from the download"

echo "2. Packaging"
(cd "$APP" && zip -9qrX "$SRC/NewOS.wgt" config.xml index.html icon.png css js img fonts) || stop "packaging failed"

echo "3. Signing with the certificate profile $PROFILE"
if [ -n "$PROFILES" ]; then
  "$TZ_TOOL" pack -t wgt -s "$PROFILE" -p "$PROFILES" -b "$SRC/NewOS.wgt" -o "$SRC/NewOS-signed.wgt" </dev/null
else
  "$TZ_TOOL" pack -t wgt -s "$PROFILE" -b "$SRC/NewOS.wgt" -o "$SRC/NewOS-signed.wgt" </dev/null
fi
[ -f "$SRC/NewOS-signed.wgt" ] || stop "signing failed"
LIST=$(unzip -l "$SRC/NewOS-signed.wgt")
case "$LIST" in *author-signature.xml*) ;; *) stop "the package has no signature";; esac
cp "$SRC/NewOS-signed.wgt" "$WORK/NewOS.wgt"

echo; echo "4. Connecting to $TV"
"$SDB" connect "$TV" </dev/null
"$SDB" devices </dev/null | grep "^$TV:26101.*device" || stop "the TV is not connected"

# TVs up to Tizen 4.0 refuse an app (118012) until they hold the certificate's device profile.
# Samsung's Device Manager calls this "Permit to install applications".
echo; echo "Giving this TV permission to install"
PERMIT="${CERT_DIR:-$HOME/SamsungCertificate/$PROFILE}/device-profile.xml"
if [ ! -f "$PERMIT" ]; then
  echo "permission file: not found. Files in the certificate folder:"
  ls "$(dirname "$PERMIT")"
elif ! grep -q "<" "$PERMIT" || grep -q "BEGIN CERTIFICATE" "$PERMIT"; then
  echo "permission file: found, but it is not a device profile"
else
  DUID=$("$SDB" -s "$TV:26101" shell 0 getduid </dev/null | tr -d '\r\n ')
  if [ -n "$DUID" ] && grep -qF "$DUID" "$PERMIT"; then echo "permission file: found, and it names this TV"
  else echo "permission file: found, but it does not name this TV"; fi
  # The TV names the one folder it accepts files into; /home/developer is refused on retail TVs.
  DEST=$("$SDB" -s "$TV:26101" capability </dev/null | tr -d '\r' | sed -n 's/^sdk_toolpath://p')
  DEST="${DEST:-/home/owner/share/tmp/sdk_tools}"
  OUT=$("$SDB" -s "$TV:26101" push "$PERMIT" "$DEST/" </dev/null 2>&1)
  echo "$OUT"
  case "$OUT" in
    *error*|*cannot*|*"0 file(s) pushed"*) echo "permission file: could NOT be copied to $DEST";;
    *"1 file(s) pushed"*) echo "permission file: copied to $DEST";;
    *) echo "permission file: no clear answer from the TV";;
  esac
fi

echo; echo "5. Installing (this can take a few minutes)"
OUT=$("$TZ_TOOL" install -e "$TV:26101" -p "$WORK/NewOS.wgt" </dev/null 2>&1); CODE=$?
echo "$OUT"
case "$OUT" in *"failed[116]"*) stop "the TV has no storage left. Delete an app on the TV and run this again";; esac
if [ $CODE -ne 0 ] || echo "$OUT" | grep -qiE 'fail|error'; then stop "the TV did not accept the app"; fi

echo; echo "6. Opening NewOS"
"$SDB" -s "$TV:26101" shell 0 was_execute NewOSTV001.NewOS </dev/null
echo; echo "FINISHED. If NewOS did not open by itself, look for it under Apps on the TV."
