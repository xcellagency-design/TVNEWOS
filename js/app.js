/* NewOS - a home screen for Samsung Tizen TVs.
   Written in plain ES5 so it runs on the Tizen 4.0 engine (Chromium 56). */
(function () {
  'use strict';

  var ON_TV = typeof window.tizen !== 'undefined';
  var DAY_LOGIC = window.NEWOS_DAY, HOLIDAYS = window.NEWOS_HOLIDAYS;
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
    ['name', 'city', 'units', 'clock24', 'scenery', 'motion', 'saverMinutes', 'pins', 'sun',
      'tasks', 'alarms', 'timer', 'snooze', 'ringing', 'dim', 'link', 'aiKey', 'aiModel', 'holidays'].forEach(function (k) {
      S[k] = saved.hasOwnProperty(k) ? saved[k] : CONFIG[k];
    });
    if (S.motion === undefined) { S.motion = true; }
    if (SCENES.indexOf(S.scenery) < 0) { S.scenery = 'auto'; }
    if (!Array.isArray(S.tasks)) { S.tasks = []; }
    if (!Array.isArray(S.alarms)) { S.alarms = []; }
    if (typeof S.dim !== 'number') { S.dim = 1; }
    if (!S.holidays) { S.holidays = 'auto'; }
  })();
  function save() {
    try { localStorage.setItem('newos', JSON.stringify(S)); } catch (e) {}
    tellPhone();
    clearTimeout(backupTimer);
    backupTimer = setTimeout(backup, 1500);
  }
  /* Installing an update wipes the app's own storage, so a copy is kept in the TV's documents
     folder. Other apps could read that folder, so the assistant key is left out. */
  var backupTimer = null, KEEP_FILE = 'newos-settings.json';
  var started = Date.now(), restoring = false;
  function backup() {
    if (!ON_TV || restoring && Date.now() - started < 10000) { return; }   // never over a copy still being read
    try {
      var copy = JSON.parse(JSON.stringify(S));
      delete copy.aiKey;
      delete copy.ringing;
      tizen.filesystem.resolve('documents', function (dir) {
        var file;
        try { file = dir.resolve(KEEP_FILE); } catch (e) { file = null; }
        try {
          (file || dir.createFile(KEEP_FILE)).openStream('w', function (out) { out.write(JSON.stringify(copy)); out.close(); }, function () {}, 'UTF-8');
        } catch (e) {}
      }, function () {}, 'rw');
    } catch (e) {}
  }
  function restore() {                             // only after an update: nothing saved yet, but a copy exists
    if (!ON_TV || localStorage.getItem('newos')) { return; }
    restoring = true;
    try {
      tizen.filesystem.resolve('documents/' + KEEP_FILE, function (file) {
        file.openStream('r', function (input) {
          var text = input.read(file.fileSize), data;
          input.close();
          try { data = JSON.parse(text); } catch (e) { return; }
          if (!data || typeof data !== 'object') { return; }
          clearTimeout(backupTimer);
          localStorage.setItem('newos', JSON.stringify(data));
          location.reload();
        }, function () {}, 'UTF-8');
      }, function () {}, 'r');
    } catch (e) {}
  }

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
  function clockText(h, m) { return S.clock24 ? two(h) + ':' + two(m) : (h % 12 || 12) + ':' + two(m); }
  function timeText(h, m) { return clockText(h, m) + (S.clock24 ? '' : h < 12 ? ' AM' : ' PM'); }
  function tick() {
    var d = new Date(), h = d.getHours();
    var time = clockText(h, d.getMinutes());
    var date = DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
    var holiday = HOLIDAYS.on(d), look = S.holidays === 'auto' ? holiday.look : S.holidays === 'off' ? '' : S.holidays;
    var big = S.holidays === 'off' ? '' : holiday.big;
    if ($('holiday').textContent !== holiday.name) { $('holiday').textContent = holiday.name; }
    if (big || time + S.clock24 !== clockShown) {  // repainting the big clock is costly, so only on change
      clockShown = big || time + S.clock24;
      $('clock').textContent = big || time;
      $('clock').className = !big && time.length > 4 ? 'long' : '';
      if (!S.clock24 && !big) { $('clock').appendChild(el('span', '', h < 12 ? 'AM' : 'PM')); }
    }
    $('date').textContent = date;
    var scene = look || S.scenery;
    if (scene === 'auto') {
      scene = sunScene(d.getTime()) ||              // no city yet: use typical hours
        (h >= 5 && h < 9 ? 'dawn' : h >= 9 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night');
    }
    var air = look === 'xmas' ? ' snow' : look ? '' : airClass;   // always a white Christmas, and clear skies for fireworks
    var classes = scene + (S.motion ? '' : ' still') + (saverOn ? ' resting' : '') + (sleeping ? ' asleep' : '') + air;
    if ($('stage').className !== classes) { $('stage').className = classes; }
    if (sleeping) { paintSleep(); }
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
  function setWeather(text) { weatherText = text; fitTop(); }
  function fitTop() {                              // long weather gives up its city, then our name, before touching the date
    var room = 1920 - 72 - 96 - 48 - $('date').offsetWidth, name = document.querySelector('.name');
    name.style.display = '';
    $('weather').textContent = weatherText;
    if ($('topbar').offsetWidth > room) { $('weather').textContent = weatherText.split(' in ')[0]; }
    if ($('topbar').offsetWidth > room) { name.style.display = 'none'; }
  }
  var weatherRetry = null;
  function noWeather() {                           // the TV's Wi-Fi needs a while after it turns on, so ask again soon
    if (weatherText.indexOf('°') < 0) { setWeather('No weather, trying again'); }
    clearTimeout(weatherRetry);
    weatherRetry = setTimeout(loadWeather, 15000);
  }
  function loadWeather() {
    clearTimeout(weatherRetry);
    var run = ++weatherRun, units = S.units;
    if (!S.city) { forecast = null; airClass = ''; S.sun = null; tick(); setWeather('Add your city for weather'); return; }
    if (!weatherText) { setWeather('Checking the weather'); }
    getJSON('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(S.city), function (g) {
      if (run !== weatherRun) { return; }
      if (!g) { noWeather(); return; }
      if (!g.results || !g.results.length) { setWeather('Can’t find “' + S.city + '”'); return; }
      var p = g.results[0];
      getJSON('https://api.open-meteo.com/v1/forecast?current_weather=true&daily=weathercode,temperature_2m_max,temperature_2m_min,sunrise,sunset' +
        '&timezone=auto&forecast_days=5&latitude=' + p.latitude +
        '&longitude=' + p.longitude + (units === 'F' ? '&temperature_unit=fahrenheit' : ''), function (f) {
        if (run !== weatherRun) { return; }
        var w = f && f.current_weather;
        if (!w) { noWeather(); return; }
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
  var NO_PICTURE = ['primevideo'];                 // the TV only has a blank placeholder for these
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
    } else if (icon && NO_PICTURE.indexOf(key(name)) < 0) {                         // no logo of ours, so use the picture the TV has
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
    zones.top = [
      ['weather', weatherText, function () { if (forecast) { openForecast(); } else { openSettings('city'); } }],
      ['todo', '', function () { openPage(TODAY); }],
      ['ask', 'Ask', function () { openPage(ASK); }],
      ['sleep', 'Sleep', startSleep],
      ['set', 'Settings', function () { openSettings(); }]
    ].map(function (t) {
      var n = el('span', 'item', t[1]);
      n.id = t[0];
      bar.appendChild(n);
      return { node: n, open: t[2] };
    });
    paintToday();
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

  /* ---------- the panel: settings, today, assistant ----------
     A page is { title, rows(), note(), back }. A row is one of
       change(d)      left and right change it, OK steps forward
       input          { value, save(text) }: OK opens the keyboard
       run()          OK does it
     and may have value(), hint, hold(), gap, done (true or false draws a tick box). */
  var page = null, rows = [], optNodes = [], optPos = 0, optScroll = 0, editing = null;
  function step(list, value, d) { return list[(list.indexOf(value) + d + list.length) % list.length]; }
  function go(label, target, hint) { return { label: label, hint: hint, arrow: true, run: function () { openPage(target); } }; }
  function setting(k, label, hint, after) {
    return { label: label, field: k, hint: hint,
      input: { value: S[k], save: function (text) { S[k] = text; save(); after(); } } };
  }

  /* ---------- volume ---------- */
  var audio = (function () {
    var level = 20, mute = false;                  // stands in for the TV when trying this on a computer
    if (!ON_TV) {
      return { get: function () { return level; }, set: function (n) { level = n; }, muted: function () { return mute; }, mute: function (on) { mute = on; } };
    }
    var a = null;
    try { a = tizen.tvaudiocontrol; a.getVolume(); } catch (e) { return null; }
    return {
      get: function () { try { return a.getVolume(); } catch (e) { return 0; } },
      set: function (n) { try { a.setVolume(n); } catch (e) { toast('The TV didn’t allow that'); } },
      muted: function () { try { return a.isMute(); } catch (e) { return false; } },
      mute: function (on) { try { a.setMute(on); } catch (e) { toast('The TV didn’t allow that'); } }
    };
  })();
  function setVolume(n) {
    if (!audio) { return; }
    if (audio.muted()) { audio.mute(false); }
    audio.set(clamp(Math.round(n), 0, 100));
    tellPhone();
  }

  /* ---------- pages: settings ---------- */
  var SETTINGS = { title: 'Settings', rows: function () {
    var list = [], own = null;
    if (audio) {
      list.push({ label: 'Volume', value: function () { return audio.muted() ? 'Muted' : String(audio.get()); },
        change: function (d) { setVolume(audio.get() + d); } });
      list.push({ label: 'Mute', value: function () { return audio.muted() ? 'On' : 'Off'; },
        change: function () { audio.mute(!audio.muted()); tellPhone(); } });
    }
    list.push(go('Home screen', LOOK, 'Name, city, clock, scenery and screensaver.'));
    list.push(go('Phone remote', PHONE, 'Control NewOS and add tasks from your phone.'));
    list.push(go('AI assistant', AI_SETUP, 'Turn on Ask with a free key from Google.'));
    list.push(go('About this TV', ABOUT, 'Free space, network and model.'));
    everyApp.forEach(function (a) { if (!own && /^(tv )?settings$/i.test(a.name)) { own = a; } });
    if (own) {
      list.push({ label: 'Samsung’s own settings', hint: 'Picture, sound and Wi-Fi can only be changed there.', run: function () { openApp(own); } });
    }
    list.push({ label: 'Start the screensaver now', gap: true, run: function () { closePanel(); showSaver(); } });
    list.push({ label: 'Close and go to Samsung’s home', run: exitApp });
    return list;
  } };
  var LOOK = { title: 'Home screen', back: SETTINGS, rows: function () { return [
    setting('name', 'Name', 'What your TV calls itself on the home screen.', buildTop),
    setting('city', 'City', 'Used for the weather on the home screen.', function () { forecast = null; airClass = ''; S.sun = null; save(); tick(); setWeather(''); loadWeather(); }),
    { label: 'Temperature', value: function () { return S.units === 'C' ? 'Celsius' : 'Fahrenheit'; },
      change: function () { S.units = S.units === 'C' ? 'F' : 'C'; setWeather(''); loadWeather(); } },
    { label: 'Clock', value: function () { return S.clock24 ? '24-hour' : '12-hour'; },
      change: function () { S.clock24 = !S.clock24; tick(); } },
    { label: 'Scenery', hint: 'Follows sunrise and sunset in your city, or stays on the one you like.',
      value: function () { return SCENE_NAMES[S.scenery]; },
      change: function (d) { S.scenery = step(SCENES, S.scenery, d); tick(); } },
    { label: 'Holiday designs', hint: 'Automatic changes the screen on the day itself. Pick one to see it now.',
      value: function () { return { auto: 'Automatic', off: 'Off', xmas: 'Christmas', newyear: 'New Year' }[S.holidays]; },
      change: function (d) { S.holidays = step(['auto', 'xmas', 'newyear', 'off'], S.holidays, d); tick(); } },
    { label: '3D motion', hint: 'Moving camera, rain and snow. Turn this off if your TV feels slow.',
      value: function () { return S.motion ? 'On' : 'Off'; },
      change: function () { S.motion = !S.motion; tick(); camera(-130, 0, .12); } },
    { label: 'Screensaver', value: function () { return S.saverMinutes ? 'After ' + S.saverMinutes + ' minutes' : 'Off'; },
      change: function (d) { S.saverMinutes = step(SAVER_STEPS, S.saverMinutes, d); } }
  ]; } };
  var facts = [];
  var ABOUT = { title: 'About this TV', back: SETTINGS, open: function () {
    facts = [];
    function add(prop, read) {
      try {
        tizen.systeminfo.getPropertyValue(prop, function (v) {
          try { read(v).forEach(function (f) { if (f[1]) { facts.push(f); } }); } catch (e) {}
          redraw();
        }, function () {});
      } catch (e) {}
    }
    function size(n) { return n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB'; }
    add('STORAGE', function (v) { return [['Free space', size(v.units[0].availableCapacity) + ' of ' + size(v.units[0].capacity)]]; });
    add('BUILD', function (v) { return [['Model', v.model]]; });
    add('WIFI_NETWORK', function (v) { return v.status === 'ON' ? [['Wi-Fi', v.ssid], ['Address', v.ipAddress]] : []; });
    add('ETHERNET_NETWORK', function (v) { return [['Cable address', v.ipAddress]]; });
  }, rows: function () {
    return [{ label: 'NewOS', value: function () { return 'Version 1.2'; }, run: function () {} }].concat(facts.map(function (f) {
      return { label: f[0], value: function () { return f[1]; }, run: function () {} };
    }));
  } };

  /* ---------- pages: today ---------- */
  var newId = 0;
  function makeId() { return Date.now().toString(36) + (newId++); }
  function byId(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }
  function planChanged() { save(); paintToday(); planSystemAlarms(); redraw(); }
  function addTask(text) {
    text = String(text || '').trim().slice(0, 80);
    if (!text) { return ''; }
    S.tasks.push({ id: makeId(), text: text, done: 0 });
    planChanged();
    return 'Added “' + text + '”';
  }
  function toggleTask(id) { var t = byId(S.tasks, id); if (t) { t.done = t.done ? 0 : Date.now(); planChanged(); } }
  function removeFrom(k, id) { S[k] = S[k].filter(function (x) { return x.id !== id; }); planChanged(); }
  function setAlarm(a) { a.on = true; a.next = DAY_LOGIC.nextRing(a, Date.now()); planChanged(); }
  function addAlarm(h, m, repeat) {
    var a = { id: makeId(), h: h, m: m, repeat: repeat, on: true };
    S.alarms.push(a);
    setAlarm(a);
    return a;
  }
  function flipAlarm(id) { var a = byId(S.alarms, id); if (a) { if (a.on) { a.on = false; planChanged(); } else { setAlarm(a); } } }
  function startTimer(mins) {
    S.timer = { mins: mins, end: Date.now() + mins * MIN };
    planChanged();
    return mins + ' minute timer started';
  }
  function stopTimer() { S.timer = null; planChanged(); }
  var ALARM_NOTE = 'Rings while NewOS is on screen, also in Sleep mode.';
  var timerPick = 10, TIMER_STEPS = [1, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120];
  var TODAY = { title: 'Today', rows: function () {
    var list = [{ label: 'Add a task', input: { value: '', save: addTask } }];
    S.tasks.forEach(function (t) {
      list.push({ label: t.text, done: !!t.done, hint: 'OK ticks it off. Hold OK to delete it.',
        run: function () { toggleTask(t.id); }, hold: function () { removeFrom('tasks', t.id); } });
    });
    if (S.timer) {
      list.push({ label: 'Timer', gap: true, hint: 'Press OK to stop it.', value: function () { return S.timer ? DAY_LOGIC.left(S.timer.end, Date.now()) : ''; }, run: stopTimer });
    } else {
      list.push({ label: 'Timer', gap: true, hint: 'Left and right change the time. OK starts it.', value: function () { return timerPick + ' minutes'; },
        change: function (d) { timerPick = step(TIMER_STEPS, timerPick, d); }, run: function () { toast(startTimer(timerPick)); } });
    }
    S.alarms.forEach(function (a) {
      list.push({ label: 'Alarm ' + timeText(a.h, a.m), hint: 'OK changes it. Hold OK to delete it.', arrow: true,
        value: function () { return a.on ? DAY_LOGIC.REPEAT_NAMES[a.repeat] : 'Off'; },
        run: function () { editAlarm(a); }, hold: function () { removeFrom('alarms', a.id); } });
    });
    list.push({ label: 'New alarm', hint: ALARM_NOTE, arrow: true, run: function () { editAlarm(addAlarm(7, 0, 'daily')); } });
    return list;
  } };
  function editAlarm(a) {
    var DAY_MIN = 1440;
    function move(mins) { var t = (a.h * 60 + a.m + mins + DAY_MIN) % DAY_MIN; a.h = Math.floor(t / 60); a.m = t % 60; setAlarm(a); }
    openPage({ title: 'Alarm', back: TODAY, rows: function () { return [
      { label: 'Hour', value: function () { return timeText(a.h, a.m); }, change: function (d) { move(d * 60); } },
      { label: 'Minutes', value: function () { return ':' + two(a.m); }, change: function (d) { move(d * 5); } },
      { label: 'Repeat', value: function () { return DAY_LOGIC.REPEAT_NAMES[a.repeat]; },
        change: function (d) { a.repeat = step(DAY_LOGIC.REPEATS, a.repeat, d); setAlarm(a); } },
      { label: 'Alarm is', value: function () { return a.on ? 'On' : 'Off'; }, hint: ALARM_NOTE, change: function () { flipAlarm(a.id); } },
      { label: 'Done', gap: true, run: function () { openPage(TODAY); } },
      { label: 'Delete this alarm', run: function () { removeFrom('alarms', a.id); openPage(TODAY); } }
    ]; } });
  }
  function paintToday() {
    var open = S.tasks.filter(function (t) { return !t.done; }).length;
    var words = open ? open + ' to do' : 'Today';
    if ($('todo').textContent !== words) { $('todo').textContent = words; fitTop(); }
    var board = $('board'), list = S.tasks.filter(function (t) { return !t.done; });
    var shown = JSON.stringify(list);
    if (board.getAttribute('data-shown') !== shown) {
      board.setAttribute('data-shown', shown);
      board.textContent = '';
      var face = el('div', 'face');
      face.appendChild(el('h3', '', 'To do'));
      list.slice(0, list.length > 4 ? 3 : 4).forEach(function (t, i) {
        var row = el('div', 'job');
        row.appendChild(el('b', '', (i + 1) + '.'));
        row.appendChild(el('span', '', t.text));
        face.appendChild(row);
      });
      if (list.length > 4) { face.appendChild(el('div', 'job more', 'and ' + (list.length - 3) + ' more')); }
      if (!list.length) { face.appendChild(el('div', 'job more', S.tasks.length ? 'All done for today' : 'Choose Today to add a task')); }
      board.appendChild(face);
      board.appendChild(el('div', 'top'));
      board.appendChild(el('div', 'side l'));
    }
    $('running').textContent = S.timer ? 'Timer ' + DAY_LOGIC.left(S.timer.end, Date.now()) : '';
  }

  /* ---------- pages: phone ---------- */
  var PHONE = { title: 'Phone remote', back: SETTINGS, rows: function () {
    var list = [{ label: 'Phone remote', value: function () { return S.link ? 'On' : 'Off'; },
      hint: 'Your phone and TV meet at a free public relay. Everything is locked first, so only your phone and TV can read it.',
      change: function () { if (S.link) { linkOff(); S.link = ''; } else { S.link = NEWOS_LINK.newCode(); linkOn(); } } }];
    if (S.link) {
      list.push({ label: 'Disconnect all phones', hint: 'Makes a new code. Phones you used before stop working.',
        run: function () { linkOff(); S.link = NEWOS_LINK.newCode(); save(); linkOn(); toast('Scan the new code to connect'); redraw(); } });
    }
    return list;
  }, note: function () {
    if (!S.link) { return null; }
    var box = el('div', 'qr'), q = qrcode(0, 'M');
    q.addData((CONFIG.phonePage || '') + '#' + S.link);
    q.make();
    box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
    var wrap = el('div');
    wrap.appendChild(box);
    wrap.appendChild(el('p', '', 'Point your phone’s camera at this code. Keep it private: anyone who scans it can control NewOS.'));
    return wrap;
  } };

  /* ---------- pages: assistant ---------- */
  var talk = [], answer = '', thinking = false;
  var AI_SETUP = { title: 'AI assistant', back: SETTINGS, rows: function () {
    return [{ label: 'Key', value: function () { return S.aiKey ? 'Added' : 'Not set'; },
      hint: 'Easiest from the phone remote, where you can paste it.', input: { value: '', long: true, save: setKey } }]
      .concat(S.aiKey ? [{ label: 'Remove the key', run: function () { setKey(''); } }] : []);
  }, note: function () {
    return el('p', '', 'The assistant is Google’s Gemini. Get a free key at aistudio.google.com, no card needed. ' +
      'Your questions, today’s tasks, the weather and your app names go to Google, which may use them to improve its products.');
  } };
  function setKey(text) { S.aiKey = String(text || '').replace(/\s/g, ''); S.aiModel = ''; save(); redraw(); }
  var ASK = { title: 'Ask', rows: function () {
    return S.aiKey ? [{ label: 'Ask something', hint: 'Try “wake me at 7 on weekdays” or “set a pasta timer”.', input: { value: '', long: true, save: ask } }]
      : [go('Set up the assistant', AI_SETUP)];
  }, note: function () { return el('p', 'answer', thinking ? 'Thinking' : answer); } };
  function ask(question) {
    question = String(question || '').trim().slice(0, 500);
    if (!question || thinking) { return; }
    if (!S.aiKey) { answer = 'Add a free key first, in Settings, AI assistant.'; tellPhone(); redraw(); return; }
    var now = new Date();
    var about = 'Now: ' + DAYS[now.getDay()] + ' ' + MONTHS[now.getMonth()] + ' ' + now.getDate() + ', ' + two(now.getHours()) + ':' + two(now.getMinutes()) +
      '. Weather: ' + (weatherText.indexOf('°') > 0 ? weatherText.split(' in ')[0] : 'unknown') +
      '. Tasks: ' + (S.tasks.map(function (t) { return t.text + (t.done ? ' (done)' : ''); }).join('; ') || 'none') +
      '. Alarms: ' + (S.alarms.filter(function (a) { return a.on; }).map(function (a) { return two(a.h) + ':' + two(a.m) + ' ' + a.repeat; }).join('; ') || 'none') +
      '. Apps: ' + apps.map(function (a) { return a.name; }).join(', ') + '.';
    thinking = true;
    talk = talk.concat({ who: 'user', text: question }).slice(-9);   // odd, so it always starts with a question
    tellPhone(); redraw();
    NEWOS_AI.ask(S.aiKey, S.aiModel, about, talk, function (error, reply, model) {
      thinking = false;
      if (error) { talk.pop(); answer = error; }
      else {
        if (model !== S.aiModel) { S.aiModel = model; save(); }
        var did = reply.actions.map(act).filter(Boolean).join('. ');
        answer = reply.say || did || 'Done';
        talk.push({ who: 'model', text: answer });
        if (did && screen !== 'settings') { toast(did); }
      }
      tellPhone(); redraw();
    });
  }
  /* What the assistant and the phone may do. Anything else is ignored. Returns what happened. */
  function act(a) {
    if (!a || typeof a !== 'object') { return ''; }
    if (a.type === 'task') { return addTask(a.text); }
    if (a.type === 'timer') {
      var mins = Math.round(Number(a.minutes));
      return mins >= 1 && mins <= 1440 ? startTimer(mins) : '';
    }
    if (a.type === 'alarm') {
      var t = /^(\d{1,2}):(\d{2})$/.exec(a.time || '');
      if (!t || +t[1] > 23 || +t[2] > 59) { return ''; }
      addAlarm(+t[1], +t[2], DAY_LOGIC.REPEATS.indexOf(a.repeat) >= 0 ? a.repeat : 'once');
      return 'Alarm set for ' + timeText(+t[1], +t[2]);
    }
    if (a.type === 'open') {
      var hit = apps.filter(function (x) { return x.id === a.app || key(x.name) === key(String(a.app || '')); })[0];
      if (!hit) { return ''; }
      setTimeout(function () { wake(); openApp(hit); }, 600);
      return 'Opening ' + hit.name;
    }
    if (a.type === 'volume' && audio && isFinite(Number(a.level))) { setVolume(Number(a.level)); return 'Volume ' + audio.get(); }
    if (a.type === 'sleep') { startSleep(); return 'Sleep mode'; }
    return '';
  }

  /* ---------- drawing the panel ---------- */
  function arrow(dir) {
    return '<svg class="arrow ' + dir + '" viewBox="0 0 22 22"><path d="' +
      (dir === 'l' ? 'M14 3 6 11l8 8' : 'M8 3l8 8-8 8') + '"/></svg>';
  }
  function drawPanel() {
    var box = $('opts');
    rows = page.rows();
    optPos = clamp(optPos, 0, rows.length - 1);
    box.textContent = '';
    $('paneltitle').textContent = page.title;
    optNodes = rows.map(function (o, i) {
      var tick = typeof o.done === 'boolean';
      var n = el('div', 'opt' + (o.gap ? ' gap' : '') + (tick ? ' task' : '') + (o.done ? ' done' : '') + (i === optPos ? ' on' : ''));
      if (tick) { n.insertAdjacentHTML('beforeend', '<svg class="box" viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/><path class="tick" d="M7 12l4 4 7-8"/></svg>'); }
      n.appendChild(el('span', 'label', o.label));
      if (o.value || o.field) {
        var v = el('span', 'val', o.value ? o.value() : S[o.field] || 'Not set');
        if (o.change) { v.insertAdjacentHTML('afterbegin', arrow('l')); v.insertAdjacentHTML('beforeend', arrow('r')); }
        n.appendChild(v);
      }
      box.appendChild(n);
      return n;
    });
    var note = page.note && page.note();
    if (note) { note.classList.add('note'); box.appendChild(note); }
    var cur = rows[optPos], node = optNodes[optPos], view = $('optview').clientHeight;
    optScroll = clamp(optScroll, node.offsetTop + node.offsetHeight - view + 8, optPos ? node.offsetTop : 0);
    box.style.transform = 'translateY(' + -Math.max(0, optScroll) + 'px)';
    $('opthint').textContent = (cur.hint || '') + (cur.input ? ' Press OK to type.' : '');
  }
  function redraw() { if (screen === 'settings' && !editing) { drawPanel(); } }
  function openPage(p, pos) {
    page = p;
    optPos = pos || 0;
    optScroll = 0;
    if (screen === 'library') { $('library').className = 'hidden'; }
    screen = 'settings';
    camera(-130, 0, .12);
    $('topbar').className = 'hidden';
    $('settings').className = '';
    if (p.open) { p.open(); }
    drawPanel();
  }
  function openSettings(field) {
    if (field === 'city') { openPage(LOOK, 1); } else { openPage(SETTINGS); }
  }
  function closePanel() {
    screen = 'home';
    $('settings').className = 'hidden';
    $('topbar').className = '';
    paintHome();
  }
  function goBack() {
    var from = page.title;
    if (!page.back) { closePanel(); return; }
    openPage(page.back);
    rows.forEach(function (o, i) { if (o.label === from) { optPos = i; } });
    drawPanel();
  }
  function startEdit() {
    var o = rows[optPos], input = el('input'), val = optNodes[optPos].querySelector('.val');
    input.type = 'text';
    input.maxLength = o.input.long ? 500 : 80;
    input.value = o.input.value || '';
    if (val) { val.style.display = 'none'; }
    optNodes[optPos].appendChild(input);
    editing = { input: input, opt: o };
    input.focus();
    input.select();                                // typing replaces the old text
    tellPhone();
  }
  function endEdit(keep) {
    var e = editing;
    editing = null;
    e.input.blur();
    if (keep) { e.opt.input.save(e.input.value.trim()); }
    if (screen === 'settings') { drawPanel(); }
    tellPhone();
  }
  function panelKey(k) {
    var o = rows[optPos];
    if (k === KEY.BACK || k === KEY.ESC) { goBack(); return; }
    if (k === KEY.UP || k === KEY.DOWN) { optPos = clamp(optPos + (k === KEY.UP ? -1 : 1), 0, rows.length - 1); }
    else if ((k === KEY.LEFT || k === KEY.RIGHT) && o.change) { o.change(k === KEY.LEFT ? -1 : 1); save(); }
    drawPanel();
  }
  function panelOk() {
    var o = rows[optPos];
    if (o.input) { startEdit(); }
    else if (o.run) { o.run(); redraw(); }
    else { o.change(1); save(); drawPanel(); }
  }

  /* ---------- sleep mode: stays on, nearly black, only the time and the weather ---------- */
  var sleeping = false, DIM = [.1, .17, .3, .5];
  function screenGuard(on) {                       // ask the TV not to start its own screensaver over this
    try {
      var c = webapis.appcommon;
      c.setScreenSaver(on ? c.AppCommonScreenSaverState.SCREEN_SAVER_OFF : c.AppCommonScreenSaverState.SCREEN_SAVER_ON, function () {}, function () {});
    } catch (e) {}
  }
  var sleepMinute = -1;
  function paintSleep() {
    var d = new Date();
    $('sleeptime').textContent = clockText(d.getHours(), d.getMinutes());
    $('sleepsky').textContent = weatherText.indexOf('°') > 0 ? weatherText.split(' in ')[0] : '';
    $('sleepview').style.opacity = DIM[clamp(S.dim, 0, DIM.length - 1)];
    if (d.getMinutes() !== sleepMinute) {          // never lights the same spot all night
      sleepMinute = d.getMinutes();
      $('sleepview').style.transform = 'translate(' + (Math.random() * 500 - 250).toFixed(0) + 'px,' + (Math.random() * 300 - 150).toFixed(0) + 'px)';
    }
  }
  function startSleep() {
    if (editing) { endEdit(false); }
    if (screen === 'settings') { closePanel(); }
    saverOn = false;
    sleeping = true;
    screenGuard(true);
    toast('Up and down change the brightness. OK wakes NewOS.');
    tick();
    tellPhone();
  }
  function wake() {
    if (saverOn) { hideSaver(); }
    if (!sleeping) { return; }
    sleeping = false;
    screenGuard(false);
    tick();
    tellPhone();
  }

  /* ---------- ringing ---------- */
  var ringing = null, sound = null, soundTimer = null, ringEnd = null, quiet = null;
  function chime() {
    try {
      if (!sound) { sound = new (window.AudioContext || window.webkitAudioContext)(); }
      if (sound.resume) { sound.resume(); }
      [784, 988, 1175].forEach(function (f, i) {
        var o = sound.createOscillator(), g = sound.createGain(), t = sound.currentTime + i * .18;
        o.frequency.value = f;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(.4, t + .02);
        g.gain.exponentialRampToValueAtTime(.001, t + .9);
        o.connect(g); g.connect(sound.destination);
        o.start(t); o.stop(t + 1);
      });
    } catch (e) {}
  }
  function ring(what) {
    stopRing();
    ringing = S.ringing = what;
    save();
    var d = new Date();
    $('ringtime').textContent = what.kind === 'timer' ? 'Time’s up' : timeText(d.getHours(), d.getMinutes());
    $('ringlabel').textContent = what.label;
    $('ringkeys').textContent = what.kind === 'timer' ? 'Press OK to stop' : 'Press OK to stop, or any arrow to snooze for 9 minutes';
    $('ring').className = '';
    quiet = what.quiet || null;
    if (audio && !quiet && (audio.muted() || audio.get() < 12)) {   // an alarm nobody hears is no alarm
      quiet = what.quiet = { level: audio.get(), mute: audio.muted() };
      save();
      setVolume(20);
    }
    chime();
    soundTimer = setInterval(chime, 1600);
    ringEnd = setTimeout(stopRing, 5 * MIN);
  }
  function stopRing(snooze) {
    if (!ringing) { return; }
    clearInterval(soundTimer); clearTimeout(ringEnd);
    if (snooze === true && ringing.kind === 'alarm') { S.snooze = Date.now() + 9 * MIN; toast('Snoozing for 9 minutes'); }
    ringing = S.ringing = null;
    if (quiet && audio) { audio.set(quiet.level); audio.mute(quiet.mute); quiet = null; }
    $('ring').className = 'hidden';
    save();
    planSystemAlarms();
  }
  function second() {                              // once a second
    var now = Date.now(), d = DAY_LOGIC.due(S, now), keep = DAY_LOGIC.today(S.tasks, now);
    if (keep.length !== S.tasks.length) { S.tasks = keep; planChanged(); }
    if (d.changed) {
      planChanged();
      if (d.ring) { ring(d.ring); }
      if (d.missed.length) { toast('Missed while NewOS was closed: ' + d.missed.join(', ')); }
    }
    if (/:/.test($('holiday').textContent) || /^\d+$/.test($('clock').textContent)) { tick(); }   // the New Year countdown
    if (S.timer) { paintToday(); if (page === TODAY) { redraw(); } }
  }
  /* Also ask the TV to open NewOS when something is due, in case another app is on screen.
     Set a few seconds late: when NewOS is already open it rings by itself and cancels this. */
  function planSystemAlarms() {
    if (!ON_TV) { return; }
    try {
      var me = tizen.application.getCurrentApplication().appInfo.id;
      tizen.alarm.removeAll();
      S.alarms.filter(function (a) { return a.on; }).map(function (a) { return a.next; })
        .concat(S.snooze || 0, S.timer ? S.timer.end : 0).forEach(function (t) {
          if (t > Date.now()) { tizen.alarm.add(new tizen.AlarmAbsolute(new Date(t + 5000)), me); }
        });
    } catch (e) {}
  }

  /* ---------- the phone ---------- */
  var link = null, boot = '', heard = {}, telling = null, sent = 0;
  function linkOn() {
    linkOff();
    boot = NEWOS_LINK.newCode(9);                  // a recording of an old message can't be played back later
    heard = {};
    link = NEWOS_LINK.connect(S.link, 'tv', fromPhone, tellPhone);
  }
  function linkOff() { if (link) { link.send({ type: 'bye' }); link.close(); link = null; } }
  function tellPhone() {                           // at most about three times a second
    if (!link || telling) { return; }
    telling = setTimeout(function () {
      telling = null;
      if (!link || document.hidden) { return; }
      link.send({ type: 'state', boot: boot, n: ++sent, clock24: !!S.clock24, tasks: S.tasks, alarms: S.alarms,
        timer: S.timer ? S.timer.end - Date.now() : 0, volume: audio ? audio.get() : null, mute: audio ? audio.muted() : false,
        sleeping: sleeping, ringing: ringing ? ringing.label : '', typing: editing ? editing.opt.label : '',
        ai: !!S.aiKey, thinking: thinking, answer: answer, apps: apps.map(function (a) { return { id: a.id, name: a.name }; }) });
    }, 300);
  }
  var PHONE_KEYS = { up: KEY.UP, down: KEY.DOWN, left: KEY.LEFT, right: KEY.RIGHT, ok: KEY.OK, back: KEY.BACK };
  function fromPhone(m) {
    if (m.type === 'hello') { tellPhone(); return; }
    if (m.boot !== boot || typeof m.from !== 'string' || !(m.n > (heard['$' + m.from] || 0))) { return; }
    heard['$' + m.from] = m.n;
    lastKey = Date.now();
    if (m.type === 'key' && PHONE_KEYS.hasOwnProperty(m.key)) {
      keyDown(PHONE_KEYS[m.key]);
      if (m.key === 'ok') { keyUp(); }
    }
    else if (m.type === 'home') { goHome(); }
    else if (m.type === 'text' && editing) { editing.input.value = String(m.text || '').slice(0, 500); endEdit(true); }
    else if (m.type === 'do') { var did = act(m.what); if (did) { toast(did); } }
    else if (m.type === 'tick') { toggleTask(m.id); }
    else if (m.type === 'alarm') { flipAlarm(m.id); }
    else if (m.type === 'remove' && (m.list === 'tasks' || m.list === 'alarms')) { removeFrom(m.list, m.id); }
    else if (m.type === 'stoptimer') { stopTimer(); }
    else if (m.type === 'mute' && audio) { audio.mute(!audio.muted()); }
    else if (m.type === 'wake') { wake(); }
    else if (m.type === 'ask') { ask(m.text); }
    else if (m.type === 'aikey') { setKey(String(m.text || '').slice(0, 300)); toast('Assistant key saved'); }
    redraw();
    tellPhone();
  }
  function goHome() {
    if (ringing) { stopRing(); }
    wake();
    if (editing) { endEdit(false); }
    if (screen === 'library') { $('library').className = 'hidden'; screen = 'home'; }
    if (screen === 'settings') { closePanel(); }
    if (showingDays) { closeForecast(); }
    at = { zone: 'apps', i: 0 };
    paintHome();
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
    else { panelOk(); }
  }
  function keyDown(k) {                            // true when the key was ours
    lastKey = Date.now();
    var ours = [KEY.LEFT, KEY.RIGHT, KEY.UP, KEY.DOWN, KEY.OK, KEY.BACK, KEY.ESC].indexOf(k) >= 0;
    if (ringing) {
      if (okDown || swallow || !ours) { return ours; }
      stopRing([KEY.LEFT, KEY.RIGHT, KEY.UP, KEY.DOWN].indexOf(k) >= 0);
      swallow = k === KEY.OK;
      return true;
    }
    if (sleeping) {
      if (k === KEY.UP || k === KEY.DOWN) { S.dim = clamp(S.dim + (k === KEY.UP ? 1 : -1), 0, DIM.length - 1); save(); paintSleep(); }
      else if (ours && !swallow && k !== KEY.LEFT && k !== KEY.RIGHT) { wake(); swallow = k === KEY.OK; }
      return ours;
    }
    if (saverOn) { hideSaver(); swallow = k === KEY.OK; return true; }
    if (editing) {
      if (k === KEY.OK || k === KEY.IME_DONE) { endEdit(true); swallow = k === KEY.OK; return true; }
      if (k === KEY.BACK || k === KEY.ESC || k === KEY.IME_CANCEL) { endEdit(false); return true; }
      return false;                                // everything else goes to the keyboard
    }
    if (k === KEY.OK) {                            // OK acts on release, so it can also be held
      if (okDown || swallow) { return true; }
      okDown = true;
      var hold = screen === 'library' ? togglePin : screen === 'settings' && rows[optPos].hold;
      if (hold) { okTimer = setTimeout(function () { okTimer = null; okDown = false; swallow = true; hold(); }, HOLD_MS); }
      return true;
    }
    if (!ours) { return false; }
    clearTimeout(okTimer); okDown = false;
    if (screen === 'home') { homeKey(k); }
    else if (screen === 'library') { libraryKey(k); }
    else { panelKey(k); }
    return true;
  }
  function keyUp() {
    clearTimeout(okTimer);
    var go = okDown && !swallow;
    okDown = false; swallow = false;
    if (go) { pressOk(); }
  }
  document.addEventListener('keydown', function (ev) { if (keyDown(ev.keyCode)) { ev.preventDefault(); } });
  document.addEventListener('keyup', function (ev) { if (ev.keyCode === KEY.OK) { keyUp(); } });
  document.addEventListener('visibilitychange', function () {
    clearTimeout(okTimer); okDown = false; swallow = false; lastKey = Date.now();
    if (document.hidden) { if (link) { link.send({ type: 'bye' }); } return; }
    hideSaver(); tick(); second(); loadWeather();
    if (S.link) { linkOn(); }                      // the connection rarely survives being in the background
  });

  /* ---------- start ---------- */
  function ready(list) {
    list.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
    everyApp = list;
    apps = tidy(list);
    tellPhone();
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
    // The TV can take many seconds to list its apps after opening, so the last list is shown meanwhile.
    var kept = localStorage.getItem('newos-apps'), tries = 0;
    try { kept = kept && JSON.parse(kept).length ? kept : null; } catch (e) { kept = null; }
    if (kept) { ready(JSON.parse(kept)); }
    function failed() {
      if (++tries < 4) { setTimeout(ask, 3000); } else if (!kept) { ready([]); }
    }
    function ask() {
      try {
        var me = tizen.application.getCurrentApplication().appInfo.id;
        tizen.application.getAppsInfo(function (infos) {
          var list = infos.filter(function (a) { return a.show && a.id !== me && a.name; })
            .map(function (a) { return { id: a.id, name: a.name, iconPath: a.iconPath }; });
          var text = JSON.stringify(list);
          if (text === kept) { return; }
          if (!list.length) { failed(); return; }
          ready(list);                             // sorts the list, so the text above is the TV's own order
          kept = text;
          try { localStorage.setItem('newos-apps', text); } catch (e) {}
        }, failed);
      } catch (e) { failed(); }
    }
    ask();
  }
  function fit() {                                 // scale the 1920x1080 stage to the window
    $('stage').style.transform = 'scale(' + Math.min(window.innerWidth / 1920, window.innerHeight / 1080) + ')';
  }
  window.addEventListener('resize', fit);
  fit(); camera(0, 70, .35); tick(); buildTop(); buildSites(); loadWeather(); loadApps();
  if (S.ringing && Date.now() - S.ringing.at < DAY_LOGIC.LATE) { ring(S.ringing); }   // restarted while ringing
  restore();
  second();
  planSystemAlarms();
  if (S.link) { linkOn(); }
  setInterval(second, 1000);
  setInterval(function () {
    tick();
    if (saverOn) { drift(); }
    else if (S.saverMinutes && !editing && !sleeping && !ringing && Date.now() - lastKey > S.saverMinutes * 60000) { showSaver(); }
  }, 10000);
  setInterval(loadWeather, 30 * 60000);
})();
