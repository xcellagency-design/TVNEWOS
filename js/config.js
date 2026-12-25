/* Edit this file before installing to change the defaults.
   Everything except the websites can also be changed on the TV, in Settings. */
var NEWOS_CONFIG = {
  name: 'NewOS',          // shown at the top of the home screen
  city: '',               // weather city, e.g. 'Chicago'
  units: 'C',             // 'C' or 'F'
  clock24: false,         // true = 18:30, false = 6:30 PM
  scenery: 'auto',        // 'auto' follows the time of day, or 'dawn', 'day', 'dusk', 'night'
  motion: true,           // 3D camera movement; false if the TV feels slow
  saverMinutes: 5,        // idle minutes before the screensaver (0 = off)

  /* The page your phone opens. It is the phone folder of this project, on GitHub Pages. */
  phonePage: 'https://xcellagency-design.github.io/TVNEWOS/phone/',

  /* The websites under the app shelf. They open in the TV browser. */
  favourites: [
    { name: 'Wikipedia', url: 'https://www.wikipedia.org' },
    { name: 'Weather map', url: 'https://www.windy.com' },
    { name: 'News', url: 'https://lite.cnn.com' }
  ],

  /* Apps placed on Home the first time, if they are installed (up to five). */
  firstApps: ['YouTube', 'Netflix', 'Prime Video', 'Disney+', 'Spotify', 'Hulu', 'Max', 'Apple TV', 'Internet']
};
