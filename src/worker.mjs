import { betaAPI, retryInvitations } from './beta.mjs';
import { betaStats } from './beta-stats.mjs';
import { runBetaDigest } from './beta-digest.mjs';

const HALO_BINARY_PATH = /^\/halo\/releases\/([^/]+)\/halo-daemon-linux-(arm64|x86_64)$/;

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(Promise.allSettled([retryInvitations(env), runBetaDigest(env)]));
  },
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/api/beta/stats") return betaStats(request, env);
    if (new URL(request.url).pathname.startsWith("/api/beta/")) return betaAPI(request, env);
    const response = await env.ASSETS.fetch(request);
    const url = new URL(request.url);
    const match = HALO_BINARY_PATH.exec(url.pathname);

    if (
      request.method === "GET" &&
      !request.headers.has("range") &&
      response.status === 200 &&
      match
    ) {
      const [, version, architecture] = match;
      const country = request.cf?.country ?? "unknown";

      env.HALO_DOWNLOADS.writeDataPoint({
        blobs: [version, architecture, country, String(response.status)],
        doubles: [1],
        indexes: [`${version}:${architecture}`],
      });
    }

    return response;
  },
};

// Retain the deployed storage class and migration history so rolling back the
// public board does not delete existing data or break subsequent deployments.
// No public route forwards requests to this object.
export class FeedbackBoard {
  async fetch() {
    return new Response("Community board retired. Please email support@audiolounge.app.", { status: 410 });
  }
}
