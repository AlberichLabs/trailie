const clamp = (min, max, v) => Math.min(max, Math.max(min, v));
const round = v => Math.round(v * 10) / 10;

/**
 * Scores conditions from 0 to 10.
 *
 * Any input can be null, which means "unknown" - never "zero". Unknown components are left out and
 * the remaining ones are scaled up, so that resorts that don't publish something are not punished
 * for it. There is no score without open terrain: nothing else matters if we can't tell what's open.
 */
export default function score({
  openPercent = null,
  openTrails = null,
  totalTrails = null,
  baseDepth = null,
  typicalBase = null,
  naturalDepth = null,
  freshSnow = null,
  recentSnow = null,
  temp = null,
  wind = null
}) {
  if (openPercent === null) {
    return { conditions: null, overall: null, missing: ['open terrain'] };
  }

  const missing = [];
  let points = 0;
  let known = 0;
  let max = 0;
  function add(name, limit, value) {
    max += limit;
    if (value === null) {
      missing.push(name);
      return;
    }
    known += limit;
    points += clamp(0, limit, value);
  }

  add('open terrain', 4, (openPercent / 100) * 4);
  add('base depth', 3, baseDepth === null || !typicalBase ? null : (baseDepth / typicalBase) * 2);
  add('natural snow depth', 1, naturalDepth === null ? null : naturalDepth / 40);
  add('fresh snow', 1, freshSnow === null ? null : freshSnow * 0.15);
  points *= max / known;

  if (temp === null) {
    missing.push('temperature');
  } else if (temp > 34) {
    points -= 0.5;
  } else if (temp < -5) {
    points -= 0.3;
  } else if (temp > 10 && temp < 30) {
    points += 0.5;
  }

  if (wind === null) {
    missing.push('wind');
  } else if (wind > 35) {
    points -= 1.5;
  } else if (wind > 25) {
    points -= 0.75;
  }

  const conditions = clamp(0, 10, points);

  // Bigger mountains and more snow make a longer trip worthwhile. The bonus closes a part of the gap to 10,
  // so that good resorts don't all end up with the same score, and it can't make bad conditions look good.
  const size = Math.min(1, (openTrails ?? 0) / 200);
  const powder = Math.min(1, (recentSnow ?? 0) / 20);
  const bonus = ((size + powder) / 4) * (10 - conditions) * (conditions / 10);
  const penalty = totalTrails !== null && totalTrails < 50 ? ((50 - totalTrails) / 50) * 0.3 : 0;

  return {
    conditions: round(conditions),
    overall: round((conditions + bonus) * (1 - penalty)),
    missing
  };
}
