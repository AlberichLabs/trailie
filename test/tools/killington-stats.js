import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import parser from '../../lib/lifts/parser.js';
import { stats } from '../../lib/resorts/killington/index.js';

test('killington stats should not count repeated trails', (_t, done) => {
  const filename = resolve(import.meta.dirname, '../resorts/example/killington.html');
  createReadStream(filename).pipe(
    parser(stats, (err, data) => {
      assert.ifError(err);
      assert.deepEqual(data, { trails: { open: 25, total: 155 }, groomed: 23 });
      done();
    })
  );
});
