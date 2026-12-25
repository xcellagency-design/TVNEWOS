/* The link between the TV and a phone. Used by both, so plain ES5.

   The two meet at free public message relays. Everyone can listen there, so every
   message is locked first (NaCl secretbox) with a secret that exists only on the TV,
   in the QR code it shows, and on the phone that scanned it. The relays see random bytes. */
window.NEWOS_LINK = (function () {
  'use strict';
  var RELAYS = window.NEWOS_RELAYS || ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];

  function toBytes(text) {
    var s = unescape(encodeURIComponent(text)), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) { b[i] = s.charCodeAt(i); }
    return b;
  }
  function toText(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) { s += String.fromCharCode(bytes[i]); }
    return decodeURIComponent(escape(s));
  }
  function code(bytes) {                           // base64 that is safe in a link
    return btoa(String.fromCharCode.apply(null, bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function newCode(length) { return code(nacl.randomBytes(length || 16)); }
  function join(parts) {
    var n = 0, at = 0;
    parts.forEach(function (p) { n += p.length; });
    var out = new Uint8Array(n);
    parts.forEach(function (p) { out.set(p, at); at += p.length; });
    return out;
  }

  /* ---------- the few MQTT 3.1.1 packets this needs ---------- */
  function packet(type, body) {
    var len = [], n = body.length;
    do { var b = n % 128; n = Math.floor(n / 128); len.push(n ? b | 128 : b); } while (n);
    return join([new Uint8Array([type]), new Uint8Array(len), body]);
  }
  function str(text) { var b = toBytes(text); return join([new Uint8Array([b.length >> 8, b.length & 255]), b]); }

  function relay(url, topic, onBytes, onUp) {
    var ws = null, up = false, closed = false, wait = 2000, held = new Uint8Array(0), heard = 0, beat, again;
    function setUp(on) { if (up !== on) { up = on; onUp(); } }
    function drop() {
      clearInterval(beat);
      if (ws) {
        var old = ws;
        ws = old.onopen = old.onmessage = old.onclose = old.onerror = null;
        try { old.close(); } catch (e) {}
      }
      setUp(false);
      clearTimeout(again);
      if (!closed) { again = setTimeout(open, wait); wait = Math.min(wait * 2, 60000); }
    }
    function read(data) {
      held = join([held, new Uint8Array(data)]);
      while (held.length >= 2) {
        var n = 0, i = 1, unit = 1, b;
        do {
          if (i >= held.length) { return; }
          b = held[i++]; n += (b & 127) * unit; unit *= 128;
        } while (b & 128 && i < 5);
        if (n > 200000) { drop(); return; }
        if (held.length < i + n) { return; }
        var type = held[0] >> 4, body = held.subarray(i, i + n);
        held = held.slice(i + n);
        if (type === 2) {                          // connected, or refused
          if (body[1]) { drop(); return; }
          ws.send(packet(0x82, join([new Uint8Array([0, 1]), str(topic), new Uint8Array([0])])));
        } else if (type === 9) { wait = 2000; setUp(true); }
        else if (type === 3) { onBytes(body.slice(2 + (body[0] << 8 | body[1]))); }
      }
    }
    function open() {
      held = new Uint8Array(0);
      heard = Date.now();
      try { ws = new WebSocket(url, 'mqtt'); } catch (e) { drop(); return; }
      ws.binaryType = 'arraybuffer';
      ws.onopen = function () {
        ws.send(packet(0x10, join([str('MQTT'), new Uint8Array([4, 2, 0, 60]), str('n' + newCode(12).replace(/[-_]/g, 'x'))])));
      };
      ws.onmessage = function (m) { heard = Date.now(); read(m.data); };
      ws.onclose = ws.onerror = drop;
      beat = setInterval(function () {
        if (Date.now() - heard > 65000) { drop(); } else if (up) { ws.send(new Uint8Array([0xC0, 0])); }
      }, 25000);
    }
    open();
    return {
      up: function () { return up; },
      send: function (to, bytes) { if (up) { ws.send(packet(0x30, join([str(to), bytes]))); } },
      close: function () { closed = true; drop(); }
    };
  }

  /* side is 'tv' or 'phone'. Both relays are used at once, so one being down doesn't matter;
     the receiver ignores the second copy. */
  function connect(secret, side, onMessage, onChange) {
    var hash = nacl.hash(toBytes('newos-1:' + secret)), key = hash.subarray(0, 32);
    var room = 'newos/' + code(hash.subarray(32, 48)) + '/', mine = room + side, theirs = room + (side === 'tv' ? 'phone' : 'tv');
    function got(bytes) {
      var open = bytes.length > 40 && nacl.secretbox.open(bytes.subarray(24), bytes.subarray(0, 24), key), msg;
      if (!open) { return; }
      try { msg = JSON.parse(toText(open)); } catch (e) { return; }
      if (msg && msg.to === side) { onMessage(msg); }
    }
    var relays = RELAYS.map(function (url) { return relay(url, mine, got, function () { if (onChange) { onChange(); } }); });
    return {
      up: function () { return relays.some(function (r) { return r.up(); }); },
      send: function (msg) {
        msg.to = side === 'tv' ? 'phone' : 'tv';
        var nonce = nacl.randomBytes(24), locked = join([nonce, nacl.secretbox(toBytes(JSON.stringify(msg)), nonce, key)]);
        relays.forEach(function (r) { r.send(theirs, locked); });
      },
      close: function () { relays.forEach(function (r) { r.close(); }); }
    };
  }
  return { connect: connect, newCode: newCode };
})();
