// Once a day, forget what is no longer needed: `tidy` in server/api.js. The host
// stops it after 30 seconds. The next run then does the rest.
import { hostApi } from '../../server/host.js';

// UTC: half past three at night in New York, and half past four in summer.
export const config = { schedule: '30 8 * * *' };

export default async (req, context) => {
  console.log('tidied up', await hostApi(context).tidy());
};
