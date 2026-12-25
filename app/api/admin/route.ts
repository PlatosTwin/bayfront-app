import type { NextRequest } from "next/server";
import { db, ENTRY_IS_FINAL, FINAL_ENTRIES, IS_TEST_VISIT } from "@/lib/db";
import { INBOX_CATEGORIES, parkToday, TEST_VISIT_MARKER } from "@/lib/park";
import { actionStats, visitStats } from "@/lib/traffic";
import {
  allowAttempt, credentials, endSession, passwordHash, privateJson, sameOrigin, sameSecret,
  sessionSeconds, startSession,
} from "@/lib/organizer";
import { boundedPayload } from "@/lib/submission";
import { checkBrowser } from "@/lib/bots";

import { overview, coverage, quality } from "@/lib/insights";
import { hasRecentErrors, readHealth } from "@/lib/monitor";
import { editReport } from "@/lib/report-edit";

const PAGE_SIZE = 20;
const newestVisit = "visit_date desc, start_time desc, entries.id desc";
const reportOrder: Record<string, string> = {
  newest: newestVisit,
  oldest: "visit_date asc, start_time asc, entries.id asc",
  submitted: "created_at desc, entries.id desc",
  people: `people desc, ${newestVisit}`,
  dogs: `dogs desc, ${newestVisit}`,
};

export async function GET(req: NextRequest) {
  const seconds = await sessionSeconds(req);
  if (!seconds) return privateJson({ access: credentials() ? "login" : "unavailable" });
  const q = await db();
  const params = req.nextUrl.searchParams;
  const view = params.get("view");
  const requested = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const today = parkToday();
  const [totals] = await q(`select
    count(*) filter (where not (${IS_TEST_VISIT}))::int as reports,
    count(*) filter (where ${IS_TEST_VISIT})::int as tests,
    (select count(*)::int from feedback where not archived) as feedback,
    (select count(*)::int from feedback where archived) as archived,
    (select count(*)::int from feedback where not is_read and not archived) as unread,
    (select count(*)::int from feedback where not resolved and not archived) as unresolved from ${FINAL_ENTRIES}`, [TEST_VISIT_MARKER]);
  const base = { access: "granted", seconds, totals, today, recentErrors: await hasRecentErrors(q) };
  const result = (value: object) => privateJson({ ...base, view, ...value });

  if (view === "overview") return result({ summary: await overview(q, today) });
  if (view === "coverage") return result({ summary: await coverage(q, today) });
  if (view === "quality") return result({ summary: await quality(q, today, requested) });
  if (view === "activity") {
    const [rows, actions] = await Promise.all([visitStats(q), actionStats(q)]);
    return result({ rows, actions });
  }
  if (view === "health") {
    const start = performance.now();
    await q("select 1");
    const latency = Math.round(performance.now() - start);
    return result({ latency, checkedAt: new Date().toISOString(), rows: await readHealth(q) });
  }

  const paginate = (n: number) => {
    const pages = Math.max(1, Math.ceil(n / PAGE_SIZE));
    const page = Math.min(pages, requested);
    return { pages, page, offset: (page - 1) * PAGE_SIZE };
  };
  const id = params.get("id");
  if (view === "feedback") {
    // Opening one message by ID ignores the filters, so archived messages open too.
    if (id !== null && !/^[1-9]\d{0,17}$/.test(id)) return privateJson({ error: "Invalid message." }, 400);
    const status = params.get("status") || "all";
    const category = params.get("category") || "";
    const filters: Record<string, string> = {
      all: "not archived", unread: "not is_read and not archived", open: "not resolved and not archived",
      resolved: "resolved and not archived", archived: "archived",
    };
    if (!Object.hasOwn(filters, status) || (category && !INBOX_CATEGORIES.includes(category)))
      return privateJson({ error: "Choose a valid filter." }, 400);
    const where = id
      ? "from feedback where id = $1::bigint"
      : `from feedback where ${filters[status]} and ($1::text = '' or category = $1)`;
    const first = id ?? category;
    const [{ n }] = await q(`select count(*)::int as n ${where}`, [first]);
    const { page, pages, offset } = paginate(Number(n));
    const rows = await q(`select id::text, created_at, category, message, email, is_read, resolved, archived, report_entry_id::text
      ${where} order by created_at desc, feedback.id desc limit $2 offset $3`, [first, PAGE_SIZE, offset]);
    return result({ rows, id, status, category, page, pages, matches: n });
  }

  if (id !== null && !/^[1-9]\d{0,17}$/.test(id)) return privateJson({ error: "Invalid report." }, 400);
  const reportType = params.get("reportType") ?? "all";
  const reportFlag = params.get("reportFlag") ?? "all";
  const sort = params.get("sort") ?? "newest";
  if (!["all", "public", "test"].includes(reportType) ||
    !["all", "flagged", "unflagged"].includes(reportFlag) || !Object.hasOwn(reportOrder, sort))
    return privateJson({ error: "Choose a valid report filter and sort order." }, 400);

  const filters = [TEST_VISIT_MARKER, id, id ? "all" : reportType, id ? "all" : reportFlag];
  const where = `from ${FINAL_ENTRIES} where ($2::bigint is null or entries.id = $2)
    and ($3::text = 'all' or (${IS_TEST_VISIT}) = ($3 = 'test'))
    and ($4::text = 'all' or quality_flagged = ($4 = 'flagged'))`;
  const allReports = Number(totals.reports) + Number(totals.tests);
  const matches = id ? 1 : reportType === "all" && reportFlag === "all" ? allReports :
    Number((await q(`select count(*)::int as n ${where}`, filters))[0].n);
  const { page, pages, offset } = paginate(matches);
  const rows = await q(`select id::text, created_at, visit_date::text, start_time, end_time, people,
    people_with_dogs, dogs, notes, name, email, phone, flags, quality_flagged, distance_m,
    (select count(*)::int from entry_photos where entry_id = entries.id) as photos,
    case when ${IS_TEST_VISIT} then 0 else
      (select count(public_id)::int from entry_photos where entry_id = entries.id) end as shared,
    ${IS_TEST_VISIT} as is_test, revision,
    coalesce((select json_agg(json_build_object('at', edited_at, 'editor', editor, 'reason', reason,
      'changes', changes, 'feedback', feedback_id::text) order by entry_edits.id desc) from entry_edits where entry_id = entries.id), '[]') as edits
    ${where} order by ${reportOrder[sort]} limit $5 offset $6`,
    [...filters, PAGE_SIZE, offset]);
  return result({ view: "reports", rows, page, pages, id, reportType, reportFlag, sort, matches: id ? rows.length : matches });
}

// Changes are shared by organizers. Each action specifies the desired
// state so repeating a request after a network interruption is safe.
export async function PATCH(req: NextRequest) {
  if (!sameOrigin(req)) return privateJson({ error: "Invalid origin." }, 403);
  if (!await sessionSeconds(req)) return privateJson({ error: "Sign in again." }, 401);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return privateJson({ error: "Expected JSON." }, 415);
  let body;
  try {
    // Room for an edited report with full notes. Other actions are tiny.
    body = await boundedPayload(req, 16_000).json();
  } catch {
    return privateJson({ error: "Invalid request." }, 400);
  }
  if (body?.action === "edit_report") {
    const { status, error } = await editReport(await db(), body);
    return privateJson(error ? { error } : { ok: true }, status);
  }
  if (body?.action === "set_quality_flag") {
    if (typeof body.id !== "string" || !/^[1-9]\d{0,17}$/.test(body.id) || typeof body.flagged !== "boolean")
      return privateJson({ error: "Invalid report flag." }, 400);
    const q = await db();
    const [row] = await q(
      `update entries set quality_flagged = $2 where id = $1 and ${ENTRY_IS_FINAL} returning quality_flagged`,
      [body.id, body.flagged],
    );
    return row ? privateJson(row) : privateJson({ error: "Report not found." }, 404);
  }
  const changes: Record<string, string> = {
    read: "is_read = true", unread: "is_read = false",
    resolve: "resolved = true, is_read = true", reopen: "resolved = false",
    archive: "archived = true, is_read = true", unarchive: "archived = false",
  };
  if (typeof body?.id !== "string" || !/^[1-9]\d{0,17}$/.test(body.id) ||
    typeof body.action !== "string" || !Object.hasOwn(changes, body.action))
    return privateJson({ error: "Invalid feedback action." }, 400);
  const q = await db();
  const [row] = await q(`update feedback set ${changes[body.action]} where id = $1 returning is_read, resolved, archived`, [body.id]);
  return row ? privateJson(row) : privateJson({ error: "Message not found." }, 404);
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return privateJson({ error: "Open this page on the park website." }, 403);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return privateJson({ error: "Invalid request." }, 415);
  const blocked = await checkBrowser(req);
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
