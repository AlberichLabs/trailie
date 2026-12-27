// Weather.gov asks clients to identify themselves
const headers = { 'User-Agent': 'trailie-mcp (https://github.com/AlberichLabs/trailie)' };
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MM_PER_INCH = 25.4;
const INCHES_PER_METER = 39.3701;

const round = v => Math.round(v * 10) / 10;

async function getJson(url, signal) {
  const res = await fetch(url, { headers, signal });
  if (!res.ok) {
    throw new Error(`${new URL(url).host} returned ${res.status}`);
  }
  return res.json();
}

/** Parses ISO interval, eg. 2026-12-28T06:00:00+00:00/PT6H */
export function parseInterval(validTime) {
  const [from, duration] = validTime.split('/');
  const [, days = 0, hours = 0] = duration.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?/);
  const start = Date.parse(from);
  return { start, end: start + days * DAY + hours * HOUR };
}

/**
 * Inches of snow forecast between two timestamps; null if none of that time is covered by the forecast.
 * Weather offices publish snow amounts from 3 to 7 days ahead, so the result can be for a part of that time.
 */
export function snowBetween(values, from, to) {
  if (to <= from) {
    return 0;
  }
  const intervals = values.map(({ validTime, value }) => ({ ...parseInterval(validTime), value: value ?? 0 }));
  if (intervals.length === 0 || intervals.at(-1).end <= from) {
    return null;
  }
  const mm = intervals.reduce((sum, { start, end, value }) => {
    const overlap = Math.min(end, to) - Math.max(start, from);
    return overlap > 0 ? sum + (value * overlap) / (end - start) : sum;
  }, 0);
  return round(mm / MM_PER_INCH);
}

/** Highest number in strings like "9 to 17 mph" */
export function maxWind(windSpeed) {
  const speeds = windSpeed?.match(/\d+/g);
  return speeds ? Math.max(...speeds.map(Number)) : null;
}

/**
 * Turns Weather.gov responses into a forecast for a trip.
 * Ski days are assumed to last from 8am to 4pm, in the resort's time zone.
 */
export function summarize({ periods, snowfall, start, end, now = Date.now() }) {
  const days = periods.filter(({ isDaytime, startTime }) => {
    const date = startTime.slice(0, 10);
    return isDaytime && date >= start && date <= end;
  });
  const offset = (days[0] ?? periods[0])?.startTime.slice(-6) ?? 'Z';
  const firstChair = Date.parse(`${start}T08:00:00${offset}`);
  const lastChair = Date.parse(`${end}T16:00:00${offset}`);
  const from = time => Math.max(now, time);

  return {
    days: days.map(({ startTime, temperature, windSpeed, shortForecast, detailedForecast }) => ({
      date: startTime.slice(0, 10),
      highF: temperature,
      wind: windSpeed,
      summary: shortForecast,
      details: detailedForecast
    })),
    snowForecastThrough: snowfall.length > 0 ? parseInterval(snowfall.at(-1).validTime).end : null,
    lastChair,
    // from now until the lifts open on the first day
    snowBeforeTripInches: snowBetween(snowfall, now, firstChair),
    snowDuringTripInches: snowBetween(snowfall, from(firstChair), lastChair),
    // what is still going to be fresh during the trip: from 1 and 3 days before
    freshSnow: snowBetween(snowfall, from(firstChair - DAY), lastChair),
    recentSnow: snowBetween(snowfall, from(firstChair - 3 * DAY), lastChair),
    temp: days.length > 0 ? Math.max(...days.map(d => d.temperature)) : null,
    wind: days.length > 0 ? Math.max(...days.map(d => maxWind(d.windSpeed) ?? 0)) : null
  };
}

export async function fetchForecast({ lat, lon }, signal) {
  const { properties: point } = await getJson(`https://api.weather.gov/points/${lat},${lon}`, signal);
  const [forecast, grid] = await Promise.all([
    getJson(point.forecast, signal),
    getJson(point.forecastGridData, signal)
  ]);
  return {
    timeZone: point.timeZone,
    periods: forecast.properties.periods,
    snowfall: grid.properties.snowfallAmount?.values ?? []
  };
}

/** Natural (not man-made) snow depth in inches, from NOAA SNODAS model */
export async function fetchNaturalDepth({ lat, lon }, signal) {
  const params = new URLSearchParams({
    f: 'json',
    geometryType: 'esriGeometryPoint',
    geometry: JSON.stringify({ x: lon, y: lat }),
    sr: '4326',
    layers: 'all:0',
    tolerance: '1',
    mapExtent: JSON.stringify({ xmin: lon - 0.01, ymin: lat - 0.01, xmax: lon + 0.01, ymax: lat + 0.01 }),
    imageDisplay: '1000,1000,96'
  });
  const { results } = await getJson(
    `https://mapservices.weather.noaa.gov/raster/rest/services/snow/NOHRSC_Snow_Analysis/MapServer/identify?${params}`,
    signal
  );
  const image = results?.find(r => r.layerName === 'Image' || r.layerId === 3);
  const meters = Number.parseFloat(image?.attributes['Service Pixel Value']);
  return Number.isNaN(meters) ? null : round(meters * INCHES_PER_METER);
}
