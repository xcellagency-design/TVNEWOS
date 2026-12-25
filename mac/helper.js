/* Runs on a Mac (or any computer with Node 22) on the same network as the TV.
   It opens NewOS when the TV turns on, and turns the TV on and off for the phone page.
   node helper.js setup TV_IP   pair with the TV, then show the code for the phone
   node helper.js run           keep running (macOS starts this by itself after setup) */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), https = require('https');
const dgram = require('dgram'), crypto = require('crypto'), { execFile } = require('child_process');

const APP = 'NewOSTV001.NewOS';
const DIR = process.env.NEWOS_DIR || path.join(process.env.HOME, 'Library/Application Support/NewOS');
const CONFIG = path.join(DIR, 'config.json'), PAIR = path.join(DIR, 'pair.html');
const TEST = !!process.env.NEWOS_TEST;             // ports and waits for the tests
const PORTS = TEST ? JSON.parse(process.env.NEWOS_TEST) : { api: 8001, remote: 8002, wake: 9 };
const PAUSE = TEST ? 300 : 3000;

globalThis.window = globalThis;
if (PORTS.relays) { globalThis.NEWOS_RELAYS = PORTS.relays; }
globalThis.nacl = require('../js/lib/nacl.min.js');
require('../js/link.js');

let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch (e) { /* first run */ }
function save() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(cfg), { mode: 0o600 });
}
const say = (text) => console.log(new Date().toTimeString().slice(0, 8) + '  ' + text);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/* ---------- what the TV answers on port 8001 ---------- */
function ask(method, where, wait) {
  return new Promise((done) => {
    const req = http.request({ host: cfg.tv, port: PORTS.api, path: '/api/v2/' + where, method, agent: false }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => { try { done(JSON.parse(text)); } catch (e) { done(text || null); } });
      res.on('error', () => done(null));
    });
    const limit = setTimeout(() => req.destroy(), wait || 5000);
    req.on('close', () => { clearTimeout(limit); done(null); });
    req.on('error', () => done(null));
    req.end();
  });
}
const showing = async () => { const a = await ask('GET', 'applications/' + APP); return !!(a && a.visible); };
async function openNewos() {
  for (let i = 0; i < 8; i++) {                    // the TV often ignores the first requests while it starts
    if (await showing()) { say('NewOS is open'); return true; }
    const a = await ask('POST', 'applications/' + APP, 10000);
    if (a === true || (a && a.ok)) {
      for (let k = 0; k < 10; k++) { await sleep(PAUSE); if (await showing()) { say('NewOS is open'); return true; } }
      return false;
    }
    await sleep(PAUSE);
  }
  return false;
}

/* ---------- the TV's own remote control, port 8002 ----------
   The TV signs its own certificate, so it can't be checked; this only ever talks to the TV's local address. */
function pressKey(key, wait) {
  return new Promise((done, fail) => {
    let socket = null, held = Buffer.alloc(0), over = false;
    const where = '/api/v2/channels/samsung.remote.control?name=' + encodeURIComponent(Buffer.from('NewOS').toString('base64')) +
      (cfg.token ? '&token=' + encodeURIComponent(cfg.token) : '');
    const req = (PORTS.plain ? http : https).request({
      host: cfg.tv, port: PORTS.remote, path: where, agent: false, rejectUnauthorized: false,
      minVersion: 'TLSv1', ciphers: 'DEFAULT@SECLEVEL=0',
      headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': 13, 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64') }
    });
    function end(err) {
      if (over) { return; }
      over = true;
      clearTimeout(limit);
      if (socket) { socket.destroy(); }
      req.destroy();
      if (err) { fail(new Error(err)); } else { done(); }
    }
    const limit = setTimeout(() => end('no answer'), wait || 8000);
    function write(op, body) {
      const mask = crypto.randomBytes(4), n = body.length;
      const head = n < 126 ? Buffer.from([0x80 | op, 0x80 | n]) : Buffer.from([0x80 | op, 0xFE, n >> 8, n & 255]);
      socket.write(Buffer.concat([head, mask, body.map((b, i) => b ^ mask[i & 3])]));
    }
    function heard(text) {
      let m;
      try { m = JSON.parse(text); } catch (e) { return; }
      if (m.event === 'ms.channel.unauthorized') { end('not allowed'); return; }
      if (m.event === 'ms.channel.timeOut') { end('nobody chose Allow on the TV'); return; }
      if (m.event !== 'ms.channel.connect') { return; }
      if (m.data && m.data.token && String(m.data.token) !== cfg.token) { cfg.token = String(m.data.token); save(); }
      if (key) {
        write(1, Buffer.from(JSON.stringify({ method: 'ms.remote.control',
          params: { Cmd: 'Click', DataOfCmd: key, Option: 'false', TypeOfRemote: 'SendRemoteKey' } })));
      }
      setTimeout(end, 1000);                       // closing at once can lose the key
    }
    function read(data) {
      held = Buffer.concat([held, data]);
      while (held.length >= 2) {
        let n = held[1] & 127, at = 2;
        if (n === 126) { if (held.length < 4) { return; } n = held.readUInt16BE(2); at = 4; }
        else if (n === 127) { end('odd answer'); return; }
        if (held.length < at + n) { return; }
        const op = held[0] & 15, body = Buffer.from(held.subarray(at, at + n));
        held = held.subarray(at + n);
        if (op === 1) { heard(body.toString()); } else if (op === 9) { write(10, body); } else if (op === 8) { end('the TV hung up'); return; }
      }
    }
    req.on('upgrade', (res, s, first) => { socket = s; s.on('data', read); s.on('error', () => end('lost the TV')); s.on('close', () => end('the TV hung up')); read(first); });
    req.on('response', () => end('the TV refused'));
    req.on('error', (e) => end(e.message));
    req.end();
  });
}

/* ---------- waking it: a packet the TV's network card listens for ---------- */
function wake() {
  const mac = Buffer.from((cfg.mac || '').replace(/[^0-9a-f]/gi, ''), 'hex');
  if (mac.length !== 6) { return; }
  const packet = Buffer.concat([Buffer.alloc(6, 255), ...Array(16).fill(mac)]);
  const s = dgram.createSocket('udp4');
  s.on('error', () => { try { s.close(); } catch (e) {} });
  s.bind(() => {
    s.setBroadcast(true);
    const to = TEST ? [cfg.tv] : ['255.255.255.255', cfg.tv.replace(/\d+$/, '255'), cfg.tv];
    to.forEach((a) => s.send(packet, PORTS.wake, a, () => {}));
    setTimeout(() => { try { s.close(); } catch (e) {} }, 500);
  });
}

/* ---------- is this computer online? If not, silence from the TV means nothing ---------- */
function run(cmd, args) { return new Promise((done) => execFile(cmd, args, { timeout: 4000 }, (e, out) => done(e ? null : out))); }
async function online() {
  if (TEST) { return true; }
  const r = /gateway: (\S+)/.exec(await run('/sbin/route', ['-n', 'get', 'default']) || '');
  return !!r && ((await run('/sbin/ping', ['-c1', '-t2', r[1]])) !== null || link.up());
}

/* ---------- the phone ---------- */
let link = null, on = null, busy = '', note = '', offAt = 0, n = 0;
const boot = NEWOS_LINK.newCode(9), counts = {};
function tell() { if (link) { link.send({ type: 'power', boot, n: ++n, on, busy, note }); } }
function set(change) {
  if ('on' in change) { on = change.on; }
  if ('busy' in change) { busy = change.busy; }
  if ('note' in change) { note = change.note; }
  tell();
}
async function reachable() { return !!(await ask('GET', '', 3000)); }
async function turnOff() {
  set({ busy: 'off', note: '' });
  try {
    await pressKey('KEY_POWER');
    offAt = Date.now();                            // the TV keeps answering for a while after it goes dark
    say('turned the TV off');
    set({ on: false, busy: '' });
  } catch (e) { say('could not turn the TV off: ' + e.message); set({ busy: '', note: 'The TV didn’t turn off: ' + e.message }); }
}
async function turnOn() {
  set({ busy: 'on', note: '' });
  let up = false;
  for (let i = 0; i < 12 && !up; i++) {
    if (await reachable()) {
      if (offAt) { try { await pressKey('KEY_POWER'); } catch (e) { await sleep(PAUSE); continue; } }
      up = true;
    } else { offAt = 0; wake(); await sleep(PAUSE / 1.5); }
  }
  offAt = 0;
  if (!up) {
    say('the TV did not wake up');
    set({ on: false, busy: '', note: 'The TV didn’t wake up. Check that Power On with Mobile is on in its network settings.' });
    return;
  }
  say('the TV is on');
  set({ on: true });
  await openNewos();
  set({ busy: '' });
}
function fromPhone(m) {
  fs.rm(PAIR, { force: true }, () => {});          // scanned, so the code needn't stay on the disk
  if (m.type === 'hello') { tell(); return; }
  if (m.boot !== boot || typeof m.from !== 'string' || !(m.n > (counts[m.from] || 0))) { return; }   // a copy or an old message
  counts[m.from] = m.n;
  if (busy) { tell(); return; }
  if (m.type === 'on') { turnOn(); }
  else if (m.type === 'off') { turnOff(); }
  else if (m.type === 'open') { set({ busy: 'open', note: '' }); openNewos().then((ok) => set({ busy: '', note: ok ? '' : 'NewOS didn’t open' })); }
}

/* ---------- noticing the TV turn on by itself ---------- */
async function watch() {
  let missed = 0, last = Date.now();
  for (;;) {
    await sleep(PAUSE);
    if (Date.now() - last > 40000 && !busy) { on = null; missed = 0; }     // the Mac slept: don't interrupt what is on
    last = Date.now();
    if (busy) { missed = 0; continue; }
    const up = await reachable();
    if (busy) { continue; }
    if (up) {
      missed = 0;
      if (offAt && Date.now() - offAt < 120000) { continue; }
      const dark = offAt > 0;                      // it never went quiet, so it may still be dark: don't light it up
      offAt = 0;
      if (on !== true) {
        const wasOff = on === false && !dark;
        set({ on: true });
        if (wasOff) { say('the TV is on'); set({ busy: 'open' }); await openNewos(); set({ busy: '' }); }
      }
    } else if (await online()) {
      if (++missed >= 2) { offAt = 0; if (on !== false) { say('the TV is off'); set({ on: false }); } }
    } else { on = null; missed = 0; }
    last = Date.now();
  }
}

async function setup(address) {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(address || '')) { throw new Error('add the TV’s IP address'); }
  if (cfg.tv !== address) { cfg.tv = address; }
  const info = await ask('GET', '', 8000);
  if (!info || !info.device) { throw new Error('the TV does not answer at ' + address + '. Is it on?'); }
  cfg.mac = info.device.wifiMac || cfg.mac;
  if (!cfg.mac) { console.log('The TV did not give its network address, so turning it ON may not work.'); }
  if (!cfg.code) { cfg.code = NEWOS_LINK.newCode(); }
  save();
  console.log('Look at the TV now. If it asks, choose ALLOW with the remote.');
  await pressKey('', 60000);
  console.log('The TV allowed it.');
  const qrcode = require('../js/lib/qrcode.js'), q = qrcode(0, 'M');
  const page = /phonePage: '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, '../js/config.js'), 'utf8'))[1];
  q.addData(page + '#p=' + cfg.code);
  q.make();
  fs.writeFileSync(PAIR, '<!DOCTYPE html><meta charset="utf-8"><title>NewOS power button</title>' +
    '<body style="font:22px system-ui;text-align:center;margin:8vh 20px"><h1>Scan this with your phone</h1>' +
    '<p>It adds the power button to your NewOS remote. Don’t share this code.</p>' + q.createSvgTag({ cellSize: 9, margin: 36 }), { mode: 0o600 });
}

if (process.argv[2] === 'setup') {
  setup(process.argv[3]).then(() => process.exit(0), (e) => { console.log('STOPPED: ' + e.message); process.exit(1); });
} else {
  if (!cfg.tv || !cfg.code) { console.log('Run setup first.'); process.exit(1); }
  link = NEWOS_LINK.connect(cfg.code, 'tv', fromPhone, () => tell());
  say('watching the TV');
  watch();
}
