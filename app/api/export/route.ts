import type { NextRequest } from "next/server";
import { connection } from "next/server";
import { CONDITION_COLUMNS, conditionCells } from "@/lib/conditions";
import { COUNT_IS_HELD, db, FINAL_ENTRIES, IS_TEST_VISIT, REVIEW_FLAGS, WITHIN_PARK } from "@/lib/db";
import { LIMITS, TEST_VISIT_MARKER } from "@/lib/park";
import { feedbackFilter, reportFilter, searchText } from "@/lib/records";
import { isRecordId } from "@/lib/validate";
import { conditionsFor, visitOf } from "@/lib/weather";
import { privateJson, sameSecret, sessionSeconds } from "@/lib/organizer";

// Full export for organizers, with contact details, location, and quality flags.
// Browser downloads use the organizer session. Scripts can send a bearer token.

async function allowed(req: NextRequest) {
  const expected = process.env.ADMIN_TOKEN;
  const given = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  return (expected && given && sameSecret(given, expected)) || (await sessionSeconds(req)) > 0;
}

function csvCell(v: unknown) {
  if (v === null || v === undefined) return "";
  const s = Array.isArray(v) ? v.join(" ") : v instanceof Date ? v.toISOString() : String(v);
  // Quote every cell and stop spreadsheet formula injection.
  const safe = /^(?:[\t\r\n]|\s*[=+\-@])/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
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

export async function GET(req: NextRequest) {
  await connection();
  if (!await allowed(req)) return privateJson({ error: "Not allowed." }, 401);

  const q = await db();
  const params = new URL(req.url).searchParams;
  // Without this flag, an export always includes every row.
  const filtered = params.has("filtered");
  const search = searchText(req);
  const invalid = () => privateJson({ error: "Choose a valid filter." }, 400);
  if (params.get("type") === "feedback") {
    const filter = filtered ? feedbackFilter(params, search) : { where: "from feedback", values: [] };
    if (!filter) return invalid();
    const rows = await q(`select f.*, r.label as report_label from (
      select id::text, created_at, category, message, email, is_read, resolved, report_entry_id::text, archived
      ${filter.where}) f left join report_labels r on r.id = f.report_entry_id::bigint order by f.created_at desc`, filter.values);
    return csv(filtered ? "feedback-filtered" : "feedback", ["id", "created_at", "category", "message", "email", "is_read", "resolved", "report_entry_id", "report_label", "archived"], rows);
  }
  if (params.has("entry") || params.has("photo")) {
    const id = params.get("entry") ?? "";
    const photo = params.get("photo") ?? "";
    if (!isRecordId(id) || !/^[1-9]\d*$/.test(photo) || Number(photo) > LIMITS.photos)
      return Response.json({ error: "Specify an entry and photo number." }, { status: 400 });

    // Admin's lists show many photos at once. Full-size ones can use up a phone's memory.
    const thumb = params.has("thumb");
    const [row] = await q(
      `select ${thumb ? "coalesce(original_thumbnail, thumbnail, original_jpeg, jpeg)" : "coalesce(original_jpeg, jpeg)"} as image,
         original_thumbnail is null and thumbnail is null as full_size, (select label from report_labels where id = entries.id) as label, ${IS_TEST_VISIT} as is_test
       from entry_photos join ${FINAL_ENTRIES} on entries.id = entry_photos.entry_id
       where entry_id = $2 and position = $3`,
      [TEST_VISIT_MARKER, id, photo],
    );
    if (!row) return Response.json({ error: "Photo not found." }, { status: 404 });

    let image = row.image as Uint8Array<ArrayBuffer>;
    if (thumb && row.full_size) {
      // Some private photos have no stored thumbnail.
      const { default: sharp } = await import("sharp");
      image = new Uint8Array(await sharp(image).resize(240, 240, { withoutEnlargement: true }).jpeg().toBuffer());
    }

    return new Response(image, {
      headers: {
        "content-type": "image/jpeg",
        "content-disposition": `attachment; filename="bayfront-${row.is_test ? "test-" : ""}${row.label}-${photo}.jpg"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }

  const filter = filtered ? reportFilter(params, search) : { where: `from ${FINAL_ENTRIES}`, values: [TEST_VISIT_MARKER] };
  if (!filter) return invalid();
  const rows = await q(
    `select e.*, r.label as report_label from (
     select id::text, created_at, visit_date::text as visit_date, start_time, end_time,
            people, people_with_dogs, dogs, name, email, phone, notes,
            lat, lng, accuracy_m, distance_m, ip_hash, user_agent, ${REVIEW_FLAGS} as flags,
            (select count(*) from entry_photos where entry_id = entries.id) as photo_count,
            case when ${IS_TEST_VISIT} then 0 else
              (select count(public_id) from entry_photos where entry_id = entries.id) end as public_photo_count,
            ${IS_TEST_VISIT} as is_test, quality_flagged, excluded, (${COUNT_IS_HELD} and not (${IS_TEST_VISIT})) as awaiting_approval,
            ${WITHIN_PARK} as within_park
     ${filter.where}) e join report_labels r on r.id = e.id::bigint order by e.visit_date desc, e.start_time asc`,
    filter.values,
  );

  const cols = [
    "id", "report_label", "created_at", "visit_date", "start_time", "end_time", "people",
    "people_with_dogs", "dogs", "name", "email", "phone", "notes", "lat", "lng",
    "accuracy_m", "distance_m", "ip_hash", "user_agent", "flags", "photo_count", "public_photo_count", "is_test",
    "quality_flagged", "excluded", "awaiting_approval", "within_park", ...CONDITION_COLUMNS,
  ];
  const conditions = await conditionsFor(q, rows.map(visitOf));
  return csv(filtered ? "entries-filtered" : "entries", cols, rows.map((row, i) => {
    const cells = conditionCells(conditions[i]);
    return { ...row, ...Object.fromEntries(CONDITION_COLUMNS.map((name, n) => [name, cells[n]])) };
  }));
}
