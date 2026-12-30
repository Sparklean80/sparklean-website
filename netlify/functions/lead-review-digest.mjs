/** Daily cleanup, plus one short notice when new messages are waiting for review. */
import { REVIEW_URL, listHeld, purgeExpired, reviewKey, sendMail } from "./lib/lead-guard.mjs";

export default async () => {
  const removed = await purgeExpired();
  const held = reviewKey() ? await listHeld() : [];
  const fresh = held.filter((d) => Date.now() - Date.parse(d.createdAt) < 24 * 60 * 60 * 1000).length;
  if (fresh) {
    await sendMail({
      subject: `Sparklean review list: ${held.length} held ${held.length === 1 ? "message" : "messages"}`,
      text: `${fresh} new form ${fresh === 1 ? "submission was" : "submissions were"} held for review in the last day.\n\nOpen the review list: ${REVIEW_URL}\n`,
    });
  }
  console.log("[lead-review-digest]", { removed, held: held.length, fresh });
  return new Response(null, { status: 204 });
};

export const config = { schedule: "0 13 * * *" };
