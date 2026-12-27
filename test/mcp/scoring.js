import assert from 'node:assert/strict';
import test from 'node:test';
import score from '../../mcp/scoring.js';

const good = {
  openPercent: 80,
  openTrails: 96,
  totalTrails: 120,
  baseDepth: 48,
  typicalBase: 24,
  naturalDepth: 20,
  freshSnow: 4,
  recentSnow: 8,
  temp: 22,
  wind: 10
};

test('score should add up all components', () => {
  // terrain 3.2 + base 3 + natural 0.5 + fresh 0.6 + temperature 0.5
  assert.deepEqual(score(good), { conditions: 7.8, overall: 8.2, missing: [] });
});

test('score should be lower when it is windy or warm', () => {
  assert.equal(score({ ...good, wind: 40 }).conditions, 6.3);
  assert.equal(score({ ...good, temp: 40 }).conditions, 6.8);
});

test('score should not treat unknown as zero', () => {
  const unknown = score({ ...good, baseDepth: null });
  assert.deepEqual(unknown.missing, ['base depth']);
  assert.ok(unknown.conditions > score({ ...good, baseDepth: 0 }).conditions);
});

test('score should not exist if open terrain is unknown', () => {
  const { conditions, overall } = score({ ...good, openPercent: null });
  assert.equal(conditions, null);
  assert.equal(overall, null);
});

test('overall score should separate good resorts', () => {
  const huge = { ...good, openTrails: 300, totalTrails: 300, recentSnow: 100 };
  const overall = openPercent => score({ ...huge, openPercent }).overall;
  assert.ok(overall(100) < 10);
  assert.ok(overall(100) > overall(90));
  assert.ok(overall(90) > overall(50));
});

test('overall score should not hide bad conditions', () => {
  const { conditions, overall } = score({ openPercent: 10, openTrails: 30, totalTrails: 300, recentSnow: 100 });
  assert.ok(overall - conditions < 1);
});
