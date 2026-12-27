import Debug from 'debug';
import coerce from './coerce.js';

const debug = Debug('liftie:mtnpowder');

let cachedToken = null;
let tokenExpiry = 0;

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function acquireToken() {
  // If token is still fresh, return it
  if (cachedToken && Date.now() < tokenExpiry) {
    return cachedToken;
  }

  try {
    debug('Mountain Handshake: Acquiring fresh token from Big Bear...');
    const res = await fetch('https://www.bigbearmountainresort.com/mountain-information', {
      headers: { 'User-Agent': USER_AGENT }
    });
    if (!res.ok) throw new Error(`Handshake failed with status: ${res.status}`);

    const html = await res.text();

    // Strategy 1: Look for the token in the HTML directly (often in script tags)
    // Correct token found in research: 5pGMqUcRBEG4kmDJyHBPJA9kcynwUrQoGKDxlOLfVdQ
    const tokenRegex = /bearer_token=([a-zA-Z0-9_-]{32,})/;
    const match = html.match(tokenRegex);

    if (match?.[1]) {
      cachedToken = match[1];
      tokenExpiry = Date.now() + 1000 * 60 * 60; // Cache for 1 hour
      debug('Mountain Handshake: Token acquired successfully.');
      return cachedToken;
    }

    // Strategy 2: Look for script tags that might contain the token
    const scriptUrls = html.match(/src="([^"]+\/static\/js\/main\.[^"]+\.js)"/g) || [];
    for (const urlMatch of scriptUrls) {
      const scriptUrl = urlMatch.match(/src="([^"]+)"/)[1];
      const fullUrl = scriptUrl.startsWith('http') ? scriptUrl : `https://www.bigbearmountainresort.com${scriptUrl}`;

      const scriptRes = await fetch(fullUrl, { headers: { 'User-Agent': USER_AGENT } });
      if (scriptRes.ok) {
        const scriptText = await scriptRes.text();
        const scriptMatch = scriptText.match(/bearer_token[:=]\s*["']?([a-zA-Z0-9_-]{32,})["']?/);
        if (scriptMatch?.[1]) {
          cachedToken = scriptMatch[1];
          tokenExpiry = Date.now() + 1000 * 60 * 60;
          debug('Mountain Handshake: Token found in bundle.');
          return cachedToken;
        }
      }
    }

    // Fallback to the last known static token if handshake fails
    debug('Mountain Handshake: Handshake failed to find new token, using fallback.');
    return '5pGMqUcRBEG4kmDJyHBPJA9kcynwUrQoGKDxlOLfVdQ';
  } catch (e) {
    console.error('Mountain Handshake Error:', e);
    return '5pGMqUcRBEG4kmDJyHBPJA9kcynwUrQoGKDxlOLfVdQ';
  }
}

export async function fetchFromApi(resortIds) {
  const token = await acquireToken();
  const ids = Array.isArray(resortIds) ? resortIds : [resortIds];
  const idQuery = ids.map(id => `resortId[]=${id}`).join('&');
  const url = `https://mtnpowder.com/feed/v3.json?bearer_token=${token}&${idQuery}`;

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        Referer: 'https://www.bigbearmountainresort.com/'
      }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.error('MtnPowder API fail:', e);
    return null;
  }
}

/** Collects lift status from v3 feed */
export function parseLifts(data) {
  const lifts = data?.Resorts?.flatMap(({ SnowReport }) => SnowReport?.Lifts ?? []) ?? [];
  return Object.fromEntries(lifts.map(({ Name, Status }) => [Name.trim(), coerce(Status)]));
}

export async function fetchLifts(resortIds) {
  return parseLifts(await fetchFromApi(resortIds));
}
