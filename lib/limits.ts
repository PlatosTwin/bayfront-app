import "server-only";
import type { Query } from "./db";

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

// Messages keep the sender's IP hash for 30 days, to trace abuse. So do reports, unless the
// visitor's page said two years. The longer time helps spot repeat reports, but a match shows
// only a shared network, never the same device or person.
export async function forgetOldAddresses(q: Query) {
  await q("update feedback set ip_hash = null where ip_hash is not null and created_at < now() - interval '30 days'");
  await q(`update entries set ip_hash = null where ip_hash is not null
    and created_at < now() - case when storage_notice >= 2 then interval '2 years' else interval '30 days' end`);
}
