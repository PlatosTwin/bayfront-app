import type { NextRequest } from "next/server";
import { db, ENTRY_IS_FINAL, FINAL_ENTRIES, IS_TEST_VISIT } from "@/lib/db";
import { parkToday, TEST_VISIT_MARKER } from "@/lib/park";
import { actionStats, visitStats } from "@/lib/traffic";
import {
  allowAttempt, credentials, endSession, passwordHash, privateJson, sameOrigin, sameSecret,
  sessionSeconds, startSession,
} from "@/lib/organizer";
import { boundedPayload, isJson } from "@/lib/submission";
import { checkBrowser } from "@/lib/bots";
import { overview, coverage, quality } from "@/lib/insights";
import { hasRecentErrors, readHealth, recordAfter } from "@/lib/monitor";
import { checkReport, editReport } from "@/lib/report-edit";
import { changeReportStatus } from "@/lib/report-status";
import { eraseFeedback } from "@/lib/feedback-erase";
import { parseSort } from "@/lib/report-sort";
import { isRecordId } from "@/lib/validate";
import { countRows, feedbackFilter, readReports, reportFilter, reportOrder, reportsById, searchText } from "@/lib/records";
import { pendingPhotos, reviewPhoto, reviewPhotos } from "@/lib/photo-review";

const PAGE_SIZE = 20;

export async function GET(req: NextRequest) {
  const seconds = await sessionSeconds(req);
  if (!seconds) return privateJson({ access: credentials() ? "login" : "unavailable" });
  const q = await db();
  const params = req.nextUrl.searchParams;
  const view = params.get("view");
  const requested = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const today = parkToday();
  const [[totals], recentErrors] = await Promise.all([q(`select
    ${pendingPhotos} as "pendingPhotos",
    count(*) filter (where not (${IS_TEST_VISIT}))::int as reports,
    count(*) filter (where not excluded and not (${IS_TEST_VISIT}))::int as "publicReports",
    count(*) filter (where ${IS_TEST_VISIT})::int as tests,
    (select count(*)::int from feedback where not archived) as feedback,
    (select count(*)::int from feedback where archived) as archived,
    (select count(*)::int from feedback where not is_read and not archived) as unread,
    (select count(*)::int from feedback where not resolved and not archived) as unresolved from ${FINAL_ENTRIES}`, [TEST_VISIT_MARKER]),
    hasRecentErrors(q)]);
  const base = { access: "granted", seconds, totals, today, recentErrors };
  const result = (value: object) => privateJson({ ...base, view, ...value });

  if (view === "photos") return result({ rows: await reviewPhotos(q) });
  if (view === "overview") return result({ summary: await overview(q, today) });
  if (view === "coverage") return result({ summary: await coverage(q, today) });
  const sort = parseSort(params.get("sort"));
  if (view === "quality") {
    if (!sort) return privateJson({ error: "Choose a valid sort order." }, 400);
    const summary = await quality(q, today, requested, params.get("queue") === "checked", sort);
    return result({ summary, rows: await reportsById(q, new Map(summary.rows.map(row => [row.id, row.matching]))) });
  }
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
  const search = searchText(req);
  if (view === "feedback") {
    const filter = feedbackFilter(params, search);
    if (!filter) return privateJson({ error: "Choose a valid filter." }, 400);
    const matches = await countRows(q, filter);
    const { page, pages, offset } = paginate(matches);
    const n = filter.values.length;
    const rows = await q(`select id::text, created_at, category, message, email, is_read, resolved, archived, report_entry_id::text,
      (select label from report_labels where id = feedback.report_entry_id) as report_label,
      erasures, ip_hash is not null or site_visit_id is not null as has_device_details
      ${filter.where} order by created_at desc, feedback.id desc limit $${n + 1} offset $${n + 2}`, [...filter.values, PAGE_SIZE, offset]);
    return result({ rows, id, page, pages, matches });
  }

  const filter = reportFilter(params, search);
  if (!filter || !sort)
    return privateJson({ error: "Choose a valid report filter and sort order." }, 400);
  const matches = await countRows(q, filter);
  const { page, pages, offset } = paginate(matches);
  const rows = await readReports(q, filter, reportOrder(sort), PAGE_SIZE, offset);
  return result({ view: "reports", rows, page, pages, id, matches });
}

// Changes are shared by organizers. Each action specifies the desired
// state so repeating a request after a network interruption is safe.
export async function PATCH(req: NextRequest) {
  if (!sameOrigin(req)) return privateJson({ error: "Invalid origin." }, 403);
  if (!await sessionSeconds(req)) return privateJson({ error: "Sign in again." }, 401);
  if (!isJson(req))
    return privateJson({ error: "Expected JSON." }, 415);
  let body;
  try {
    // Room for an edited report with full notes. Other actions are tiny.
    body = await boundedPayload(req, 16_000).json();
  } catch {
    return privateJson({ error: "Invalid request." }, 400);
  }
  if (body?.action === "review_photo") return reviewPhoto(await db(), body);
  if (body?.action === "edit_report") {
    const { status, error } = await editReport(await db(), body);
    return privateJson(error ? { error } : { ok: true }, status);
  }
  if (body?.action === "set_checked") {
    const { status, error } = await checkReport(await db(), body);
    return privateJson(error ? { error } : { ok: true }, status);
  }
  if (body?.action === "change_report_status") {
    const { status, error } = await changeReportStatus(await db(), body);
    return privateJson(error ? { error } : { ok: true }, status);
  }
  if (body?.action === "erase_feedback") {
    const { status, error } = await eraseFeedback(await db(), body);
    return privateJson(error ? { error } : { ok: true }, status);
  }
  if (body?.action === "set_quality_flag") {
    if (!isRecordId(body.id) || typeof body.flagged !== "boolean")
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
  const several = Array.isArray(body?.ids);
  if (typeof body?.action !== "string" || !Object.hasOwn(changes, body.action) ||
    !(several ? body.ids.length > 0 && body.ids.length <= PAGE_SIZE && body.ids.every(isRecordId) : isRecordId(body.id)))
    return privateJson({ error: "Invalid feedback action." }, 400);
  const q = await db();
  if (several) {
    const rows = await q(`update feedback set ${changes[body.action]} where id = any($1::bigint[]) returning id`, [body.ids]);
    return privateJson({ updated: rows.length });
  }
  const [row] = await q(`update feedback set ${changes[body.action]} where id = $1 returning is_read, resolved, archived`, [body.id]);
  return row ? privateJson(row) : privateJson({ error: "Message not found." }, 404);
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return privateJson({ error: "Open this page on the park website." }, 403);
  if (!isJson(req))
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
  if (!await allowAttempt(q, req)) {
    recordAfter(req, "signin_limit");
    return privateJson({ error: "Too many attempts. Try again in 15 minutes." }, 429);
  }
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
