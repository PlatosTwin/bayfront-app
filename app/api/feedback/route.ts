import { after } from "next/server";
import { alertFeedback } from "@/lib/alerts";
import { db } from "@/lib/db";
import { checkBrowser } from "@/lib/bots";
import { recordAfter } from "@/lib/monitor";
import { FEEDBACK_TYPES, LIMITS } from "@/lib/park";
import { boundedPayload, ipHashFor } from "@/lib/submission";
import { visitInfo } from "@/lib/traffic";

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
  const category = body?.category;
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (!FEEDBACK_TYPES.includes(category)) return bad("Choose a type of feedback.");
  if (!message || message.length > LIMITS.feedback || message.includes("\0"))
    return bad(`Enter a message up to ${LIMITS.feedback} characters long.`);
  if (email && (email.length > 200 || email.includes("\0") || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
    return bad("Check your email address or leave it blank.");

  const q = await db();
  const hash = ipHashFor(req);
  const rows = await q(
    `insert into feedback (category, message, email, ip_hash, site_visit_id)
     select $1, $2, $3, $4::text, $5::uuid
     where $4::text is null or (select count(*) from feedback
       where ip_hash = $4 and created_at > now() - interval '1 hour') < 10
     returning id`,
    [category, message, email || null, hash, visitInfo(body.visit)?.id ?? null],
  );
  if (!rows.length) return bad("Too many messages in the past hour. Please try again later.", 429);
  after(() => alertFeedback(category, message, !!email));
  return Response.json({ ok: true }, { status: 201 });
}
