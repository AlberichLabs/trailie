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

const TRAVEL_HINT =
  'It does not know flight prices: look these up separately, for the returned airports, before recommending a trip. ' +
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
      `not be checked and are not necessarily bad. ${TRAVEL_HINT} Checking all resorts can take up to a minute.`,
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
      // status of each lift and full forecast are only in get_resort
      resorts: scored.slice(0, limit).map(({ liftStatus, forecast, ...r }) => ({
        ...r,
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
    description: `Detailed conditions for a single resort, including status of each lift and full forecast. ${TRAVEL_HINT}`,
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
    const [conditions, url] = await Promise.all([getConditions(resort, trip), getUrl(resort)]);
    return reply({ trip, ...conditions, url });
  }
);

await server.connect(new StdioServerTransport());
