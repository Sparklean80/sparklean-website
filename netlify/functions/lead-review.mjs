/**
 * /lead-review — protected list of held form submissions.
 * Sign in with SPARKLEAN_REVIEW_KEY (16+ characters). Closed when unset.
 * The key is accepted only in a form POST. Every action needs a valid session,
 * a same-site Origin, and a token issued for that session.
 */
import { randomBytes } from "crypto";
import { escapeLeadHtml as esc } from "./lib/lead-email-html.mjs";
import { listHeld, loginAttemptAllowed, requestIp, resolveHeld, reviewActionToken, reviewKey, sendMail, signSession } from "./lib/lead-guard.mjs";
import { hashToken, timingSafeEqualString } from "./lib/request-guard.mjs";
import {
  deliverOfficeLead,
  listQueuedOfficeLeads,
  markOfficeLeadEmailFailed,
  officeHasLead,
  officeLeadsConfig,
  queuedLeadProblem,
  queuedLeadRows,
  removeQueuedOfficeLead,
  retryQueuedOfficeLead,
  withOfficeNotice,
} from "./lib/office-leads.mjs";

const COOKIE = "sl_review";
const SESSION_MS = 12 * 60 * 60 * 1000;

function headers(extra = {}) {
  return {
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    ...extra,
  };
}

function page(inner, status = 200, cleanPath = "") {
  const nonce = randomBytes(12).toString("base64");
  const cleaner = cleanPath ? `<script nonce="${nonce}">history.replaceState(null,"",${JSON.stringify(cleanPath)});</script>` : "";
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Review list · Sparklean</title>
${cleaner}<style nonce="${nonce}">
body{margin:0;background:#121110;color:#f4f0e8;font:16px/1.55 system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:32px 18px 60px}
h1{font:400 28px Georgia,serif;color:#d4bf96;margin:0 0 8px}
h2{font-size:18px;margin:0}
.muted{color:#b5aea2;font-size:14px}
.card{border:1px solid #3a342a;background:#1b1916;border-radius:6px;padding:18px;margin:18px 0}
.tag{display:inline-block;border:1px solid #6b5c40;color:#e2cfa6;border-radius:12px;padding:1px 10px;margin:6px 6px 0 0;font-size:13px}
dl{margin:14px 0}dt{color:#b5aea2;font-size:13px;margin-top:8px}dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
a{color:#e2cfa6}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
button{font:inherit;padding:10px 18px;border-radius:4px;border:1px solid #b8a47a;background:transparent;color:#e2cfa6;cursor:pointer}
button.primary{background:#c9b183;color:#16130e}
input{font:inherit;padding:10px;width:100%;box-sizing:border-box;margin:8px 0 14px;background:#0d0c0b;color:#f4f0e8;border:1px solid #6b5c40;border-radius:4px}
.note{border-left:3px solid #c9b183;padding:8px 12px;background:#1f1c17}
</style></head><body><main>${inner}</main></body></html>`;
  return new Response(html, {
    status,
    headers: headers({
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    }),
  });
}

const redirect = (to, extra = {}) => new Response(null, { status: 303, headers: headers({ Location: to, ...extra }) });

/** Absolute review URL. Relative Location values can keep the original query and loop. */
function reviewLocation(url, notice = "") {
  const dest = new URL("/lead-review", url.origin);
  if (notice && Object.hasOwn(NOTES, notice)) dest.searchParams.set("n", notice);
  return dest.toString();
}

/** Clean path for the address bar. Extra query keys are ignored; a live redirect would keep them and loop. */
function cleanReviewPath(searchParams) {
  const keys = [...searchParams.keys()];
  if (!keys.length) return "";
  const notices = searchParams.getAll("n");
  const notice = notices.length === 1 ? notices[0] : "";
  if (keys.length === 1 && keys[0] === "n" && Object.hasOwn(NOTES, notice)) return "";
  if (Object.hasOwn(NOTES, notice) && notices.length === 1) return `/lead-review?n=${notice}`;
  return "/lead-review";
}

const refused = (status = 403) => page('<p>Request refused. <a href="/lead-review">Open the review list again</a>.</p>', status);

/** Returns the session value, or "" when the visitor is not signed in. */
function session(request) {
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=((\\d{13})-[a-f0-9]{32})\\.([a-f0-9]{64})(?:;|$)`));
  if (!m || Number(m[2]) < Date.now()) return "";
  const value = `${m[1]}.${m[3]}`;
  return timingSafeEqualString(value, signSession(m[1])) ? value : "";
}

function sameSite(request, url) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  try {
    const origin = new URL(request.headers.get("origin") || "");
    const local = origin.hostname === "127.0.0.1" || origin.hostname === "localhost";
    return origin.host === url.host && (origin.protocol === "https:" || (local && origin.protocol === "http:"));
  } catch {
    return false;
  }
}

const actionForm = (cls, token, inner) =>
  `<form${cls ? ` class="${cls}"` : ""} method="post" action="/lead-review"><input type="hidden" name="token" value="${token}">${inner}</form>`;

const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/lead-review; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function loginPage(msg = "", status = 200, cleanPath = "") {
  return page(
    `<h1>Review list</h1>${msg ? `<p class="note" role="alert">${esc(msg)}</p>` : ""}
<form method="post" action="/lead-review"><input type="hidden" name="action" value="login">
<label for="key">Access key</label><input id="key" name="key" type="password" autocomplete="current-password" required>
<button class="primary">Open review list</button></form>`,
    status,
    cleanPath
  );
}

const NOTES = {
  released: "Sent to your inbox.",
  office: "Added to Sparklean Office and sent to your inbox.",
  queued: "Sent to your inbox. It will be added to Sparklean Office automatically once Office responds.",
  officeonly: "Added to Sparklean Office. The notification email could not be sent.",
  queuedonly: "The email could not be sent. This request will be added to Sparklean Office automatically once Office responds.",
  retried: "Added to Sparklean Office.",
  retryfailed: "Office still could not take this lead. It is kept here.",
  retryoff: "The Office connection is switched off. The lead is kept here.",
  dismissed: "Removed from the list.",
  gone: "That message was already handled.",
  failed: "The email could not be sent. The message is still in the list.",
};

function when(iso) {
  return new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
}

function card(d, token) {
  const tel = String(d.phone || "").replace(/[^\d+]/g, "");
  return `<article class="card"><h2>${esc(d.name)}</h2>
<div class="muted">${esc(when(d.createdAt))} · ${d.form === "quote" ? "Guided quote" : "Contact form"}</div>
<div>${(d.reasons || []).map((r) => `<span class="tag">${esc(r)}</span>`).join("")}</div>
<dl><dt>Contact</dt><dd><a href="tel:${esc(tel)}">${esc(d.phone)}</a> · <a href="mailto:${esc(encodeURIComponent(d.email))}">${esc(d.email)}</a></dd>
<dt>Request</dt><dd>${esc(d.summary)}</dd>
${(d.details || []).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
${actionForm("row", token, `<input type="hidden" name="id" value="${esc(d.id)}">
<button class="primary" name="action" value="release">${d.officeLead && officeLeadsConfig() ? "Add to Office" : "Send to inbox"}</button><button name="action" value="dismiss">Remove</button>`)}</article>`;
}

function queuedCard(d, on, token) {
  const state = d.expired ? "Automatic retries ended after 30 days" : d.stopped ? "Automatic retries stopped" : "Retrying automatically";
  const [, ...rows] = queuedLeadRows(d.payload);
  return `<article class="card"><h2>${esc(d.payload.full_name)}</h2>
<div class="muted">${esc(when(d.payload.submitted_at))} · ${esc(d.attempts || 0)} ${d.attempts === 1 ? "attempt" : "attempts"}</div>
<div><span class="tag">${esc(state)}</span>${d.emailFailed ? '<span class="tag">No notification email was sent</span>' : ""}</div>
<p>${esc(queuedLeadProblem(d))}</p>
<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
${actionForm("row", token, `<input type="hidden" name="id" value="${esc(d.id)}">
${on ? '<button class="primary" name="action" value="retry">Retry now</button>' : ""}${d.stopped ? '<button name="action" value="discard">Remove</button>' : ""}`)}</article>`;
}

function queuedSection(list, token) {
  if (!list.length) return "";
  const on = Boolean(officeLeadsConfig());
  return `<h2>Not yet in Sparklean Office (${list.length})</h2>
<p class="muted">${on ? "Retrying is safe. Office saves each request once." : "The Office connection is switched off. These requests are kept until it is back on."}</p>
${list.map((d) => queuedCard(d, on, token)).join("")}<h2>Held for review</h2>`;
}

export default async (request, context) => {
  try {
    return await handle(request, context);
  } catch {
    // Fixed text only, so nothing from the request or configuration is logged.
    console.error("[lead-review] request failed");
    return page('<p>Something went wrong. <a href="/lead-review">Try again</a>.</p>', 500);
  }
};

async function handle(request, context) {
  const key = reviewKey();
  if (!key) return page("<h1>Review list</h1><p>The review list is not set up yet.</p>", 503);
  const url = new URL(request.url);

  if (request.method === "POST") {
    if (!sameSite(request, url) || url.search) return refused();
    const raw = await request.text();
    if (raw.length > 4000) return page("<p>Request refused.</p>", 413);
    const f = new URLSearchParams(raw);
    const action = f.get("action");

    if (action === "login") {
      if (!(await loginAttemptAllowed(requestIp(request, context)))) return loginPage("Too many attempts. Please try again later.", 429);
      if (!timingSafeEqualString(hashToken((f.get("key") || "").trim()), hashToken(key))) return loginPage("That access key is not correct.", 401);
      const id = `${Date.now() + SESSION_MS}-${randomBytes(16).toString("hex")}`;
      return redirect(reviewLocation(url), { "Set-Cookie": cookie(signSession(id), SESSION_MS / 1000) });
    }
    const current = session(request);
    if (!current) return loginPage("Please sign in again.", 401);
    if (!timingSafeEqualString(f.get("token") || "", reviewActionToken(current))) return refused();

    if (action === "logout") return redirect(reviewLocation(url), { "Set-Cookie": cookie("", 0) });
    if (action === "dismiss") return redirect(reviewLocation(url, (await resolveHeld(f.get("id"), "dismissed")) ? "dismissed" : "gone"));
    if (action === "retry") {
      const r = await retryQueuedOfficeLead(f.get("id"));
      return redirect(reviewLocation(url, { saved: "retried", failed: "retryfailed", off: "retryoff" }[r] || "gone"));
    }
    if (action === "discard") return redirect(reviewLocation(url, (await removeQueuedOfficeLead(f.get("id"))) ? "dismissed" : "gone"));
    if (action === "release") {
      const claim = await resolveHeld(f.get("id"), "released");
      if (!claim) return redirect(reviewLocation(url, "gone"));
      const officeId = `review-${claim.item.id}`;
      const office = await deliverOfficeLead(officeId, claim.item.createdAt, claim.item.officeLead);
      try {
        await sendMail(withOfficeNotice(claim.item.mail, office));
      } catch {
        await markOfficeLeadEmailFailed(officeId, office);
        if (officeHasLead(office)) return redirect(reviewLocation(url, office.state === "saved" ? "officeonly" : "queuedonly"));
        await removeQueuedOfficeLead(officeId).catch(() => {});
        await claim.restore();
        return redirect(reviewLocation(url, "failed"));
      }
      return redirect(reviewLocation(url, office.state === "saved" ? "office" : office.state === "queued" ? "queued" : "released"));
    }
    return redirect(reviewLocation(url));
  }

  if (request.method !== "GET") return new Response(null, { status: 405, headers: headers() });
  // Extra query keys are ignored. Redirecting them reattaches the original query on this host and loops.
  const cleanPath = cleanReviewPath(url.searchParams);
  const current = session(request);
  if (!current) return loginPage("", 200, cleanPath);
  const token = reviewActionToken(current);

  const items = await listHeld();
  const queued = await listQueuedOfficeLeads().catch(() => []);
  const notice = url.searchParams.getAll("n").length === 1 ? url.searchParams.get("n") : "";
  const note = Object.hasOwn(NOTES, notice || "") ? NOTES[notice] : "";
  return page(`<h1>Review list</h1>
<p class="muted">These form submissions were held for a second look. They were not emailed and did not count as ad conversions. Messages are deleted after 30 days.</p>
${note ? `<p class="note" role="status">${esc(note)}</p>` : ""}
${queuedSection(queued, token)}${items.length ? items.map((d) => card(d, token)).join("") : "<p>Nothing is waiting for review.</p>"}
${actionForm("", token, '<button name="action" value="logout">Sign out</button>')}`, 200, cleanPath);
}

export const config = { path: "/lead-review" };
