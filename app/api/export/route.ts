import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { db } from "@/lib/db";
import { LIMITS } from "@/lib/park";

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
  const safe = /^[=+\-@\t\r\n]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csv(name: string, cols: string[], rows: Record<string, unknown>[]) {
  const lines = [cols.join(","), ...rows.map(r => cols.map(c => csvCell(r[c])).join(","))];
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="bayfront-${name}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}

export async function GET(req: Request) {
  await connection();
  if (!allowed(req)) return Response.json({ error: "Not allowed." }, { status: 401 });

  const q = await db();
  const params = new URL(req.url).searchParams;
  if (params.get("type") === "feedback") {
    const rows = await q("select id::text, created_at, category, message, email from feedback order by created_at desc");
    return csv("feedback", ["id", "created_at", "category", "message", "email"], rows);
  }
  if (params.has("entry") || params.has("photo")) {
    const id = params.get("entry") ?? "";
    const photo = params.get("photo") ?? "";
    if (!/^[1-9]\d{0,17}$/.test(id) || !/^[1-9]\d*$/.test(photo) || Number(photo) > LIMITS.photos)
      return Response.json({ error: "Specify an entry and photo number." }, { status: 400 });

    const [row] = await q(
      "select jpeg from entry_photos where entry_id = $1 and position = $2",
      [id, photo],
    );
    if (!row) return Response.json({ error: "Photo not found." }, { status: 404 });

    return new Response(row.jpeg as Uint8Array<ArrayBuffer>, {
      headers: {
        "content-type": "image/jpeg",
        "content-disposition": `attachment; filename="bayfront-${id}-${photo}.jpg"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }

  const rows = await q(
    `select id::text, created_at, visit_date::text as visit_date, start_time, end_time,
            people, people_with_dogs, dogs, name, email, phone, notes,
            lat, lng, accuracy_m, distance_m, ip_hash, user_agent, flags,
            (select count(*) from entry_photos where entry_id = entries.id) as photo_count,
            (select count(public_id) from entry_photos where entry_id = entries.id) as public_photo_count
     from entries order by visit_date desc, start_time asc`,
  );

  const cols = [
    "id", "created_at", "visit_date", "start_time", "end_time", "people",
    "people_with_dogs", "dogs", "name", "email", "phone", "notes", "lat", "lng",
    "accuracy_m", "distance_m", "ip_hash", "user_agent", "flags", "photo_count", "public_photo_count",
  ];
  return csv("entries", cols, rows);
}
