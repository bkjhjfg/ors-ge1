'use strict';

// Source: OSRS Wiki — https://oldschool.runescape.wiki/w/Grand_Exchange
// Rate raised from 1% to 2% on 29 May 2025; capped at 5,000,000 gp per item sold;
// rounds down, so anything under 50gp incurs 0 tax (floor(49 * 0.02) === 0).
const GE_TAX_RATE = 0.02;
const GE_TAX_CAP = 5_000_000;
const GE_TAX_MIN_PRICE = 50;

// Exact GE-listed item names (verified against the live /mapping endpoint — the wiki's
// prose names some of these slightly differently, e.g. "Bond" vs the real "Old school bond").
const TAX_EXEMPT_NAMES = new Set([
  'chisel', 'seed dibber', 'gardening trowel', 'glassblowing pipe', 'hammer', 'needle',
  'pestle and mortar', 'rake', 'saw', 'secateurs', 'shears', 'spade', 'watering can',
  'old school bond',
]);

/**
 * @param {number|null|undefined} price sale price in gp
 * @param {string|null|undefined} itemName exact GE item name, for the exemption list
 * @returns {number} tax owed in gp, floored, never negative
 */
function geTax(price, itemName) {
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return 0;
  if (TAX_EXEMPT_NAMES.has(String(itemName || '').toLowerCase())) return 0;
  if (price < GE_TAX_MIN_PRICE) return 0;
  return Math.min(Math.floor(price * GE_TAX_RATE), GE_TAX_CAP);
}

module.exports = { geTax, GE_TAX_RATE, GE_TAX_CAP, GE_TAX_MIN_PRICE, TAX_EXEMPT_NAMES };
