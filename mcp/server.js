#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { catalog, findResort, getConditions, getMany, getUrl, rank, upcomingWeekend } from './conditions.js';

// stdout is reserved for the protocol
console.log = console.error;

// a single broken parser should not take down the server
process.on('uncaughtException', err => console.error('Uncaught exception', err));
process.on('unhandledRejection', err => console.error('Unhandled rejection', err));

// wait times change quickly
const SINGLE_RESORT_MAX_AGE = 2 * 60 * 1000;

const WAITS_HINT =
  'liftWaits are lift lines in minutes at checkedAt, mostly reported by Epic resorts: null means not reported, not that ' +
  'there are no lines. They are not in the score, and do not predict lines on another day.';

const TRAVEL_HINT =
  'It does not know flight prices: look these up with a flight search tool, for the returned airports, before recommending a trip. ' +
  'Bus prices are approximate and were collected in February 2026: confirm them with the provider.';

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
      `not be checked and are not necessarily bad. ${WAITS_HINT} ${TRAVEL_HINT} Checking all resorts can take up to a minute.`,
    inputSchema: {
      pass: z.enum(['ikon', 'epic', 'any']).default('any').describe('Ski pass'),
      region: z.enum(['east', 'midwest', 'rockies', 'west', 'any']).default('any').describe('Part of the US'),
      ...dates,
      limit: z.number().int().min(1).max(60).default(10).describe('How many scored resorts to return')
    },
    annotations
  },
  async ({ pass, region, limit, ...rest }) => {
    const trip = tripDates(rest);
    const selected = catalog.filter(
      r => (pass === 'any' || r.passes.includes(pass)) && (region === 'any' || r.region === region)
    );
    const all = rank(await getMany(selected, trip));
    const scored = all.filter(r => r.overallScore !== null);
    return reply({
      trip,
      checked: all.length,
      // status and wait of each lift, and full forecast are only in get_resort
      resorts: scored.slice(0, limit).map(({ liftStatus, liftWaits, forecast, ...r }) => ({
        ...r,
        liftWaits: liftWaits && { ...liftWaits, minutes: undefined },
        forecast: forecast.map(({ details, ...day }) => day)
      })),
      noScore: all
        .filter(r => r.overallScore === null)
        .map(({ id, name, state, forecastSnowBeforeTripInches, forecastSnowDuringTripInches, notes }) => ({
          id,
          name,
          state,
          forecastSnowBeforeTripInches,
          forecastSnowDuringTripInches,
          notes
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
    return reply({ trip, ...conditions, url });
  }
);

server.registerPrompt(
  'plan_trip',
  {
    title: 'Plan a ski trip',
    description: 'Finds resorts with good snow and cheap flights. Needs a flight search tool from another server.',
    argsSchema: {
      from: z.string().optional().describe('Departure airports, eg. JFK,LGA,EWR'),
      pass: z.string().optional().describe('ikon, epic or any'),
      start_date: z.string().optional().describe('First ski day, YYYY-MM-DD'),
      end_date: z.string().optional().describe('Last ski day, YYYY-MM-DD')
    }
  },
  ({ from = 'JFK,LGA,EWR', pass = 'any', ...rest }) => {
    const { start, end } = tripDates(rest);
    const text = `Plan a ski trip from ${from}, skiing ${start} to ${end}, pass: ${pass}.

1. Call rank_resorts for these dates and this pass, with limit 15.
2. Group the best resorts by nearby airport, and pick up to 4 airports. Skip flights for resorts within driving distance.
3. For each airport use a flight search tool to find round trips from ${from}, arriving by the evening before ${start} and returning on the evening of ${end}. If there is no flight search tool, say so and don't guess prices.
4. To tell if a price is cheap, compare it to the same trip on 2 or 3 nearby weekends. Holiday weekends are not a fair comparison. If you didn't compare, don't call it cheap.
5. Recommend one trip and one backup, with a drive or bus option if one is close in quality. For each give: snow and open terrain, total fare with airline and times, how that fare compares, and what could go wrong. Forecast snow has not fallen yet. Say what is unknown. Don't book anything.`;
    return { messages: [{ role: 'user', content: { type: 'text', text } }] };
  }
);

await server.connect(new StdioServerTransport());
