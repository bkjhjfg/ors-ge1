'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { geTax, GE_TAX_CAP } = require('../lib/geTax');

test('taxes a normal sale at 2%, floored', () => {
  assert.equal(geTax(5142, 'Rune bar'), Math.floor(5142 * 0.02));
});

test('no tax below 50gp (floors to 0)', () => {
  assert.equal(geTax(49, 'Iron ore'), 0);
});

test('taxes exactly at the 50gp boundary', () => {
  assert.equal(geTax(50, 'Iron ore'), 1);
});

test('caps tax at 5,000,000 gp on very expensive sales', () => {
  assert.equal(geTax(1_000_000_000, 'Twisted bow'), GE_TAX_CAP);
});

test('bonds are exempt regardless of price', () => {
  assert.equal(geTax(5_000_000, 'Old school bond'), 0);
});

test('exemption match is case-insensitive', () => {
  assert.equal(geTax(1000, 'HAMMER'), 0);
});

test('does not exempt items that merely contain an exempt substring', () => {
  // "Bond" alone is not a real GE item name (the real one is "Old school bond") —
  // guards against a naive substring match silently over-exempting things.
  assert.notEqual(geTax(1000, 'Bondage rope prop'), 0);
});

test('rejects invalid price inputs safely', () => {
  assert.equal(geTax(null, 'Coal'), 0);
  assert.equal(geTax(undefined, 'Coal'), 0);
  assert.equal(geTax(-100, 'Coal'), 0);
  assert.equal(geTax(NaN, 'Coal'), 0);
});
