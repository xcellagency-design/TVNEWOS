# NewOS

A custom home screen for Samsung Tizen TVs, built for the UN43NU6900 (2018, Tizen 4.0).
It runs as a full-screen app on top of Samsung's system. It does not replace the firmware.

![Home screen](preview.png)

## What it does

- Clock, date and weather (weather comes from open-meteo.com, no account needed)
- A row of every app installed on the TV, opened with the remote
- A row of favourite websites, opened in the TV browser
- Settings: system name, accent colour, weather city, °C/°F, 12/24-hour clock, screensaver delay
- A dark drifting-clock screensaver

Remote: arrows move, OK opens, Back closes.

## Try it on a computer

Open `index.html` in Chrome or Safari. The app row shows sample tiles there, because the
real list only exists on the TV. Use the arrow keys, Enter and Esc.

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

Edit `js/config.js` before installing: name, weather city, units and the favourites list.
