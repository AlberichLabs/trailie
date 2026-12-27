import assert from 'node:assert/strict';
import test from 'node:test';
import embeddedJson from '../../lib/tools/embedded-json.js';

test('embeddedJson should extract assigned literal', () => {
  const script = 'var a = 1; window.X = {"a":"}\\"]","b":[1,{"c":2}]}; alert({});';
  assert.deepEqual(embeddedJson(script, 'window.X = '), { a: '}"]', b: [1, { c: 2 }] });
});

test('embeddedJson should return undefined if there is nothing to extract', () => {
  assert.equal(embeddedJson(undefined, 'x = '), undefined);
  assert.equal(embeddedJson('y = {}', 'x = '), undefined);
  assert.equal(embeddedJson('x = {"a":', 'x = '), undefined);
});
