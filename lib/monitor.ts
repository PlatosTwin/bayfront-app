import "server-only";
import { after, userAgentFromString } from "next/server";
import { db, type Query } from "./db";
import { DIAGNOSTICS, type ClientCode, type DiagnosticCode, type HealthRow } from "./diagnostics";
import { addDays, parkToday } from "./park";

type ServerCode = Exclude<DiagnosticCode, ClientCode>;
const serverErrors = Object.entries(DIAGNOSTICS)
  .filter(([, event]) => event.group === "Server").map(([code]) => code);

// Bound writes even for requests rejected by BotID. Keep no identifiers.
const budgets = new Map<DiagnosticCode, { minute: number; count: number }>();
function withinBudget(code: DiagnosticCode) {
  const minute = Math.floor(Date.now() / 60_000);
  const budget = budgets.get(code);
  if (budget?.minute === minute) return ++budget.count <= 60;
  budgets.set(code, { minute, count: 1 });
  return true;
}

export function platform(agent: string | undefined) {
  const { browser, os } = userAgentFromString(agent?.slice(0, 500));
  // Store only these family names, never a version or a device model.
  const family = ["Safari", "Firefox", "Edge", "Chrome", "Samsung", "Opera"]
    .find(name => browser.name?.includes(name)) ?? "Other";
  // The parser calls Chrome OS by its older name.
  const name = os.name === "Chromium OS" ? "Chrome OS" : os.name;
  const system = ["iOS", "Android", "Mac OS", "Windows", "Chrome OS", "Linux"]
    .find(family => family === name) ?? "Other";
  return { browser: family, os: system === "Mac OS" ? "macOS" : system };
}

// Never let the monitoring database turn a successful operation into an error.
export async function writeDiagnostic(code: DiagnosticCode, agent?: string) {
  if (!withinBudget(code)) return 429;
  try {
    const { browser, os } = platform(agent);
    const q = await db();
    const day = parkToday();
    await q(`with expired as (delete from diagnostic_totals where day < $1)
      insert into diagnostic_totals as d (day, code, browser, os)
      values ($2, $3, $4, $5)
      on conflict (day, code, browser, os) do update set
        occurrences = d.occurrences + 1,
        first_seen = least(d.first_seen, excluded.first_seen),
        last_seen = greatest(d.last_seen, excluded.last_seen)`,
    [addDays(day, -29), day, code, browser, os]);
    return 204;
  } catch {
    // If Postgres is down, keep the category in the platform logs.
    console.warn("Diagnostic unavailable", code);
    return 503;
  }
}

export function recordAfter(req: Request, code: ServerCode) {
  const agent = req.headers.get("user-agent") ?? undefined;
  after(async () => { await writeDiagnostic(code, agent); });
}

export async function hasRecentErrors(q: Query): Promise<boolean> {
  const [row] = await q(`select exists (select 1 from diagnostic_totals
    where last_seen >= now() - interval '1 hour' and code = any($1::text[])) as recent`,
  [serverErrors]);
  return row.recent === true;
}

export async function readHealth(q: Query): Promise<HealthRow[]> {
  const day = parkToday();
  const rows = await q(`with expired as (delete from diagnostic_totals where day < $1)
    select day::text as day, code, browser, os, occurrences as count,
      to_char(first_seen at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as first,
      to_char(last_seen at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as last
    from diagnostic_totals where day between $1 and $2 order by last_seen desc`,
  [addDays(day, -29), day]);
  return rows.filter(row => Object.hasOwn(DIAGNOSTICS, String(row.code))) as HealthRow[];
}
