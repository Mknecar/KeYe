/* Derived from MeowSaint/XJTU-PPT-Capture-Extension v3.2.4 · MIT
 * Copyright (c) 2026 MeowSaint and contributors. See licenses/MeowSaint-MIT.txt. */
'use strict';
const PPTCore = (()=>{
  function ignoreMask(rect, width = 192, height = 108) {
    if (rect == null) return null;
    const {x, y, w, h} = rect;
    if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1 || y + h > 1 || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw Error('忽略区范围无效');
    const left = Math.floor(x * width), top = Math.floor(y * height), right = Math.min(width, Math.ceil((x + w) * width)), bottom = Math.min(height, Math.ceil((y + h) * height));
    if ((right - left) * (bottom - top) >= width * height) throw Error('忽略区不能覆盖整个 PPT 区域');
    const mask = new Uint8Array(width * height);
    for (let row = top; row < bottom; row++) mask.fill(1, row * width + left, row * width + right);
    return mask;
  }
  function comparisonMetrics(a, b, mask, checkDetails = false) {
    if (!a || !b || !a.length || a.length % 4 || a.length !== b.length || (mask && mask.length !== a.length / 4)) return {changed: 100, mean: 100, local: true};
    let total = 0, changed = 0, biasR = 0, biasG = 0, biasB = 0, pixels = 0, local = false;
    const checkLocal = checkDetails && a.length === 192 * 108 * 4;
    for (let i = 0; i < a.length; i += 4) {
      if (mask?.[i / 4]) continue;
      pixels++; biasR += a[i] - b[i]; biasG += a[i + 1] - b[i + 1]; biasB += a[i + 2] - b[i + 2];
    }
    if (!pixels) return {changed: 100, mean: 100, local: true};
    biasR = Math.abs(biasR / pixels) <= 8 ? biasR / pixels : 0;
    biasG = Math.abs(biasG / pixels) <= 8 ? biasG / pixels : 0;
    biasB = Math.abs(biasB / pixels) <= 8 ? biasB / pixels : 0;
    for (let i = 0; i < a.length; i += 4) {
      if (mask?.[i / 4]) continue;
      const dr = Math.abs(a[i] - b[i] - biasR), dg = Math.abs(a[i + 1] - b[i + 1] - biasG), db = Math.abs(a[i + 2] - b[i + 2] - biasB);
      total += dr + dg + db;
      const maximum = Math.max(dr, dg, db);
      if (maximum >= 24) changed++;
      // A single strong pixel can be a small glyph; this deliberately also retains noise.
      if (checkLocal && maximum >= 48) local = true;
    }
    return {changed: changed * 100 / pixels, mean: total * 100 / (pixels * 765), local};
  }
  function frameDistance(a, b, mask = null) {
    const {changed, mean} = comparisonMetrics(a, b, mask);
    return {changed, mean};
  }
  function hasLocalChange(a, b, mask = null) {
    return comparisonMetrics(a, b, mask, true).local;
  }
  function withinThresholds(distance, threshold) {
    return distance.changed < threshold && distance.mean < Math.max(0.25, threshold / 2);
  }
  // v2.4.0 page detection uses the two whole-frame thresholds.
  function similar(a, b, threshold = 1.2, mask = null) {
    return withinThresholds(comparisonMetrics(a, b, mask), threshold);
  }
  // Protect small annotations when suggesting removal of already-saved pages.
  function similarForReview(a, b, threshold = 1.2, mask = null) {
    const distance = comparisonMetrics(a, b, mask, true);
    return !distance.local && withinThresholds(distance, threshold);
  }
  return {ignoreMask,comparisonMetrics,frameDistance,similar,similarForReview};
})();
