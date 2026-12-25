/* The phone side. The secret after # in the address never leaves the phone:
   browsers don't send that part to the website. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const REPEATS = { once: 'Once', daily: 'Every day', weekdays: 'Weekdays', weekends: 'Weekends' };
  /* The address holds the TV's code, then a dot and the Mac helper's code if there is one.
     Both are also remembered, so either QR code can be scanned first. */
  const valid = (code) => (/^[\w-]{20,}$/.test(code || '') ? code : '');
  const hash = location.hash.slice(1), parts = hash.indexOf('p=') === 0 ? ['', hash.slice(2)] : hash.split('.');
  function remember(name, code) {
    try {
      if (code) { localStorage.setItem(name, code); } else { code = valid(localStorage.getItem(name)); }
    } catch (e) { /* private browsing: the address still has it */ }
    return code;
  }
  const secret = remember('newos-tv', valid(parts[0])), macCode = remember('newos-mac', valid(parts[1]));
  if (secret) { history.replaceState(null, '', '#' + secret + (macCode ? '.' + macCode : '')); }
  addEventListener('hashchange', () => location.reload());
  if (!secret) {
    $('unpaired').hidden = false; $('macfirst').hidden = !macCode;
    $('status').textContent = 'Not connected';
    return;
  }
  $('app').hidden = $('tabs').hidden = false;

  const me = NEWOS_LINK.newCode(9);
  let tv = null, seen = 0, asked = 0, count = 0, timerEnd = 0, sliding = 0, called = 0, shown = {}, away = false;
  const link = NEWOS_LINK.connect(secret, 'phone', (m) => {
    if (m.type === 'bye') { away = true; tv = null; paintStatus(); return; }
    if (m.type !== 'state' || (tv && tv.boot === m.boot && m.n <= tv.n)) { return; }   // the second relay's copy
    away = false;
    tv = m; seen = Date.now(); asked = 0;
    timerEnd = m.timer ? Date.now() + m.timer : 0;
    paint();
  }, () => { hello(); paintStatus(); });

  function hello() { if (link.up()) { called = Date.now(); asked = asked || called; link.send({ type: 'hello' }); } }
  function send(msg) {
    if (!tv) { hello(); return; }
    msg.boot = tv.boot; msg.from = me; msg.n = ++count;
    if (navigator.vibrate) { navigator.vibrate(8); }
    link.send(msg);
  }
  const act = (what) => send({ type: 'do', what: what });

  /* ---------- the Mac helper, which can reach the TV when NewOS can't ---------- */
  let mac = null, macSeen = 0, macCalled = 0, macCount = 0;
  const macLink = macCode ? NEWOS_LINK.connect(macCode, 'phone', (m) => {
    if (m.type !== 'power' || (mac && mac.boot === m.boot && m.n <= mac.n)) { return; }
    mac = m; macSeen = Date.now(); macCalled = 0;
    paintPower(); paintStatus();
  }, () => macHello()) : null;
  function macHello() { if (macLink && macLink.up()) { macCalled = macCalled || Date.now(); macLink.send({ type: 'hello' }); } }
  function tellMac(type) {
    if (!mac) { macHello(); return; }
    if (navigator.vibrate) { navigator.vibrate(8); }
    macLink.send({ type, boot: mac.boot, from: me, n: ++macCount });
  }
  function paintPower() {
    $('powerhelp').hidden = !!macLink; $('power').hidden = !macLink;
    if (!macLink) { return; }
    if (macCalled && Date.now() - macCalled > 9000) { mac = null; }
    $('power').textContent = !mac ? 'Power' : mac.busy === 'on' ? 'Turning on' : mac.busy === 'off' ? 'Turning off' : mac.on === false ? 'Turn TV on' : 'Turn TV off';
    const note = mac ? mac.note : macCalled && Date.now() - macCalled > 9000 ? 'Your Mac isn’t answering. Wake it to use Power.' : '';
    $('powernote').textContent = note; $('powernote').hidden = !note;
  }

  function paintStatus() {
    if (asked && Date.now() - asked > 9000) { tv = null; }          // it stopped answering
    $('status').textContent = tv ? (tv.sleeping ? 'TV is in Sleep mode' : 'Connected') : !link.up() ? 'Connecting' :
      mac && mac.busy === 'open' ? 'Opening NewOS' : mac && mac.on === false ? 'TV is off' :
      away || (asked && Date.now() - asked > 9000) ? (mac && mac.on ? 'Press Home to open NewOS' : 'Open NewOS on the TV') : 'Looking for the TV';
    $('app').className = tv ? '' : mac && mac.on ? 'off helped' : 'off';
  }
  function item(text, cls, onTap, onRemove, name) {
    const li = document.createElement('li'), main = document.createElement('button');
    main.className = 'main ' + cls; main.textContent = text; main.onclick = onTap;
    li.append(main);
    if (onRemove) {
      const x = document.createElement('button');
      x.textContent = 'Delete'; x.setAttribute('aria-label', 'Delete ' + name); x.onclick = onRemove;
      li.append(x);
    }
    return li;
  }
  function list(id, data, make) {                  // only when it changed, so a tap never lands on a moving button
    const now = JSON.stringify(data);
    if (shown[id] === now) { return; }
    shown[id] = now;
    $(id).replaceChildren(...data.map(make));
  }
  function clock(h, m) {
    const mm = String(m).padStart(2, '0');
    return tv.clock24 ? String(h).padStart(2, '0') + ':' + mm : (h % 12 || 12) + ':' + mm + (h < 12 ? ' AM' : ' PM');
  }
  function paint() {
    paintStatus();
    $('ring').hidden = !tv.ringing; $('ringlabel').textContent = tv.ringing;
    if ($('typing').hidden && tv.typing) { $('typetext').value = ''; }
    $('typing').hidden = !tv.typing; $('typelabel').textContent = tv.typing + ', type here for the TV';
    $('sound').hidden = tv.volume === null;
    if (Date.now() - sliding > 1500) { $('volume').value = tv.volume; $('level').textContent = tv.mute ? 'muted' : tv.volume; }
    $('mute').textContent = tv.mute ? 'Unmute' : 'Mute';
    $('sleep').textContent = tv.sleeping ? 'Wake the TV screen' : 'Sleep mode';
    list('tasks', tv.tasks, (t) => item(t.text, t.done ? 'done' : '', () => send({ type: 'tick', id: t.id }), () => send({ type: 'remove', list: 'tasks', id: t.id }), t.text));
    list('alarms', tv.alarms.map((a) => [a.id, a.on, clock(a.h, a.m) + ', ' + (a.on ? REPEATS[a.repeat] : 'off')]),
      (a) => item(a[2], a[1] ? '' : 'isoff', () => send({ type: 'alarm', id: a[0] }), () => send({ type: 'remove', list: 'alarms', id: a[0] }), a[2]));
    list('applist', tv.apps, (a) => item(a.name, '', () => act({ type: 'open', app: a.id })));
    $('answer').textContent = tv.thinking ? 'Thinking' : tv.answer || (tv.ai ? '' : 'Add a free key below to turn this on.');
    if (!tv.ai && !shown.key) { $('keybox').open = true; }
    shown.key = true;
    paintTimer();
  }
  function paintTimer() {
    const s = Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000));
    $('timerleft').hidden = $('timerstop').hidden = !timerEnd; $('timers').hidden = !!timerEnd;
    $('timerleft').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  document.querySelectorAll('[data-key]').forEach((b) => { b.onclick = () => send({ type: 'key', key: b.dataset.key }); });
  document.querySelectorAll('[data-min]').forEach((b) => { b.onclick = () => act({ type: 'timer', minutes: +b.dataset.min }); });
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.onclick = () => document.querySelectorAll('[data-tab]').forEach((o) => {
      $(o.dataset.tab).hidden = o !== b;
      if (o === b) { o.setAttribute('aria-current', 'page'); } else { o.removeAttribute('aria-current'); }
    });
  });
  function form(id, field, run) {
    $(id).onsubmit = (e) => {
      e.preventDefault();
      const text = $(field).value.trim();
      if (!text) { return; }
      if (!tv) { hello(); paintStatus(); return; }                  // keep what was typed
      run(text);
      if (field !== 'alarmtime') { $(field).value = ''; }
    };
  }
  form('typing', 'typetext', (text) => send({ type: 'text', text }));
  form('addtask', 'tasktext', (text) => act({ type: 'task', text }));
  form('addalarm', 'alarmtime', (time) => act({ type: 'alarm', time: time.slice(0, 5), repeat: $('alarmrepeat').value }));
  form('askform', 'asktext', (text) => { send({ type: 'ask', text }); $('answer').textContent = 'Thinking'; });
  form('keyform', 'keytext', (text) => { send({ type: 'aikey', text }); $('keybox').open = false; });
  $('home').onclick = () => (!tv && mac && mac.on ? tellMac('open') : send({ type: 'home' }));
  $('power').onclick = () => { if (!mac || !mac.busy) { tellMac(mac && mac.on === false ? 'on' : 'off'); } };
  $('mute').onclick = () => send({ type: 'mute' });
  $('timerstop').onclick = () => send({ type: 'stoptimer' });
  $('sleep').onclick = () => (tv && tv.sleeping ? send({ type: 'wake' }) : act({ type: 'sleep' }));
  $('ringstop').onclick = () => send({ type: 'key', key: 'ok' });
  $('ringsnooze').onclick = () => send({ type: 'key', key: 'up' });
  $('volume').oninput = () => { sliding = Date.now(); $('level').textContent = $('volume').value; };
  $('volume').onchange = () => { sliding = 0; act({ type: 'volume', level: +$('volume').value }); };

  setInterval(() => {
    if (timerEnd) { paintTimer(); }
    if (!document.hidden && Date.now() - seen > 15000 && Date.now() - called > 5000) { hello(); }
    if (!document.hidden && macLink && Date.now() - macSeen > 12000 && Math.floor(Date.now() / 1000) % 5 === 0) { macHello(); }
    paintPower();
    paintStatus();
  }, 1000);
  paintPower();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { hello(); macHello(); } });
})();
