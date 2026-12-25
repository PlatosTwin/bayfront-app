import { connection } from "next/server";
import { dailyCoverage } from "@/lib/coverage";
import { db, IS_TEST_VISIT, PUBLIC_ENTRIES } from "@/lib/db";
import { parkClock, parkToday, TEST_VISIT_MARKER } from "@/lib/park";
import { minutes } from "@/lib/visit-time";

export async function GET() {
  await connection();
  const q = await db();
  const now = new Date();
  const today = parkToday(now);
  const rows = await q(
    `select start_time, end_time from ${PUBLIC_ENTRIES}
     where visit_date = $2 and not (${IS_TEST_VISIT})`,
    [TEST_VISIT_MARKER, today],
  ) as { start_time: string; end_time: string }[];
  const visits = rows.map(row => ({ start: minutes(row.start_time), end: minutes(row.end_time) }));
  return Response.json(dailyCoverage(today, minutes(parkClock.format(now)), visits), {
    headers: { "cache-control": "no-store" },
  });
}
