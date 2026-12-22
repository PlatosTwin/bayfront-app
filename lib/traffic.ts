import "server-only";
import { userAgent } from "next/server";
import type { Query } from "./db";
import { platform } from "./monitor";
import { addDays, parkToday } from "./park";

type Visit = { id: string; qr: boolean };
type Stage = "open" | "start" | "save" | "test";

export function visitInfo(value: unknown): Visit | null {
  if (!value || typeof value !== "object") return null;
  const { id, qr } = value as Partial<Visit>;
  if (typeof id !== "string" || typeof qr !== "boolean" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return null;
  return { id, qr };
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

// Open, edit, and save can arrive out of order. Only a successful entry handler can
// increment reports. There is no visitor key on the reports themselves.
export async function recordVisit(
  q: Query, visit: Visit, stage: Stage, request: Request, details: Details | null = null,
) {
  const date = parkToday();
  const { device, browser, os } = userAgent(request);
  // Visits saved before phones and tablets were separated use "mobile".
  const category = device.type === "mobile" ? "phone" : device.type === "tablet" ? "tablet"
    : !device.type && browser.name ? "desktop" : "unknown";
  const agent = request.headers.get("user-agent") ?? undefined;
  const system = os.name ? platform(agent).os : "unknown";
  // Chrome on Android always reports version 10 and model "K" in its user agent.
  // Its client hints hold the real values.
  const version = system === "Android" ? details?.platformVersion ?? os.version : os.version;
  const model = details?.model ?? (device.model === "K" ? undefined : device.model);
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
      os_version = case when excluded.details is null then coalesce(site_visits.os_version, excluded.os_version)
        else coalesce(excluded.os_version, site_visits.os_version) end,
      device_model = case when excluded.details is null then coalesce(site_visits.device_model, excluded.device_model)
        else coalesce(excluded.device_model, site_visits.device_model) end,
      details = coalesce(site_visits.details, excluded.details)`,
  [addDays(date, -29), visit.id, date, visit.qr, started,
    stage === "save" ? 1 : 0, stage === "test", category, system,
    clean(version), clean(device.vendor), clean(model), clean(browser.name), clean(browser.version),
    clean(agent, 500), place(request, "country"), place(request, "country-region"), place(request, "city"),
    details && JSON.stringify(details)]);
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
