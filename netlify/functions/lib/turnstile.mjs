/**
 * Cloudflare Turnstile server-side verification.
 * Active once both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set.
 */
import { randomUUID } from "crypto";

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TEST_SECRET = /^[123]x0{31}AA$/;
const PROD_HOSTS = new Set(["www.sparklean.co", "sparklean.co"]);

const env = (k) => String(process.env[k] || "").trim();

export function turnstileSiteKey() {
  return env("TURNSTILE_SITE_KEY") && env("TURNSTILE_SECRET_KEY") ? env("TURNSTILE_SITE_KEY") : "";
}

function hostAllowed(host, request) {
  const h = String(host || "").toLowerCase();
  if (PROD_HOSTS.has(h)) return true;
  let reqHost = "";
  try {
    reqHost = new URL(request.url).hostname.toLowerCase();
  } catch {
    /* ignore */
  }
  return Boolean(h) && h === reqHost && !PROD_HOSTS.has(reqHost);
}

/**
 * @returns {Promise<{ status: "off"|"ok"|"missing"|"retry"|"unavailable" }>}
 */
export async function verifyTurnstile(token, { request, ip, action }) {
  if (!turnstileSiteKey()) return { status: "off" };
  const secret = env("TURNSTILE_SECRET_KEY");
  if (typeof token !== "string" || !token.trim()) return { status: "missing" };
  if (token.length > 2048) return { status: "retry" };

  const payload = { secret, response: token, idempotency_key: randomUUID() };
  if (ip && ip !== "unknown") payload.remoteip = ip;

  let data = null;
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(VERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(3000),
      });
      data = await res.json();
    } catch {
      data = null;
    }
    const codes = (data && data["error-codes"]) || [];
    if (data && !codes.includes("internal-error")) break;
    data = null;
  }
  if (!data) {
    console.error("[turnstile] verification unavailable");
    return { status: "unavailable" };
  }

  if (data.success !== true) {
    const codes = data["error-codes"] || [];
    console.warn("[turnstile] rejected", codes.join(","));
    if (codes.includes("invalid-input-secret") || codes.includes("missing-input-secret")) return { status: "unavailable" };
    return { status: "retry" };
  }
  if (TEST_SECRET.test(secret)) {
    // Cloudflare's public test keys must never unlock production.
    let reqHost = "";
    try {
      reqHost = new URL(request.url).hostname;
    } catch {
      /* ignore */
    }
    return PROD_HOSTS.has(reqHost) ? { status: "unavailable" } : { status: "ok" };
  }
  if (!hostAllowed(data.hostname, request) || (action && data.action !== action)) {
    console.warn("[turnstile] hostname or action mismatch");
    return { status: "retry" };
  }
  return { status: "ok" };
}
