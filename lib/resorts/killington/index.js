import select from '../../select.js';

// some items are repeated on the page: these are marked to be left out from totals
const NOT_REPEATED = ':not([data-filter-count-exclude])';

export default {
  selector: `.lift-card[data-lift-status]${NOT_REPEATED}`,
  parse: {
    name: node => {
      const [name] = select(node.children, '.lift-name');
      return name.children.findLast(({ type }) => type === 'text')?.data;
    },
    status: {
      child: '.',
      attribute: 'data-lift-status'
    }
  }
};

export function stats(dom) {
  const trails = select(dom, `.trail-card[data-type="alpine_trail"]${NOT_REPEATED}`).map(({ attribs }) => ({
    open: attribs['data-trail-status'] === 'open',
    groomed: attribs['data-filter-values']?.includes('trail-feature::groomed')
  }));
  if (trails.length === 0) {
    return null;
  }
  return {
    trails: { open: trails.filter(({ open }) => open).length, total: trails.length },
    groomed: trails.filter(({ open, groomed }) => open && groomed).length
  };
}
