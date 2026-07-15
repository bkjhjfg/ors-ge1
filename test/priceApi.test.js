'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { analyzeItem, NotFoundError } = require('../lib/priceApi');

function makeDaily(prices) {
  return prices.map((p) => ({ avgHighPrice: p, avgLowPrice: p, highPriceVolume: 1000, lowPriceVolume: 1000, timestamp: 0 }));
}
function makeHourly(prices, startTs) {
  return prices.map((p, i) => ({ avgHighPrice: p, avgLowPrice: p, timestamp: startTs + i * 3600 }));
}

describe('analyzeItem', () => {
  const baseMeta = { name: 'Test item', icon: 'Test_item.png', limit: 100 };

  test('throws NotFoundError when there is no live price', () => {
    assert.throws(
      () => analyzeItem({ id: 1, meta: baseMeta, latestEntry: null, dailyPoints: [], hourlyPoints: [] }),
      NotFoundError
    );
  });

  test('a big discount vs 30d average yields STRONG BUY', () => {
    // 30 days at 100, current price 70 -> 30% below average
    const result = analyzeItem({
      id: 1,
      meta: baseMeta,
      latestEntry: { high: 70, low: 68 },
      dailyPoints: makeDaily(Array(30).fill(100)),
      hourlyPoints: makeHourly(Array(200).fill(100), 0),
    });
    assert.equal(result.baseSignal, 'STRONG BUY');
    assert.equal(result.currentPrice, 69);
  });

  test('low liquidity downgrades a BUY signal to caution, with a reason', () => {
    const result = analyzeItem({
      id: 2,
      meta: { name: 'Rare item', icon: 'x.png', limit: 1_000_000 }, // buy limit far above realistic volume
      latestEntry: { high: 85, low: 83 },
      dailyPoints: makeDaily(Array(30).fill(100)),
      hourlyPoints: makeHourly(Array(200).fill(100), 0),
    });
    assert.equal(result.baseSignal, 'BUY');
    assert.ok(result.lowLiquidity);
    assert.match(result.signal, /caution/);
    assert.ok(result.cautionReasons.some((r) => /resell/i.test(r)));
  });

  test('tax-exempt items show zero GE tax on the suggested exit', () => {
    const result = analyzeItem({
      id: 3,
      meta: { name: 'Old school bond', icon: 'bond.png', limit: 10 },
      latestEntry: { high: 5_000_000, low: 4_900_000 },
      dailyPoints: makeDaily(Array(30).fill(5_000_000)),
      hourlyPoints: makeHourly(Array(200).fill(5_000_000), 0),
    });
    assert.equal(result.geTaxOnExit, 0);
  });

  test('falls back to a single-sided price when only one of high/low is present', () => {
    const result = analyzeItem({
      id: 4,
      meta: baseMeta,
      latestEntry: { high: 120, low: null },
      dailyPoints: makeDaily(Array(30).fill(100)),
      hourlyPoints: makeHourly(Array(200).fill(100), 0),
    });
    assert.equal(result.currentPrice, 120);
    assert.equal(result.instaSell, null);
  });
});
