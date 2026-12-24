# NewOS

A custom home screen for Samsung Tizen TVs, built for the UN43NU6900 (2018, Tizen 4.0).
It runs as a full-screen app on top of Samsung's system. It does not replace the firmware.

![Home screen](preview.jpg)

## What it does

- A layered 3D landscape that follows the time of day: dawn, day, dusk and night. The view
  shifts as you move, and the clock stands behind the mountains
- Live weather: rain, snow, clouds and mist appear in the landscape, and choosing the weather
  shows five days on the shelf (from open-meteo.com, no account needed)
- A screensaver that hides the interface and glides slowly through the landscape
- A curved shelf of solid 3D slabs with your apps, and an All apps page with everything installed on the TV
- Links to websites, opened in the TV browser
- Settings for name, city, temperature, clock, scenery, 3D motion and screensaver.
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
2. **Mac: install Tizen Studio** from developer.tizen.org. In its Package Manager, open
   **Extension SDK** and install **TV Extensions** and **Samsung Certificate Extension**.
3. **Connect to the TV.** Open **Device Manager → Remote Device Manager**, add the TV's IP
   address (TV: Settings → General → Network → Network Status → IP Settings) and switch
   the connection on.
4. **Create a certificate.** Open **Certificate Manager**, add a **Samsung** certificate of
   type **TV**, and sign in with a free Samsung account. Keep the TV connected so its ID is
   included.
5. **Import and run.** In Tizen Studio choose **File → Import → Tizen → Tizen Project**,
   pick this folder, then right-click the project and choose **Run As → Tizen Web
   Application**. NewOS opens on the TV and gets its own icon.
6. **Start in NewOS.** On the TV turn on **Settings → General → Smart Features → Autorun
   Last App**, so the TV opens NewOS when it is switched on with NewOS as the last app used.

## Change the defaults

Edit `js/config.js` before installing: name, weather city, units, scenery, websites and the
apps first placed on Home. `tools/make_scenery.py` and
`tools/make_weather.py` redraw the pictures.

App logos come from Simple Icons (CC0); each brand owns its logo.
The typeface is Bricolage Grotesque, under the SIL Open Font License (`fonts/LICENSE.txt`).
