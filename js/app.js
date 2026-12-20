/* NewOS - a home screen for Samsung Tizen TVs.
   Written in plain ES5 so it runs on the Tizen 4.0 engine (Chromium 56). */
(function () {
  'use strict';

  var ON_TV = typeof window.tizen !== 'undefined';
  var ACCENTS = [
    { name: 'Amber', hex: '#ffb454' }, { name: 'Sky', hex: '#5cc8ff' },
    { name: 'Mint', hex: '#5fe0a8' }, { name: 'Rose', hex: '#ff7a9c' },
    { name: 'Violet', hex: '#b69cff' }, { name: 'White', hex: '#ffffff' }
  ];
  var SAVER_STEPS = [0, 2, 5, 10, 30];
  var TILE_COLOURS = ['#c2410c', '#0f766e', '#1d4ed8', '#7e22ce', '#be123c', '#4d7c0f', '#b45309', '#0e7490'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];
  var KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 10009, ESC: 27,
    IME_DONE: 65376, IME_CANCEL: 65385 };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text !== undefined) { e.textContent = text; }
    return e;
  }

  /* ---------- settings (saved on the TV) ---------- */
  var S = {};
  (function load() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem('newos') || '{}') || {}; } catch (e) { saved = {}; }
    var d = window.NEWOS_CONFIG || {};
    var keys = ['name', 'city', 'units', 'clock24', 'accent', 'saverMinutes'];
    for (var i = 0; i < keys.length; i++) {
      S[keys[i]] = saved.hasOwnProperty(keys[i]) ? saved[keys[i]] : d[keys[i]];
    }
    if (!ACCENTS[S.accent]) { S.accent = 0; }
  })();
  function save() { try { localStorage.setItem('newos', JSON.stringify(S)); } catch (e) {} }

  /* ---------- theme ---------- */
  var accentStyle = el('style');
  document.head.appendChild(accentStyle);
  function applyTheme() {
    var c = ACCENTS[S.accent].hex;
    accentStyle.textContent = '#brand,.opt .val{color:' + c + '}' +
      '.tile.focus,.opt.focus{border-color:' + c + '}';
    $('brand').textContent = S.name || 'NewOS';
  }

  /* ---------- clock ---------- */
  function two(n) { return n < 10 ? '0' + n : '' + n; }
  function timeText(d) {
    var h = d.getHours(), m = two(d.getMinutes());
    if (S.clock24) { return { t: two(h) + ':' + m, s: '' }; }
    var s = h >= 12 ? 'PM' : 'AM';
    h = h % 12; if (h === 0) { h = 12; }
    return { t: h + ':' + m, s: s };
  }
  function tick() {
    var d = new Date(), tt = timeText(d);
    var dateStr = DAYS[d.getDay()] + ', ' + MONTHS[d.getMonth()] + ' ' + d.getDate();
    var c = $('clock');
    c.textContent = tt.t;
    if (tt.s) { c.appendChild(el('small', '', tt.s)); }
    $('date').textContent = dateStr;
    $('saverclock').textContent = tt.t;
    $('saverdate').textContent = dateStr;
  }

  /* ---------- weather (open-meteo.com, free, no key) ---------- */
  var WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Fog',
    51: 'Drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Rain', 63: 'Rain', 65: 'Heavy rain',
    66: 'Freezing rain', 67: 'Freezing rain', 71: 'Snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow',
    80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers',
    95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm' };
  function getJSON(url, ok, fail) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.timeout = 15000;
    x.onload = function () {
      try { ok(JSON.parse(x.responseText)); } catch (e) { fail(); }
    };
    x.onerror = fail; x.ontimeout = fail;
    x.send();
  }
  function weatherMsg(text) {
    var w = $('weather');
    w.textContent = '';
    w.appendChild(el('span', 'muted', text));
  }
  function loadWeather() {
    if (!S.city) { weatherMsg('Set your city in Settings'); return; }
    var city = S.city;
    getJSON('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(city),
      function (g) {
        if (!g.results || !g.results.length) { weatherMsg('City not found: ' + city); return; }
        var p = g.results[0];
        getJSON('https://api.open-meteo.com/v1/forecast?current_weather=true&latitude=' + p.latitude +
          '&longitude=' + p.longitude + (S.units === 'F' ? '&temperature_unit=fahrenheit' : ''),
          function (f) {
            if (!f.current_weather) { weatherMsg('Weather unavailable'); return; }
            var w = $('weather');
            w.textContent = '';
            w.appendChild(el('span', 'temp', Math.round(f.current_weather.temperature) + '°' + S.units));
            w.appendChild(el('span', 'muted', (WMO[f.current_weather.weathercode] || '') + ' · ' + p.name));
          }, function () { weatherMsg('Weather unavailable'); });
      }, function () { weatherMsg('Weather unavailable'); });
  }

  /* ---------- rows and tiles ---------- */
  var rows = [];          // [{ track: element, tiles: [{ node, action }], pos: number }]
  var cur = 0;

  function makeTile(name, iconPath, action, colourIndex) {
    var t = el('div', 'tile');
    var ico = el('div', 'ico', (name || '?').charAt(0).toUpperCase());
    ico.style.background = TILE_COLOURS[colourIndex % TILE_COLOURS.length];
    if (iconPath) {
      var img = new Image();
      img.onload = function () {
        ico.textContent = ''; ico.style.background = 'none'; ico.appendChild(img);
      };
      img.src = iconPath.indexOf('/') === 0 ? 'file://' + iconPath : iconPath;
    }
    t.appendChild(ico);
    t.appendChild(el('div', 'lbl', name));
    return { node: t, action: action };
  }
  function addRow(title, tiles) {
    if (!tiles.length) { return; }
    var r = el('div', 'row');
    r.appendChild(el('h3', '', title));
    var track = el('div', 'track');
    for (var i = 0; i < tiles.length; i++) { track.appendChild(tiles[i].node); }
    r.appendChild(track);
    $('rows').appendChild(r);
    rows.push({ track: track, tiles: tiles, pos: 0 });
  }
  function paint() {
    var old = document.querySelectorAll('.tile.focus');
    for (var i = 0; i < old.length; i++) { old[i].className = 'tile'; }
    var r = rows[cur];
    if (!r) { return; }
    r.tiles[r.pos].node.className = 'tile focus';
    var shift = Math.max(0, (r.pos - 4) * 288);      // keep the focused tile on screen
    r.track.style.transform = 'translateX(' + (-shift) + 'px)';
    // slide the rows up when the focus goes below the third row
    $('rows').style.transform = 'translateY(' + (-Math.max(0, cur - 2) * 232) + 'px)';
  }
  function move(dx, dy) {
    var r = rows[cur];
    if (!r) { return; }
    if (dx) { r.pos = Math.min(r.tiles.length - 1, Math.max(0, r.pos + dx)); }
    if (dy) { cur = Math.min(rows.length - 1, Math.max(0, cur + dy)); }
    paint();
  }

  /* ---------- launching ---------- */
  function launchApp(id) {
    return function () {
      try { tizen.application.launch(id, null, function (e) { console.log('launch failed', e); }); }
      catch (e) { console.log(e); }
    };
  }
  function openUrl(url) {
    return function () {
      if (!ON_TV) { window.open(url, '_blank'); return; }
      try {
        var ctl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/view', url);
        tizen.application.launchAppControl(ctl, null, null, function (e) { console.log(e); });
      } catch (e) { console.log(e); }
    };
  }
  function exitApp() {
    if (ON_TV) { try { tizen.application.getCurrentApplication().exit(); } catch (e) {} }
  }

  function build(apps) {
    var i, tiles = [];
    for (i = 0; i < apps.length; i++) {
      tiles.push(makeTile(apps[i].name, apps[i].iconPath, launchApp(apps[i].id), i));
    }
    addRow('Apps', tiles);

    var favs = (window.NEWOS_CONFIG && NEWOS_CONFIG.favourites) || [];
    tiles = [];
    for (i = 0; i < favs.length; i++) {
      tiles.push(makeTile(favs[i].name, null, openUrl(favs[i].url), i + 3));
    }
    addRow('Favourites', tiles);

    addRow('System', [
      makeTile('Settings', null, openSettings, 2),
      makeTile('Screensaver', null, showSaver, 5),
      makeTile('Exit to Samsung', null, exitApp, 4)
    ]);
    paint();
  }

  function loadApps() {
    if (!ON_TV) {
      // Preview on a computer: sample tiles so the layout can be checked.
      var demo = ['YouTube', 'Netflix', 'Prime Video', 'Disney+', 'Spotify', 'Plex', 'Internet', 'Gallery'];
      var list = [];
      for (var i = 0; i < demo.length; i++) { list.push({ id: demo[i], name: demo[i], iconPath: null }); }
      build(list);
      return;
    }
    try {
      var me = tizen.application.getCurrentApplication().appInfo.id;
      tizen.application.getAppsInfo(function (infos) {
        var list = [];
        for (var i = 0; i < infos.length; i++) {
          if (infos[i].show && infos[i].id !== me && infos[i].name) { list.push(infos[i]); }
        }
        list.sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
        build(list);
      }, function () { build([]); });
    } catch (e) { build([]); }
  }

  /* ---------- settings panel ---------- */
  var opts = [], optPos = 0, editing = null, settingsOpen = false;

  function cycle(list, value, dir) {
    var i = list.indexOf(value);
    return list[(i + dir + list.length) % list.length];
  }
  var OPTIONS = [
    { label: 'System name', text: 'name', after: applyTheme },
    { label: 'Accent colour',
      value: function () { return ACCENTS[S.accent].name; },
      change: function (d) { S.accent = (S.accent + d + ACCENTS.length) % ACCENTS.length; applyTheme(); } },
    { label: 'Weather city', text: 'city', after: loadWeather },
    { label: 'Temperature',
      value: function () { return '°' + S.units; },
      change: function () { S.units = S.units === 'C' ? 'F' : 'C'; loadWeather(); } },
    { label: 'Clock',
      value: function () { return S.clock24 ? '24-hour' : '12-hour'; },
      change: function () { S.clock24 = !S.clock24; tick(); } },
    { label: 'Screensaver',
      value: function () { return S.saverMinutes ? 'After ' + S.saverMinutes + ' min' : 'Off'; },
      change: function (d) { S.saverMinutes = cycle(SAVER_STEPS, S.saverMinutes, d); } }
  ];
  function drawSettings() {
    var box = $('opts');
    box.textContent = '';
    opts = [];
    for (var i = 0; i < OPTIONS.length; i++) {
      var o = OPTIONS[i];
      var row = el('div', 'opt' + (i === optPos ? ' focus' : ''), o.label);
      row.appendChild(el('span', 'val', o.text ? (S[o.text] || 'Not set') : o.value()));
      box.appendChild(row);
      opts.push(row);
    }
  }
  function openSettings() { settingsOpen = true; optPos = 0; drawSettings(); $('settings').className = ''; }
  function closeSettings() { settingsOpen = false; $('settings').className = 'hidden'; }
  function startEdit() {
    var o = OPTIONS[optPos];
    if (!o.text) { o.change(1); save(); drawSettings(); return; }
    var input = el('input');
    input.type = 'text';
    input.value = S[o.text] || '';
    opts[optPos].querySelector('.val').style.display = 'none';
    opts[optPos].appendChild(input);
    editing = { input: input, opt: o };
    input.focus();
  }
  function endEdit(keep) {
    if (!editing) { return; }
    var e = editing;
    editing = null;
    if (keep) {
      S[e.opt.text] = e.input.value.replace(/^\s+|\s+$/g, '');
      save();
      if (e.opt.after) { e.opt.after(); }
    }
    e.input.blur();
    drawSettings();
  }
  function settingsKey(k) {
    if (k === KEY.BACK || k === KEY.ESC) { closeSettings(); return; }
    if (k === KEY.UP) { optPos = Math.max(0, optPos - 1); drawSettings(); }
    else if (k === KEY.DOWN) { optPos = Math.min(OPTIONS.length - 1, optPos + 1); drawSettings(); }
    else if (k === KEY.OK) { startEdit(); }
    else if ((k === KEY.LEFT || k === KEY.RIGHT) && !OPTIONS[optPos].text) {
      OPTIONS[optPos].change(k === KEY.LEFT ? -1 : 1); save(); drawSettings();
    }
  }

  /* ---------- screensaver ---------- */
  var saverOn = false, lastKey = Date.now();
  function drift() {
    $('saverbox').style.transform = 'translate(' + Math.floor(Math.random() * 900) + 'px,' +
      Math.floor(Math.random() * 380 - 200) + 'px)';
  }
  function showSaver() { saverOn = true; $('saver').className = ''; drift(); }
  function hideSaver() { saverOn = false; $('saver').className = 'hidden'; }

  /* ---------- keys ---------- */
  document.addEventListener('keydown', function (ev) {
    var k = ev.keyCode;
    lastKey = Date.now();
    if (saverOn) { hideSaver(); ev.preventDefault(); return; }
    if (editing) {
      if (k === KEY.OK || k === KEY.IME_DONE) { endEdit(true); ev.preventDefault(); }
      else if (k === KEY.BACK || k === KEY.ESC || k === KEY.IME_CANCEL) { endEdit(false); ev.preventDefault(); }
      return;                                   // let the on-screen keyboard type
    }
    if (settingsOpen) { settingsKey(k); ev.preventDefault(); return; }
    if (k === KEY.LEFT) { move(-1, 0); }
    else if (k === KEY.RIGHT) { move(1, 0); }
    else if (k === KEY.UP) { move(0, -1); }
    else if (k === KEY.DOWN) { move(0, 1); }
    else if (k === KEY.OK) { var r = rows[cur]; if (r) { r.tiles[r.pos].action(); } }
    else { return; }
    ev.preventDefault();
  });

  /* ---------- start ---------- */
  function fit() {                // scale the 1920x1080 stage to the window (computer preview)
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    $('stage').style.transform = 'scale(' + s + ')';
  }
  window.addEventListener('resize', fit);
  fit();
  applyTheme();
  tick();
  loadWeather();
  loadApps();
  setInterval(function () {
    tick();
    if (saverOn) { drift(); }
    else if (S.saverMinutes && !editing && Date.now() - lastKey > S.saverMinutes * 60000) { showSaver(); }
  }, 20000);
  setInterval(loadWeather, 30 * 60000);
})();
