import type { NextRequest } from "next/server";
import { db, IS_TEST_VISIT } from "@/lib/db";
import { parkToday, TEST_VISIT_MARKER } from "@/lib/park";
import { visitStats } from "@/lib/traffic";
import {
  allowAttempt, credentials, endSession, passwordHash, privateJson, sameOrigin, sameSecret,
  sessionSeconds, startSession,
} from "@/lib/organizer";
import { boundedPayload } from "@/lib/submission";
import { checkBrowser } from "@/lib/bots";

const PAGE_SIZE = 20;

export async function GET(req: NextRequest) {
  const seconds = await sessionSeconds(req);
  if (!seconds) return privateJson({ access: credentials() ? "login" : "unavailable" });
  const q = await db();
  const params = req.nextUrl.searchParams;
  const view = params.get("view");
  const [totals] = await q(`select
    count(*) filter (where not (${IS_TEST_VISIT}))::int as reports,
    count(*) filter (where ${IS_TEST_VISIT})::int as tests,
    (select count(*)::int from feedback) as feedback from entries`, [TEST_VISIT_MARKER]);
  if (view === "activity") {
    return privateJson({ access: "granted", seconds, totals, view, today: parkToday(), rows: await visitStats(q) });
  }
  const tab = view === "feedback" ? "feedback" : "reports";
  const rowCount = Number(totals[tab]) + (tab === "reports" ? Number(totals.tests) : 0);
  const pages = Math.max(1, Math.ceil(rowCount / PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
  const slice = [PAGE_SIZE, (page - 1) * PAGE_SIZE];
  const rows = view === "feedback"
    ? await q(`select id::text, created_at, category, message, email
        from feedback order by created_at desc, feedback.id desc limit $1 offset $2`, slice)
    : await q(`select id::text, created_at, visit_date::text, start_time, end_time, people,
        people_with_dogs, dogs, notes, name, email, phone, flags, distance_m,
        (select count(*)::int from entry_photos where entry_id = entries.id) as photos,
        case when ${IS_TEST_VISIT} then 0 else
          (select count(public_id)::int from entry_photos where entry_id = entries.id) end as shared,
        ${IS_TEST_VISIT} as is_test
        from entries order by visit_date desc, start_time desc, entries.id desc limit $2 offset $3`,
      [TEST_VISIT_MARKER, ...slice]);
  return privateJson({ access: "granted", seconds, totals, view: tab, page, pages, rows });
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return privateJson({ error: "Open this page on the park website." }, 403);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return privateJson({ error: "Invalid request." }, 415);
  const blocked = await checkBrowser();
  if (blocked) return blocked;
  let body;
  try {
    body = await boundedPayload(req, 4096).json();
  } catch {
    return privateJson({ error: "Invalid request." }, 400);
  }
  const password = body?.password;
  if (typeof password !== "string" || !password || password.length > 256)
    return privateJson({ error: "Enter your password." }, 400);

  const q = await db();
  if (!await allowAttempt(q, req))
    return privateJson({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  const account = credentials();
  if (!account) return privateJson({ error: "Sign-in is unavailable." }, 503);
  const hash = await passwordHash(password, account.salt);
  if (!sameSecret(hash, account.hash))
    return privateJson({ error: "Incorrect password. Please try again." }, 401);
  return startSession(q, req);
}

export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req)) return privateJson({ error: "Invalid origin." }, 403);
  return endSession(req);
}
