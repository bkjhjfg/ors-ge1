'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  dailyMid, dailyVolume, midPriceNear, avgOfLastN, stddevOfLastN,
  maxOfValues, minOfValues, computeRecoveryStats,
} = require('../lib/priceMath');

describe('dailyMid', () => {
  test('averages high and low when both present', () => {
    assert.equal(dailyMid({ avgHighPrice: 100, avgLowPrice: 90 }), 95);
  });
  test('falls back to whichever side is present', () => {
    assert.equal(dailyMid({ avgHighPrice: 100, avgLowPrice: null }), 100);
    assert.equal(dailyMid({ avgHighPrice: null, avgLowPrice: 90 }), 90);
  });
  test('returns null when both sides are missing', () => {
    assert.equal(dailyMid({ avgHighPrice: null, avgLowPrice: null }), null);
    assert.equal(dailyMid(null), null);
  });
});

describe('dailyVolume', () => {
  test('sums both sides, treating missing as 0', () => {
    assert.equal(dailyVolume({ highPriceVolume: 10, lowPriceVolume: 5 }), 15);
    assert.equal(dailyVolume({ highPriceVolume: null, lowPriceVolume: 5 }), 5);
    assert.equal(dailyVolume(null), 0);
  });
});

describe('midPriceNear', () => {
  const HOUR = 3600 * 1000;
  const points = [
    { timestamp: 1000, avgHighPrice: 100, avgLowPrice: 100 },
    { timestamp: 1000 + HOUR / 1000, avgHighPrice: null, avgLowPrice: null }, // gap
    { timestamp: 1000 + 2 * HOUR / 1000, avgHighPrice: 110, avgLowPrice: 110 },
  ];

  test('finds the price at/just before the target time, skipping null gaps', () => {
    const targetMs = (points[2].timestamp) * 1000;
    assert.equal(midPriceNear(points, targetMs), 110);
  });

  test('a gap does not shift the lookup to the wrong point (regression for the positional-index bug)', () => {
    // target is exactly the middle (null) point's time — nearest valid price at/before it is the first point (100),
    // not the third (110), which a naive "count N non-null entries back" approach could return instead.
    const targetMs = points[1].timestamp * 1000;
    assert.equal(midPriceNear(points, targetMs), 100);
  });

  test('returns null when target predates all data', () => {
    assert.equal(midPriceNear(points, 0), null);
  });

  test('handles non-array input safely', () => {
    assert.equal(midPriceNear(null, 1000), null);
  });
});

describe('avgOfLastN', () => {
  const points = [10, 20, 30, 40, 50].map((v) => ({ v }));
  test('averages the last n values', () => {
    assert.equal(avgOfLastN(points, 2, (p) => p.v), 45);
  });
  test('ignores nulls', () => {
    const withNull = [{ v: 10 }, { v: null }, { v: 30 }];
    assert.equal(avgOfLastN(withNull, 3, (p) => p.v), 20);
  });
  test('returns null for empty/all-null input', () => {
    assert.equal(avgOfLastN([], 5, (p) => p.v), null);
    assert.equal(avgOfLastN([{ v: null }], 5, (p) => p.v), null);
  });
  test('rejects invalid n', () => {
    assert.equal(avgOfLastN(points, 0, (p) => p.v), null);
    assert.equal(avgOfLastN(points, -1, (p) => p.v), null);
  });
});

describe('stddevOfLastN', () => {
  test('computes population stddev', () => {
    const points = [2, 4, 4, 4, 5, 5, 7, 9].map((v) => ({ v }));
    const mean = avgOfLastN(points, 8, (p) => p.v);
    assert.equal(Math.round(stddevOfLastN(points, 8, (p) => p.v, mean) * 100) / 100, 2);
  });
  test('returns null with fewer than 2 samples or no mean', () => {
    assert.equal(stddevOfLastN([{ v: 1 }], 5, (p) => p.v, 1), null);
    assert.equal(stddevOfLastN([{ v: 1 }, { v: 2 }], 5, (p) => p.v, null), null);
  });
});

describe('maxOfValues / minOfValues', () => {
  test('ignore nulls and non-finite values', () => {
    assert.equal(maxOfValues([1, null, 5, NaN, 3]), 5);
    assert.equal(minOfValues([1, null, 5, NaN, 3]), 1);
  });
  test('return null for empty input', () => {
    assert.equal(maxOfValues([]), null);
    assert.equal(minOfValues([]), null);
  });
});

describe('computeRecoveryStats', () => {
  function priceSeries(prices) {
    return prices.map((p) => ({ avgHighPrice: p, avgLowPrice: p, highPriceVolume: 1, lowPriceVolume: 1 }));
  }

  test('counts a dip that recovers within 14 days', () => {
    // 30 stable days at 100, then a dip to 80 (20% below baseline), then recovers to 100 within 14 days
    const stable = Array(30).fill(100);
    const dip = [80, 82, 85, 90, 95, 100];
    const series = priceSeries([...stable, ...dip]);
    const stats = computeRecoveryStats(series);
    assert.equal(stats.dipsObserved, 1);
    assert.equal(stats.recoveries, 1);
    assert.equal(stats.recoveryRate, 1);
  });

  test('counts a dip that never recovers', () => {
    const stable = Array(30).fill(100);
    const neverRecovers = Array(20).fill(80); // stays down well past the 14-day window
    const series = priceSeries([...stable, ...neverRecovers]);
    const stats = computeRecoveryStats(series);
    assert.equal(stats.dipsObserved, 1);
    assert.equal(stats.recoveries, 0);
    assert.equal(stats.recoveryRate, 0);
  });

  test('a sustained dip counts as one event, not one per day', () => {
    const stable = Array(30).fill(100);
    const sustainedDip = Array(10).fill(80);
    const series = priceSeries([...stable, ...sustainedDip]);
    const stats = computeRecoveryStats(series);
    assert.equal(stats.dipsObserved, 1);
  });

  test('returns null recoveryRate and zero counts with too little history', () => {
    const stats = computeRecoveryStats(priceSeries(Array(10).fill(100)));
    assert.equal(stats.dipsObserved, 0);
    assert.equal(stats.recoveryRate, null);
  });

  test('handles non-array input safely', () => {
    const stats = computeRecoveryStats(null);
    assert.equal(stats.dipsObserved, 0);
    assert.equal(stats.recoveryRate, null);
  });
});
