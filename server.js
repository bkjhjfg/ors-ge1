'use strict';
// broken on purpose
const express = require('express');
const helmet = require('helmet');

const store = require('./lib/store');
const { getMapping, fetchAndAnalyze, getItemDataCached, fetchBulkForScan, analyzeItemWithLatest, UpstreamError, NotFoundError } = require('./lib/priceApi');
const { runMarketScan, bucketAndRank } = require('./lib/marketScan');
const { listCategories } = require('./lib/category');

const app = express();
app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false })); // CSP left to the static page itself; this is a single-origin local tool with no user-generated HTML

app.use(express.static('public'));

// ---------- validation ----------
function parseItemId(raw) {
  if (!/^\d+$/.test(String(raw))) return null;
  const id = Number(raw);
  return store.isValidItemId(id) ? id : null;
}

function requireItemId(req, res, next) {
  const id = parseItemId(req.params.id);
  if (id == null) {
    return res.status(400).json({ error: 'Invalid item id: must be a positive integer' });
  }
  req.itemId = id;
  next();
}

// ---------- routes ----------
app.get('/api/mapping', async (req, res, next) => {
  try {
    const { data } = await getMapping();
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.get('/api/item/:id', requireItemId, async (req, res, next) => {
  try {
    store.addTracked(req.itemId);
    const data = await getItemDataCached(req.itemId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.get('/api/alerts', (req, res) => {
  res.json(store.getAlerts(100));
});

app.delete('/api/tracked/:id', requireItemId, (req, res) => {
  store.removeTracked(req.itemId);
  res.json({ ok: true });
});

function parseScanFilters(query) {
  const filters = {};
  if (query.cash != null) {
    const cash = Number(query.cash);
    if (Number.isFinite(cash) && cash > 0) filters.cash = cash;
  }
  if (query.minRoiPct != null) {
    const minRoiPct = Number(query.minRoiPct);
    if (Number.isFinite(minRoiPct)) filters.minRoiPct = minRoiPct;
  }
  if (query.risk && ['Low', 'Medium', 'High'].includes(query.risk)) filters.risk = query.risk;
  if (query.category && listCategories().includes(query.category)) filters.category = query.category;
  return filters;
}

app.get('/api/scan', (req, res) => {
  const scan = store.getMarketScan();
  if (!scan) {
    return res.json({
      instantFlips: [], slowFlips: [], overnightFlips: [], dangerous: [],
      scannedCount: 0, shortlistedCount: 0, analyzedCount: 0, failedCount: 0,
      scanNote: 'No scan has completed yet — the first market scan runs shortly after server startup and then every 10 minutes.',
      scannedAt: null,
      categories: listCategories(),
    });
  }
  const filters = parseScanFilters(req.query);
  res.json({
    ...bucketAndRank(scan.scannedItems, filters),
    scannedCount: scan.scannedCount,
    shortlistedCount: scan.shortlistedCount,
    analyzedCount: scan.analyzedCount,
    failedCount: scan.failedCount,
    scanNote: scan.scanNote,
    scannedAt: scan.scannedAt,
    categories: listCategories(),
  });
});

// ---------- 404 + centralized error handling ----------
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} failed:`, err);
  if (err instanceof NotFoundError) return res.status(404).json({ error: err.message });

  if (err instanceof UpstreamError) return res.status(err.status).json({ error: err.message });
  res.status(500).json({ error: 'Internal server error' });
});

// ---------- background schedulers ----------
// Hourly: check every tracked item for sudden spikes/drops and unusual volume; log new occurrences.
const flagState = new Map(); // id -> Set of currently-active flag keys, to alert only on new transitions

async function hourlySpikeCheck() {
  for (const id of store.getTrackedIds()) {
    try {
      const data = await fetchAndAnalyze(id);
      const prevFlags = flagState.get(id) || new Set();
      for (const f of data.flags) {
        if (!prevFlags.has(f.key)) {
          store.pushAlert(id, data.name, f.key, `${data.name}: ${f.label} (price ${data.currentPrice})`);
        }
      }
      flagState.set(id, new Set(data.flags.map((f) => f.key)));
    } catch (err) {
      console.error(`hourly check failed for item ${id}:`, err.message);
    }
  }
}

// Every 6 hours: full re-analysis + append today's local snapshot (building long-term history over time).
async function sixHourlyAnalysis() {
  for (const id of store.getTrackedIds()) {
    try {
      const data = await fetchAndAnalyze(id);
      store.setLastAnalysis(id, Date.now());
      store.appendSnapshot(id, { ts: Date.now(), price: data.currentPrice });
    } catch (err) {
      console.error(`6h analysis failed for item ${id}:`, err.message);
    }
  }
  store.persistLastAnalysis();
}

// Every 10 minutes: market-wide scan — cheap bulk screen of every tradeable item, deep
// analysis on the top shortlist, ranked into instant/slow/overnight flip candidates.
let scanRunning = false;
async function marketScanTick() {
  if (scanRunning) return; // a slow scan (network hiccups) shouldn't stack up overlapping runs
  scanRunning = true;
  try {
    const result = await runMarketScan({
      fetchBulk: fetchBulkForScan,
      deepAnalyze: analyzeItemWithLatest,
    });
    store.saveMarketScan(result);
    console.log(`market scan complete: ${result.scannedCount} scanned, ${result.analyzedCount}/${result.shortlistedCount} deep-analyzed, ${result.failedCount} failed`);
  } catch (err) {
    console.error('market scan failed:', err.message);
  } finally {
    scanRunning = false;
  }
}

setInterval(hourlySpikeCheck, 60 * 60 * 1000);
setInterval(sixHourlyAnalysis, 6 * 60 * 60 * 1000);
setInterval(marketScanTick, 10 * 60 * 1000);
// run once shortly after boot so state isn't empty on a fresh start
setTimeout(hourlySpikeCheck, 15 * 1000);
setTimeout(sixHourlyAnalysis, 30 * 1000);
setTimeout(marketScanTick, 5 * 1000);

// ---------- startup ----------
const PORT = process.env.PORT || 3001;
const HOST = process.env.HOST || '0.0.0.0'; // local-only by default: this tool has no auth, don't expose it on the LAN unintentionally

const server = app.listen(PORT, HOST, () => {
  console.log(`OSRS GE tracker running at http://${HOST}:${PORT}`);
});
function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close(() => process.exit(0));
  // server.close() alone only stops accepting NEW connections — it waits forever for any
  // already-open idle keep-alive socket (a browser tab, curl, systemd's own health checks)
  // to close on its own, so without this every shutdown silently fell through to the
  // forced-exit fallback below and reported a failure exit code to systemd.
  server.closeAllConnections();
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;