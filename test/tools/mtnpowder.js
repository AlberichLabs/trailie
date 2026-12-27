import assert from 'node:assert/strict';
import test from 'node:test';
import { parseLifts } from '../../lib/tools/mtnpowder.js';

test('mtnpowder v3 feed should return lift status', () => {
  const lift = (Name, Status) => ({ Name, Status });
  const data = {
    Resorts: [
      { SnowReport: { Lifts: [lift('Snow Valley Express ', 'Open'), lift('Chair 2', 'Closed')] } },
      { SnowReport: { Lifts: [lift('Chair 3', 'Hold')] } },
      {}
    ]
  };
  assert.deepEqual(parseLifts(data), { 'Snow Valley Express': 'open', 'Chair 2': 'closed', 'Chair 3': 'hold' });
});

test('mtnpowder v3 feed should handle missing data', () => {
  assert.deepEqual(parseLifts(null), {});
});
