import { readFileSync } from 'node:fs';
import loadResorts from '../lib/loader.js';
import score from './scoring.js';
import * as terrain from './terrain.js';
import * as weather from './weather.js';

const TIMEOUT = 12 * 1000;
const CACHE_TTL = 15 * 60 * 1000;
const CONCURRENCY = 16;
const NYC = { lat: 40.7128, lon: -74.006 };
const MAX_DRIVE_MILES = 400;
const MAJOR_STORM_INCHES = 24;

export const catalog = JSON.parse(readFileSync(new URL('./resorts.json', import.meta.url), 'utf8'));

const cache = new Map();

/** Keeps raw data for a while: trip dates can change between calls, but the data doesn't */
function fetchAll(resort, maxAge) {
  const cached = cache.get(resort.id);
  if (cached && Date.now() - cached.at < maxAge) {
    return cached.data;
  }
  const signal = AbortSignal.timeout(TIMEOUT);
  const data = Promise.all([
    terrain.fetchTerrain(resort, TIMEOUT),
    weather.fetchForecast(resort, signal).catch(() => null),
    weather.fetchNaturalDepth(resort, signal).catch(() => null)
  ]).then(([terrain, forecast, naturalDepth]) => ({ terrain, forecast, naturalDepth, at: new Date() }));
  cache.set(resort.id, { at: Date.now(), data });
  data.then(({ terrain, forecast }) => {
    // don't hold on to failures
    if (!forecast || (!terrain.stats && Object.keys(terrain.lifts?.status ?? {}).length === 0)) {
      cache.delete(resort.id);
    }
  });
  return data;
}

export function drivingMilesFromNYC({ lat, lon }) {
  const rad = deg => (deg * Math.PI) / 180;
  const a =
    Math.sin(rad(lat - NYC.lat) / 2) ** 2 +
    Math.cos(rad(NYC.lat)) * Math.cos(rad(lat)) * Math.sin(rad(lon - NYC.lon) / 2) ** 2;
  // straight line distance * how much longer roads usually are
  return Math.round(2 * 3959 * Math.asin(Math.sqrt(a)) * 1.2);
}

function travel(resort) {
  const miles = drivingMilesFromNYC(resort);
  return {
    airports: resort.airports,
    ...(miles <= MAX_DRIVE_MILES && { approxDrivingMilesFromNYC: miles }),
    ...(resort.nycBuses && { nycBuses: resort.nycBuses })
  };
}

function hourAt(date, timeZone = 'America/New_York') {
  return Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(date));
}

export async function getConditions(resort, { start, end }, maxAge = CACHE_TTL) {
  const raw = await fetchAll(resort, maxAge);
  const { notes, openPercent, baseDepthInches, ...open } = terrain.summarize(
    raw.terrain,
    hourAt(raw.at, raw.forecast?.timeZone)
  );
  const forecast = raw.forecast && weather.summarize({ ...raw.forecast, start, end });
  if (!forecast) {
    notes.push('Weather forecast is not available.');
  } else if (forecast.days.length === 0) {
    notes.push('Forecast does not cover these dates: Weather.gov only looks about 7 days ahead.');
  }

  const through = forecast?.snowForecastThrough;
  if (through && through < forecast.lastChair) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: raw.forecast.timeZone }).format(through);
    notes.push(`Snow amounts are only forecast through ${date}: more may fall later.`);
  }

  if (forecast?.snowBeforeTripInches >= MAJOR_STORM_INCHES) {
    notes.push(
      'A major storm is forecast before the trip. Open terrain is from before the storm: ' +
        'check for road and lift closures, avalanche danger, and flight delays.'
    );
  }

  const { conditions, overall, missing } = score({
    openPercent,
    openTrails: open.trails?.open,
    totalTrails: open.trails?.total ?? resort.trails ?? null,
    baseDepth: baseDepthInches,
    typicalBase: resort.typicalBaseInches,
    naturalDepth: raw.naturalDepth,
    freshSnow: forecast?.freshSnow ?? null,
    recentSnow: forecast?.recentSnow ?? null,
    temp: forecast?.temp ?? null,
    wind: forecast?.wind ?? null
  });

  return {
    id: resort.id,
    name: resort.name,
    state: resort.state,
    passes: resort.passes,
    overallScore: overall,
    conditionsScore: conditions,
    notInScore: missing,
    openPercent,
    ...open,
    baseDepthInches,
    naturalSnowDepthInches: raw.naturalDepth,
    forecastSnowBeforeTripInches: forecast?.snowBeforeTripInches ?? null,
    forecastSnowDuringTripInches: forecast?.snowDuringTripInches ?? null,
    forecast: forecast?.days ?? [],
    travel: travel(resort),
    notes,
    checkedAt: raw.at.toISOString()
  };
}

export async function getMany(resorts, dates) {
  const results = [];
  const queue = [...resorts.entries()];
  async function work() {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [i, resort] = next;
      results[i] = await getConditions(resort, dates);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
  return results;
}

/** Best first, resorts without score last */
export function rank(results) {
  return results.toSorted(
    (a, b) => (b.overallScore ?? -1) - (a.overallScore ?? -1) || b.conditionsScore - a.conditionsScore
  );
}

export function findResort(query) {
  const q = query.trim().toLowerCase();
  return (
    catalog.find(({ id, name }) => id === q || name.toLowerCase() === q) ??
    catalog.find(({ id, name }) => name.toLowerCase().includes(q) || id.includes(q))
  );
}

export async function getUrl({ id }) {
  const { url } = (await loadResorts())[id];
  return new URL(url.pathname, url.host).href;
}

/** This weekend, or the rest of it, or the next one if it's already Sunday */
export function upcomingWeekend(now = new Date()) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
  const saturday = new Date(`${today}T00:00:00Z`);
  saturday.setUTCDate(saturday.getUTCDate() + ((6 - saturday.getUTCDay() + 7) % 7));
  const sunday = new Date(saturday);
  sunday.setUTCDate(sunday.getUTCDate() + 1);
  return { start: saturday.toISOString().slice(0, 10), end: sunday.toISOString().slice(0, 10) };
}
