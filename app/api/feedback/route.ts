import { after } from "next/server";
import { alertFeedback } from "@/lib/alerts";
import { db, FINAL_ENTRIES, IS_TEST_VISIT } from "@/lib/db";
import { checkBrowser } from "@/lib/bots";
import { recordAfter } from "@/lib/monitor";
import { FEEDBACK_TYPES, LIMITS, parkToday, REVIEW_REQUEST, TEST_VISIT_MARKER } from "@/lib/park";
import { boundedPayload, ipHashFor } from "@/lib/submission";
import { visitInfo } from "@/lib/traffic";

const REPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  function bad(error: string, status = 400) {
    if (status !== 403 && status !== 415) recordAfter(req, status === 429 ? "feedback_limit" : "feedback_rejected");
    return Response.json({ error }, { status });
  }

  if (req.headers.get("sec-fetch-site") === "cross-site") return bad("Open the feedback form to send a message.", 403);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return bad("Send feedback as JSON.", 415);
  const blocked = await checkBrowser(req);
  if (blocked) return blocked;
  let body;
  try {
    body = await boundedPayload(req, 12_000).json();
  } catch (error) {
    return bad("We couldn’t read that message.", error instanceof RangeError ? 413 : 400);
  }
  const reportId = body?.reportId;
  const reviewing = reportId !== undefined;
  if (reviewing && (typeof reportId !== "string" || !REPORT_ID.test(reportId)))
    return bad("Choose a public report to ask for a review.");
  const category = reviewing ? REVIEW_REQUEST : body?.category;
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!reviewing && !FEEDBACK_TYPES.includes(category)) return bad("Choose a type of feedback.");
  if (!message || message.length > LIMITS.feedback || message.includes("\0"))
    return bad(`Enter a message up to ${LIMITS.feedback} characters long.`);
  if (email && (email.length > 200 || email.includes("\0") || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
    return bad("Check your email address or leave it blank.");

  const q = await db();
  const hash = ipHashFor(req);
  const [result] = await q(
    `with target as (
       select id from ${FINAL_ENTRIES}
       where public_report_id = $7::uuid and visit_date <= $8::date and not (${IS_TEST_VISIT})
     ), saved as (
       insert into feedback (category, message, email, ip_hash, site_visit_id, report_entry_id)
       select $2, $3, $4, $5::text, $6::uuid, (select id from target)
       where ($7::uuid is null or exists (select 1 from target))
         and ($5::text is null or (select count(*) from feedback
           where ip_hash = $5 and created_at > now() - interval '1 hour') < 10)
       returning id
     )
     select exists (select 1 from target) as found, (select id::text from saved) as saved`,
    [TEST_VISIT_MARKER, category, message, email || null, hash, visitInfo(body.visit)?.id ?? null,
      reportId ?? null, parkToday()],
  );
  if (reviewing && !result.found) return bad("This report is no longer available.", 404);
  if (!result.saved) return bad("Too many messages in the past hour. Please try again later.", 429);
  after(() => alertFeedback(String(result.saved), category, message, !!email));
  return Response.json({ ok: true }, { status: 201 });
}
