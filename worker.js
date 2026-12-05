import { onRequest } from './functions/api/aion_bridge.js';

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname === '/api/aion_bridge') {
      return onRequest({ request, env });
    }

    return env.ASSETS.fetch(request);
  },
};
