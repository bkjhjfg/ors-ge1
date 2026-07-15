'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { computeFlipMargin, isWorthConsidering } = require('../lib/margin');

describe('computeFlipMargin', () => {
  test('buy offer is the low, sell offer is the high — never the reverse', () => {
    // regression guard: instant-buying at high and instant-selling at low is the losing
    // trade — a real flip places a BUY near the low and a SELL near the high.
    const m = computeFlipMargin({ currentHigh: 120, currentLow: 100, itemName: 'Yew logs' });
    assert.equal(m.buyOfferPrice, 100);
    assert.equal(m.sellOfferPrice, 120);
    assert.ok(m.grossMargin > 0);
  });

  test('nets out GE tax from the gross margin', () => {
    const m = computeFlipMargin({ currentHigh: 1000, currentLow: 900, itemName: 'Rune bar' });
    assert.equal(m.tax, Math.floor(1000 * 0.02));
    assert.equal(m.netMargin, m.grossMargin - m.tax);
  });

  test('tax-exempt items keep the full gross margin', () => {
    const m = computeFlipMargin({ currentHigh: 5_000_000, currentLow: 4_900_000, itemName: 'Old school bond' });
    assert.equal(m.tax, 0);
    assert.equal(m.netMargin, m.grossMargin);
  });

  test('roiPct is relative to the buy price, not the sell price', () => {
    const m = computeFlipMargin({ currentHigh: 220, currentLow: 200, itemName: 'Test' });
    assert.equal(m.roiPct, m.netMargin / 200);
  });

  test('returns null for missing or non-positive prices', () => {
    assert.equal(computeFlipMargin({ currentHigh: null, currentLow: 100, itemName: 'x' }), null);
    assert.equal(computeFlipMargin({ currentHigh: 100, currentLow: 0, itemName: 'x' }), null);
    assert.equal(computeFlipMargin({ currentHigh: -5, currentLow: 1, itemName: 'x' }), null);
  });
});

describe('isWorthConsidering', () => {
  test('rejects a negative-margin flip', () => {
    const m = computeFlipMargin({ currentHigh: 90, currentLow: 100, itemName: 'x' }); // inverted spread
    assert.equal(isWorthConsidering(m), false);
  });

  test('rejects a margin so thin ROI is noise', () => {
    const m = computeFlipMargin({ currentHigh: 10001, currentLow: 10000, itemName: 'x' });
    assert.equal(isWorthConsidering(m), false);
  });

  test('accepts a healthy margin', () => {
    const m = computeFlipMargin({ currentHigh: 1200, currentLow: 1000, itemName: 'x' });
    assert.equal(isWorthConsidering(m), true);
  });

  test('handles null input', () => {
    assert.equal(isWorthConsidering(null), false);
  });
});
