/* Which holiday it is, worked out from the date alone, so it needs no internet. Plain ES5.
   look is a scene that takes over the home screen for the day: 'xmas' or 'newyear'. */
window.NEWOS_HOLIDAYS = (function () {
  'use strict';
  function nth(y, m, weekday, n) {                 // the nth Monday of a month; n = -1 is the last one
    if (n < 0) { var last = new Date(y, m, 0).getDate(); return last - (new Date(y, m - 1, last).getDay() - weekday + 7) % 7; }
    return 1 + (weekday - new Date(y, m - 1, 1).getDay() + 7) % 7 + (n - 1) * 7;
  }
  function easter(y) {                             // the usual Gregorian calculation; returns [month, day]
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    var l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    var n = h + l - 7 * m + 114;
    return [Math.floor(n / 31), n % 31 + 1];
  }
  function list(y) {
    var e = easter(y);
    return [
      [1, 1, 'Happy New Year', 'newyear'], [1, nth(y, 1, 1, 3), 'Martin Luther King Jr. Day'], [2, 14, 'Valentine’s Day'],
      [2, nth(y, 2, 1, 3), 'Presidents’ Day'], [3, 17, 'St. Patrick’s Day'], [e[0], e[1], 'Easter Sunday'],
      [5, nth(y, 5, 0, 2), 'Mother’s Day'], [5, nth(y, 5, 1, -1), 'Memorial Day'], [6, 19, 'Juneteenth'],
      [6, nth(y, 6, 0, 3), 'Father’s Day'], [7, 4, 'Independence Day', 'newyear'], [9, nth(y, 9, 1, 1), 'Labor Day'],
      [10, nth(y, 10, 1, 2), 'Columbus Day and Indigenous Peoples’ Day'], [10, 31, 'Halloween'], [11, 11, 'Veterans Day'],
      [11, nth(y, 11, 4, 4), 'Thanksgiving'], [12, 24, 'Christmas Eve', 'xmas'], [12, 25, 'Merry Christmas', 'xmas'],
      [12, 31, 'New Year’s Eve', 'newyear']
    ];
  }
  function two(n) { return n < 10 ? '0' + n : '' + n; }
  /* { name, look, big }: the line under the date, the scene, and text that replaces the clock
     for the last minute of the year and the first minute of the next. */
  function on(now) {
    var y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate(), out = { name: '', look: '', big: '' };
    list(y).forEach(function (h) {
      if (h[0] === m && h[1] === d) { out.name = out.name ? out.name + ', ' + h[2] : h[2]; out.look = out.look || h[3] || ''; }
    });
    if (m === 12 && d >= 18 && d < 24) { out.name = d === 23 ? 'Christmas is in 2 days' : 'Christmas is in ' + (25 - d) + ' days'; }
    if (m === 12 && d > 25 && d < 31) { out.name = 'New Year is in ' + (32 - d) + ' days'; }
    if (m === 12 && d === 31) {
      var s = Math.ceil((new Date(y + 1, 0, 1).getTime() - now.getTime()) / 1000);
      out.name = 'New Year in ' + Math.floor(s / 3600) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60);
      if (s <= 60) { out.big = String(s); }
    }
    if (m === 1 && d === 1 && now.getHours() === 0 && now.getMinutes() === 0) { out.big = String(y); }
    return out;
  }
  return { on: on, list: list };
})();
