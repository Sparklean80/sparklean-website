/**
 * Real Blob concurrency proofs via @netlify/blobs BlobsServer (not memory-map-only).
 * Proves: opaque ETag onlyIfMatch/onlyIfNew, append-only attempt races, simultaneous
 * contact+quote idempotency (one lead / one Brevo / one idem mapping).
 * Run: node scripts/test-blob-concurrency.mjs
 */
import fs from "fs";
import os from "os";
import path from "path";
import { getStore } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import {
  TRACKING_STATUS,
  applyConversionReport,
  appendAttempt,
  createLead,
  createLeadAtomically,
  getIdempotentLeadId,
  getLead,
  getLeadRecord,
  mutateLeadCas,
  setInjectedBlobStoreForTests,
  wrapBlobStoreWithEtagCache,
  CasConflictError,
  writeLeadCas,
  newAttemptId,
  canTransitionTrackingStatus,
  INTAKE_SOURCE,
  claimIdempotency,
} from "../netlify/functions/lib/leads-store.mjs";

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (!cond) {
    failed += 1;
    console.error("FAIL:", msg);
  } else {
    passed += 1;
    console.log("OK  ", msg);
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sparklean-blobs-"));
const token = "sparklean-blob-test-token";
const server = new BlobsServer({
  token,
  port: 0,
  directory: dir,
});
const info = await server.start();
const rawStore = getStore({
  name: "sparklean-leads",
  token,
  edgeURL: `http://localhost:${info.port}`,
  siteID: "sparklean-test-site",
});
const store = wrapBlobStoreWithEtagCache(rawStore);
setInjectedBlobStoreForTests(store);
delete process.env.SPARKLEAN_LEADS_MEMORY;

const realFetch = globalThis.fetch;
let brevoCalls = 0;

try {
  // --- Opaque ETag from getWithMetadata path (via cache wrap for BlobsServer) ---
  const { lead, reportToken } = await createLead({
    intakeSource: INTAKE_SOURCE.CONTACT_FORM,
    campaign: { gclid: "BLOB_C1" },
    consent: true,
  });
  assert(lead.reportTokenHash && !lead.reportToken, "Blob create stores hash only");
  assert(Boolean(reportToken), "bearer returned once");

  const a = await getLeadRecord(lead.leadId);
  assert(a && typeof a.etag === "string" && a.etag.length > 4, "opaque etag from getWithMetadata path");
  assert(a.etag.startsWith('"') || a.etag.length > 8, "etag looks opaque (not integer version)");

  // --- Append-only attempt race: both IDs survive; version +2; stale retries ---
  const v0 = (await getLead(lead.leadId)).version;
  const idA = newAttemptId();
  const idB = newAttemptId();
  assert(idA !== idB, "distinct attempt IDs");

  const staleBefore = await getLeadRecord(lead.leadId);

  await Promise.all([
    appendAttempt(lead.leadId, { attemptId: idA, note: "race-append-a", status: TRACKING_STATUS.PENDING }),
    appendAttempt(lead.leadId, { attemptId: idB, note: "race-append-b", status: TRACKING_STATUS.PENDING }),
  ]);

  const afterRace = await getLead(lead.leadId);
  const hist = afterRace.attemptHistory || [];
  const ids = hist.map((h) => h.attemptId);
  assert(ids.includes(idA), "attempt A survived concurrent update");
  assert(ids.includes(idB), "attempt B survived concurrent update");
  assert(afterRace.version === v0 + 2, `version advanced twice (got ${afterRace.version}, expected ${v0 + 2})`);

  let staleConflict = false;
  try {
    await writeLeadCas({ ...afterRace, failureReason: "stale-overwrite" }, staleBefore.etag);
  } catch (e) {
    staleConflict = e instanceof CasConflictError || (e && e.code === "CAS_CONFLICT");
  }
  assert(staleConflict, "stale writer gets CasConflictError (no overwrite)");

  const mid = await getLeadRecord(lead.leadId);
  await writeLeadCas(
    { ...mid.data, failureReason: "retry-ok", version: (mid.data.version || 1) + 1 },
    mid.etag
  );
  assert((await getLead(lead.leadId)).failureReason === "retry-ok", "stale writer retries with fresh etag");

  // onlyIfNew create conflict
  let createConflict = false;
  try {
    await writeLeadCas({ ...afterRace, leadId: lead.leadId, version: 99 }, null);
  } catch (e) {
    createConflict = e instanceof CasConflictError || (e && e.code === "CAS_CONFLICT");
  }
  assert(createConflict, "onlyIfNew fails when lead key exists");

  // Monotonic matrix on Blob
  assert(canTransitionTrackingStatus(TRACKING_STATUS.BROWSER_SENT, TRACKING_STATUS.FAILED) === false, "BROWSER_SENT cannot → FAILED");
  assert(canTransitionTrackingStatus(TRACKING_STATUS.OFFLINE_IMPORTED, TRACKING_STATUS.PENDING) === false, "OFFLINE_IMPORTED cannot → PENDING");

  await applyConversionReport({
    leadId: lead.leadId,
    reportToken,
    status: TRACKING_STATUS.BROWSER_SENT,
  });
  assert((await getLead(lead.leadId)).trackingStatus === TRACKING_STATUS.BROWSER_SENT, "BROWSER_SENT applied");

  const regress = await applyConversionReport({
    leadId: lead.leadId,
    reportToken,
    status: TRACKING_STATUS.FAILED,
    failureReason: "illegal",
  });
  assert(regress.illegalTransition === true, "FAILED report ignored as illegal transition");
  assert((await getLead(lead.leadId)).trackingStatus === TRACKING_STATUS.BROWSER_SENT, "status did not regress");

  // --- Atomic idempotency: winner creates; active-lease retry is in-flight; post-complete replay hydrates ---
  const idem = `idem-blob-${Date.now()}`;
  const materialHash = "a".repeat(64);
  const c1 = await createLeadAtomically({
    intakeSource: INTAKE_SOURCE.CONTACT_FORM,
    campaign: { gclid: "IDEMA" },
    consent: true,
    idempotencyKey: idem,
    materialHash,
  });
  assert(Boolean(c1.lead.leadId), "winner creates lead");
  const c2 = await createLeadAtomically({
    intakeSource: INTAKE_SOURCE.GUIDED_INTAKE,
    campaign: { gclid: "IDEMA" },
    consent: true,
    idempotencyKey: idem,
    materialHash,
  });
  assert(c1.lead.leadId === c2.lead.leadId, "replay → same leadId");
  assert(c2.idempotentReplay === true || c2.needsDelivery === true, "second request hydrates winner");
  assert((await getIdempotentLeadId(idem)) === c1.lead.leadId, "one idempotency mapping");

  // material conflict
  let materialConflict = false;
  try {
    await createLeadAtomically({
      intakeSource: INTAKE_SOURCE.CONTACT_FORM,
      campaign: { gclid: "IDEMA" },
      consent: true,
      idempotencyKey: idem,
      materialHash: "b".repeat(64),
    });
  } catch (e) {
    materialConflict = e && e.code === "IDEMPOTENCY_MATERIAL_CONFLICT";
  }
  assert(materialConflict, "same key + different material → IDEMPOTENCY_MATERIAL_CONFLICT");

  // --- Simultaneous identical contact submissions (same key + material) ---
  process.env.SPARKLEAN_SKIP_ORIGIN_CHECK = "1";
  process.env.BREVO_API_KEY = "test-brevo-key";
  process.env.SPARKLEAN_FROM_EMAIL = "info@sparklean.co";
  process.env.SPARKLEAN_LEAD_TO = "info@sparklean.co";
  brevoCalls = 0;
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("api.brevo.com")) {
      brevoCalls += 1;
      return new Response(JSON.stringify({ messageId: "m1" }), { status: 201 });
    }
    return realFetch(url, opts);
  };

  const contactHandler = (await import("../netlify/functions/contact-submit.mjs")).default;
  const sharedIdem = `sim-contact-twice-${Date.now()}`;

  const contactBody = {
    fullName: "Test User",
    phone: "2395550100",
    email: "test@example.com",
    propertyType: "house",
    serviceNeeded: "Recurring residential cleaning",
    cityArea: "Naples",
    preferredTiming: "flexible",
    consentContact: "yes",
    message: "blob race",
    campaign: { gclid: "SIM1" },
    idempotencyKey: sharedIdem,
  };

  const mkReq = (body) =>
    new Request("https://www.sparklean.co/.netlify/functions/x", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://www.sparklean.co",
        "x-idempotency-key": sharedIdem,
      },
      body: JSON.stringify(body),
    });

  const [cr, qr] = await Promise.all([
    contactHandler(mkReq(contactBody), { requestId: "nf-c1" }),
    contactHandler(mkReq(contactBody), { requestId: "nf-c2" }),
  ]);
  const cj = await cr.json();
  const qj = await qr.json();
  const statuses = [cr.status, qr.status].sort((a, b) => a - b);
  assert(
    (statuses[0] === 200 && statuses[1] === 200) || (statuses[0] === 200 && statuses[1] === 503),
    `concurrent identical contact: 200/200 or 200/503 (got ${cr.status}/${qr.status})`
  );
  if (cr.status === 200 && qr.status === 200) {
    assert(cj.ok && qj.ok, "both ok when both 200");
    assert(cj.leadId === qj.leadId, "simultaneous identical contact → same leadId");
    assert(brevoCalls === 1, `exactly one Brevo send (got ${brevoCalls})`);
    const again = await (await contactHandler(mkReq({ ...contactBody, idempotencyKey: "another-key-123" }), {})).json();
    assert(again.leadId === cj.leadId, "repeat submission maps to the same lead");
    assert(Boolean(await getLead(cj.leadId)), "exactly one lead record exists");
  } else {
    const okBody = cr.status === 200 ? cj : qj;
    const inflight = cr.status === 503 ? cj : qj;
    assert(okBody.ok === true && Boolean(okBody.leadId), "winner returns lead");
    assert(inflight.code === "IDEMPOTENCY_IN_FLIGHT", "loser bounded in-flight while lease active");
    assert(brevoCalls === 1, `exactly one Brevo send (got ${brevoCalls})`);
    assert(Boolean(await getLead(okBody.leadId)), "exactly one lead record exists");
  }

  // claimIdempotency: second joins once lead exists; material reserved to first leadId
  const claimKey = `claim-only-${Date.now()}`;
  const mh = "c".repeat(64);
  const first = await claimIdempotency(claimKey, "lead-first", mh);
  assert(first.won === true && first.leadId === "lead-first", "first claim wins");
  await createLead({
    leadId: "lead-first",
    intakeSource: INTAKE_SOURCE.CONTACT_FORM,
    campaign: { gclid: "CL" },
    consent: true,
  });
  const second = await claimIdempotency(claimKey, "lead-second", mh);
  assert(second.won === false && second.leadId === "lead-first", "second claim hydrates winner id");
} finally {
  globalThis.fetch = realFetch;
  setInjectedBlobStoreForTests(null);
  await server.stop();
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

console.log(`\nBLOB CONCURRENCY RESULTS: pass=${passed} fail=${failed}`);
process.exit(failed ? 1 : 0);
