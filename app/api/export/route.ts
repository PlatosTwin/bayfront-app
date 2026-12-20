import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { db } from "@/lib/db";

// Full export for organizers, with contact details, location and quality flags.
// Send the token as "Authorization: Bearer <ADMIN_TOKEN>" or ?token=<ADMIN_TOKEN>.

function allowed(req: Request) {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected) return false;
  const url = new URL(req.url);
  const given =
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
    url.searchParams.get("token") ??
    "";
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function csvCell(v: unknown) {
  if (v === null || v === undefined) return "";
  const s = Array.isArray(v) ? v.join(" ") : v instanceof Date ? v.toISOString() : String(v);
  // Quote every cell and stop spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function GET(req: Request) {
  await connection();
  if (!allowed(req)) return Response.json({ error: "Not allowed." }, { status: 401 });

  const q = await db();
  const rows = await q(
    `select id::text, created_at, visit_date::text as visit_date, start_time, end_time,
            people, people_with_dogs, dogs, name, email, phone,
            lat, lng, accuracy_m, distance_m, ip_hash, user_agent, flags
     from entries order by visit_date desc, start_time asc`,
  );

  const cols = [
    "id", "created_at", "visit_date", "start_time", "end_time", "people",
    "people_with_dogs", "dogs", "name", "email", "phone", "lat", "lng",
    "accuracy_m", "distance_m", "ip_hash", "user_agent", "flags",
  ];
  const lines = [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))];

  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="bayfront-entries.csv"`,
      "cache-control": "no-store",
    },
  });
}
