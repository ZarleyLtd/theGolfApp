/**
 * Stableford scoring shared by the Scorecard and Enter Group Score pages.
 * - parseCourse: course parIndx string -> { pars[18], indexes[18] }
 * - shotsReceived / holePoints: per-hole handicap strokes and points
 * - buildScorePayload: the saveScore fields (holes, holePoints and all totals) for one player
 * Hole values: null = no score recorded (blank); 0 = a recorded score of 0 (pick-up), 0 points.
 */
(function (global) {
  'use strict';

  /** "p1..p18,i1..i18" or a leading value then 36 values (37+). Returns null when not 18 + 18. */
  function parseCourse(parIndx) {
    var s = (parIndx || '').toString().trim();
    var parts = s ? s.split(',') : [];
    if (parts.length < 36) return null;
    var start = parts.length >= 37 ? 1 : 0;
    var pars = [];
    var indexes = [];
    for (var i = 0; i < 18; i++) {
      pars.push(parseInt(parts[start + i], 10) || 0);
      indexes.push(parseInt(parts[start + 18 + i], 10) || 0);
    }
    return { pars: pars, indexes: indexes };
  }

  /** Handicap strokes received on a hole with this stroke index. */
  function shotsReceived(handicap, index) {
    var hc = parseInt(handicap, 10) || 0;
    var idx = parseInt(index, 10) || 0;
    if (idx <= hc) return Math.floor((hc - idx) / 18) + 1;
    return Math.floor(Math.max(hc - idx, 0) / 18);
  }

  /** null for a blank hole ('' / null / undefined), otherwise the stroke count (0 or more). */
  function holeValue(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = parseInt(v, 10);
    return isNaN(n) ? null : Math.max(n, 0);
  }

  /** Stableford points for one hole; a blank or 0 strokes scores 0. */
  function holePoints(strokes, par, shots) {
    var s = parseInt(strokes, 10) || 0;
    if (s <= 0) return 0;
    return Math.max((parseInt(par, 10) || 0) - (s - (shots || 0)) + 2, 0);
  }

  /** Points per hole for 18 stroke values. */
  function pointsForHoles(holes, pars, indexes, handicap) {
    var out = [];
    for (var i = 0; i < 18; i++) {
      out.push(holePoints(holes[i], pars[i], shotsReceived(handicap, indexes[i])));
    }
    return out;
  }

  function sumRange(values, from, to) {
    var t = 0;
    for (var i = from; i < to; i++) t += values[i] || 0;
    return t;
  }

  /**
   * saveScore fields for one player: { handicap, holes, holePoints, totalScore, totalPoints,
   * outScore, outPoints, inScore, inPoints, back6Score, back6Points, back3Score, back3Points }.
   */
  function buildScorePayload(holesIn, pars, indexes, handicap) {
    var holes = [];
    for (var i = 0; i < 18; i++) holes.push(holeValue(holesIn && holesIn[i]));
    var points = pointsForHoles(holes, pars, indexes, handicap);
    var outScore = sumRange(holes, 0, 9);
    var outPoints = sumRange(points, 0, 9);
    var inScore = sumRange(holes, 9, 18);
    var inPoints = sumRange(points, 9, 18);
    return {
      handicap: parseInt(handicap, 10) || 0,
      holes: holes,
      holePoints: points,
      totalScore: outScore + inScore,
      totalPoints: outPoints + inPoints,
      outScore: outScore,
      outPoints: outPoints,
      inScore: inScore,
      inPoints: inPoints,
      back6Score: sumRange(holes, 12, 18),
      back6Points: sumRange(points, 12, 18),
      back3Score: sumRange(holes, 15, 18),
      back3Points: sumRange(points, 15, 18)
    };
  }

  global.Stableford = {
    parseCourse: parseCourse,
    holeValue: holeValue,
    shotsReceived: shotsReceived,
    holePoints: holePoints,
    pointsForHoles: pointsForHoles,
    buildScorePayload: buildScorePayload
  };
})(typeof window !== 'undefined' ? window : this);
