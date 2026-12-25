/* Tasks, alarms and timers: only the thinking, no screen. Plain ES5. */
window.NEWOS_DAY = (function () {
  'use strict';
  var REPEATS = ['once', 'daily', 'weekdays', 'weekends'];
  var REPEAT_NAMES = { once: 'Once', daily: 'Every day', weekdays: 'Weekdays', weekends: 'Weekends' };
  var LATE = 10 * 60000;                           // an alarm older than this counts as missed

  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function fits(repeat, day) {                     // day 0 is Sunday
    var weekend = day === 0 || day === 6;
    return repeat === 'weekdays' ? !weekend : repeat === 'weekends' ? weekend : true;
  }
  // Built from calendar days, so it stays right when the clocks change.
  function nextRing(alarm, now) {
    var d = new Date(now);
    for (var i = 0; i < 9; i++) {
      var t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, alarm.h, alarm.m, 0, 0);
      if (t.getTime() > now && fits(alarm.repeat, t.getDay())) { return t.getTime(); }
    }
    return 0;
  }
  // Finished tasks disappear the next day. Unfinished ones carry over.
  function today(tasks, now) {
    return (tasks || []).filter(function (t) { return !t.done || dayKey(t.done) === dayKey(now); });
  }
  /* Everything that is due. Changes the given data and returns what to ring:
     { ring: {label, kind} or null, missed: [labels], changed: true/false } */
  function due(data, now) {
    var out = { ring: null, missed: [], changed: false };
    function hit(at, label, kind) {
      out.changed = true;
      if (now - at > LATE) { out.missed.push(label); }
      else if (!out.ring) { out.ring = { label: label, kind: kind, at: now }; }
    }
    (data.alarms || []).forEach(function (a) {
      if (!a.on || !a.next || a.next > now) { return; }
      hit(a.next, 'Alarm', 'alarm');
      if (a.repeat === 'once') { a.on = false; a.next = 0; } else { a.next = nextRing(a, now); }
    });
    if (data.snooze && data.snooze <= now) { hit(data.snooze, 'Alarm', 'alarm'); data.snooze = 0; }
    if (data.timer && data.timer.end <= now) { hit(data.timer.end, data.timer.mins + ' minute timer', 'timer'); data.timer = null; }
    return out;
  }
  function left(end, now) {                        // 4:05 or 1:04:05
    var s = Math.max(0, Math.ceil((end - now) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    function two(n) { return n < 10 ? '0' + n : '' + n; }
    return (h ? h + ':' + two(m) : m) + ':' + two(s % 60);
  }
  return { REPEATS: REPEATS, REPEAT_NAMES: REPEAT_NAMES, LATE: LATE, nextRing: nextRing, today: today, due: due, left: left };
})();
