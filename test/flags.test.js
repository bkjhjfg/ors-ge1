'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { detectFlags } = require('../lib/flags');

function keys(flags) {
  return flags.map((f) => f.key).sort();
}

describe('detectFlags', () => {
  test('no flags in a calm market', () => {
    const flags = detectFlags({ currentPrice: 100, avg30: 100, stddev30: 5, volumeRatio: 1, pct24h: 0.01 });
    assert.deepEqual(keys(flags), []);
  });

  test('flags price above normal range', () => {
    const flags = detectFlags({ currentPrice: 200, avg30: 100, stddev30: 5, volumeRatio: 1, pct24h: 0 });
    assert.ok(keys(flags).includes('aboveRange'));
  });

  test('flags volume falling below half its 30d average', () => {
    const flags = detectFlags({ currentPrice: 100, avg30: 100, stddev30: 5, volumeRatio: 0.4, pct24h: 0 });
    assert.deepEqual(keys(flags), ['volumeFalling']);
  });

  test('flags unusual (2x+) volume', () => {
    const flags = detectFlags({ currentPrice: 100, avg30: 100, stddev30: 5, volumeRatio: 2.5, pct24h: 0 });
    assert.deepEqual(keys(flags), ['unusualVolume']);
  });

  test('flags a large spike vs a large drop correctly, never both', () => {
    const spike = detectFlags({ currentPrice: 100, avg30: 100, stddev30: 5, volumeRatio: 1, pct24h: 0.2 });
    assert.deepEqual(keys(spike), ['largeSpike']);

    const drop = detectFlags({ currentPrice: 100, avg30: 100, stddev30: 5, volumeRatio: 1, pct24h: -0.2 });
    assert.deepEqual(keys(drop), ['largeDrop']);
  });

  test('missing inputs suppress the flags that need them, without throwing', () => {
    const flags = detectFlags({ currentPrice: 100, avg30: null, stddev30: null, volumeRatio: null, pct24h: null });
    assert.deepEqual(flags, []);
  });

  test('can raise multiple flags at once', () => {
    const flags = detectFlags({ currentPrice: 300, avg30: 100, stddev30: 5, volumeRatio: 3, pct24h: 0.2 });
    assert.deepEqual(keys(flags), ['aboveRange', 'largeSpike', 'unusualVolume']);
  });
});
