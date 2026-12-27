import Debug from 'debug';
import select from '../../select.js';
import { allText } from '../../tools/domutil.js';
import embeddedJson from '../../tools/embedded-json.js';

export { default as fetchStats } from './stats.js';

const debug = Debug('liftie:resort:alta');

function extractLiftData(script) {
  const data = embeddedJson(script, 'window.Alta = ');
  return data?.liftStatus?.lifts ?? [];
}

export default function parse(dom) {
  const dataScript = select(dom, 'script')
    .map(script => allText(script).trim())
    .find(script => script.includes('window.Alta = '));

  const liftStatus = extractLiftData(dataScript).reduce((ls, { name, open }) => {
    ls[name] = open ? 'open' : 'closed';
    return ls;
  }, {});

  debug('Alta Lift Status:', liftStatus);
  return liftStatus;
}
