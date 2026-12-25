// Where the site lives, and where it counts which pages are opened (count.js: no
// cookies, no answers, nobody's identity). Visits to any other address, such as a
// preview, are not counted. When the address changes, the host needs to know too:
// docs/RUNBOOK.md.
export default {
  name: 'PAL 9000',
  origin: 'https://pal9000.netlify.app',
  counter: {
    to: 'https://stats.ianjoshua.com/api/send',
    site: 'c4244f82-9345-4b28-981c-ac5346fd6baf',
  },
};
