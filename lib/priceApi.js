'use strict';

const { dailyMid, dailyVolume, midPriceNear, avgOfLastN, stddevOfLastN, maxOfValues, minOfValues, computeRecoveryStats } = require('./priceMath');
const { geTax } = require('./geTax');
const { classifySignal, buildCautionReasons } = require('./signal');
const { detectFlags } = require('./flags');
const { getLastAnalysis } = require('./store');

const BASE = 'https://prices.runescape.wiki/api/v1/osrs';
const UA = 'ge-tracker-personal-tool - contact: local use only';
const FETCH_TIMEOUT_MS = 10_000;
const MAPPING_CACHE_MS = 24 * 60 * 60 * 1000;
const ITEM_CACHE_MS = 30 * 1000;

class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
  }
}
class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NotFoundError';
    this.status = 404;
  }
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: controller.signal });
    if (!res.ok) throw new UpstreamError(`Upstream ${res.status} for ${url}`);
    return await res.json();
  } catch (err) {
    if (err.name === 'AbortError') throw new UpstreamError(`Upstream request timed out: ${url}`, 504);
    if (err instanceof UpstreamError) throw err;
    throw new UpstreamError(`Upstream request failed: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
}

const mappingCache = { data: null, byId: new Map(), expiresAt: 0 };

async function getMapping() {
  if (mappingCache.data && mappingCache.expiresAt > Date.now()) return mappingCache;
  const data = await fetchJson(`${BASE}/mapping`);
  if (!Array.isArray(data)) throw new UpstreamError('Malformed mapping response');
  mappingCache.data = data;
  mappingCache.byId = new Map(data.map((it) => [it.id, it]));
  mappingCache.expiresAt = Date.now() + MAPPING_CACHE_MS;
  return mappingCache;
}

const itemCache = new Map();

/** Pure(ish) analysis step: takes already-fetched raw upstream data + item meta, returns the computed view model. No I/O. */
function analyzeItem({ id, meta, latestEntry, dailyPoints, hourlyPoints }) {
  if (!latestEntry || (latestEntry.high == null && latestEntry.low == null)) {
    throw new NotFoundError('No price data for this item');
  }

  const instaBuy = latestEntry.high ?? null;
  const instaSell = latestEntry.low ?? null;
  const currentPrice = instaBuy != null && instaSell != null
    ? (instaBuy + instaSell) / 2
    : (instaBuy ?? instaSell);

  const now = Date.now();
  const price24hAgo = midPriceNear(hourlyPoints, now - 24 * 60 * 60 * 1000);
  const price7dAgo = midPriceNear(hourlyPoints, now - 7 * 24 * 60 * 60 * 1000);
  const pct24h = price24hAgo ? (currentPrice - price24hAgo) / price24hAgo : null;
  const pct7d = price7dAgo ? (currentPrice - price7dAgo) / price7dAgo : null;

  const avg30 = avgOfLastN(dailyPoints, 30, dailyMid);
  const avg90 = avgOfLastN(dailyPoints, 90, dailyMid);
  const avg180 = avgOfLastN(dailyPoints, 180, dailyMid);
  const stddev30 = stddevOfLastN(dailyPoints, 30, dailyMid, avg30);
  const last30Mids = dailyPoints.slice(-30).map(dailyMid);
  const high30 = maxOfValues(last30Mids);
  const low30 = minOfValues(last30Mids);

  const avgDailyVolume30 = avgOfLastN(dailyPoints, 30, dailyVolume);
  const avgDailyVolume7 = avgOfLastN(dailyPoints, 7, dailyVolume);
  const volumeRatio = avgDailyVolume30 ? avgDailyVolume7 / avgDailyVolume30 : null;

  const pct30 = avg30 ? (currentPrice - avg30) / avg30 : null;
  const pct90 = avg90 ? (currentPrice - avg90) / avg90 : null;
  const pct180 = avg180 ? (currentPrice - avg180) / avg180 : null;

  const flags = detectFlags({ currentPrice, avg30, stddev30, volumeRatio, pct24h });

  const buyLimit = typeof meta.limit === 'number' ? meta.limit : null;
  const lowLiquidity = buyLimit != null && avgDailyVolume7 != null && avgDailyVolume7 < buyLimit;

  const recovery = computeRecoveryStats(dailyPoints);

  const baseSignal = classifySignal(pct30);
  const suggestedEntry = baseSignal === 'BUY' || baseSignal === 'STRONG BUY'
    ? currentPrice
    : avg30 != null ? avg30 * 0.90 : null;
  const suggestedExit = high30 != null ? Math.max(high30, currentPrice) : null;

  const tax = suggestedExit != null ? geTax(suggestedExit, meta.name) : 0;
  const estProfitAfterTax = suggestedEntry != null && suggestedExit != null
    ? Math.round(suggestedExit - tax - suggestedEntry)
    : null;

  const cautionReasons = buildCautionReasons({ signal: baseSignal, lowLiquidity, recovery, estProfitAfterTax });
  const effectiveSignal = cautionReasons.length ? `${baseSignal} (caution)` : baseSignal;

  return {
    id,
    name: meta.name,
    icon: meta.icon,
    buyLimit,
    instaBuy,
    instaSell,
    currentPrice: Math.round(currentPrice),
    pct24h, pct7d, pct30, pct90, pct180,
    avg30: avg30 != null ? Math.round(avg30) : null,
    avg90: avg90 != null ? Math.round(avg90) : null,
    avg180: avg180 != null ? Math.round(avg180) : null,
    high30, low30,
    avgDailyVolume30: avgDailyVolume30 != null ? Math.round(avgDailyVolume30) : null,
    avgDailyVolume7: avgDailyVolume7 != null ? Math.round(avgDailyVolume7) : null,
    volumeRatio,
    lowLiquidity,
    recovery,
    flags,
    signal: effectiveSignal,
    baseSignal,
    cautionReasons,
    suggestedEntry: suggestedEntry != null ? Math.round(suggestedEntry) : null,
    suggestedExit: suggestedExit != null ? Math.round(suggestedExit) : null,
    geTaxOnExit: tax,
    estProfitAfterTax,
    history: dailyPoints.slice(-90)
      .map((p) => ({ ts: p.timestamp * 1000, price: dailyMid(p) }))
      .filter((p) => p.price != null),
    longTermNote: '3-year history is not available from the live price API (it only returns the latest ~365 daily points). Daily snapshots are being logged locally from today so true multi-year patterns build up over time.',
    lastFullAnalysis: getLastAnalysis(id),
    fetchedAt: now,
  };
}

/** Fetches upstream data for one item and runs it through analyzeItem. Bypasses the response cache — callers that want caching should use getItemDataCached. */
async function fetchAndAnalyze(id) {
  const mapping = await getMapping();
  const meta = mapping.byId.get(id);
  if (!meta) throw new NotFoundError('Unknown item id');

  const [latest, daily, hourly] = await Promise.all([
    fetchJson(`${BASE}/latest?id=${id}`),
    fetchJson(`${BASE}/timeseries?timestep=24h&id=${id}`),
    fetchJson(`${BASE}/timeseries?timestep=1h&id=${id}`),
  ]);

  return analyzeItem({
    id,
    meta,
    latestEntry: latest?.data?.[String(id)],
    dailyPoints: Array.isArray(daily?.data) ? daily.data : [],
    hourlyPoints: Array.isArray(hourly?.data) ? hourly.data : [],
  });
}

async function getItemDataCached(id) {
  const cached = itemCache.get(id);
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  const data = await fetchAndAnalyze(id);
  itemCache.set(id, { data, expiresAt: Date.now() + ITEM_CACHE_MS });
  return data;
}

/**
 * Same deep analysis as fetchAndAnalyze, but skips the redundant /latest?id= call when
 * the caller already has that item's entry from a bulk /latest fetch (the market scan
 * does this for its whole shortlist — one bulk call instead of hundreds of individual ones).
 */
async function analyzeItemWithLatest(id, latestEntry) {
  const mapping = await getMapping();
  const meta = mapping.byId.get(id);
  if (!meta) throw new NotFoundError('Unknown item id');

  const [daily, hourly] = await Promise.all([
    fetchJson(`${BASE}/timeseries?timestep=24h&id=${id}`),
    fetchJson(`${BASE}/timeseries?timestep=1h&id=${id}`),
  ]);

  return analyzeItem({
    id,
    meta,
    latestEntry,
    dailyPoints: Array.isArray(daily?.data) ? daily.data : [],
    hourlyPoints: Array.isArray(hourly?.data) ? hourly.data : [],
  });
}

/** Bulk data for the whole tradeable-item universe, in 3 requests total regardless of item count. */
async function fetchBulkForScan() {
  const [mapping, latest, hourly] = await Promise.all([
    getMapping(),
    fetchJson(`${BASE}/latest`),
    fetchJson(`${BASE}/1h`),
  ]);

  return {
    mappingById: mapping.byId,
    latestById: latest?.data && typeof latest.data === 'object' ? latest.data : {},
    hourlyVolumeById: new Map(Object.entries(hourly?.data || {}).map(([k, v]) => [Number(k), v])),
  };
}

module.exports = {
  getMapping,
  fetchAndAnalyze,
  getItemDataCached,
  analyzeItem,
  analyzeItemWithLatest,
  fetchBulkForScan,
  UpstreamError,
  NotFoundError,
};
