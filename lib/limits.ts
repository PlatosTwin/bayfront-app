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
