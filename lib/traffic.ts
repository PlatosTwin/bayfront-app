import "server-only";
import { userAgent } from "next/server";
import type { Query } from "./db";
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

// Open, edit, and save can arrive out of order. Only a successful entry handler can
// increment reports. There is no visitor key on the reports themselves.
export async function recordVisit(q: Query, visit: Visit, stage: Stage, request: Request) {
  const date = parkToday();
  const { device, browser } = userAgent(request);
  const category = device.type === "mobile" || device.type === "tablet" ? "mobile"
    : !device.type && browser.name ? "desktop" : "unknown";
  await q(`with expired as (
      delete from site_visits where opened_on < $1 and id <> $2
    )
    insert into site_visits (id, opened_on, qr, started, reports, test, device)
    values ($2, $3, $4, $5, $6, $7, $8)
    on conflict (id) do update set
      started = site_visits.started or excluded.started,
      reports = site_visits.reports + excluded.reports,
      test = site_visits.test or excluded.test`,
  [addDays(date, -29), visit.id, date, visit.qr, stage === "start" || stage === "save",
    stage === "save" ? 1 : 0, stage === "test", category]);
}

export async function visitStats(q: Query) {
  const today = parkToday();
  // A test-only session is hidden even if the person edited the form before
  // adding the marker. Keep any real submissions made in the same session.
  return q(`select opened_on::text as day, qr, device, count(*)::int as visits,
      count(*) filter (where started)::int as started,
      count(*) filter (where reports > 0)::int as completed,
      sum(reports)::int as reports
    from site_visits where opened_on between $1 and $2 and (not test or reports > 0)
    group by opened_on, qr, device order by opened_on desc, qr desc, device`,
  [addDays(today, -29), today]);
}
