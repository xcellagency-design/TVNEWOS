/* Edit this file before installing to change the defaults.
   Everything here can also be changed later on the TV, in Settings,
   except the favourites list. */
var NEWOS_CONFIG = {
  name: 'NewOS',          // the name shown in the top corner
  city: '',               // weather city, e.g. 'Chicago'
  units: 'C',             // 'C' or 'F'
  clock24: false,         // true = 18:30, false = 6:30 PM
  accent: 0,              // index into the colour list in Settings
  saverMinutes: 5,        // idle minutes before the screensaver (0 = off)

  /* Websites shown in the Favourites row. They open in the TV browser. */
  favourites: [
    { name: 'YouTube',   url: 'https://www.youtube.com/tv' },
    { name: 'Wikipedia', url: 'https://www.wikipedia.org' },
    { name: 'Weather',   url: 'https://www.windy.com' },
    { name: 'News',      url: 'https://lite.cnn.com' }
  ]
};
