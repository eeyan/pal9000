// Every request to /api/. What it does is in server/api.js.
import { hostApi } from '../../server/host.js';

export const config = { path: '/api/*' };

export default async (req, context) => hostApi(context).handle(req, { ip: context.ip });
