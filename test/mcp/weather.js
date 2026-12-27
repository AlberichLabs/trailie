import assert from 'node:assert/strict';
import test from 'node:test';
import { maxWind, parseInterval, snowBetween, summarize } from '../../mcp/weather.js';

const HOUR = 60 * 60 * 1000;
const at = Date.parse;

test('parseInterval should handle days and hours', () => {
  const hours = validTime => {
    const { start, end } = parseInterval(validTime);
    return (end - start) / HOUR;
  };
  assert.equal(hours('2026-12-26T12:00:00+00:00/PT6H'), 6);
  assert.equal(hours('2026-12-26T12:00:00+00:00/P1DT6H'), 30);
  assert.equal(hours('2026-12-26T12:00:00+00:00/P2D'), 48);
});

const snowfall = [
  { validTime: '2027-01-01T12:00:00+00:00/P1D', value: 25.4 }, // until Saturday 7am EST
  { validTime: '2027-01-02T12:00:00+00:00/PT6H', value: 50.8 }, // until Saturday 1pm EST
  { validTime: '2027-01-02T18:00:00+00:00/P2D', value: 0 }
];

test('snowBetween should add up overlapping parts', () => {
  assert.equal(snowBetween(snowfall, at('2027-01-01T12:00:00Z'), at('2027-01-02T18:00:00Z')), 3);
  assert.equal(snowBetween(snowfall, at('2027-01-02T00:00:00Z'), at('2027-01-02T15:00:00Z')), 1.5);
});

test('snowBetween should use a part of the forecast', () => {
  assert.equal(snowBetween(snowfall, at('2027-01-02T12:00:00Z'), at('2027-01-09T00:00:00Z')), 2);
});

test('snowBetween should be unknown when not covered by the forecast', () => {
  assert.equal(snowBetween(snowfall, at('2027-01-08T00:00:00Z'), at('2027-01-09T00:00:00Z')), null);
  assert.equal(snowBetween([], at('2027-01-02T00:00:00Z'), at('2027-01-03T00:00:00Z')), null);
});

test('maxWind should find the highest speed', () => {
  assert.equal(maxWind('9 to 17 mph'), 17);
  assert.equal(maxWind('6 mph'), 6);
  assert.equal(maxWind(undefined), null);
});

const period = (startTime, isDaytime, temperature, windSpeed) => ({ startTime, isDaytime, temperature, windSpeed });
const periods = [
  period('2027-01-01T06:00:00-05:00', true, 50, '40 mph'),
  period('2027-01-02T06:00:00-05:00', true, 25, '5 to 10 mph'),
  period('2027-01-02T18:00:00-05:00', false, 5, '50 mph'),
  period('2027-01-03T06:00:00-05:00', true, 28, '15 mph')
];
const now = at('2027-01-01T12:00:00Z');

test('summarize should only use ski days', () => {
  const r = summarize({ periods, snowfall, start: '2027-01-02', end: '2027-01-03', now });
  assert.deepEqual(
    r.days.map(d => d.date),
    ['2027-01-02', '2027-01-03']
  );
  assert.equal(r.temp, 28);
  assert.equal(r.wind, 15);
  assert.equal(r.snowBeforeTripInches, 1.3);
  assert.equal(r.snowDuringTripInches, 1.7);
});

test('summarize should not guess outside of the forecast', () => {
  const r = summarize({ periods, snowfall, start: '2027-02-06', end: '2027-02-07', now });
  assert.deepEqual(r.days, []);
  assert.equal(r.temp, null);
  assert.equal(r.wind, null);
  assert.equal(r.freshSnow, null);
});
