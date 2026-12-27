import assert from 'node:assert/strict';
import test from 'node:test';
import { summarize } from '../../mcp/terrain.js';

const NOON = 12;
const lifts = (...statuses) => ({ status: Object.fromEntries(statuses.map((s, i) => [`Lift ${i}`, s])) });

test('terrain should be unknown when nothing could be read', () => {
  for (const failed of [
    { lifts: null, stats: null },
    { lifts: lifts(), stats: null },
    { lifts: lifts(), stats: { trails: { open: 0, total: 0 }, lifts: { open: 0, total: 0 }, baseDepth: 0 } }
  ]) {
    const r = summarize(failed, NOON);
    assert.equal(r.openPercent, null);
    assert.equal(r.baseDepthInches, null);
    assert.equal(r.notes.length, 1);
  }
});

test('terrain should prefer trails to lifts', () => {
  const r = summarize(
    { lifts: lifts('open', 'closed'), stats: { trails: { open: 30, total: 40 }, baseDepth: 20 } },
    NOON
  );
  assert.equal(r.openPercent, 75);
  assert.deepEqual(r.lifts, { open: 1, total: 2 });
  assert.equal(r.baseDepthInches, 20);
  assert.deepEqual(r.notes, []);
});

test('terrain should fall back to lifts', () => {
  assert.equal(summarize({ lifts: lifts('open', 'hold', 'closed', 'open'), stats: null }, NOON).openPercent, 50);
});

test('terrain should distinguish closed resorts from the end of the day', () => {
  const closed = { lifts: lifts('closed', 'closed'), stats: null };
  assert.equal(summarize(closed, NOON).openPercent, 0);
  assert.equal(summarize(closed, 20).openPercent, null);
});

test('lift waits should be unknown unless they are reported', () => {
  const trails = { open: 10, total: 20 };
  assert.equal(summarize({ lifts: lifts('open'), stats: { trails } }, NOON).liftWaits, null);
  const waits = { A: 0, B: 13, C: 2 };
  assert.deepEqual(summarize({ lifts: lifts('open'), stats: { trails, waits } }, NOON).liftWaits, {
    liftsReporting: 3,
    averageMinutes: 5,
    longest: { lift: 'B', minutes: 13 },
    minutes: waits
  });
});
