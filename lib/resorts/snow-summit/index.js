import { fetchLifts } from '../../tools/mtnpowder.js';

const RESORT_ID = 57;

export default function parse() {
  return fetchLifts(RESORT_ID);
}
