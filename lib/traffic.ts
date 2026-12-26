import "server-only";
import { userAgent } from "next/server";
import { ACTION_BATCH, isAction, type Action, type ActionRow } from "./actions";
import type { Query } from "./db";
import { ACTIVITY_DAYS } from "./limits";
import { platform } from "./monitor";
import { addDays, PARK, parkToday } from "./park";
import { isUuid } from "./validate";

type Visit = { id: string; qr: boolean };
type Stage = "open" | "start" | "save" | "test" | "actions";

export function visitInfo(value: unknown): Visit | null {
  if (!value || typeof value !== "object") return null;
  const { id, qr } = value as Partial<Visit>;
  return isUuid(id) && typeof qr === "boolean" ? { id, qr } : null;
}

// Browser-supplied details. Keep only these keys and drop anything malformed,
// so a strange browser never loses its visit.
const DETAILS = ["language", "timezone", "screen", "viewport", "pixelRatio", "referrer",
  "connection", "colorScheme", "installed", "touch", "model", "platformVersion"] as const;
export type Details = Partial<Record<typeof DETAILS[number], string>>;

const clean = (value: unknown, limit = 100) => typeof value === "string"
  ? value.replace(/[\u0000-\u001f\u007f]/g, "").toWellFormed().trim().slice(0, limit).toWellFormed() || null : null;

export function visitDetails(value: unknown): Details | null {
  if (!value || typeof value !== "object") return null;
  const found = DETAILS.flatMap(key => {
    const text = clean((value as Record<string, unknown>)[key]);
    return text ? [[key, text]] : [];
  });
  return found.length ? Object.fromEntries(found) : null;
}

// Vercel derives these from the connection and URL-encodes the city.
function place(request: Request, name: string) {
  const value = request.headers.get("x-vercel-ip-" + name);
  try {
    return clean(value && decodeURIComponent(value));
  } catch {
    return clean(value);
  }
}

// Chromium freezes the version in its user agent. Its client hint holds the real one.
function systemVersion(system: string, reported?: string, hint?: string) {
  if (!hint) return reported;
  if (system === "Android" || system === "macOS") return hint;
  // Windows hints use their own numbering: 13 and later mean Windows 11.
  const major = parseInt(hint, 10);
  if (system === "Windows" && major > 0) return major >= 13 ? "11" : "10";
  return reported;
}

// Open, edit, and save can arrive out of order. Only a successful entry handler can
// increment reports. Reports and feedback keep their visit ID in site_visit_id.
export async function recordVisit(
  q: Query, visit: Visit, stage: Stage, request: Request, details: Details | null = null,
) {
  const date = parkToday();
  const { device, browser, os } = userAgent(request);
  const agent = request.headers.get("user-agent") ?? undefined;
  // iPads call themselves Macs, but no Mac has a touch screen.
  const family = os.name ? platform(agent).os : "unknown";
  const ipad = family === "macOS" && Number(details?.touch) > 1;
  const system = ipad ? "iOS" : family;
  // Visits saved before phones and tablets were separated use "mobile".
  const category = ipad || device.type === "tablet" ? "tablet" : device.type === "mobile" ? "phone"
    : !device.type && browser.name ? "desktop" : "unknown";
  const version = ipad ? null : systemVersion(system, os.version, details?.platformVersion);
  // Chrome on Android always reports the model "K" in its user agent.
  const model = ipad ? "iPad" : details?.model ?? (device.model === "K" ? null : device.model);
  const started = stage === "start" || stage === "save";
  await q(`with expired as (
      delete from site_visits where opened_on < $1 and id <> $2
    )
    insert into site_visits (id, opened_on, qr, started, reports, test, device, os,
      opened_at, last_event_at, started_at, saved_at, os_version, device_vendor, device_model,
      browser, browser_version, user_agent, country, region, city, details)
    values ($2, $3, $4, $5, $6, $7, $8, $9,
      now(), now(), case when $5 then now() end, case when $6 > 0 then now() end, $10, $11, $12,
      $13, $14, $15, $16, $17, $18, $19::text::jsonb)
    on conflict (id) do update set
      started = site_visits.started or excluded.started,
      reports = site_visits.reports + excluded.reports,
      test = site_visits.test or excluded.test,
      last_event_at = excluded.last_event_at,
      started_at = coalesce(site_visits.started_at, excluded.started_at),
      saved_at = coalesce(site_visits.saved_at, excluded.saved_at),
      -- The first event with browser details corrects what the user agent alone suggested.
      device = case when site_visits.details is null and excluded.details is not null
        then excluded.device else site_visits.device end,
      os = case when site_visits.details is null and excluded.details is not null
        then excluded.os else site_visits.os end,
      os_version = case when site_visits.details is null and excluded.details is not null
        then excluded.os_version else site_visits.os_version end,
      device_model = case when site_visits.details is null and excluded.details is not null
        then excluded.device_model else site_visits.device_model end,
      details = coalesce(site_visits.details, excluded.details)`,
  [addDays(date, -ACTIVITY_DAYS), visit.id, date, visit.qr, started,
    stage === "save" ? 1 : 0, stage === "test", category, system,
    clean(version), clean(device.vendor), clean(model), clean(browser.name), clean(browser.version),
    clean(agent, 500), place(request, "country"), place(request, "country-region"), place(request, "city"),
    details && JSON.stringify(details)]);
}

// For erasing. Clearing the link on a report or message isn't enough, because its time would still
// match one session. This replaces the session with one that has a new ID, no times and no device
// details, and leaves only what the daily totals count. Its actions are numbered from 1, because
// IDs from the shared sequence show when they were added. If its tab is still open, later activity starts a session of its own.
// The argument is SQL that selects one session ID or null. Add the result to a WITH list.
export const unlinkVisit = (id: string) => `visit as (
    delete from site_visits where id = (${id})
    returning id as old_id, gen_random_uuid() as new_id, opened_on, qr, started, reports, test, device, os
  ), unlinked as (
    insert into site_visits (id, opened_on, qr, started, reports, test, device, os)
    select new_id, opened_on, qr, started, reports, test, device, os from visit
  ), untimed as (
    insert into visit_actions (id, visit_id, action, happened_at)
    select row_number() over (order by action), new_id, action, opened_on::timestamp at time zone '${PARK.timeZone}'
    from visit join visit_actions on visit_id = old_id
  )`;

type Tap = { action: Action; ago: number };

export function visitActions(value: unknown): Tap[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, ACTION_BATCH).flatMap(item => {
    if (!isAction(item?.action) || !Number.isFinite(item.ago)) return [];
    // The phone sends an age, so a wrong clock cannot shift the time.
    return [{ action: item.action, ago: Math.round(Math.min(Math.max(item.ago, 0), 86_400_000)) }];
  });
}

// Save the visit first. Its open event may still be on the way.
export async function recordActions(q: Query, visit: Visit, taps: Tap[], request: Request) {
  await recordVisit(q, visit, "actions", request);
  await q(`insert into visit_actions (visit_id, action, happened_at)
    select $1::uuid, tap.action, now() - tap.ago * interval '1 millisecond'
    from jsonb_to_recordset($2::text::jsonb) as tap(action text, ago integer)
    where (select count(*) from visit_actions where visit_id = $1::uuid) < 500`,
  [visit.id, JSON.stringify(taps)]);
}

export async function actionStats(q: Query) {
  const today = parkToday();
  const rows = await q(`select opened_on::text as day, action, count(distinct visit_id)::int as visits,
      count(*)::int as times
    from visit_actions join site_visits on site_visits.id = visit_id
    where opened_on between $1 and $2 and (not test or reports > 0)
    group by opened_on, action order by opened_on desc, action`,
  [addDays(today, -29), today]);
  return rows.filter(row => isAction(row.action)) as ActionRow[];
}

export async function visitStats(q: Query) {
  const today = parkToday();
  // A test-only session is hidden even if the person edited the form before
  // adding the marker. Keep any real submissions made in the same session.
  return q(`select opened_on::text as day, qr, device, os, count(*)::int as visits,
      count(*) filter (where started)::int as started,
      count(*) filter (where reports > 0)::int as completed,
      sum(reports)::int as reports
    from site_visits where opened_on between $1 and $2 and (not test or reports > 0)
    group by opened_on, qr, device, os order by opened_on desc, qr desc, device, os`,
  [addDays(today, -29), today]);
}
