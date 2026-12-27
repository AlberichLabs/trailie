import { readFileSync } from 'node:fs';

const { season, checkedOn, passes } = JSON.parse(readFileSync(new URL('./passes.json', import.meta.url), 'utf8'));

export { checkedOn, passes, season };

const FAMILIES = ['ikon', 'epic'];

/** Names that are precise enough to know the rules */
export const passIds = Object.keys(passes);

/** Precise passes, a family when we don't know which pass it is, or anything */
export const passChoices = [...passIds, ...FAMILIES, 'any'];

export function familyOf(pass) {
  return passes[pass]?.family ?? (FAMILIES.includes(pass) ? pass : undefined);
}

function days(start, end) {
  const result = [];
  for (const day = new Date(`${start}T00:00:00Z`); result.length < 366; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    if (date > end) {
      break;
    }
    result.push(date);
  }
  return result;
}

/**
 * Checks if a pass can be used at the resort during the trip
 *
 * @returns {Object} `usable` is `yes`, `some-days` or `no`
 */
export function access(passId, resortId, { start, end }) {
  const { notIncluded, blackouts, dayLimits, notes } = passes[passId];
  if (notIncluded.includes(resortId)) {
    return { pass: passId, usable: 'no', reason: 'Resort is not on this pass.' };
  }
  const trip = days(start, end);
  const blackoutDates = trip.filter(date =>
    blackouts.some(b => b.resorts.includes(resortId) && b.dates.some(([from, to]) => from <= date && date <= to))
  );
  const usable = blackoutDates.length === 0 ? 'yes' : blackoutDates.length === trip.length ? 'no' : 'some-days';
  return {
    pass: passId,
    usable,
    ...(blackoutDates.length > 0 && { blackoutDates }),
    ...(dayLimits[resortId] && { daysPerSeason: dayLimits[resortId] }),
    ...(notes?.[resortId] && { note: notes[resortId] })
  };
}

/** Rules for a precise pass, or for every pass in the family if we don't know which one it is */
export function accessFor(pass, resort, trip) {
  if (passes[pass]) {
    return [access(pass, resort.id, trip)];
  }
  return passIds
    .filter(id => resort.passes.includes(passes[id].family) && (pass === 'any' || passes[id].family === pass))
    .map(id => access(id, resort.id, trip));
}
