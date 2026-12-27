import fetchLifts from '../lib/lifts/index.js';
import loadResorts from '../lib/loader.js';
import fetchStats from '../lib/stats/index.js';

let resorts;

function call(fn, resort, timeout) {
  return new Promise(resolve => {
    // some parsers never call back when a request fails
    const timer = setTimeout(resolve, timeout, null);
    fn(resort, (err, data) => {
      clearTimeout(timer);
      resolve(err ? null : data);
    }).catch(() => {
      clearTimeout(timer);
      resolve(null);
    });
  });
}

export async function fetchTerrain({ id }, timeout) {
  resorts ??= loadResorts();
  const resort = (await resorts)[id];
  const [lifts, stats] = await Promise.all([call(fetchLifts, resort, timeout), call(fetchStats, resort, timeout)]);
  return { lifts, stats };
}

const usable = count => (count?.total > 0 && count.open >= 0 ? { open: count.open, total: count.total } : null);

/**
 * Combines lift status with stats.
 *
 * Failed requests and parsers result in no lifts, or in 0 out of 0: we need to report these as unknown
 * and not as closed. Also, many resorts mark everything as closed at the end of the day.
 *
 * @param {number} hour current hour at the resort
 */
export function summarize({ lifts, stats }, hour) {
  const notes = [];
  const status = lifts?.status ?? {};
  const names = Object.keys(status);

  let liftCount = null;
  if (names.length > 0) {
    liftCount = { open: names.filter(name => status[name] === 'open').length, total: names.length };
  }
  if (!liftCount?.open) {
    liftCount = usable(stats?.lifts) ?? liftCount;
  }
  const trailCount = usable(stats?.trails);

  const measured = trailCount ?? liftCount;
  let openPercent = measured ? Math.round((measured.open / measured.total) * 100) : null;
  if (openPercent === null) {
    notes.push('Could not read lift or trail status: check the resort website. This does not mean it is closed.');
  } else if (openPercent === 0 && (hour < 9 || hour >= 16)) {
    openPercent = null;
    notes.push('Everything is marked as closed, but it is after hours at the resort. Check again during the day.');
  } else if (!trailCount) {
    notes.push('Open terrain is based on lifts: trail status is not available.');
  }

  const waits = Object.entries(stats?.waits ?? {});
  const [longest] = waits.toSorted(([, a], [, b]) => b - a);

  return {
    openPercent,
    trails: trailCount,
    lifts: liftCount,
    liftStatus: names.length > 0 ? status : null,
    groomed: trailCount ? (stats.groomed ?? null) : null,
    // right now, and only for lifts that report it
    liftWaits: longest
      ? {
          liftsReporting: waits.length,
          averageMinutes: Math.round(waits.reduce((sum, [, minutes]) => sum + minutes, 0) / waits.length),
          longest: { lift: longest[0], minutes: longest[1] },
          minutes: stats.waits
        }
      : null,
    // parsers use 0 when they can't find base depth
    baseDepthInches: stats?.baseDepth > 0 ? stats.baseDepth : null,
    notes
  };
}
