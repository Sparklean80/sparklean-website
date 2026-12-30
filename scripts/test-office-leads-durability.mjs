/**
 * Proves a queued Office lead survives a process restart and a redeploy.
 * Uses the real @netlify/blobs server on disk. Each phase runs in its own
 * process, and the second phase runs from a separate copy of the functions.
 * Run: node scripts/test-office-leads-durability.mjs
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { getStore, setEnvironmentContext } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";

const here = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(here), "..");
const TOKEN = "durability-test-token";

async function phase(name, fnDir, blobPort) {
  const real = globalThis.fetch;
  const edgeURL = `http://localhost:${blobPort}`;
  globalThis.fetch = async (url, o) => {
    if (String(url).includes("api.brevo.com")) return new Response("{}", { status: 500 });
    // The local emulator leaves keys encoded on Windows. Real Netlify returns them decoded.
    const u = new URL(String(url));
    if (process.platform === "win32" && u.origin === edgeURL && u.searchParams.has("prefix")) {
      const prefix = u.searchParams.get("prefix");
      u.searchParams.delete("prefix");
      const page = await (await real(u, o)).json();
      page.blobs = page.blobs.map((b) => ({ ...b, key: decodeURIComponent(b.key) })).filter((b) => b.key.startsWith(prefix));
      return Response.json(page);
    }
    return real(url, o);
  };
  console.log = console.warn = console.error = () => {};
  // Same context Netlify gives a function, so the production getStore() path runs.
  setEnvironmentContext({ siteID: "durability-site", token: TOKEN, edgeURL, uncachedEdgeURL: edgeURL, deployID: `deploy-${name}` });
  const imp = (f) => import(pathToFileURL(path.join(fnDir, f)).href);
  const store = await imp("lib/leads-store.mjs");
  const office = await imp("lib/office-leads.mjs");
  if (name === "submit") {
    const mod = await imp("contact-submit.mjs");
    const res = await mod.default(
      new Request("https://www.sparklean.co/api/contact-submit", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://www.sparklean.co" },
        body: JSON.stringify({
          fullName: "Jane Smith", phone: "2395550100", email: "jane@example.com", propertyType: "condo",
          serviceNeeded: "Deep cleaning", cityArea: "Naples", preferredTiming: "asap", consentContact: "yes",
          message: "Need a deep clean before guests arrive.", elapsedMs: 45000,
        }),
      }),
      { ip: "10.1.0.1" }
    );
    process.stdout.write(JSON.stringify(await res.json()));
  } else {
    const before = await office.listQueuedOfficeLeads();
    store.setStoreClockForTests(Date.now() + 10 * 60000);
    const result = await office.retryOfficeLeads();
    process.stdout.write(JSON.stringify({ before, result, after: await office.listQueuedOfficeLeads() }));
  }
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sparklean-office-leads-"));
  const blobDir = path.join(tmp, "blobs");
  const copy = path.join(root, "netlify", `.redeploy-${process.pid}`);
  let up = false;
  const received = [];
  const api = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push(JSON.parse(body));
      res.writeHead(up ? 201 : 503, { "content-type": "application/json" });
      res.end(JSON.stringify(up ? { ok: true, lead_id: "abc" } : { error: "down" }));
    });
  });
  await new Promise((r) => api.listen(0, "127.0.0.1", r));
  const env = {
    ...process.env,
    BREVO_API_KEY: "test-key",
    SPARKLEAN_OFFICE_API_URL: `http://127.0.0.1:${api.address().port}`,
    SPARKLEAN_OFFICE_LEADS_SECRET: "test-only-office-leads-secret-0123456789",
  };
  for (const k of ["SPARKLEAN_LEADS_MEMORY", "OPENAI_API_KEY", "SPARKLEAN_SLACK_WEBHOOK_URL", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "SPARKLEAN_REVIEW_KEY"]) delete env[k];

  const run = async (name, dir) => {
    const server = new BlobsServer({ token: TOKEN, port: 0, directory: blobDir });
    const { port } = await server.start();
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [here, name, dir, String(port)], { env });
      const edgeURL = `http://localhost:${port}`;
      const site = await getStore({ name: "sparklean-leads", token: TOKEN, edgeURL, siteID: "durability-site" }).list();
      return { out: JSON.parse(stdout), stored: site.blobs.filter((b) => decodeURIComponent(b.key).startsWith("guard:office:")).length };
    } finally {
      await server.stop();
    }
  };

  try {
    // Office and email are both down when the visitor submits.
    const first = await run("submit", path.join(root, "netlify", "functions"));
    assert.ok(first.out.ok && first.out.leadId);
    assert.equal(first.stored, 1, "queued in the site-wide store");

    // New process, new deploy id, separate copy of the code.
    fs.cpSync(path.join(root, "netlify", "functions"), copy, { recursive: true });
    up = true;
    const second = await run("retry", copy);
    assert.equal(second.out.before.length, 1);
    assert.equal(second.out.before[0].id, first.out.leadId);
    assert.equal(second.out.before[0].emailFailed, true);
    assert.equal(second.out.result.delivered, 1);
    assert.equal(second.stored, 0);
    assert.deepEqual(received[1], received[0]);
    console.log("office leads durability: all checks passed");
  } finally {
    api.close();
    fs.rmSync(copy, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[2]) await phase(...process.argv.slice(2));
else await main();
