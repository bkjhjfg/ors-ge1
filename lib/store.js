'use strict';

const fs = require('fs');
const path = require('path');

// Overridable so tests can point this at a throwaway directory instead of touching
// the real app's persisted state (tracked items, alert history, snapshots).
const DATA_DIR = process.env.GE_TRACKER_DATA_DIR || path.join(__dirname, '..', 'data');
const MAX_ALERTS = 300;
const MAX_SNAPSHOT_POINTS = 3000; // ~8 years of daily points, plenty of headroom

fs.mkdirSync(DATA_DIR, { recursive: true });

function isValidItemId(id) {
  return Number.isInteger(id) && id > 0 && id < 1_000_000_000;
}

function loadJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJson(file, data) {
  const filePath = path.join(DATA_DIR, file);
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data));
  fs.renameSync(tmpPath, filePath); // atomic swap — avoids a torn/truncated file if the process dies mid-write
}

// Ids loaded from disk are trusted-by-construction going forward (only ever added via
// isValidItemId-gated writes), but validate again on load in case the file was ever
// hand-edited or came from an older format.
const trackedIds = new Set(loadJson('tracked.json', []).filter(isValidItemId));

function getTrackedIds() {
  return [...trackedIds];
}
function addTracked(id) {
  if (!isValidItemId(id)) return false;
  if (trackedIds.has(id)) return false;
  trackedIds.add(id);
  saveJson('tracked.json', [...trackedIds]);
  return true;
}
function removeTracked(id) {
  if (!isValidItemId(id)) return false;
  const removed = trackedIds.delete(id);
  if (removed) saveJson('tracked.json', [...trackedIds]);
  return removed;
}

let alerts = loadJson('alerts.json', []);
function getAlerts(limit = 100) {
  return alerts.slice(-limit).reverse();
}
function pushAlert(id, name, type, message) {
  if (!isValidItemId(id)) return;
  alerts.push({ id, name: String(name).slice(0, 200), type: String(type).slice(0, 50), message: String(message).slice(0, 500), ts: Date.now() });
  alerts = alerts.slice(-MAX_ALERTS);
  saveJson('alerts.json', alerts);
}

const lastFullAnalysis = new Map(
  Object.entries(loadJson('lastAnalysis.json', {})).filter(([key]) => isValidItemId(Number(key)))
);
function getLastAnalysis(id) {
  return lastFullAnalysis.get(String(id)) || null;
}
function setLastAnalysis(id, ts) {
  if (!isValidItemId(id)) return;
  lastFullAnalysis.set(String(id), ts);
}
function persistLastAnalysis() {
  saveJson('lastAnalysis.json', Object.fromEntries(lastFullAnalysis));
}

function appendSnapshot(id, point) {
  if (!isValidItemId(id)) return;
  const file = `snapshot_${id}.json`;
  const history = loadJson(file, []);
  const today = new Date(point.ts).toISOString().slice(0, 10);
  if (history.length && history[history.length - 1].date === today) return;
  history.push({ date: today, ts: point.ts, price: point.price });
  saveJson(file, history.slice(-MAX_SNAPSHOT_POINTS));
}

let marketScan = loadJson('marketScan.json', null);
function getMarketScan() {
  return marketScan;
}
function saveMarketScan(data) {
  marketScan = data;
  saveJson('marketScan.json', data);
}

module.exports = {
  isValidItemId,
  getTrackedIds, addTracked, removeTracked,
  getAlerts, pushAlert,
  getLastAnalysis, setLastAnalysis, persistLastAnalysis,
  appendSnapshot,
  getMarketScan, saveMarketScan,
};
