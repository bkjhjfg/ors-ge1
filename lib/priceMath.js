'use strict';

/**
 * Midpoint of a wiki timeseries point's high/low averages. Either side can be
 * null on thin-volume days — fall back to whichever side exists.
 */
function dailyMid(point) {
  if (!point) return null;
  const h = typeof point.avgHighPrice === 'number' ? point.avgHighPrice : null;
  const l = typeof point.avgLowPrice === 'number' ? point.avgLowPrice : null;
  if (h != null && l != null) return (h + l) / 2;
  if (h != null) return h;
  if (l != null) return l;
  return null;
}

function dailyVolume(point) {
  if (!point) return 0;
  return (point.highPriceVolume || 0) + (point.lowPriceVolume || 0);
}

/**
 * Mid price at/just-before a target time, found by timestamp rather than array
 * position. Positional lookback (e.g. "25th from the end") silently breaks the
 * moment any point in the series has a null price — a gap shifts every later
 * "N hours/days ago" lookup by however many nulls preceded it.
 */
function midPriceNear(points, targetMs) {
  if (!Array.isArray(points)) return null;
  let result = null;
  for (const p of points) {
    if (!p || typeof p.timestamp !== 'number') continue;
    if (p.timestamp * 1000 > targetMs) break;
    const mid = dailyMid(p);
    if (mid != null) result = mid;
  }
  return result;
}

function avgOfLastN(points, n, valueFn) {
  if (!Array.isArray(points) || !Number.isInteger(n) || n <= 0) return null;
  const slice = points.slice(-n).map(valueFn).filter((v) => v != null && Number.isFinite(v));
  if (!slice.length) return null;
  return slice.reduce((a, b) => a + b, 0) / slice.length;
}

function stddevOfLastN(points, n, valueFn, mean) {
  if (!Array.isArray(points) || !Number.isInteger(n) || n <= 0) return null;
  if (mean == null || !Number.isFinite(mean)) return null;
  const slice = points.slice(-n).map(valueFn).filter((v) => v != null && Number.isFinite(v));
  if (slice.length < 2) return null;
  const variance = slice.reduce((sum, v) => sum + (v - mean) ** 2, 0) / slice.length;
  return Math.sqrt(variance);
}

function maxOfValues(values) {
  const finite = values.filter((v) => v != null && Number.isFinite(v));
  return finite.length ? Math.max(...finite) : null;
}

function minOfValues(values) {
  const finite = values.filter((v) => v != null && Number.isFinite(v));
  return finite.length ? Math.min(...finite) : null;
}

/**
 * Scans daily price history for past "dip" events — a day the mid price falls to
 * ≤90% of its own trailing 30-day average — and checks whether price recovered to
 * that same average within the following 14 days. Consecutive dip days count as
 * one event (streak), not one per day.
 *
 * @returns {{dipsObserved: number, recoveries: number, recoveryRate: number|null}}
 */
function computeRecoveryStats(dailyPoints) {
  if (!Array.isArray(dailyPoints)) return { dipsObserved: 0, recoveries: 0, recoveryRate: null };

  const mids = dailyPoints.map(dailyMid);
  let dipsObserved = 0;
  let recoveries = 0;
  let inDip = false;

  for (let i = 29; i < mids.length; i++) {
    const window = mids.slice(i - 29, i + 1).filter((v) => v != null);
    if (window.length < 15) continue;
    const baseline = window.reduce((a, b) => a + b, 0) / window.length;
    const price = mids[i];
    if (price == null) continue;
    const isDip = price <= baseline * 0.90;

    if (isDip && !inDip) {
      inDip = true;
      dipsObserved++;
      const lookahead = mids.slice(i + 1, i + 15).filter((v) => v != null);
      if (lookahead.some((p) => p >= baseline)) recoveries++;
    } else if (!isDip) {
      inDip = false;
    }
  }

  return {
    dipsObserved,
    recoveries,
    recoveryRate: dipsObserved ? recoveries / dipsObserved : null,
  };
}

module.exports = {
  dailyMid,
  dailyVolume,
  midPriceNear,
  avgOfLastN,
  stddevOfLastN,
  maxOfValues,
  minOfValues,
  computeRecoveryStats,
};
