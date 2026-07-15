'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { deriveCategory, listCategories } = require('../lib/category');

describe('deriveCategory', () => {
  test('recognizes common item types', () => {
    assert.equal(deriveCategory('Air rune'), 'Runes & Runecrafting');
    assert.equal(deriveCategory('Yew logs'), 'Logs & Woodcutting');
    assert.equal(deriveCategory('Iron ore'), 'Ores & Bars');
    assert.equal(deriveCategory('Steel bar'), 'Ores & Bars');
    assert.equal(deriveCategory('Shark'), 'Food & Drink');
    assert.equal(deriveCategory('Prayer potion(4)'), 'Potions');
    assert.equal(deriveCategory('Ranarr seed'), 'Herbs & Farming');
    assert.equal(deriveCategory('Adamant arrow'), 'Ammo & Arrows');
    assert.equal(deriveCategory('Sapphire ring'), 'Jewellery');
    assert.equal(deriveCategory('Rune scimitar'), 'Weapons');
    assert.equal(deriveCategory('Rune platebody'), 'Armour');
  });

  test('a word-boundary match does not fire on an unrelated substring', () => {
    // "Barrows gloves" contains "bar" as a raw substring — must not be miscategorized as Ores & Bars.
    assert.notEqual(deriveCategory('Barrows gloves'), 'Ores & Bars');
  });

  test('falls back to Other for anything unrecognized', () => {
    assert.equal(deriveCategory('Completely unrecognizable made-up thing'), 'Other');
    assert.equal(deriveCategory(''), 'Other');
    assert.equal(deriveCategory(null), 'Other');
  });

  test('every possible return value is in listCategories()', () => {
    const known = listCategories();
    const samples = ['Air rune', 'Yew logs', 'Shark', 'nonsense xyz'];
    for (const s of samples) {
      assert.ok(known.includes(deriveCategory(s)), `${deriveCategory(s)} missing from listCategories()`);
    }
  });
});
