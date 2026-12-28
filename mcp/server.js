#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { catalog, findResort, getConditions, getMany, getUrl, rank, upcomingWeekend } from './conditions.js';
import { accessFor, checkedOn, familyOf, passChoices, passes, passIds, season } from './passes.js';

// stdout is reserved for the protocol
console.log = console.error;

// a single broken parser should not take down the server
process.on('uncaughtException', err => console.error('Uncaught exception', err));
process.on('unhandledRejection', err => console.error('Unhandled rejection', err));

// how many of the best resorts have all details in the ranking
const DETAILED = 5;

const ASK_TIMEOUT = 5 * 60 * 1000;

// wait times change quickly
const SINGLE_RESORT_MAX_AGE = 2 * 60 * 1000;

const WAITS_HINT =
  'liftWaits are lift lines in minutes at checkedAt, mostly reported by Epic resorts: null means not reported, not that ' +
  'there are no lines. They are not in the score, and do not predict lines on another day.';

const TRAVEL_HINT =
  'It does not know flight prices: look these up with a flight search tool, for the returned airports, before recommending a trip. ' +
  'Bus prices are approximate and were collected in February 2026: confirm them with the provider.';

const PASS_HINT =
  'Cheaper passes have blackout dates and leave out some resorts, so the exact pass matters: never assume it. If the user ' +
  'did not say which one they have, leave `pass` out, and this tool asks them if it can. If the result has askUser, ask ' +
  'that before you recommend anything. Use `any` only to compare passes, or if they have none.';

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(value => !Number.isNaN(Date.parse(value)), 'Invalid date');
const dates = {
  start_date: date.optional().describe('First ski day, YYYY-MM-DD. Defaults to the upcoming weekend.'),
  end_date: date.optional().describe('Last ski day, YYYY-MM-DD. Defaults to start_date if that is set.')
};

function tripDates({ start_date, end_date }) {
  const weekend = upcomingWeekend();
  const start = start_date ?? weekend.start;
  const end = end_date ?? start_date ?? weekend.end;
  if (end < start) {
    throw new Error('end_date is before start_date');
  }
  return { start, end };
}

// what the user told us about their pass, so that we ask only once
const answers = new Map();

/** Asks the user for their exact pass, if their client can do it */
async function askForPass(pass) {
  if (pass === 'any' || passes[pass]) {
    return pass;
  }
  const key = pass ?? 'unknown';
  if (answers.has(key)) {
    return answers.get(key);
  }
  const unsure = pass ?? 'any';
  if (!server.server.getClientCapabilities()?.elicitation) {
    return unsure;
  }
  const options = passIds.filter(id => !pass || passes[id].family === pass);
  let answer = unsure;
  try {
    const { action, content } = await server.server.elicitInput(
      {
        message: 'Which ski pass do you have? Some have blackout dates on holidays, or leave out some resorts.',
        requestedSchema: {
          type: 'object',
          properties: {
            pass: {
              type: 'string',
              title: 'Ski pass',
              oneOf: [
                ...options.map(id => ({ const: id, title: passes[id].name })),
                { const: unsure, title: pass ? 'Not sure' : 'None yet, or not sure' }
              ]
            }
          },
          required: ['pass']
        }
      },
      { timeout: ASK_TIMEOUT }
    );
    if (action === 'accept' && [...options, unsure].includes(content?.pass)) {
      answer = content.pass;
    }
  } catch {
    // no answer, it's reported in the result
    return unsure;
  }
  answers.set(key, answer);
  return answer;
}

function passDetails(pass) {
  const rules = `Pass rules are for ${season}, checked on ${checkedOn}. Confirm them on the website of the pass before booking.`;
  if (passes[pass]) {
    return { pass: passes[pass].name, passRules: rules };
  }
  const names = passIds.filter(id => pass === 'any' || passes[id].family === pass).map(id => passes[id].name);
  return {
    pass,
    askUser: `Which pass do you have: ${names.join(', ')}? It changes which resorts and dates are available.`,
    passRules: rules
  };
}

// Results are read by a model: every field costs tokens, so only the best resorts have all of them

/** Status and wait of each lift, and full forecast are only in get_resort */
function detailed({ liftStatus, liftWaits, forecast, checkedAt, ...r }) {
  return {
    ...r,
    liftWaits: liftWaits && { ...liftWaits, minutes: undefined },
    forecast: forecast.map(({ details, ...day }) => day),
    checkedAt
  };
}

function short(r) {
  return {
    id: r.id,
    name: r.name,
    state: r.state,
    overallScore: r.overallScore,
    openPercent: r.openPercent,
    forecastSnowBeforeTripInches: r.forecastSnowBeforeTripInches,
    forecastSnowDuringTripInches: r.forecastSnowDuringTripInches,
    airports: r.travel.airports,
    passAccess: r.passAccess.map(({ pass, usable, blackoutDates }) => ({ pass, usable, blackoutDates }))
  };
}

/** Most resorts have no score for the same reason */
function noScore(resorts) {
  const reasons = {};
  for (const { name, notes } of resorts) {
    reasons[notes[0]] ??= [];
    reasons[notes[0]].push(name);
  }
  return Object.entries(reasons).map(([reason, resorts]) => ({ reason, resorts }));
}

const reply = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }] });

const server = new McpServer({ name: 'trailie', version: '0.1.0' });
const annotations = { readOnlyHint: true, openWorldHint: true };

server.registerTool(
  'rank_resorts',
  {
    title: 'Rank ski resorts',
    description:
      'Ranks US ski resorts on Ikon and Epic passes by conditions for a trip: open terrain right now, base depth, and ' +
      'snow, wind and temperature forecast for the dates. Snow amounts are forecasts, not snow that already fell. Null means unknown, not zero: resorts without a score could ' +
      `not be checked and are not necessarily bad. ${PASS_HINT} ${WAITS_HINT} ${TRAVEL_HINT} Checking all resorts can take up to a minute.`,
    inputSchema: {
      pass: z
        .enum(passChoices)
        .optional()
        .describe('Exact pass the user has. `ikon` or `epic` if they only said that. Leave out if they did not say.'),
      region: z.enum(['east', 'midwest', 'rockies', 'west', 'any']).default('any').describe('Part of the US'),
      ...dates,
      limit: z
        .number()
        .int()
        .min(1)
        .max(60)
        .default(10)
        .describe(`How many scored resorts to return: the best ${DETAILED} with all details, others in moreResorts`)
    },
    annotations
  },
  async ({ pass: requested, region, limit, ...rest }) => {
    const trip = tripDates(rest);
    const pass = await askForPass(requested);
    const family = familyOf(pass);
    const selected = catalog.filter(
      r => (!family || r.passes.includes(family)) && (region === 'any' || r.region === region)
    );
    const everything = rank(await getMany(selected, trip)).map(r => ({ ...r, passAccess: accessFor(pass, r, trip) }));
    // we only know that it can't be used if we know the pass
    const isUnavailable = r => passes[pass] && r.passAccess[0].usable === 'no';
    const all = everything.filter(r => !isUnavailable(r));
    const scored = all.filter(r => r.overallScore !== null);
    return reply({
      trip,
      ...passDetails(pass),
      checked: everything.length,
      resorts: scored.slice(0, Math.min(limit, DETAILED)).map(detailed),
      moreResorts: scored.slice(DETAILED, limit).map(short),
      noScore: noScore(all.filter(r => r.overallScore === null)),
      notAvailableOnPass: everything
        .filter(isUnavailable)
        .map(({ id, name, overallScore, passAccess: [{ reason, blackoutDates }] }) => ({
          id,
          name,
          overallScore,
          reason,
          blackoutDates
        }))
    });
  }
);

server.registerTool(
  'get_resort',
  {
    title: 'Get ski resort conditions',
    description: `Detailed conditions for a single resort, including status and current wait time of each lift, and full forecast. ${WAITS_HINT} ${TRAVEL_HINT}`,
    inputSchema: {
      resort: z.string().min(1).describe('Name or id, eg. "Stowe"'),
      ...dates
    },
    annotations
  },
  async ({ resort: query, ...rest }) => {
    const resort = findResort(query);
    if (!resort) {
      throw new Error(`Unknown resort "${query}". Available: ${catalog.map(r => r.name).join(', ')}`);
    }
    const trip = tripDates(rest);
    const [conditions, url] = await Promise.all([getConditions(resort, trip, SINGLE_RESORT_MAX_AGE), getUrl(resort)]);
    return reply({ trip, ...conditions, passAccess: accessFor('any', resort, trip), url });
  }
);

server.registerPrompt(
  'plan_trip',
  {
    title: 'Plan a ski trip',
    description:
      'Ranks resorts by snow, then looks up flights for the one you pick. Needs a flight search tool from another server.',
    argsSchema: {
      from: z.string().optional().describe('Departure airports, eg. JFK,LGA,EWR'),
      pass: z
        .string()
        .optional()
        .describe(`Your pass: ${passIds.join(', ')}`),
      start_date: z.string().optional().describe('First ski day, YYYY-MM-DD'),
      end_date: z.string().optional().describe('Last ski day, YYYY-MM-DD')
    }
  },
  ({ from = 'JFK,LGA,EWR', pass, ...rest }) => {
    const { start, end } = tripDates(rest);
    const text = `Plan a ski trip from ${from}, skiing ${start} to ${end}, pass: ${pass ?? 'not said'}.

1. Call rank_resorts for these dates, with limit 10. ${
      passes[pass] || pass === 'any'
        ? 'Use this pass.'
        : `I didn't say exactly which pass I have${pass ? `, only ${pass}` : ''}: ${pass ? 'send that' : 'leave pass out'}, and I may be asked.`
    } If the result has askUser, ask me that and wait for my answer before you go on. Skip resorts that are blacked out.
2. Show me the ranking first: the best 5 with snow, open terrain, nearest airport and what could go wrong, and a drive or bus option if one is close in quality. Say which one or two you would fly to. Then stop and ask which I want flights for. Don't search flights yet, unless I asked for the full plan: then use your best 2 airports.
3. When I pick, use a flight search tool to find round trips from ${from}, leaving in the evening before ${start} and returning in the evening of ${end}. Filter by time of departure in the search if the tool can, and ask for few results. If nothing fits, search once more without the filter. If there is no flight search tool, say so and don't guess prices.
4. To tell if a price is cheap, do the same search for one other weekend, 1 to 3 weeks away, that is not a holiday. That is one search per airport and weekend. If you didn't compare, don't call it cheap.
5. Recommend a trip: snow and open terrain, total fare with airline and times, how that fare compares, and what could go wrong. Forecast snow has not fallen yet. Say what is unknown. Don't book anything.`;
    return { messages: [{ role: 'user', content: { type: 'text', text } }] };
  }
);

await server.connect(new StdioServerTransport());
