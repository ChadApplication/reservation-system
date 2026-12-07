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

  return { overlaps: overlaps, findConflict: findConflict };
})();

if (typeof module !== 'undefined') module.exports = RS_Overlap;
