import { fetchLifts } from '../../tools/mtnpowder.js';

const RESORT_ID = 173;

export default function parse() {
  return fetchLifts(RESORT_ID);
}
