/** Public Turnstile site key for the lead forms. Empty until both keys are configured. */
import { turnstileSiteKey } from "./lib/turnstile.mjs";

export default async () =>
  new Response(JSON.stringify({ turnstileSiteKey: turnstileSiteKey() }), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });

export const config = { path: "/api/lead-config" };
