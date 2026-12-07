/**
 * RS_Overlap — half-open interval overlap: [start, end).
 * Touching edges (a.end === b.start) do NOT overlap.
 */
var RS_Overlap = (function () {
  function overlaps(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && bStart < aEnd;
  }

  /** First interval in `list` ({startMs, endMs}) that overlaps [startMs, endMs), or null. */
  function findConflict(startMs, endMs, list) {
    for (var i = 0; i < (list || []).length; i++) {
      var it = list[i];
      if (overlaps(startMs, endMs, it.startMs, it.endMs)) return it;
    }
    return null;
  }

  /**
   * True when [startMs, endMs) lies inside the union of the periods in `list`
   * (touching or overlapping periods join). Used for 열음 (open mode).
   */
  function coveredBy(startMs, endMs, list) {
    var sorted = (list || []).slice().sort(function (a, b) { return a.startMs - b.startMs; });
    var reach = startMs;
    for (var i = 0; i < sorted.length; i++) {
      var it = sorted[i];
      if (it.endMs <= reach) continue;
      if (it.startMs > reach) break;
      reach = it.endMs;
      if (reach >= endMs) return true;
    }
    return false;
  }

  return { overlaps: overlaps, findConflict: findConflict, coveredBy: coveredBy };
})();

if (typeof module !== 'undefined') module.exports = RS_Overlap;
