import Debug from 'debug';
import { Parser as htmlparser } from 'htmlparser2';
import request from '../lifts/request.js';
import select from '../select.js';
import * as domutil from './domutil.js';
import embeddedJson from './embedded-json.js';

const debug = Debug('liftie:resort:vail');

const statuses = ['closed', 'open', 'hold', 'scheduled'];

const FEED = 'TerrainStatusFeed = ';

function extractFeed(dom) {
  const dataScript = select(dom, 'script')
    .map(script => domutil.allText(script).trim())
    .find(script => script.includes(`${FEED}{`));
  return embeddedJson(dataScript, FEED);
}

function parseLiftStatus(dom) {
  const lifts = extractFeed(dom)?.Lifts ?? [];
  const liftStatus = lifts.reduce((liftStatus, { Name, Status }) => {
    liftStatus[Name.trim()] = statuses[Status];
    return liftStatus;
  }, {});

  debug('vail Lift Status:', liftStatus);
  return liftStatus;
}

function followWaitingRoom(waitingRoom) {
  const pathParts = waitingRoom.split("'");
  const redirectUrl = {
    host: 'https://waitingroom.snow.com',
    pathname: pathParts[1]
  };

  return request(redirectUrl)
    .on('error', () => {
      return {};
    })
    .then(({ text }) => {
      if (!text) {
        return {};
      }
      return parseLiftStatus(htmlparser.parseDOM(text));
    });
}

// common parser for Vail Resorts lift status
export default function parse(dom) {
  const waitingRoom = select(dom, 'script')
    .map(script => domutil.allText(script).trim())
    .find(script => script.includes("document.location.href = '/?c=vailresorts"));

  return waitingRoom ? followWaitingRoom(waitingRoom) : parseLiftStatus(dom);
}

// common parser for Vail Resorts trail stats - uses the same page as lift status
export function stats(dom) {
  const feed = extractFeed(dom);
  const trails = feed?.GroomingAreas?.flatMap(({ Trails }) => Trails ?? []) ?? [];
  if (trails.length === 0) {
    return null;
  }
  const lifts = feed.Lifts ?? [];
  // closed lifts, and some of the open ones, have no wait time
  const waits = lifts
    .filter(({ Status, WaitTimeInMinutes }) => statuses[Status] === 'open' && Number.isFinite(WaitTimeInMinutes))
    .map(({ Name, WaitTimeInMinutes }) => [Name.trim(), WaitTimeInMinutes]);
  return {
    lifts: { open: lifts.filter(({ Status }) => statuses[Status] === 'open').length, total: lifts.length },
    trails: { open: trails.filter(({ IsOpen }) => IsOpen).length, total: trails.length },
    groomed: trails.filter(({ IsOpen, IsGroomed }) => IsOpen && IsGroomed).length,
    ...(waits.length > 0 && { waits: Object.fromEntries(waits) })
  };
}
