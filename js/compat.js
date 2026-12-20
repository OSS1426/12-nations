// Small fill-ins for older Safari (iPhone and iPad before iOS 15.4) and older
// Samsung Internet, loaded before the game. Each one is added only where the
// browser lacks it.
(function () {
  'use strict';
  function at(i) {
    var n = this.length;
    i = Math.trunc(i) || 0;
    if (i < 0) i += n;
    return i < 0 || i >= n ? undefined : this[i];
  }
  var lists = [Array, String, Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array];
  for (var k = 0; k < lists.length; k++) {
    var proto = lists[k] && lists[k].prototype;
    if (proto && !proto.at) Object.defineProperty(proto, 'at', { value: at, writable: true, configurable: true });
  }
  if (!Object.hasOwn) Object.defineProperty(Object, 'hasOwn', { value: function (o, p) { return Object.prototype.hasOwnProperty.call(o, p); }, writable: true, configurable: true });
  // Safari zooms the whole page on a two-finger pinch even when the page asks
  // it not to: the map handles pinches itself.
  var stop = function (e) { e.preventDefault(); };
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('gesturechange', stop, { passive: false });
  document.addEventListener('gestureend', stop, { passive: false });
}());
