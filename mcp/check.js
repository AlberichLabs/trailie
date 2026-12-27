#!/usr/bin/env node

// Shows which resorts can be read from this computer: node mcp/check.js [ikon|epic]

import { catalog, getMany, upcomingWeekend } from './conditions.js';

process.on('uncaughtException', err => console.error('Uncaught exception', err.message));
process.on('unhandledRejection', err => console.error('Unhandled rejection', err?.message));

const [, , pass] = process.argv;
const resorts = catalog.filter(r => !pass || r.passes.includes(pass));
console.error = () => {}; // parsers are chatty when they fail

const results = await getMany(resorts, upcomingWeekend());
const count = c => (c ? `${c.open}/${c.total}` : '-');
console.table(
  results.map(r => ({
    resort: r.name,
    pass: r.passes.join(),
    lifts: count(r.lifts),
    trails: count(r.trails),
    base: r.baseDepthInches ?? '-',
    natural: r.naturalSnowDepthInches ?? '-',
    snow: r.forecastSnowDuringTripInches ?? '-',
    score: r.overallScore ?? '-'
  }))
);
const readable = results.filter(r => r.lifts || r.trails).length;
console.log(`Lift or trail status: ${readable} of ${results.length} resorts`);
process.exit(0);
