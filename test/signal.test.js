'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { classifySignal, buildCautionReasons } = require('../lib/signal');

describe('classifySignal', () => {
  test('STRONG BUY when 20%+ below 30d average', () => {
    assert.equal(classifySignal(-0.25), 'STRONG BUY');
    assert.equal(classifySignal(-0.20), 'STRONG BUY');
  });
  test('BUY when 10-20% below average', () => {
    assert.equal(classifySignal(-0.15), 'BUY');
    assert.equal(classifySignal(-0.10), 'BUY');
  });
  test('CONSIDER SELLING when 10%+ above average', () => {
    assert.equal(classifySignal(0.10), 'CONSIDER SELLING');
    assert.equal(classifySignal(0.30), 'CONSIDER SELLING');
  });
  test('HOLD in the neutral band and for missing data', () => {
    assert.equal(classifySignal(0), 'HOLD');
    assert.equal(classifySignal(0.05), 'HOLD');
    assert.equal(classifySignal(null), 'HOLD');
    assert.equal(classifySignal(NaN), 'HOLD');
  });
});

describe('buildCautionReasons', () => {
  test('no reasons for a HOLD/SELL signal even if other factors look bad', () => {
    const reasons = buildCautionReasons({
      signal: 'HOLD', lowLiquidity: true, recovery: { dipsObserved: 5, recoveryRate: 0.1 }, estProfitAfterTax: -100,
    });
    assert.deepEqual(reasons, []);
  });

  test('flags low liquidity on a BUY', () => {
    const reasons = buildCautionReasons({
      signal: 'BUY', lowLiquidity: true, recovery: { dipsObserved: 0, recoveryRate: null }, estProfitAfterTax: 100,
    });
    assert.equal(reasons.length, 1);
    assert.match(reasons[0], /resell/i);
  });

  test('flags weak historical recovery only with enough sample size', () => {
    const tooFewDips = buildCautionReasons({
      signal: 'BUY', lowLiquidity: false, recovery: { dipsObserved: 2, recoveryRate: 0.1 }, estProfitAfterTax: 100,
    });
    assert.equal(tooFewDips.length, 0);

    const enoughDips = buildCautionReasons({
      signal: 'BUY', lowLiquidity: false, recovery: { dipsObserved: 5, recoveryRate: 0.1 }, estProfitAfterTax: 100,
    });
    assert.equal(enoughDips.length, 1);
    assert.match(enoughDips[0], /rarely recovers/i);
  });

  test('flags unprofitable-after-tax on a BUY', () => {
    const reasons = buildCautionReasons({
      signal: 'STRONG BUY', lowLiquidity: false, recovery: { dipsObserved: 0, recoveryRate: null }, estProfitAfterTax: 0,
    });
    assert.equal(reasons.length, 1);
    assert.match(reasons[0], /not profitable/i);
  });

  test('stacks multiple caution reasons together', () => {
    const reasons = buildCautionReasons({
      signal: 'BUY', lowLiquidity: true, recovery: { dipsObserved: 10, recoveryRate: 0 }, estProfitAfterTax: -50,
    });
    assert.equal(reasons.length, 3);
  });
});
