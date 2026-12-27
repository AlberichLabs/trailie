import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import parser from '../../lib/lifts/parser.js';
import { stats } from '../../lib/tools/vail.js';

function parse(name) {
  const filename = resolve(import.meta.dirname, `../resorts/example/${name}.html`);
  return new Promise((resolve, reject) => {
    createReadStream(filename).pipe(parser(stats, (err, data) => (err ? reject(err) : resolve(data))));
  });
}

test('vail stats should count trails and lifts', async () => {
  const { trails, lifts } = await parse('stowe');
  assert.deepEqual(trails, { open: 34, total: 125 });
  assert.equal(lifts.total, 12);
});

test('vail stats should be empty if there is no terrain feed', async () => {
  assert.equal(await parse('snowbasin'), null);
});

test('vail stats should have wait times of open lifts that report it', async () => {
  const { waits } = await parse('okemo');
  assert.equal(waits['Sunburst Six'], 13);
  assert.equal('Sunshine Quad' in waits, false);
  assert.equal((await parse('heavenly')).waits, undefined);
});
