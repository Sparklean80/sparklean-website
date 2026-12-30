/**
 * /lead-review — protected list of held form submissions.
 * Sign in with SPARKLEAN_REVIEW_KEY (16+ characters). Closed when unset.
 */
import { randomBytes } from "crypto";
import { escapeLeadHtml as esc } from "./lib/lead-email-html.mjs";
import { listHeld, loginAttemptAllowed, requestIp, resolveHeld, reviewKey, sendMail, signSession } from "./lib/lead-guard.mjs";
import { hashToken, timingSafeEqualString } from "./lib/request-guard.mjs";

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

function page(inner, status = 200) {
  const nonce = randomBytes(12).toString("base64");
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Review list · Sparklean</title>
<style nonce="${nonce}">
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
      "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    }),
  });
}

const redirect = (to, extra = {}) => new Response(null, { status: 303, headers: headers({ Location: to, ...extra }) });

function signedIn(request) {
  const m = (request.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([a-f0-9]+)`));
  if (!m || Number(m[1]) < Date.now()) return false;
  return timingSafeEqualString(`${m[1]}.${m[2]}`, signSession(m[1]));
}

const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/lead-review; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function loginPage(msg = "", status = 200) {
  return page(
    `<h1>Review list</h1>${msg ? `<p class="note" role="alert">${esc(msg)}</p>` : ""}
<form method="post" action="/lead-review"><input type="hidden" name="action" value="login">
<label for="key">Access key</label><input id="key" name="key" type="password" autocomplete="current-password" required>
<button class="primary">Open review list</button></form>`,
    status
  );
}

const NOTES = {
  released: "Sent to your inbox.",
  dismissed: "Removed from the list.",
  gone: "That message was already handled.",
  failed: "The email could not be sent. The message is still in the list.",
};

function when(iso) {
  return new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
}

function card(d) {
  const tel = String(d.phone || "").replace(/[^\d+]/g, "");
  return `<article class="card"><h2>${esc(d.name)}</h2>
<div class="muted">${esc(when(d.createdAt))} · ${d.form === "quote" ? "Guided quote" : "Contact form"}</div>
<div>${(d.reasons || []).map((r) => `<span class="tag">${esc(r)}</span>`).join("")}</div>
<dl><dt>Contact</dt><dd><a href="tel:${esc(tel)}">${esc(d.phone)}</a> · <a href="mailto:${esc(encodeURIComponent(d.email))}">${esc(d.email)}</a></dd>
<dt>Request</dt><dd>${esc(d.summary)}</dd>
${(d.details || []).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
<form class="row" method="post" action="/lead-review"><input type="hidden" name="id" value="${esc(d.id)}">
<button class="primary" name="action" value="release">Send to inbox</button><button name="action" value="dismiss">Remove</button></form></article>`;
}

export default async (request, context) => {
  const key = reviewKey();
  if (!key) return page("<h1>Review list</h1><p>The review list is not set up yet.</p>", 503);
  const url = new URL(request.url);

  if (request.method === "POST") {
    const origin = request.headers.get("origin");
    if (origin) {
      let host = "";
      try {
        host = new URL(origin).host;
      } catch {
        /* refused below */
      }
      if (host !== url.host && host !== request.headers.get("host")) return page("<p>Request refused.</p>", 403);
    }
    const raw = await request.text();
    if (raw.length > 4000) return page("<p>Request refused.</p>", 413);
    const f = new URLSearchParams(raw);
    const action = f.get("action");

    if (action === "login") {
      if (!(await loginAttemptAllowed(requestIp(request, context)))) return loginPage("Too many attempts. Please try again later.", 429);
      if (!timingSafeEqualString(hashToken((f.get("key") || "").trim()), hashToken(key))) return loginPage("That access key is not correct.", 401);
      return redirect("/lead-review", { "Set-Cookie": cookie(signSession(Date.now() + SESSION_MS), SESSION_MS / 1000) });
    }
    if (action === "logout") return redirect("/lead-review", { "Set-Cookie": cookie("", 0) });
    if (!signedIn(request)) return loginPage("Please sign in again.", 401);

    if (action === "dismiss") return redirect(`/lead-review?n=${(await resolveHeld(f.get("id"), "dismissed")) ? "dismissed" : "gone"}`);
    if (action === "release") {
      const claim = await resolveHeld(f.get("id"), "released");
      if (!claim) return redirect("/lead-review?n=gone");
      try {
        await sendMail(claim.item.mail);
      } catch {
        await claim.restore();
        return redirect("/lead-review?n=failed");
      }
      return redirect("/lead-review?n=released");
    }
    return redirect("/lead-review");
  }

  if (request.method !== "GET") return new Response(null, { status: 405, headers: headers() });
  if (!signedIn(request)) return loginPage();

  const items = await listHeld();
  const note = Object.hasOwn(NOTES, url.searchParams.get("n") || "") ? NOTES[url.searchParams.get("n")] : "";
  return page(`<h1>Review list</h1>
<p class="muted">These form submissions were held for a second look. They were not emailed and did not count as ad conversions. Messages are deleted after 30 days.</p>
${note ? `<p class="note" role="status">${esc(note)}</p>` : ""}
${items.length ? items.map(card).join("") : "<p>Nothing is waiting for review.</p>"}
<form method="post" action="/lead-review"><button name="action" value="logout">Sign out</button></form>`);
};

export const config = { path: "/lead-review" };
