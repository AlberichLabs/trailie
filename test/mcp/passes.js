import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { catalog, findResort } from '../../mcp/conditions.js';
import { access, accessFor, passes } from '../../mcp/passes.js';

const MLK = { start: '2027-01-16', end: '2027-01-18' };

test('pass rules should only use resorts from the same pass', () => {
  for (const { family, notIncluded, blackouts, dayLimits, notes } of Object.values(passes)) {
    const ids = [
      ...notIncluded,
      ...blackouts.flatMap(b => b.resorts),
      ...Object.keys(dayLimits),
      ...Object.keys(notes)
    ];
    for (const id of ids) {
      assert.ok(catalog.find(r => r.id === id)?.passes.includes(family), id);
    }
  }
});

test('access should find blackout dates', () => {
  assert.deepEqual(access('ikon-base', 'crystal-mountain', MLK), {
    pass: 'ikon-base',
    usable: 'some-days',
    blackoutDates: ['2027-01-16', '2027-01-17'],
    daysPerSeason: 5
  });
  assert.equal(access('ikon-base', 'crystal-mountain', { start: '2027-01-16', end: '2027-01-17' }).usable, 'no');
  assert.equal(access('ikon-base', 'copper', MLK).usable, 'yes');
  assert.equal(access('ikon-full', 'crystal-mountain', MLK).usable, 'yes');
  assert.equal(access('ikon-base', 'alta', MLK).usable, 'no');
  assert.deepEqual(access('epic-local', 'stowe', MLK).blackoutDates, ['2027-01-16']);
  assert.equal(access('epic-local', 'stevens', MLK).usable, 'yes');
});

test('access should cover every possible pass if we do not know which one it is', () => {
  const ids = pass => accessFor(pass, findResort('stowe'), MLK).map(a => a.pass);
  assert.deepEqual(ids('epic'), ['epic-full', 'epic-local']);
  assert.deepEqual(ids('any'), ['epic-full', 'epic-local']);
  assert.deepEqual(ids('epic-local'), ['epic-local']);
});

// Does not need network: weather and resorts are unknown, but passes are not
async function rankWith({ capabilities, answer }, ...calls) {
  const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities });
  const asked = [];
  if (answer) {
    client.setRequestHandler(ElicitRequestSchema, ({ params }) => {
      asked.push(params);
      return answer;
    });
  }
  const args = [
    '--import',
    resolve(import.meta.dirname, 'util/offline.js'),
    resolve(import.meta.dirname, '../../mcp/server.js')
  ];
  await client.connect(new StdioClientTransport({ command: process.execPath, args, stderr: 'ignore' }));
  try {
    const results = [];
    for (const call of calls) {
      const { content } = await client.callTool({
        name: 'rank_resorts',
        arguments: { region: 'east', start_date: '2027-01-16', end_date: '2027-01-16', ...call }
      });
      results.push(JSON.parse(content[0].text));
    }
    return { asked, results };
  } finally {
    await client.close();
  }
}

test('rank_resorts should ask for the pass once', async () => {
  const { asked, results } = await rankWith(
    { capabilities: { elicitation: {} }, answer: { action: 'accept', content: { pass: 'epic-local' } } },
    {},
    {}
  );
  assert.equal(asked.length, 1);
  for (const result of results) {
    assert.equal(result.pass, 'Epic Local Pass');
    assert.equal(result.askUser, undefined);
    assert.deepEqual(
      result.notAvailableOnPass.map(r => r.id),
      ['stowe']
    );
  }
});

test('rank_resorts should not guess if the user declines or can not be asked', async () => {
  const declined = { capabilities: { elicitation: {} }, answer: { action: 'decline' } };
  for (const client of [declined, { capabilities: {} }]) {
    const { results } = await rankWith(client, { pass: 'ikon' });
    assert.match(results[0].askUser, /Ikon Base Pass/);
    assert.deepEqual(results[0].notAvailableOnPass, []);
    // offline: all have the same reason
    assert.equal(results[0].noScore.length, 1);
    assert.equal(results[0].noScore[0].resorts.length, results[0].checked);
  }
});

test('rank_resorts should not ask if the pass is known', async () => {
  const { asked } = await rankWith(
    { capabilities: { elicitation: {} }, answer: { action: 'decline' } },
    { pass: 'ikon-base' },
    { pass: 'any' }
  );
  assert.equal(asked.length, 0);
});
