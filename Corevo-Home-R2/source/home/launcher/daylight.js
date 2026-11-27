/* Corevo natural daylight palette. Pure calculation; no clock, network or DOM owner.
 * Solar-position helpers adapted from SunCalc v1.9.0,
 * https://github.com/mourner/suncalc/tree/f6fe07c430af198f7c42788f01989a22a1269b08
 * (c) 2011-2015 Vladimir Agafonkin. BSD-2-Clause; see SunCalc-LICENSE.txt.
 * Only the solar coordinates needed for altitude are retained; no moon/rise-time code.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CorevoDaylight = api;
})(typeof window === 'object' ? window : this, function () {
  'use strict';
  var PI = Math.PI, rad = PI / 180, sin = Math.sin, cos = Math.cos;
  var e = rad * 23.4397;
  function altitude(ms, latitude, longitude) {
    var d = ms / 86400000 - 0.5 + 2440588 - 2451545;
    var M = rad * (357.5291 + 0.98560028 * d);
    var C = rad * (1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M));
    var L = M + C + rad * 102.9372 + PI;
    var dec = Math.asin(sin(L) * sin(e));
    var ra = Math.atan2(sin(L) * cos(e), cos(L));
    var H = rad * (280.16 + 360.9856235 * d) - rad * -longitude - ra;
    var phi = latitude * rad;
    // Clamp only rounding at the poles/zenith, not the actual solar altitude.
    return Math.asin(Math.max(-1, Math.min(1, sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H)))) / rad;
  }
  function finite(value) { return typeof value === 'number' && isFinite(value); }
  function smooth(low, high, value) {
    var t = Math.max(0, Math.min(1, (value - low) / (high - low)));
    return t * t * (3 - 2 * t);
  }
  function mix(a, b, amount) { return a.map(function (v, i) { return Math.round(v + (b[i] - v) * amount); }); }
  function hex(rgb) { return '#' + rgb.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join(''); }
  function luminance(rgb) {
    var linear = rgb.map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  }
  function contrast(a, b) { return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); }
  function readable(target, surfaces, light) {
    var limit = light ? [0, 0, 0] : [255, 255, 255];
    function enough(rgb) {
      var value = luminance(rgb);
      return surfaces.every(function (surface) { return contrast(value, surface) >= 4.5; });
    }
    if (enough(target)) return hex(target);
    var low = 0, high = 1;
    for (var i = 0; i < 22; i++) {
      var mid = (low + high) / 2;
      if (enough(mix(target, limit, mid))) high = mid; else low = mid;
    }
    return hex(mix(target, limit, high));
  }
  function palette(amount) {
    var base = mix([0, 0, 0], [239, 238, 231], amount);
    var deep = mix([8, 12, 10], [250, 249, 243], amount);
    var raised = mix([16, 23, 19], [228, 233, 222], amount);
    // All surfaces meet gradually around the black/white contrast crossover.
    // Separated surfaces there could make neither text polarity readable on all cards.
    var spread = amount < 0.5 ? 1 - smooth(0.32, 0.43, amount) : smooth(0.60, 0.72, amount);
    deep = mix(base, deep, spread);
    raised = mix(base, raised, spread);
    var surfaces = [luminance(base), luminance(deep), luminance(raised)];
    var black = Math.min.apply(Math, surfaces.map(function (v) { return contrast(0, v); }));
    var white = Math.min.apply(Math, surfaces.map(function (v) { return contrast(1, v); }));
    var light = black >= white;
    var tones = light ? {
      chalk:[27, 40, 32], muted:[69, 87, 72], mint:[57, 87, 58], teal:[42, 75, 55], warning:[112, 72, 24]
    } : {
      chalk:[220, 226, 216], muted:[159, 174, 162], mint:[217, 187, 140], teal:[179, 205, 183], warning:[233, 179, 125]
    };
    return {light: light, variables: {
      '--night':hex(base), '--deep':hex(deep), '--deep-2':hex(raised),
      '--chalk':readable(tones.chalk, surfaces, light), '--muted':readable(tones.muted, surfaces, light),
      '--mint':readable(tones.mint, surfaces, light), '--teal':readable(tones.teal, surfaces, light),
      '--focus-text':light ? '#ffffff' : '#000000',
      '--line':light ? 'rgba(35,60,43,.18)' : 'rgba(196,207,194,.14)',
      '--photo-wash':'rgba(' + base.join(',') + ',.90)',
      '--warning':readable(tones.warning, surfaces, light)
    }};
  }
  function resolve(options) {
    options = options || {};
    var now = options.now, ms = now instanceof Date ? now.valueOf() : now;
    var latitude = options.latitude, longitude = options.longitude;
    if (!finite(ms) || Math.abs(ms) > 8640000000000000 || !finite(latitude) || latitude < -90 || latitude > 90 ||
        !finite(longitude) || longitude < -180 || longitude > 180) return {configured:false};
    var degrees = altitude(ms, latitude, longitude);
    if (!finite(degrees)) return {configured:false};
    var amount = smooth(-6, 8, degrees);
    var rising = altitude(ms + 60000, latitude, longitude) >= altitude(ms - 60000, latitude, longitude);
    var phase = degrees <= -6 ? 'night' : degrees >= 8 ? 'day' : rising ? 'dawn' : 'dusk';
    var colors = palette(amount);
    return {configured:true, amount:amount, altitudeDegrees:degrees, phase:phase,
      variables:colors.variables, light:colors.light};
  }
  return {resolve:resolve};
});
