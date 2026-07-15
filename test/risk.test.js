'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { classifyRisk, isDangerous, coefficientOfVariation } = require('../lib/risk');

describe('coefficientOfVariation', () => {
  test('computes stddev/avg', () => {
    assert.equal(coefficientOfVariation(10, 100), 0.1);
  });
  test('null when data is missing or avg is non-positive', () => {
    assert.equal(coefficientOfVariation(null, 100), null);
    assert.equal(coefficientOfVariation(10, null), null);
    assert.equal(coefficientOfVariation(10, 0), null);
  });
});

describe('classifyRisk', () => {
  test('Low for a calm, liquid item', () => {
    assert.equal(classifyRisk({ stddev30: 2, avg30: 100, lowLiquidity: false }), 'Low');
  });
  test('Medium for moderate volatility', () => {
    assert.equal(classifyRisk({ stddev30: 8, avg30: 100, lowLiquidity: false }), 'Medium');
  });
  test('High for volatile items', () => {
    assert.equal(classifyRisk({ stddev30: 20, avg30: 100, lowLiquidity: false }), 'High');
  });
  test('High whenever liquidity is low, even if price is calm', () => {
    assert.equal(classifyRisk({ stddev30: 1, avg30: 100, lowLiquidity: true }), 'High');
  });
  test('Unknown when there is not enough data to judge', () => {
    assert.equal(classifyRisk({ stddev30: null, avg30: null, lowLiquidity: false }), 'Unknown');
  });
});

describe('isDangerous', () => {
  test('true only when BOTH unstable price AND low liquidity', () => {
    assert.equal(isDangerous({ stddev30: 20, avg30: 100, lowLiquidity: true }), true);
  });
  test('false when only volatile but liquid', () => {
    assert.equal(isDangerous({ stddev30: 20, avg30: 100, lowLiquidity: false }), false);
  });
  test('false when only illiquid but stable', () => {
    assert.equal(isDangerous({ stddev30: 1, avg30: 100, lowLiquidity: true }), false);
  });
  test('false when data is missing', () => {
    assert.equal(isDangerous({ stddev30: null, avg30: null, lowLiquidity: true }), false);
  });
});
