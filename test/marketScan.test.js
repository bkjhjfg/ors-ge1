'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { quickScreenCandidates, selectShortlist, bucketAndRank, passesFilters } = require('../lib/marketScan');

describe('quickScreenCandidates', () => {
  function mapping(entries) {
    return new Map(entries.map((e) => [e.id, e]));
  }

  test('skips items with no GE buy limit (effectively untradeable in bulk)', () => {
    const candidates = quickScreenCandidates({
      mappingById: mapping([{ id: 1, name: 'No limit item', limit: 0 }]),
      latestById: { 1: { high: 120, low: 100 } },
      hourlyVolumeById: new Map(),
    });
    assert.equal(candidates.length, 0);
  });

  test('skips items with an inverted or missing price', () => {
    const candidates = quickScreenCandidates({
      mappingById: mapping([{ id: 1, name: 'Inverted', limit: 100 }, { id: 2, name: 'Missing', limit: 100 }]),
      latestById: { 1: { high: 100, low: 120 }, 2: { high: null, low: null } },
      hourlyVolumeById: new Map(),
    });
    assert.equal(candidates.length, 0);
  });

  test('skips items below the minimum tradeable value (tax-rounding noise)', () => {
    const candidates = quickScreenCandidates({
      mappingById: mapping([{ id: 1, name: 'Cheap junk', limit: 10000 }]),
      latestById: { 1: { high: 2, low: 1 } },
      hourlyVolumeById: new Map(),
    });
    assert.equal(candidates.length, 0);
  });

  test('includes a healthy candidate and scores it using real volume', () => {
    const candidates = quickScreenCandidates({
      mappingById: mapping([{ id: 1, name: 'Good flip', limit: 100 }]),
      latestById: { 1: { high: 120, low: 100 } },
      hourlyVolumeById: new Map([[1, { highPriceVolume: 500, lowPriceVolume: 500 }]]),
    });
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].hourlyVolume, 1000);
    assert.ok(candidates[0].quickScore > 0);
  });

  test('sorts candidates by quickScore descending', () => {
    const candidates = quickScreenCandidates({
      mappingById: mapping([
        { id: 1, name: 'Small margin, huge volume', limit: 10000 },
        { id: 2, name: 'Huge margin, tiny volume', limit: 10 },
      ]),
      latestById: {
        1: { high: 110, low: 100 }, // net margin ~8gp after tax, achievable qty capped at 10000
        2: { high: 10000, low: 100 }, // net margin ~9700gp after tax, but achievable qty capped at ~2
      },
      hourlyVolumeById: new Map([
        [1, { highPriceVolume: 100000, lowPriceVolume: 100000 }],
        [2, { highPriceVolume: 1, lowPriceVolume: 1 }],
      ]),
    });
    // item 1's small margin scaled by huge achievable volume (8 * 10000 = 80000) should
    // outrank item 2's huge margin that can only realistically move ~2 units (9700 * 2 = 19400)
    assert.equal(candidates[0].id, 1);
  });
});

describe('selectShortlist', () => {
  test('caps to the requested size', () => {
    const fake = Array.from({ length: 500 }, (_, i) => ({ id: i }));
    assert.equal(selectShortlist(fake, 150).length, 150);
  });
});

describe('bucketAndRank', () => {
  function item(overrides) {
    return {
      id: 1, name: 'Item', icon: 'x.png', category: 'Other', buyLimit: 100,
      buyOfferPrice: 100, sellOfferPrice: 120, grossMargin: 20, tax: 2, netMargin: 18, roiPct: 0.18,
      hourlyVolume: 200, fillSpeedRatio: 2, avgDailyVolume7: 1000,
      risk: 'Low', dangerous: false, baseSignal: 'HOLD', pct30: 0,
      recovery: { dipsObserved: 0, recoveries: 0, recoveryRate: null },
      history: [], avg30: 100,
      ...overrides,
    };
  }

  test('high fill-speed-ratio items go to instant flips', () => {
    const { instantFlips, slowFlips } = bucketAndRank([item({ id: 1, fillSpeedRatio: 2 })]);
    assert.equal(instantFlips.length, 1);
    assert.equal(slowFlips.length, 0);
  });

  test('low fill-speed-ratio items with some daily volume go to slow flips', () => {
    const { instantFlips, slowFlips } = bucketAndRank([item({ id: 1, fillSpeedRatio: 0.1, avgDailyVolume7: 50 })]);
    assert.equal(instantFlips.length, 0);
    assert.equal(slowFlips.length, 1);
  });

  test('a BUY/STRONG BUY signal goes to overnight flips regardless of fill speed', () => {
    const { overnightFlips } = bucketAndRank([item({ id: 1, baseSignal: 'STRONG BUY', pct30: -0.25 })]);
    assert.equal(overnightFlips.length, 1);
  });

  test('dangerous items are excluded from all three recommendation lists', () => {
    const dangerousItem = item({ id: 1, dangerous: true, fillSpeedRatio: 5, baseSignal: 'STRONG BUY' });
    const result = bucketAndRank([dangerousItem]);
    assert.equal(result.instantFlips.length, 0);
    assert.equal(result.slowFlips.length, 0);
    assert.equal(result.overnightFlips.length, 0);
    assert.equal(result.dangerous.length, 1);
  });

  test('ranks instant flips by achievable profit, not raw margin', () => {
    const smallMarginHighVolume = item({ id: 1, netMargin: 5, buyLimit: 10000, hourlyVolume: 10000, fillSpeedRatio: 5 });
    const bigMarginLowVolume = item({ id: 2, netMargin: 500, buyLimit: 5, hourlyVolume: 5, fillSpeedRatio: 5 });
    const { instantFlips } = bucketAndRank([bigMarginLowVolume, smallMarginHighVolume]);
    assert.equal(instantFlips[0].id, 1); // 5 * 10000 = 50000 beats 500 * 5 = 2500
  });
});

describe('passesFilters', () => {
  const it0 = { buyOfferPrice: 1000, roiPct: 0.05, risk: 'Medium', category: 'Weapons' };

  test('cash filter excludes items too expensive to buy one of', () => {
    assert.equal(passesFilters(it0, { cash: 500 }), false);
    assert.equal(passesFilters(it0, { cash: 1000 }), true);
  });

  test('minRoiPct filter is compared in percent, not fraction', () => {
    assert.equal(passesFilters(it0, { minRoiPct: 10 }), false); // item is 5%
    assert.equal(passesFilters(it0, { minRoiPct: 3 }), true);
  });

  test('risk and category filters match exactly, "Any" is a no-op', () => {
    assert.equal(passesFilters(it0, { risk: 'Low' }), false);
    assert.equal(passesFilters(it0, { risk: 'Any' }), true);
    assert.equal(passesFilters(it0, { category: 'Armour' }), false);
    assert.equal(passesFilters(it0, { category: 'Any' }), true);
  });

  test('no filters passes everything', () => {
    assert.equal(passesFilters(it0, {}), true);
  });
});
