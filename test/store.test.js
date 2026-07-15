'use strict';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// store.js reads its data directory from GE_TRACKER_DATA_DIR at require-time, so this
// must be set before requiring it — points every test at a throwaway directory instead
// of the real app's persisted state (which may be actively in use by a running server).
let tmpDir;
let store;

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ge-tracker-test-'));
  process.env.GE_TRACKER_DATA_DIR = tmpDir;
  store = require('../lib/store');
});

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
  delete process.env.GE_TRACKER_DATA_DIR;
});

describe('isValidItemId', () => {
  test('accepts positive integers under the ceiling', () => {
    assert.equal(store.isValidItemId(1), true);
    assert.equal(store.isValidItemId(4151), true);
  });
  test('rejects non-integers, non-positive, and out-of-range values', () => {
    assert.equal(store.isValidItemId(0), false);
    assert.equal(store.isValidItemId(-5), false);
    assert.equal(store.isValidItemId(1.5), false);
    assert.equal(store.isValidItemId(NaN), false);
    assert.equal(store.isValidItemId(2_000_000_000), false);
  });
});

describe('tracked items', () => {
  test('add/remove round-trips and persists to disk', () => {
    assert.equal(store.addTracked(1515), true);
    assert.ok(store.getTrackedIds().includes(1515));

    const onDisk = JSON.parse(fs.readFileSync(path.join(tmpDir, 'tracked.json'), 'utf8'));
    assert.ok(onDisk.includes(1515));

    assert.equal(store.removeTracked(1515), true);
    assert.ok(!store.getTrackedIds().includes(1515));
  });

  test('rejects invalid ids instead of silently corrupting state', () => {
    assert.equal(store.addTracked(-1), false);
    assert.equal(store.addTracked(1.5), false);
    assert.equal(store.addTracked(NaN), false);
  });

  test('adding the same id twice is a no-op the second time', () => {
    store.addTracked(999);
    assert.equal(store.addTracked(999), false);
    store.removeTracked(999);
  });
});

describe('alerts', () => {
  test('pushAlert records and getAlerts returns newest-first', () => {
    store.pushAlert(1, 'Item A', 'largeSpike', 'first');
    store.pushAlert(1, 'Item A', 'largeDrop', 'second');
    const alerts = store.getAlerts(10);
    assert.equal(alerts[0].message, 'second');
    assert.equal(alerts[1].message, 'first');
  });

  test('silently ignores alerts for an invalid item id', () => {
    const before = store.getAlerts(1000).length;
    store.pushAlert(-1, 'bad', 'x', 'should not be stored');
    assert.equal(store.getAlerts(1000).length, before);
  });
});

describe('appendSnapshot', () => {
  test('only writes one entry per calendar day', () => {
    const file = () => path.join(tmpDir, 'snapshot_4151.json');
    store.appendSnapshot(4151, { ts: Date.parse('2026-01-01T01:00:00Z'), price: 100 });
    store.appendSnapshot(4151, { ts: Date.parse('2026-01-01T23:00:00Z'), price: 110 });
    let history = JSON.parse(fs.readFileSync(file(), 'utf8'));
    assert.equal(history.length, 1);
    assert.equal(history[0].price, 100); // second call same day is a no-op

    store.appendSnapshot(4151, { ts: Date.parse('2026-01-02T01:00:00Z'), price: 120 });
    history = JSON.parse(fs.readFileSync(file(), 'utf8'));
    assert.equal(history.length, 2);
  });

  test('rejects an invalid id rather than writing an attacker-controlled filename', () => {
    const before = fs.readdirSync(tmpDir).length;
    store.appendSnapshot(Number('../../etc/passwd'), { ts: Date.now(), price: 1 }); // NaN — must be rejected
    assert.equal(fs.readdirSync(tmpDir).length, before);
  });
});
