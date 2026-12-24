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
  var SCENE_NAMES = { auto: 'Follows the time', dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' };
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
  function mark(node, on) { if (node) { node.classList[on ? 'add' : 'remove']('on'); } }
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
    ['name', 'city', 'units', 'clock24', 'scenery', 'motion', 'saverMinutes', 'pins'].forEach(function (k) {
      S[k] = saved.hasOwnProperty(k) ? saved[k] : CONFIG[k];
    });
    if (S.motion === undefined) { S.motion = true; }
    if (SCENES.indexOf(S.scenery) < 0) { S.scenery = 'auto'; }
  })();
  function save() { try { localStorage.setItem('newos', JSON.stringify(S)); } catch (e) {} }

  /* ---------- time and scenery ---------- */
  function two(n) { return n < 10 ? '0' + n : '' + n; }
  var clockShown = '';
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
    $('saverclock').textContent = time;
    $('saverdate').textContent = date;
    var scene = S.scenery;
    if (scene === 'auto') {
      scene = h >= 5 && h < 9 ? 'dawn' : h >= 9 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night';
    }
    var look = scene + (S.motion ? '' : ' still');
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
  var weatherText = '', weatherRun = 0;
  function sky(c) {
    return c === 0 ? 'clear' : c <= 2 ? 'partly cloudy' : c === 3 ? 'cloudy' : c <= 48 ? 'foggy' :
      c <= 57 ? 'drizzle' : c <= 67 ? 'rain' : c <= 77 ? 'snow' : c <= 82 ? 'showers' :
      c <= 86 ? 'snow showers' : 'thunderstorms';
  }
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
    if (!S.city) { setWeather('Add your city for weather'); return; }
    if (!weatherText || weatherText.indexOf('°') < 0) { setWeather('Checking the weather'); }
    getJSON('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(S.city), function (g) {
      if (run !== weatherRun) { return; }
      if (!g) { setWeather('No weather, check the internet'); return; }
      if (!g.results || !g.results.length) { setWeather('Can’t find “' + S.city + '”'); return; }
      var p = g.results[0];
      getJSON('https://api.open-meteo.com/v1/forecast?current_weather=true&latitude=' + p.latitude +
        '&longitude=' + p.longitude + (units === 'F' ? '&temperature_unit=fahrenheit' : ''), function (f) {
        if (run !== weatherRun) { return; }
        var w = f && f.current_weather;
        setWeather(w ? String(Math.round(w.temperature)).replace('-', '−') + '° and ' + sky(w.weathercode) + ' in ' + p.name
          : 'No weather, check the internet');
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
  function makeTile(name, icon) {
    var t = el('div', 'tile'), face = el('div', 'face');
    face.appendChild(el('div', 'word', name));
    if (icon) {
      var img = new Image();
      img.onload = function () { t.classList.add('pic'); face.insertBefore(img, face.firstChild); };
      img.src = icon.charAt(0) === '/' ? 'file://' + icon : icon;
    }
    t.appendChild(face);
    ['top', 'side l', 'side r', 'floor'].forEach(function (c) { t.appendChild(el('div', c)); });
    return t;
  }

  /* ---------- home ---------- */
  var apps = [];                                   // every installed app
  var zones = { top: [], apps: [], sites: [] };    // each item: { node, open }
  var ORDER = ['top', 'apps', 'sites'];
  var at = { zone: 'apps', i: 0 }, shelfPos = 0, shelfFirst = 0;

  function appById(id) {
    for (var i = 0; i < apps.length; i++) { if (apps[i].id === id) { return apps[i]; } }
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
      { node: w, open: function () { openSettings('city'); } },
      { node: s, open: function () { openSettings(); } }
    ];
  }
  function buildShelf() {
    var track = $('apps');
    track.textContent = '';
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
        (on ? (343 * (hold - 1)).toFixed(1) : 0) + 'px,' + z + 'px) rotateY(' + (-d * (on ? 5 : 8)) + 'deg)';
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
    if (k === KEY.LEFT || k === KEY.RIGHT) { at.i = clamp(at.i + (k === KEY.LEFT ? -1 : 1), 0, list.length - 1); }
    else if (k === KEY.UP || k === KEY.DOWN) {
      var z = ORDER[ORDER.indexOf(at.zone) + (k === KEY.UP ? -1 : 1)];
      if (z && zones[z].length) { at = { zone: z, i: z === 'apps' ? shelfPos : nearest(z, list[at.i].node) }; }
    }
    else if (k === KEY.BACK || k === KEY.ESC) { at = { zone: 'apps', i: 0 }; }
    paintHome();
  }

  /* ---------- all apps ---------- */
  var lib = [], libPos = 0, libFirst = 0;
  function openLibrary() {
    var grid = $('libgrid'), pins = pinnedIds();
    grid.textContent = '';
    lib = apps.map(function (a) {
      var t = makeTile(a.name, a.iconPath);
      t.firstChild.insertAdjacentHTML('beforeend', PIN_SVG);
      if (pins.indexOf(a.id) >= 0) { t.classList.add('pinned'); }
      grid.appendChild(t);
      return { node: t, app: a };
    });
    $('libhint').textContent = lib.length ? 'Hold OK to add an app to Home or remove it'
      : 'The TV didn’t share its app list. Close NewOS and open it again.';
    libPos = 0; libFirst = 0;
    $('library').className = '';
    screen = 'library';
    paintLibrary();
  }
  function paintLibrary() {
    lib.forEach(function (item, i) { mark(item.node, i === libPos); });
    var row = Math.floor(libPos / COLS), rows = Math.ceil(lib.length / COLS);
    libFirst = clamp(clamp(libFirst, row - 3, row), 0, Math.max(0, rows - 4));
    var tilt = S.motion ? 1 : 0;
    $('libgrid').style.transform = 'rotateX(' + tilt * (1.5 - (row - libFirst)) * -3 + 'deg) rotateY(' +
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
    if (!item) { return; }
    var pins = pinnedIds().slice(), i = pins.indexOf(item.app.id);
    if (i >= 0) { pins.splice(i, 1); } else { pins.push(item.app.id); }
    S.pins = pins;
    save();
    item.node.classList[i >= 0 ? 'remove' : 'add']('pinned');
    toast(item.app.name + (i >= 0 ? ' removed from Home' : ' added to Home'));
    buildShelf();
  }

  /* ---------- settings ---------- */
  var optNodes = [], optPos = 0, editing = null;
  function step(list, value, d) { return list[(list.indexOf(value) + d + list.length) % list.length]; }
  var OPTIONS = [
    { label: 'Name', text: 'name', hint: 'What your TV calls itself on the home screen.', after: function () { buildTop(); } },
    { label: 'City', text: 'city', hint: 'Used for the weather on the home screen.', after: function () { setWeather(''); loadWeather(); } },
    { label: 'Temperature', value: function () { return S.units === 'C' ? 'Celsius' : 'Fahrenheit'; },
      change: function () { S.units = S.units === 'C' ? 'F' : 'C'; setWeather(''); loadWeather(); } },
    { label: 'Clock', value: function () { return S.clock24 ? '24-hour' : '12-hour'; },
      change: function () { S.clock24 = !S.clock24; tick(); } },
    { label: 'Scenery', hint: 'Dawn, day, dusk and night can change with the clock, or stay on the one you like.',
      value: function () { return SCENE_NAMES[S.scenery]; },
      change: function (d) { S.scenery = step(SCENES, S.scenery, d); tick(); } },
    { label: '3D motion', hint: 'Turn this off if moving around feels slow on your TV.',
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
  var saverOn = false, lastKey = Date.now();
  function drift() {
    $('saverbox').style.transform = 'translate(' + Math.floor(Math.random() * 1000) + 'px,' +
      Math.floor(Math.random() * 640 - 200) + 'px)';
  }
  function showSaver() { saverOn = true; $('saver').className = ''; drift(); }
  function hideSaver() { saverOn = false; $('saver').className = 'hidden'; }

  /* ---------- remote control ---------- */
  var screen = 'home', okTimer = null, okDown = false, swallow = false;

  function pressOk() {
    if (screen === 'home') { var z = zones[at.zone][at.i]; if (z) { z.open(); } }
    else if (screen === 'library') { if (lib[libPos]) { openApp(lib[libPos].app); } }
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
    apps = list;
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
  fit(); tick(); camera(0, 70, .35); buildTop(); buildSites(); loadWeather(); loadApps();
  setInterval(function () {
    tick();
    if (saverOn) { drift(); }
    else if (S.saverMinutes && !editing && Date.now() - lastKey > S.saverMinutes * 60000) { showSaver(); }
  }, 10000);
  setInterval(loadWeather, 30 * 60000);
})();
