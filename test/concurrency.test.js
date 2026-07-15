'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { mapWithConcurrency } = require('../lib/concurrency');

describe('mapWithConcurrency', () => {
  test('preserves input order in the output regardless of completion order', async () => {
    const items = [50, 10, 30, 5, 20];
    const results = await mapWithConcurrency(items, 3, async (ms) => {
      await new Promise((r) => setTimeout(r, ms));
      return ms;
    });
    assert.deepEqual(results, items);
  });

  test('never runs more than `limit` at once', async () => {
    let active = 0;
    let maxActive = 0;
    await mapWithConcurrency(Array(20).fill(0), 4, async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
    });
    assert.ok(maxActive <= 4, `expected max concurrency <= 4, got ${maxActive}`);
  });

  test('a failing item does not abort the rest of the batch', async () => {
    const results = await mapWithConcurrency([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('boom');
      return n * 10;
    });
    assert.equal(results[0], 10);
    assert.ok(results[1] instanceof Error);
    assert.equal(results[2], 30);
  });

  test('handles an empty list', async () => {
    const results = await mapWithConcurrency([], 5, async () => 1);
    assert.deepEqual(results, []);
  });
});
