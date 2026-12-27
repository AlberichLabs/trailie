import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { catalog, findResort, rank, upcomingWeekend } from '../../mcp/conditions.js';

test('every resort in the catalog should have a parser', () => {
  for (const { id } of catalog) {
    assert.ok(existsSync(resolve(import.meta.dirname, `../../lib/resorts/${id}/index.js`)), id);
  }
  assert.equal(new Set(catalog.map(r => r.id)).size, catalog.length);
});

test('findResort should accept names and ids', () => {
  assert.equal(findResort('stowe').id, 'stowe');
  assert.equal(findResort('breckenridge').id, 'breck');
  assert.equal(findResort('Vail').id, 'vail');
  assert.equal(findResort('nowhere'), undefined);
});

test('rank should put resorts without score last', () => {
  const ranked = rank([{ overallScore: null }, { overallScore: 0 }, { overallScore: 9 }]);
  assert.deepEqual(
    ranked.map(r => r.overallScore),
    [9, 0, null]
  );
});

test('upcomingWeekend should use New York time', () => {
  const weekend = { start: '2027-01-02', end: '2027-01-03' };
  assert.deepEqual(upcomingWeekend(new Date('2026-12-30T15:00:00Z')), weekend);
  assert.deepEqual(upcomingWeekend(new Date('2027-01-02T15:00:00Z')), weekend);
  // still Saturday in New York
  assert.deepEqual(upcomingWeekend(new Date('2027-01-03T03:00:00Z')), weekend);
  assert.deepEqual(upcomingWeekend(new Date('2027-01-03T15:00:00Z')), { start: '2027-01-09', end: '2027-01-10' });
});

test('server should list tools and reject bad input', async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve(import.meta.dirname, '../../mcp/server.js')],
      stderr: 'ignore'
    })
  );
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map(t => t.name),
      ['rank_resorts', 'get_resort']
    );
    const { messages } = await client.getPrompt({
      name: 'plan_trip',
      arguments: { from: 'BOS', start_date: '2027-01-09', end_date: '2027-01-10' }
    });
    assert.match(messages[0].content.text, /from BOS, skiing 2027-01-09 to 2027-01-10, pass: not said/);
    const { isError, content } = await client.callTool({ name: 'get_resort', arguments: { resort: 'nowhere' } });
    assert.ok(isError);
    assert.match(content[0].text, /Unknown resort/);
  } finally {
    await client.close();
  }
});
