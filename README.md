# NewOS

A custom home screen for Samsung Tizen TVs, built for the UN43NU6900 (2018, Tizen 4.0).
It runs as a full-screen app on top of Samsung's system. It does not replace the firmware.

![Home screen](preview.jpg)

## What it does

- A layered 3D landscape that follows the real sunrise and sunset in your city. The view
  shifts as you move, and the clock stands behind the mountains
- Live weather: rain, snow, clouds and mist appear in the landscape, and choosing the weather
  shows five days on the shelf (from open-meteo.com, no account needed)
- A screensaver that hides the interface and glides slowly through the landscape
- A curved shelf of solid 3D slabs with your apps, and an All apps page with everything installed on the TV
- Links to websites, opened in the TV browser
- **Today**: tasks for the day, timers, and alarms with snooze. They ring while NewOS is on screen;
  it also asks the TV to open NewOS when an alarm is due, which not every TV may allow
- **Sleep**: a nearly black screen with only a dim time and weather. Up and down change the brightness
- **Phone remote**: arrows, volume, typing, tasks, alarms and apps from a phone, while NewOS is on screen
- **Ask**: an assistant that answers and can set alarms, timers and tasks, change the volume or open apps.
  It uses Google Gemini with your own free key
- Settings for volume, name, city, temperature, clock, scenery, 3D motion and screensaver.
- A to-do board on Home with the day's tasks.
- The holiday under the date, with a Christmas design on December 24 and 25 and a New Year design with
  fireworks and a midnight countdown (`js/holidays.js`). Settings → Home screen can preview or turn them off.
- Settings and tasks are copied to the TV's documents folder, so an update doesn't lose them. The
  assistant key is not copied. The phone remote's pairing code is, and other apps on the TV could read it.
  Turn 3D motion off if the TV feels slow

Remote: arrows move, OK opens, Back goes back. In All apps, hold OK to add an app to Home
or remove it.

## Try it on a computer

Open `index.html` in Chrome or Safari. It shows sample apps there, because the real list
only exists on the TV. Use the arrow keys, Enter and Esc.

## Install on the TV over Wi-Fi (no cable)

The Mac and the TV must be on the same Wi-Fi network.

1. **TV: turn on Developer Mode.** Open **Apps**, press **1 2 3 4 5** on the remote, switch
   Developer mode **On**, and type the Mac's IP address (Mac: System Preferences → Network).
   Then hold the power button until the TV restarts.
2. **Mac: install VS Code and Samsung's Tizen extension.** Samsung has retired Tizen Studio.
   Samsung lists macOS 12.3 (Monterey) as supported, and asks for Python 2.7 on a Mac.
   In VS Code open **Extensions**, search **Tizen**, install **Tizen Extension**, then click
   the **Tizen** icon and choose **Use default path**.
3. **Connect to the TV.** In the Tizen panel open **Device Manager → Connect a Remote Device
   → Add Devices**, enter the TV's IP address (TV: Settings → General → Network → Network
   Status → IP Settings), keep port 26101, and choose **Connect**.
4. **Create a certificate.** Open **Certificate Manager → Create a new Certificate**, choose
   **Samsung**, and sign in with a free Samsung account. Keep the TV connected so its ID can
   be included.
5. **Install.** Run `bash tools/install_on_tv.sh TV_IP` in Terminal. It downloads NewOS, signs
   it with the certificate profile named `NewOS`, installs it and opens it. Run it again to update.
6. **Start in NewOS.** Samsung's **Autorun Last App** setting works for some TVs. On a 2018 NU6900 it
   opens Samsung's own menu instead. There, a Mac on the same Wi-Fi can open NewOS each time the TV
   turns on, while the Mac is awake: try `bash tools/open_on_start.sh TV_IP`, then add `install` to
   keep it running, or `remove` to stop it.

## Phone remote

The phone page is the `phone` folder, served by GitHub Pages. Turn that on once: in this repository open
**Settings → Pages**, choose **Deploy from a branch**, pick the default branch and **/ (root)**, and **Save**.
Then on the TV open **Settings → Phone remote**, turn it on, and scan the code.

The TV and phone meet at two free public message relays (EMQX and HiveMQ). Messages are encrypted with
a secret that is only in the code on your TV, so keep that code private. The relays can still see that
something is sent, and when. **Disconnect all phones** makes a new code.

## Change the defaults

Edit `js/config.js` before installing: name, weather city, units, scenery, websites and the
apps first placed on Home. `tools/make_scenery.py` and
`tools/make_weather.py` redraw the pictures.

App logos come from Simple Icons (CC0); each brand owns its logo.
Encryption is TweetNaCl.js (Unlicense) and the QR codes are drawn by qrcode-generator (MIT).
The typeface is Bricolage Grotesque, under the SIL Open Font License (`fonts/LICENSE.txt`).
