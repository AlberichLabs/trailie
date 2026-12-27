export { default as fetchStats } from './stats.js';

export default {
  selector: '[data-panel="lift-status"] h4',
  parse: {
    name: '.',
    status: '../+'
  }
};
