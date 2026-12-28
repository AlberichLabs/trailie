# trailie MCP

Lets an AI assistant answer *where should I ski this weekend?* It runs on your computer and reads resort websites and
[Weather.gov] directly: there is no server, account, or API key.

It covers 56 US resorts on Ikon and Epic passes, and has 2 tools:

- `rank_resorts` - compares resorts by pass, region, and dates
- `get_resort` - details for one resort, including the status of each lift and its current wait

It doesn't know flight prices. It returns the nearest airports, so that your assistant can look them up: see
[Flights](#flights).

## Install

You need [Node.js] 20.11 or later.

Claude Code:

    claude mcp add trailie -- npx -y github:AlberichLabs/trailie

Claude Desktop and other clients - add to the MCP configuration file:

```json
{
  "mcpServers": {
    "trailie": {
      "command": "npx",
      "args": ["-y", "github:AlberichLabs/trailie"]
    }
  }
}
```

Then ask something like:

> Where should I ski this weekend on Ikon Base? Check flights from NYC and tell me if any are cheap.

## Flights

Add a flight search server next to this one, and your assistant will use both. Any will do, for example:

- [fli] - runs on your computer, no account. It reads Google Flights unofficially, so it can break. Needs [uv].

      claude mcp add flights --env FLI_MCP_MAX_RESULTS=8 -- uvx --from "flights[mcp]" fli-mcp

- Kiwi.com - add it from the connector directory on claude.ai. Nothing to install, no account. Your searches go to them.

These are independent projects, not part of trailie.

`FLI_MCP_MAX_RESULTS` limits each search to the first 8 flights. Without it every flight is returned, which uses a lot of
tokens.

Then use the `plan_trip` prompt. It ranks resorts, and then looks up fares for the one you pick. It compares the fare to
another weekend to tell if it is cheap. To get flights for the best 2 airports right away, ask for the full plan. In Claude Code, with optional departure airports and pass:

    /mcp__trailie__plan_trip JFK,LGA,EWR ikon-base

## Passes and blackout dates

Tell your assistant exactly which pass you have: Ikon, Ikon Base, Ikon Session, Epic, or Epic Local. If you don't, it asks.
Each resort then has `passAccess`: if you can use the pass on your dates, blackout dates, how many days you get, and if
you need a reservation. Resorts that you can't use at all are listed apart, in `notAvailableOnPass`.

Rules are for 2026-27 and are in `mcp/passes.json`. Ikon rules come from its [comparison page][ikon-compare]. Epic rules
come from [megapass.info], because Epic's website can't be read automatically. Epic Day Pass and regional passes are not
covered. Always confirm with your pass before you book.

## Scores

`conditionsScore` (0-10) adds up open terrain (4), base depth compared to what is typical for the resort (3), natural
snow depth (1), and fresh snow (1), and is adjusted for temperature and wind. `overallScore` also gives credit to
bigger mountains and to more snow.

Anything that can't be read is `null`, is listed in `notInScore`, and does not lower the score. If open terrain is
unknown there is no score.

- Base depth is not available for Epic resorts, so their scores depend more on open terrain.
- Many resorts mark everything as closed in the evening. Check during the day.
- Snow amounts are forecast from 3 to 7 days ahead, depending on the location.
- Typical base depths are rough estimates. NYC bus prices were collected in February 2026.

## Lift waits

`liftWaits` is how long the lines are right now, in minutes, for lifts that report it. It comes from the resorts: most
Epic ones publish it for some of their lifts. Ikon resorts don't, so it is `null` for them, which means unknown.

Waits are not a part of the score, because a line today says little about the weekend.

## Fixing resorts

Parsers break when resorts change their websites. To see which ones work from your computer:

    npm install
    node mcp/check.js        # or: node mcp/check.js epic

Resorts are listed in `mcp/resorts.json`. `id` is the name of a parser in `lib/resorts`.

[fli]: https://github.com/punitarani/fli
[ikon-compare]: https://www.ikonpass.com/en/compare-passes
[megapass.info]: https://megapass.info/pass/epic-local/blackout-dates/
[Node.js]: https://nodejs.org
[uv]: https://docs.astral.sh/uv
[Weather.gov]: https://www.weather.gov
