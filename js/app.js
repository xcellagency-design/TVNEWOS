/* NewOS - a home screen for Samsung Tizen TVs.
   Written in plain ES5 so it runs on the Tizen 4.0 engine (Chromium 56). */
(function () {
  'use strict';

  var ON_TV = typeof window.tizen !== 'undefined';
  var CONFIG = window.NEWOS_CONFIG || {};
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];
  var SCENES = ['auto', 'dawn', 'day', 'dusk', 'night'];
  var SCENE_NAMES = { auto: 'Follows the sun', dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' };
  var SAVER_STEPS = [0, 2, 5, 10, 30];
  var HOLD_MS = 600, TILE_H = 188, COLS = 6;
  var KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 10009, ESC: 27,
    IME_DONE: 65376, IME_CANCEL: 65385 };
  var PIN_SVG = '<svg class="pin" viewBox="0 0 24 24"><path d="M12 3 2 12h3v9h5v-6h4v6h5v-9h3z"/></svg>';

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined) { e.textContent = text; }
    return e;
  }
  function mark(node, on) {
    if (!node) { return; }
    node.classList[on ? 'add' : 'remove']('on');
    var logo = node.querySelector('.logo');        // the chosen app shows its own colour
    if (logo) { logo.style.fill = on ? node.getAttribute('data-tint') : ''; }
  }
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  var toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').className = 'show';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { $('toast').className = ''; }, 2500);
  }

  /* ---------- saved settings ---------- */
  var S = {};
  (function () {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem('newos') || '{}') || {}; } catch (e) { saved = {}; }
    ['name', 'city', 'units', 'clock24', 'scenery', 'motion', 'saverMinutes', 'pins', 'sun'].forEach(function (k) {
      S[k] = saved.hasOwnProperty(k) ? saved[k] : CONFIG[k];
    });
    if (S.motion === undefined) { S.motion = true; }
    if (SCENES.indexOf(S.scenery) < 0) { S.scenery = 'auto'; }
  })();
  function save() { try { localStorage.setItem('newos', JSON.stringify(S)); } catch (e) {} }

  /* ---------- time and scenery ---------- */
  function two(n) { return n < 10 ? '0' + n : '' + n; }
  /* S.sun holds one real sunrise and sunset. Counting in whole days from it keeps the
     scenery right after a restart or without internet; it is refreshed with the weather. */
  var MIN = 60000, DAY = 1440 * MIN;
  function sunScene(now) {
    if (!S.sun) { return ''; }
    var light = S.sun.set - S.sun.rise, t = (((now - S.sun.rise) % DAY) + DAY) % DAY;   // time since sunrise
    if (t >= DAY - 45 * MIN || t < 60 * MIN) { return 'dawn'; }
    if (t >= light - 60 * MIN && t < light + 45 * MIN) { return 'dusk'; }
    return t < light ? 'day' : 'night';
  }
  function readSun(f) {                            // the service gives the city's local time and its UTC offset
    function ms(s) { return Date.parse(s + ':00Z') - f.utc_offset_seconds * 1000; }
    var rise = ms(f.daily.sunrise[0]), set = ms(f.daily.sunset[0]), light = set - rise;
    // near the poles there may be no sunrise at all
    return light > 0 && light < DAY - 105 * MIN ? { rise: rise, set: set } : null;
  }
  var clockShown = '', saverOn = false;
  function tick() {
    var d = new Date(), h = d.getHours(), m = two(d.getMinutes());
    var time = S.clock24 ? two(h) + ':' + m : (h % 12 || 12) + ':' + m;
    var date = DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
    if (time + S.clock24 !== clockShown) {         // repainting the big clock is costly, so only on change
      clockShown = time + S.clock24;
      $('clock').textContent = time;
      if (!S.clock24) { $('clock').appendChild(el('span', '', h < 12 ? 'AM' : 'PM')); }
    }
    $('date').textContent = date;
    var scene = S.scenery;
    if (scene === 'auto') {
      scene = sunScene(d.getTime()) ||              // no city yet: use typical hours
        (h >= 5 && h < 9 ? 'dawn' : h >= 9 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night');
    }
    var look = scene + (S.motion ? '' : ' still') + (saverOn ? ' resting' : '') + airClass;
    if ($('stage').className !== look) { $('stage').className = look; }
  }

  /* ---------- camera: near layers move and grow more than far ones ---------- */
  var layers = [].slice.call(document.querySelectorAll('#world > div'));
  function camera(x, y, zoom) {
    if (!S.motion) { x = y = zoom = 0; }
    layers.forEach(function (n) {
      var d = parseFloat(n.getAttribute('data-depth'));
      n.style.transform = 'translate3d(' + (x * d).toFixed(1) + 'px,' + (y * d).toFixed(1) + 'px,0) scale(' +
        (1 + zoom * d * d).toFixed(4) + ')';
    });
  }

  /* ---------- weather (open-meteo.com, free, no key) ---------- */
  var weatherText = '', weatherRun = 0, airClass = '', forecast = null;
  function sky(c) {                                // [words, glyph, what the scenery shows]
    return c <= 1 ? ['clear', 'sun', ''] : c === 2 ? ['partly cloudy', 'part', ' few'] :
      c === 3 ? ['cloudy', 'cloud', ' many'] : c <= 48 ? ['foggy', 'fog', ' fog'] :
      c <= 57 ? ['drizzle', 'rain', ' many rain'] : c <= 67 ? ['rain', 'rain', ' many rain'] :
      c <= 77 ? ['snow', 'snow', ' many snow'] : c <= 82 ? ['showers', 'rain', ' many rain'] :
      c <= 86 ? ['snow showers', 'snow', ' many snow'] : ['thunderstorms', 'storm', ' many rain'];
  }
  function degrees(n) { return String(Math.round(n)).replace('-', '−') + '°'; }
  function getJSON(url, done) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.timeout = 15000;
    x.onload = function () {
      var data = null;
      try { data = JSON.parse(x.responseText); } catch (e) { data = null; }
      done(data);
    };
    x.onerror = x.ontimeout = function () { done(null); };
    x.send();
  }
  function setWeather(text) { weatherText = text; $('weather').textContent = text; }
  function loadWeather() {
    var run = ++weatherRun, units = S.units;
    if (!S.city) { forecast = null; airClass = ''; S.sun = null; tick(); setWeather('Add your city for weather'); return; }
    if (!weatherText || weatherText.indexOf('°') < 0) { setWeather('Checking the weather'); }
    getJSON('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(S.city), function (g) {
      if (run !== weatherRun) { return; }
      if (!g) { setWeather('No weather, check the internet'); return; }
      if (!g.results || !g.results.length) { setWeather('Can’t find “' + S.city + '”'); return; }
      var p = g.results[0];
      getJSON('https://api.open-meteo.com/v1/forecast?current_weather=true&daily=weathercode,temperature_2m_max,temperature_2m_min,sunrise,sunset' +
        '&timezone=auto&forecast_days=5&latitude=' + p.latitude +
        '&longitude=' + p.longitude + (units === 'F' ? '&temperature_unit=fahrenheit' : ''), function (f) {
        if (run !== weatherRun) { return; }
        var w = f && f.current_weather;
        if (!w) { setWeather('No weather, check the internet'); return; }
        var now = sky(w.weathercode);
        forecast = f.daily || null;
        if (forecast && forecast.sunrise) { S.sun = readSun(f); save(); }
        airClass = now[2];
        tick();
        setWeather(degrees(w.temperature) + ' and ' + now[0] + ' in ' + p.name);
      });
    });
  }

  /* ---------- opening things ---------- */
  function failed(name) { return function () { toast('Couldn’t open ' + name); }; }
  function openApp(app) {
    if (!ON_TV) { toast(app.name + ' opens here on the TV'); return; }
    try { tizen.application.launch(app.id, null, failed(app.name)); } catch (e) { failed(app.name)(); }
  }
  function openSite(site) {
    if (!ON_TV) { window.open(site.url, '_blank'); return; }
    try {
      tizen.application.launchAppControl(
        new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/view', site.url),
        null, null, failed(site.name));
    } catch (e) { failed(site.name)(); }
  }
  function exitApp() {
    if (!ON_TV) { toast('This closes NewOS on the TV'); return; }
    try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
  }

  /* ---------- tiles ---------- */
  var LOGOS = window.NEWOS_LOGOS || {};
  // our own simple drawings, for things that have no brand
  var DRAWN = {
    allapps: 'M3 3h5v5H3zM9.5 3h5v5h-5zM16 3h5v5h-5zM3 9.5h5v5H3zM9.5 9.5h5v5h-5zM16 9.5h5v5h-5zM3 16h5v5H3zM9.5 16h5v5h-5zM16 16h5v5h-5z',
    gallery: 'M2 4h20v16H2zM4 6v9l4.5-4.5 4 4 3-3L20 16V6zM15.5 7.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z',
    internet: 'M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21zm-1 2.300V11H7.600c.2-3.600 1.5-6.300 3.400-7.200zm2 0c1.900.9 3.200 3.600 3.400 7.200H13zM7.300 4.900C6.300 6.5 5.700 8.600 5.600 11h-2a8.5 8.5 0 0 1 3.700-6.100zm9.400 0a8.5 8.5 0 0 1 3.700 6.100h-2c-.1-2.400-.7-4.5-1.700-6.100zM3.600 13h2c.1 2.400.7 4.5 1.700 6.100A8.5 8.5 0 0 1 3.600 13zm4 0H11v7.200c-1.900-.9-3.200-3.600-3.400-7.200zm5.400 0h3.400c-.2 3.600-1.5 6.300-3.400 7.200zm5.400 0h2a8.5 8.5 0 0 1-3.700 6.100c1-1.600 1.600-3.700 1.700-6.100z'
  };
  function logoFor(name) {
    var k = name.toLowerCase().replace(/[^a-z0-9+]/g, '');
    return LOGOS.hasOwnProperty(k) ? LOGOS[k] : DRAWN.hasOwnProperty(k) ? ['#101010', DRAWN[k]] : null;
  }
  function solid(face) {                           // a slab: front, top, two sides, and its light on the ground
    var t = el('div', 'tile');
    t.appendChild(face);
    ['top', 'side l', 'side r', 'floor'].forEach(function (c) { t.appendChild(el('div', c)); });
    return t;
  }
  function makeTile(name, icon) {
    var face = el('div', 'face'), logo = logoFor(name), t;
    face.appendChild(el('div', 'word', name));
    t = solid(face);
    if (logo) {
      t.classList.add('has-logo');
      if (/^(TED|Tubi|Plex|Apple TV)$/i.test(name)) { t.classList.add('wordmark'); }   // the logo is the name
      t.setAttribute('data-tint', logo[0]);
      face.insertAdjacentHTML('afterbegin', '<svg class="logo" viewBox="0 0 24 24"><path fill-rule="evenodd" d="' + logo[1] + '"/></svg>');
    } else if (icon) {                             // no logo of ours, so use the picture the TV has
      var img = new Image();
      img.onload = function () { t.classList.add('pic'); face.insertBefore(img, face.firstChild); };
      img.src = icon.charAt(0) === '/' ? 'file://' + icon : icon;
    }
    return t;
  }

  /* ---------- home ---------- */
  var apps = [];                                   // the apps worth showing, one of each
  var everyApp = [];                               // everything the TV reports, system parts included

  /* Samsung TVs also report their own hidden parts, and some apps two or three times.
     Nothing is lost: the last tile in All apps shows the full list. */
  var LAUNCHERS = ['org.tizen.netflix-app', '9Ur5IzDKqV.TizenYouTube', '111299001912', 'org.tizen.browser'];
  var OWN_APPS = ['internet', 'gallery', 'emanual', 'samsungtvplus', 'tvplus', 'smartthings', 'samsunghealth',
    'universalguide', 'primevideo', 'disney+', 'hulu', 'max', 'hbomax', 'peacock', 'peacocktv', 'slingtv', 'espn', 'bixby', 'pcontv'];
  function key(name) { return name.toLowerCase().replace(/[^a-z0-9+]/g, ''); }
  function fromSystem(a) { return /^(org\.tizen|com\.samsung|com\.tizen)\./i.test(a.id); }
  function isPart(a) {
    var k = key(a.name);
    if (LOGOS.hasOwnProperty(k) || OWN_APPS.indexOf(k) >= 0) { return false; }
    return fromSystem(a) || /^apps?$/i.test(a.name) || /^[a-z0-9]+([-_.][a-z0-9]+)+$/.test(a.name) ||
      /\b(service|popup)\b/i.test(a.name);
  }
  function rank(a) { var i = LAUNCHERS.indexOf(a.id); return i >= 0 ? i : fromSystem(a) ? 200 : 100; }
  function tidy(list) {
    var best = {}, out = [];
    list.forEach(function (a) {
      var k = '$' + (key(a.name) || a.name);
      if (!isPart(a) && (!best[k] || rank(a) < rank(best[k]))) { best[k] = a; }
    });
    list.forEach(function (a) { if (best['$' + (key(a.name) || a.name)] === a) { out.push(a); } });
    return out.length ? out : list;
  }
  var zones = { top: [], apps: [], sites: [] };    // each item: { node, open }
  var ORDER = ['top', 'apps', 'sites'];
  var at = { zone: 'apps', i: 0 }, shelfPos = 0, shelfFirst = 0;

  function appById(id) {
    for (var i = 0; i < everyApp.length; i++) { if (everyApp[i].id === id) { return everyApp[i]; } }
    return null;
  }
  function firstPins() {
    var pins = [];
    (CONFIG.firstApps || []).forEach(function (want) {
      apps.forEach(function (a) {
        if (pins.length < 5 && a.name.toLowerCase() === want.toLowerCase() && pins.indexOf(a.id) < 0) { pins.push(a.id); }
      });
    });
    for (var i = 0; i < apps.length && pins.length < 5; i++) {
      if (pins.indexOf(apps[i].id) < 0) { pins.push(apps[i].id); }
    }
    return pins;
  }
  function pinnedIds() { return S.pins || firstPins(); }

  function buildTop() {
    var bar = $('topbar');
    bar.textContent = '';
    bar.appendChild(el('span', 'name', S.name || 'NewOS'));
    var w = el('span', 'item', weatherText), s = el('span', 'item', 'Settings');
    w.id = 'weather';
    bar.appendChild(w); bar.appendChild(s);
    zones.top = [
      { node: w, open: function () { if (forecast) { openForecast(); } else { openSettings('city'); } } },
      { node: s, open: function () { openSettings(); } }
    ];
  }
  function rise() {                                // new slabs lie flat, then stand up one after another
    zones.apps.forEach(function (item, i) {
      item.node.style.transform = 'translate3d(' + (i - (zones.apps.length - 1) / 2) * 276 +
        'px,120px,-60px) rotateY(0deg) rotateX(80deg)';
      item.node.style.opacity = 0;
      item.node.style.transitionDelay = Math.min(i, 6) * 45 + 'ms';
    });
    $('apps').offsetHeight;                        // apply the start position before moving
    var made = zones.apps;
    setTimeout(function () { made.forEach(function (item) { item.node.style.transitionDelay = ''; }); }, 700);
  }
  function buildShelf() {
    var track = $('apps');
    track.textContent = '';
    showingDays = false;
    zones.apps = [];
    pinnedIds().forEach(function (id) {
      var a = appById(id);
      if (!a) { return; }
      var t = makeTile(a.name, a.iconPath);
      track.appendChild(t);
      zones.apps.push({ node: t, open: function () { openApp(a); } });
    });
    var all = makeTile('All apps');
    track.appendChild(all);
    zones.apps.push({ node: all, open: openLibrary });
    shelfPos = clamp(shelfPos, 0, zones.apps.length - 1);
    if (at.zone === 'apps') { at.i = shelfPos; }
    rise();
  }
  var GLYPHS = {
    sun: 'M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19',
    part: 'M8 3v1.5M2.5 9H4M4 5l1 1M12 5l-1 1M5.3 10.5a3 3 0 0 1 5.4-2.3M9 20h8a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.4 1.200A3.5 3.5 0 0 0 9 20z',
    cloud: 'M7 18h10a4.5 4.5 0 0 0 .6-9A6 6 0 0 0 6.200 10.200 4 4 0 0 0 7 18z',
    fog: 'M4 8h13M7 12h13M3 16h14M9 20h9',
    rain: 'M7 14h10a4 4 0 0 0 .5-8A5.5 5.5 0 0 0 7 7a3.5 3.5 0 0 0 0 7M8 17.5 7 21M12.5 17.5l-1 3.5M17 17.5 16 21',
    snow: 'M7 14h10a4 4 0 0 0 .5-8A5.5 5.5 0 0 0 7 7a3.5 3.5 0 0 0 0 7M8 18v.1M12 20v.1M16 18v.1M8 21.5v.1M16 21.5v.1',
    storm: 'M7 14h10a4 4 0 0 0 .5-8A5.5 5.5 0 0 0 7 7a3.5 3.5 0 0 0 0 7M13 12l-3 5h4l-3 5'
  };
  var showingDays = false;
  function openForecast() {                        // the coming days take the apps' place on the shelf
    var track = $('apps');
    track.textContent = '';
    showingDays = true;
    zones.apps = forecast.time.map(function (day, i) {
      var p = day.split('-'), s = sky(forecast.weathercode[i]), face = el('div', 'face');
      face.appendChild(el('div', 'day-name', i ? DAYS[new Date(p[0], p[1] - 1, p[2]).getDay()] : 'Today'));
      var temp = el('div', 'day-temp', degrees(forecast.temperature_2m_max[i]));
      temp.appendChild(el('span', '', degrees(forecast.temperature_2m_min[i])));
      face.appendChild(temp);
      face.appendChild(el('div', 'day-sky', s[0].charAt(0).toUpperCase() + s[0].slice(1)));
      face.insertAdjacentHTML('beforeend', '<svg class="glyph" viewBox="0 0 24 24"><path d="' + GLYPHS[s[1]] + '"/></svg>');
      var t = solid(face);
      track.appendChild(t);
      return { node: t, open: closeForecast };
    });
    var city = makeTile('Change city');
    track.appendChild(city);
    zones.apps.push({ node: city, open: function () { closeForecast(); openSettings('city'); } });
    $('sites').className = 'hidden';
    at = { zone: 'apps', i: 0 };
    shelfPos = shelfFirst = 0;
    rise();
    paintHome();
  }
  function closeForecast() {
    $('sites').className = '';
    shelfPos = 0;
    at = { zone: 'apps', i: 0 };
    buildShelf();
    paintHome();
  }
  function buildSites() {
    zones.sites = (CONFIG.favourites || []).map(function (f) {
      var n = el('div', 'site', f.name);
      $('sites').appendChild(n);
      return { node: n, open: function () { openSite(f); } };
    });
  }
  function paintHome() {
    ORDER.forEach(function (z) {
      zones[z].forEach(function (item, i) { mark(item.node, z === at.zone && i === at.i); });
    });
    if (at.zone === 'apps') { shelfPos = at.i; }
    shelfFirst = clamp(shelfFirst, shelfPos - COLS + 1, shelfPos);
    shelfFirst = clamp(shelfFirst, 0, Math.max(0, zones.apps.length - COLS));
    var mid = (Math.min(COLS, zones.apps.length) - 1) / 2;
    zones.apps.forEach(function (item, i) {        // stand the slabs on a curve around the viewer
      var d = clamp(i - shelfFirst - mid, -4.5, 4.5), on = at.zone === 'apps' && i === at.i;
      var back = d * d * 10, z = back + (on ? 110 : 0);
      var hold = (1400 - z) / (1400 - back);       // keeps a slab in its place on screen as it steps forward
      item.node.style.transform = 'translate3d(' + (d * 276 * hold).toFixed(1) + 'px,' +
        (on ? (343 * (hold - 1)).toFixed(1) : 0) + 'px,' + z + 'px) rotateY(' + (-d * (on ? 5 : 8)) + 'deg) rotateX(0deg)';
      item.node.style.opacity = Math.abs(d) > 4 ? 0 : 1;
    });
    if (at.zone === 'apps') { camera((shelfFirst + mid - at.i) * 36, 0, 0); }
    else { camera(at.zone === 'top' ? -70 : 60, at.zone === 'top' ? 46 : -24, 0); }
  }
  function nearest(zone, node) {                   // the item closest to the one we are leaving
    var r = node.getBoundingClientRect(), x = r.left + r.width / 2, best = 0, gap = Infinity;
    zones[zone].forEach(function (item, i) {
      var q = item.node.getBoundingClientRect(), g = Math.abs(q.left + q.width / 2 - x);
      if (g < gap) { gap = g; best = i; }
    });
    return best;
  }
  function homeKey(k) {
    var list = zones[at.zone];
    if (showingDays && k !== KEY.LEFT && k !== KEY.RIGHT) { closeForecast(); return; }
    if (k === KEY.LEFT || k === KEY.RIGHT) { at.i = clamp(at.i + (k === KEY.LEFT ? -1 : 1), 0, list.length - 1); }
    else if (k === KEY.UP || k === KEY.DOWN) {
      var z = ORDER[ORDER.indexOf(at.zone) + (k === KEY.UP ? -1 : 1)];
      if (z && zones[z].length) { at = { zone: z, i: z === 'apps' ? shelfPos : nearest(z, list[at.i].node) }; }
    }
    else if (k === KEY.BACK || k === KEY.ESC) { at = { zone: 'apps', i: 0 }; }
    paintHome();
  }

  /* ---------- all apps ---------- */
  var lib = [], libPos = 0, libFirst = 0, libAll = false;
  function openLibrary(all) {
    all = all === true;
    var grid = $('libgrid'), pins = pinnedIds();
    grid.textContent = '';
    lib = (all ? everyApp : apps).map(function (a) {
      var t = makeTile(a.name, a.iconPath);
      t.firstChild.insertAdjacentHTML('beforeend', PIN_SVG);
      if (pins.indexOf(a.id) >= 0) { t.classList.add('pinned'); }
      grid.appendChild(t);
      return { node: t, app: a };
    });
    if (everyApp.length > apps.length) {
      var more = makeTile(all ? 'Show fewer' : 'Show everything');
      grid.appendChild(more);
      lib.push({ node: more, open: function () { openLibrary(!all); } });
    }
    libAll = all;
    $('libhint').textContent = lib.length ? 'Hold OK to add an app to Home or remove it'
      : 'The TV didn’t share its app list. Close NewOS and open it again.';
    libPos = 0; libFirst = 0;
    $('library').className = '';
    screen = 'library';
    paintLibrary();
  }
  function paintLibrary() {
    lib.forEach(function (item, i) { mark(item.node, i === libPos); });
    if (libAll && lib[libPos]) {                   // names repeat here, so show which one this is
      $('libhint').textContent = lib[libPos].app ? lib[libPos].app.id : 'Back to your apps';
    }
    var row = Math.floor(libPos / COLS), rows = Math.ceil(lib.length / COLS);
    libFirst = clamp(clamp(libFirst, row - 3, row), 0, Math.max(0, rows - 4));
    var tilt = S.motion ? 1 : 0;
    $('libgrid').style.transform = 'translateZ(-150px) rotateX(' + tilt * (1.5 - (row - libFirst)) * -3 + 'deg) rotateY(' +
      tilt * (libPos % COLS - 2.5) * -3.2 + 'deg) translateY(' + (-libFirst * TILE_H) + 'px)';
  }
  function libraryKey(k) {
    var last = lib.length - 1;
    if (k === KEY.BACK || k === KEY.ESC) { $('library').className = 'hidden'; screen = 'home'; paintHome(); return; }
    if (k === KEY.LEFT && libPos % COLS) { libPos--; }
    else if (k === KEY.RIGHT && libPos % COLS < COLS - 1 && libPos < last) { libPos++; }
    else if (k === KEY.UP && libPos >= COLS) { libPos -= COLS; }
    else if (k === KEY.DOWN && Math.floor(libPos / COLS) < Math.floor(last / COLS)) { libPos = Math.min(last, libPos + COLS); }
    paintLibrary();
  }
  function togglePin() {
    var item = lib[libPos];
    if (!item || !item.app) { return; }
    var pins = pinnedIds().slice(), i = pins.indexOf(item.app.id);
    if (i >= 0) { pins.splice(i, 1); }
    else {                                         // a second copy of an app takes the first one's place
      var twin = -1;
      pins.forEach(function (id, n) { var a = appById(id); if (a && key(a.name) === key(item.app.name)) { twin = n; } });
      if (twin >= 0) { pins[twin] = item.app.id; } else { pins.push(item.app.id); }
    }
    S.pins = pins;
    save();
    lib.forEach(function (l) { if (l.app) { l.node.classList[pins.indexOf(l.app.id) >= 0 ? 'add' : 'remove']('pinned'); } });
    toast(item.app.name + (i >= 0 ? ' removed from Home' : ' added to Home'));
    buildShelf();
  }

  /* ---------- settings ---------- */
  var optNodes = [], optPos = 0, editing = null;
  function step(list, value, d) { return list[(list.indexOf(value) + d + list.length) % list.length]; }
  var OPTIONS = [
    { label: 'Name', text: 'name', hint: 'What your TV calls itself on the home screen.', after: function () { buildTop(); } },
    { label: 'City', text: 'city', hint: 'Used for the weather on the home screen.', after: function () { forecast = null; airClass = ''; S.sun = null; save(); tick(); setWeather(''); loadWeather(); } },
    { label: 'Temperature', value: function () { return S.units === 'C' ? 'Celsius' : 'Fahrenheit'; },
      change: function () { S.units = S.units === 'C' ? 'F' : 'C'; setWeather(''); loadWeather(); } },
    { label: 'Clock', value: function () { return S.clock24 ? '24-hour' : '12-hour'; },
      change: function () { S.clock24 = !S.clock24; tick(); } },
    { label: 'Scenery', hint: 'Follows sunrise and sunset in your city, or stays on the one you like.',
      value: function () { return SCENE_NAMES[S.scenery]; },
      change: function (d) { S.scenery = step(SCENES, S.scenery, d); tick(); } },
    { label: '3D motion', hint: 'Moving camera, rain and snow. Turn this off if your TV feels slow.',
      value: function () { return S.motion ? 'On' : 'Off'; },
      change: function () { S.motion = !S.motion; tick(); camera(-130, 0, .12); } },
    { label: 'Screensaver', value: function () { return S.saverMinutes ? 'After ' + S.saverMinutes + ' minutes' : 'Off'; },
      change: function (d) { S.saverMinutes = step(SAVER_STEPS, S.saverMinutes, d); } },
    { label: 'Start the screensaver now', gap: true, run: function () { closeSettings(); showSaver(); } },
    { label: 'Close and go to Samsung’s home', run: exitApp }
  ];
  function arrow(dir) {
    return '<svg class="arrow ' + dir + '" viewBox="0 0 22 22"><path d="' +
      (dir === 'l' ? 'M14 3 6 11l8 8' : 'M8 3l8 8-8 8') + '"/></svg>';
  }
  function drawSettings() {
    var box = $('opts');
    box.textContent = '';
    optNodes = OPTIONS.map(function (o, i) {
      var n = el('div', 'opt' + (o.gap ? ' gap' : '') + (i === optPos ? ' on' : ''), o.label);
      if (!o.run) {
        var v = el('span', 'val', o.text ? (S[o.text] || 'Not set') : o.value());
        if (!o.text) { v.insertAdjacentHTML('afterbegin', arrow('l')); v.insertAdjacentHTML('beforeend', arrow('r')); }
        n.appendChild(v);
      }
      box.appendChild(n);
      return n;
    });
    var cur = OPTIONS[optPos];
    $('opthint').textContent = (cur.hint || '') + (cur.text ? ' Press OK to type.' : '');
  }
  function openSettings(field) {
    optPos = 0;
    OPTIONS.forEach(function (o, i) { if (field && o.text === field) { optPos = i; } });
    screen = 'settings';
    camera(-130, 0, .12);
    $('topbar').className = 'hidden';
    $('settings').className = '';
    drawSettings();
  }
  function closeSettings() {
    screen = 'home';
    $('settings').className = 'hidden';
    $('topbar').className = '';
    paintHome();
  }
  function startEdit() {
    var o = OPTIONS[optPos], input = el('input');
    input.type = 'text';
    input.maxLength = 40;
    input.value = S[o.text] || '';
    optNodes[optPos].querySelector('.val').style.display = 'none';
    optNodes[optPos].appendChild(input);
    editing = { input: input, opt: o };
    input.focus();
    input.select();                                // typing replaces the old text
  }
  function endEdit(keep) {
    var e = editing;
    editing = null;
    if (keep) {
      S[e.opt.text] = e.input.value.trim();
      save();
      e.opt.after();
    }
    e.input.blur();
    drawSettings();
  }
  function settingsKey(k) {
    var o = OPTIONS[optPos];
    if (k === KEY.BACK || k === KEY.ESC) { closeSettings(); return; }
    if (k === KEY.UP || k === KEY.DOWN) { optPos = clamp(optPos + (k === KEY.UP ? -1 : 1), 0, OPTIONS.length - 1); }
    else if ((k === KEY.LEFT || k === KEY.RIGHT) && o.change) { o.change(k === KEY.LEFT ? -1 : 1); save(); }
    drawSettings();
  }
  function settingsOk() {
    var o = OPTIONS[optPos];
    if (o.text) { startEdit(); }
    else if (o.run) { o.run(); }
    else { o.change(1); save(); drawSettings(); }
  }

  /* ---------- screensaver ---------- */
  var lastKey = Date.now();
  function drift() { camera(Math.random() * 200 - 100, Math.random() * 60 - 20, .04 + Math.random() * .14); }
  function showSaver() { saverOn = true; tick(); drift(); }
  function hideSaver() {
    if (!saverOn) { return; }
    saverOn = false;
    tick();
    if (screen === 'settings') { camera(-130, 0, .12); } else { paintHome(); }
  }

  /* ---------- remote control ---------- */
  var screen = 'home', okTimer = null, okDown = false, swallow = false;

  function pressOk() {
    if (screen === 'home') { var z = zones[at.zone][at.i]; if (z) { z.open(); } }
    else if (screen === 'library') { var l = lib[libPos]; if (l && l.open) { l.open(); } else if (l) { openApp(l.app); } }
    else { settingsOk(); }
  }
  document.addEventListener('keydown', function (ev) {
    var k = ev.keyCode;
    lastKey = Date.now();
    if (saverOn) { hideSaver(); swallow = k === KEY.OK; ev.preventDefault(); return; }
    if (editing) {
      if (k === KEY.OK || k === KEY.IME_DONE) { endEdit(true); swallow = k === KEY.OK; ev.preventDefault(); }
      else if (k === KEY.BACK || k === KEY.ESC || k === KEY.IME_CANCEL) { endEdit(false); ev.preventDefault(); }
      return;                                      // everything else goes to the keyboard
    }
    if (k === KEY.OK) {                            // OK acts on release, so it can also be held
      ev.preventDefault();
      if (okDown || swallow) { return; }
      okDown = true;
      if (screen === 'library') {
        okTimer = setTimeout(function () { okTimer = null; okDown = false; swallow = true; togglePin(); }, HOLD_MS);
      }
      return;
    }
    if ([KEY.LEFT, KEY.RIGHT, KEY.UP, KEY.DOWN, KEY.BACK, KEY.ESC].indexOf(k) < 0) { return; }
    ev.preventDefault();
    clearTimeout(okTimer); okDown = false;
    if (screen === 'home') { homeKey(k); }
    else if (screen === 'library') { libraryKey(k); }
    else { settingsKey(k); }
  });
  document.addEventListener('keyup', function (ev) {
    if (ev.keyCode !== KEY.OK) { return; }
    clearTimeout(okTimer);
    var act = okDown && !swallow;
    okDown = false; swallow = false;
    if (act) { pressOk(); }
  });
  document.addEventListener('visibilitychange', function () {
    clearTimeout(okTimer); okDown = false; swallow = false; lastKey = Date.now();
    if (!document.hidden) { hideSaver(); tick(); loadWeather(); }
  });

  /* ---------- start ---------- */
  function ready(list) {
    list.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
    everyApp = list;
    apps = tidy(list);
    buildShelf();
    setTimeout(paintHome, 60);                     // the camera settles from the opening view
  }
  function loadApps() {
    if (!ON_TV) {                                  // sample apps for trying it on a computer
      ready(['YouTube', 'Netflix', 'Prime Video', 'Disney+', 'Spotify', 'Plex', 'Internet', 'Gallery', 'Hulu',
        'Apple TV', 'Tubi', 'Pluto TV', 'Twitch', 'Samsung TV Plus', 'SmartThings', 'e-Manual', 'Red Bull TV',
        'Vimeo', 'TED', 'Deezer', 'Crunchyroll', 'Peacock', 'Paramount+', 'YouTube Music', 'Steam Link', 'ESPN']
        .map(function (n) { return { id: n, name: n }; }));
      return;
    }
    try {
      var me = tizen.application.getCurrentApplication().appInfo.id;
      tizen.application.getAppsInfo(function (infos) {
        ready(infos.filter(function (a) { return a.show && a.id !== me && a.name; })
          .map(function (a) { return { id: a.id, name: a.name, iconPath: a.iconPath }; }));
      }, function () { ready([]); });
    } catch (e) { ready([]); }
  }
  function fit() {                                 // scale the 1920x1080 stage to the window
    $('stage').style.transform = 'scale(' + Math.min(window.innerWidth / 1920, window.innerHeight / 1080) + ')';
  }
  window.addEventListener('resize', fit);
  fit(); camera(0, 70, .35); tick(); buildTop(); buildSites(); loadWeather(); loadApps();
  setInterval(function () {
    tick();
    if (saverOn) { drift(); }
    else if (S.saverMinutes && !editing && Date.now() - lastKey > S.saverMinutes * 60000) { showSaver(); }
  }, 10000);
  setInterval(loadWeather, 30 * 60000);
})();
