'use strict';

const { dailyMid } = require('./priceMath');
const { computeFlipMargin, isWorthConsidering } = require('./margin');
const { deriveCategory } = require('./category');
const { classifyRisk, isDangerous } = require('./risk');
const { mapWithConcurrency } = require('./concurrency');

const MIN_TRADEABLE_VALUE = 5; // gp — below this, tax-rounding noise and 1gp spreads dominate any "signal"
const SHORTLIST_SIZE = 150; // deep-analyzed (per-item timeseries) each scan cycle — see runMarketScan for why this is capped
const FILL_FAST_VOLUME_RATIO = 1; // hourly market volume >= the item's own 4h buy limit ⇒ treated as "fills fast"
const LIST_SIZE = 25;

/**
 * Cheap, bulk-data-only scoring pass across every tradeable item (no per-item network
 * calls) — this is what makes "scan every item" affordable. Only items that clear a
 * minimum bar (real price data, a GE buy limit, a positive margin) become candidates
 * for the expensive per-item deep analysis.
 */
function quickScreenCandidates({ mappingById, latestById, hourlyVolumeById }) {
  const candidates = [];

  for (const [idStr, latest] of Object.entries(latestById)) {
    const id = Number(idStr);
    const meta = mappingById.get(id);
    if (!meta || !meta.limit) continue;
    if (latest.high == null || latest.low == null) continue;
    if (latest.high < MIN_TRADEABLE_VALUE) continue;

    const margin = computeFlipMargin({ currentHigh: latest.high, currentLow: latest.low, itemName: meta.name });
    if (!isWorthConsidering(margin)) continue;

    const vol = hourlyVolumeById.get(id);
    const hourlyVolume = vol ? (vol.highPriceVolume || 0) + (vol.lowPriceVolume || 0) : 0;
    const fillSpeedRatio = meta.limit > 0 ? hourlyVolume / meta.limit : 0;

    // Rewards margin scaled by how much of it is actually achievable given real volume —
    // a huge margin on an item that trades twice a day is worth less than a modest
    // margin on something with deep, fast-moving volume.
    const quickScore = margin.netMargin * Math.min(meta.limit, hourlyVolume || 0);

    candidates.push({ id, meta, latest, margin, hourlyVolume, fillSpeedRatio, quickScore });
  }

  candidates.sort((a, b) => b.quickScore - a.quickScore);
  return candidates;
}

function selectShortlist(candidates, size = SHORTLIST_SIZE) {
  return candidates.slice(0, size);
}

/**
 * Combines a deep per-item analysis (from priceApi's analyzeItem — 30/90/180d trends,
 * recovery rate, tax-aware profit) with the bulk-stage margin/volume figures into one
 * scored record, ready for bucketing.
 */
function buildScannedItem({ id, meta, margin, hourlyVolume, fillSpeedRatio, deep }) {
  const risk = classifyRisk({ stddev30: deep.stddev30, avg30: deep.avg30, lowLiquidity: deep.lowLiquidity });
  const dangerous = isDangerous({ stddev30: deep.stddev30, avg30: deep.avg30, lowLiquidity: deep.lowLiquidity });

  return {
    id,
    name: meta.name,
    icon: meta.icon,
    category: deriveCategory(meta.name),
    buyLimit: meta.limit,
    buyOfferPrice: margin.buyOfferPrice,
    sellOfferPrice: margin.sellOfferPrice,
    grossMargin: margin.grossMargin,
    tax: margin.tax,
    netMargin: margin.netMargin,
    roiPct: margin.roiPct,
    hourlyVolume,
    fillSpeedRatio,
    avgDailyVolume7: deep.avgDailyVolume7,
    risk,
    dangerous,
    baseSignal: deep.baseSignal,
    signal: deep.signal,
    cautionReasons: deep.cautionReasons,
    estProfitAfterTax: deep.estProfitAfterTax,
    pct30: deep.pct30,
    pct90: deep.pct90,
    recovery: deep.recovery,
    history: deep.history,
    avg30: deep.avg30,
  };
}

const CASH_COST_PER_UNIT = (item) => item.buyOfferPrice;

function passesFilters(item, filters = {}) {
  if (filters.cash != null && CASH_COST_PER_UNIT(item) > filters.cash) return false;
  if (filters.minRoiPct != null && (item.roiPct == null || item.roiPct * 100 < filters.minRoiPct)) return false;
  if (filters.risk && filters.risk !== 'Any' && item.risk !== filters.risk) return false;
  if (filters.category && filters.category !== 'Any' && item.category !== filters.category) return false;
  return true;
}

/**
 * Pure bucketing/ranking pass over already-deep-analyzed items — no network, fully
 * unit-testable. "Instant" vs "slow" is about fill speed (hourly volume vs the item's
 * own buy limit), not just margin size; "overnight" reuses the swing-trade signal from
 * the per-item analyzer rather than reinventing dip detection.
 */
function bucketAndRank(scannedItems, filters = {}) {
  const eligible = scannedItems.filter((it) => !it.dangerous && passesFilters(it, filters));
  const dangerous = scannedItems.filter((it) => it.dangerous && passesFilters(it, { ...filters, risk: null }));

  const instantFlips = eligible
    .filter((it) => it.fillSpeedRatio >= FILL_FAST_VOLUME_RATIO)
    .sort((a, b) => (b.netMargin * Math.min(b.buyLimit, b.hourlyVolume)) - (a.netMargin * Math.min(a.buyLimit, a.hourlyVolume)))
    .slice(0, LIST_SIZE);

  const slowFlips = eligible
    .filter((it) => it.fillSpeedRatio < FILL_FAST_VOLUME_RATIO && (it.avgDailyVolume7 || 0) > 0)
    .sort((a, b) => (b.roiPct || 0) - (a.roiPct || 0))
    .slice(0, LIST_SIZE);

  const overnightFlips = eligible
    .filter((it) => it.baseSignal === 'BUY' || it.baseSignal === 'STRONG BUY')
    .sort((a, b) => {
      const recoveryDiff = (b.recovery.recoveryRate || 0) - (a.recovery.recoveryRate || 0);
      if (Math.abs(recoveryDiff) > 0.01) return recoveryDiff;
      return (a.pct30 || 0) - (b.pct30 || 0); // bigger discount first as a tiebreak
    })
    .slice(0, LIST_SIZE);

  return { instantFlips, slowFlips, overnightFlips, dangerous: dangerous.slice(0, LIST_SIZE) };
}

/**
 * Full pipeline: cheap bulk screen across every tradeable item, then expensive per-item
 * deep analysis on only the top-scoring shortlist. `fetchBulk` and `deepAnalyze` are
 * injected so this stays testable without a network — see marketScan.test.js.
 *
 * Deliberately does NOT bucket/filter here — it returns the flat analyzed list so a
 * caller can re-bucket with different filters instantly (bucketAndRank is pure and
 * cheap) without waiting for the next expensive scan cycle.
 */
async function runMarketScan({ fetchBulk, deepAnalyze, concurrency = 8 }) {
  const { mappingById, latestById, hourlyVolumeById } = await fetchBulk();
  const candidates = quickScreenCandidates({ mappingById, latestById, hourlyVolumeById });
  const shortlist = selectShortlist(candidates);

  const results = await mapWithConcurrency(shortlist, concurrency, async (c) => {
    const deep = await deepAnalyze(c.id, c.latest);
    return buildScannedItem({ id: c.id, meta: c.meta, margin: c.margin, hourlyVolume: c.hourlyVolume, fillSpeedRatio: c.fillSpeedRatio, deep });
  });

  const scannedItems = results.filter((r) => !(r instanceof Error));
  const failedCount = results.length - scannedItems.length;

  return {
    scannedItems,
    scannedCount: Object.keys(latestById).length,
    shortlistedCount: shortlist.length,
    analyzedCount: scannedItems.length,
    failedCount,
    scanNote: 'Every tradeable item is screened on live price/volume each cycle; only the top-scoring shortlist gets full 30/90/180-day trend analysis, to stay respectful of the free public price API. A thin, low-volume item with a genuine deep dip outside that shortlist may not surface here.',
    scannedAt: Date.now(),
  };
}

module.exports = {
  quickScreenCandidates,
  selectShortlist,
  buildScannedItem,
  bucketAndRank,
  passesFilters,
  runMarketScan,
  SHORTLIST_SIZE,
  MIN_TRADEABLE_VALUE,
};
