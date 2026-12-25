// The API as the host runs it: api.js with its storage, its settings and all of
// its routes, for the functions in netlify/functions/.

import { getStore } from '@netlify/blobs';
import { SERVER_COPY, TERM, zoned } from '../src/assets/js/term.js';
import { adminRoutes } from './admin.js';
import { createApi } from './api.js';
import { feedbackRoutes } from './feedback.js';
import { statsRoutes } from './stats.js';
import { blobStore, quickFetch } from './store-blobs.js';

export const routes = { ...adminRoutes, ...feedbackRoutes, ...statsRoutes };
const fetch = quickFetch();
const TOKEN_MIN = 32; // characters: one that is easier to guess counts as none

// One API for each kind of deploy ("production", "deploy-preview"), and each with
// a storage of its own, so that nothing tried out in a preview touches what
// students saved. They are kept between requests, because api.js counts in memory.
const apis = new Map();

// → { handle, tidy } for the deploy that a request came in on
export function hostApi(context) {
  const where = context.deploy?.context;
  // Taking it for production would let a preview change what students saved.
  if (!where) throw new Error('the host did not say what kind of deploy this is');
  if (!apis.has(where)) apis.set(where, apiFor(where));
  return apis.get(where);
}

function apiFor(where) {
  const token = process.env.PAL_ADMIN_TOKEN?.trim() ?? '';
  const store = blobStore(() => getStore({ name: `progress-${where}`, consistency: 'strong', fetch }));
  const api = createApi({
    store,
    term: TERM.id,
    withRecords: SERVER_COPY,
    forgetAfter: TERM.forgetAfter && zoned(TERM.forgetAfter, '23:59') + 59_999, // the end of that day
    adminToken: token.length >= TOKEN_MIN ? token : null,
    routes,
    log: console.error,
  });

  return {
    handle: api.handle,

    // Noted at the very end, so that `pal.js summary` tells when it last got through.
    async tidy() {
      const at = Date.now();
      const removed = await api.tidy({ now: at });
      await store.set('meta/tidy', { at, ...removed });
      return removed;
    },
  };
}
