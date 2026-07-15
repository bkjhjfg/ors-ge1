'use strict';

const { geTax } = require('./geTax');

const MIN_ROI_PCT_TO_BOTHER = 0.001; // 0.1% — below this, tax/rounding noise dominates

/**
 * Classic GE flip math — NOT the same thing as instant-buy/instant-sell:
 *   - place a BUY offer near `currentLow` (what a seller just accepted)
 *   - place a SELL offer near `currentHigh` (what a buyer just paid)
 * Doing the reverse (instant-buying at the high, instant-selling at the low)
 * is the losing trade, so field names here deliberately avoid "insta-*".
 *
 * @returns {{buyOfferPrice:number, sellOfferPrice:number, grossMargin:number, tax:number, netMargin:number, roiPct:number|null}|null}
 */
function computeFlipMargin({ currentHigh, currentLow, itemName }) {
  if (typeof currentHigh !== 'number' || typeof currentLow !== 'number') return null;
  if (currentHigh <= 0 || currentLow <= 0) return null;

  const buyOfferPrice = currentLow;
  const sellOfferPrice = currentHigh;
  const grossMargin = sellOfferPrice - buyOfferPrice;
  const tax = geTax(sellOfferPrice, itemName);
  const netMargin = grossMargin - tax;
  const roiPct = buyOfferPrice > 0 ? netMargin / buyOfferPrice : null;

  return { buyOfferPrice, sellOfferPrice, grossMargin, tax, netMargin, roiPct };
}

function isWorthConsidering(margin) {
  return !!margin && margin.netMargin > 0 && margin.roiPct != null && margin.roiPct >= MIN_ROI_PCT_TO_BOTHER;
}

module.exports = { computeFlipMargin, isWorthConsidering, MIN_ROI_PCT_TO_BOTHER };
