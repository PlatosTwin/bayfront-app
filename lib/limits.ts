import "server-only";
import { BROWSER_ID_LASTS, type Query } from "./db";

type Limit = { max: number; seconds: number };

// Reserve part of a limit in one statement, so requests that arrive together can't all pass.
// The period starts with the first use. Withdrawing a report doesn't return its share.
export async function reserve(q: Query, key: string, { max, seconds }: Limit, amount = 1) {
  if (amount > max) return false;
  const rows = await q(
    `with expired as (
       delete from limit_usage where started_at < now() - interval '1 day' and key <> $1
     )
     insert into limit_usage as u (key, started_at, used) values ($1, now(), $2::bigint)
     on conflict (key) do update set
       used = case when u.started_at <= now() - $4 * interval '1 second' then 0 else u.used end + excluded.used,
       started_at = case when u.started_at <= now() - $4 * interval '1 second' then now() else u.started_at end
     where u.started_at <= now() - $4 * interval '1 second' or u.used + excluded.used <= $3::bigint
     returning used`, [key, amount, max, seconds]);
  return rows.length > 0;
}

// Count a use of a limit, even past its end, so the caller can tell the first use over it.
export async function tally(q: Query, key: string, seconds: number) {
  const [row] = await q(
    `insert into limit_usage as u (key, started_at, used) values ($1, now(), 1)
     on conflict (key) do update set
       used = case when u.started_at <= now() - $2 * interval '1 second' then 0 else u.used end + 1,
       started_at = case when u.started_at <= now() - $2 * interval '1 second' then now() else u.started_at end
     returning used::int, extract(epoch from started_at)::float8 as started`, [key, seconds]);
  return { used: Number(row.used), ends: new Date((Number(row.started) + seconds) * 1000) };
}

// Activity, and what ties a report or message to it, is kept for two years.
export const ACTIVITY_DAYS = 730;

// "What we store" (app/what-we-store.tsx) promises these limits. The reports and messages stay.
export async function forgetOldDetails(q: Query) {
  // Reports and messages keep the sender's IP hash for a month, to trace abuse.
  for (const table of ["entries", "feedback"])
    await q(`update ${table} set ip_hash = null where ip_hash is not null and created_at < now() - interval '30 days'`);
  await q(`update entries set user_agent = null, site_visit_id = null
    where (user_agent is not null or site_visit_id is not null) and created_at < now() - interval '${ACTIVITY_DAYS} days'`);
  // Reads already ignore an expired browser ID. See SAME_BROWSER in lib/db.ts.
  await q(`update entries set browser_id = null where browser_id is not null and created_at <= now() - ${BROWSER_ID_LASTS}`);
  await q(`update feedback set site_visit_id = null
    where site_visit_id is not null and created_at < now() - interval '${ACTIVITY_DAYS} days'`);
  // Recording a problem and opening System health delete these too. See lib/monitor.ts.
  await q("delete from diagnostic_totals where day < (now() at time zone 'America/Los_Angeles')::date - 29");
  // A failed sign-in keeps an IP hash too. Without this, it would stay until the next sign-in attempt.
  await q("delete from organizer_attempts where started_at < now() - interval '1 day'");
}
