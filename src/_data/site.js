// Where the site lives, and what counts its visits (pages only: no cookies, no
// answers, nobody's identity). The counter ignores every address but these, so
// previews and development don't show up. When the address changes, the host
// needs to know too: docs/RUNBOOK.md.
export default {
  name: 'PAL 9000',
  origin: 'https://pal9000.netlify.app',
  counter: {
    src: 'https://stats.ianjoshua.com/script.js',
    id: 'c4244f82-9345-4b28-981c-ac5346fd6baf',
    domains: 'pal9000.netlify.app',
  },
};
