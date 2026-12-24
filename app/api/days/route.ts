import { connection } from "next/server";
import bayfront from "@/lib/bayfront-park.json";
import { db, FINAL_ENTRIES, IS_TEST_VISIT } from "@/lib/db";
import { addDays, parkToday, TEST_VISIT_MARKER, visitDuration } from "@/lib/park";
import { publicExport } from "@/lib/public-export";

// MarinMap's Bayfront Park polygon has one exterior ring and no holes.
// Both GeoJSON and PostgreSQL use (longitude, latitude) here.
const parkBoundary = bayfront.geometry.coordinates[0].map(([x, y]) => `(${x},${y})`).join(",");

type Row = {
  report_id: string;
  date: string;
  start_time: string;
  end_time: string;
  people: number;
  people_with_dogs: number;
  dogs: number;
  has_location: boolean;
  quality_flagged: boolean;
  within_park: boolean | null;
  photos: string[];
};

export async function GET(req: Request) {
  await connection();
  const url = new URL(req.url);
  const format = url.searchParams.get("format");
  const exporting = format === "csv" || format === "zip";
  const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 365);
  const today = parkToday();
  const from = exporting ? null : addDays(today, -(days - 1));

  const q = await db();
  // Compare in Postgres so coordinates never leave the database. A missing
  // coordinate or a null boundary (ordinary JSON requests) gives SQL NULL.
  const rows = (await q(
    `select public_report_id::text as report_id, visit_date::text as date, start_time, end_time,
            people, people_with_dogs, dogs, quality_flagged, (lat is not null and lng is not null) as has_location,
            $4::polygon @> point(lng, lat) as within_park,
            array(select public_id::text from entry_photos
                  where entry_id = entries.id and public_id is not null
                  order by position) as photos
     from ${FINAL_ENTRIES}
     where ($2::date is null or visit_date >= $2) and visit_date <= $3 and not (${IS_TEST_VISIT})
     order by visit_date desc, start_time, end_time, id`,
    [TEST_VISIT_MARKER, from, today, exporting ? parkBoundary : null],
  )) as Row[];

  const byDate = new Map<string, Row[]>();
  for (const r of rows) {
    const list = byDate.get(r.date) ?? [];
    list.push(r);
    byDate.set(r.date, list);
  }

  const result = [...byDate.entries()].map(([date, list]) => {
    // Only publish counts once the visit day has ended in Mill Valley.
    const showCounts = date < today;
    return {
      date,
      reports: list.length,
      ...(showCounts && {
        peakPeople: Math.max(...list.map((r) => r.people)),
        peakPeopleWithDogs: Math.max(...list.map((r) => r.people_with_dogs)),
        peakDogs: Math.max(...list.map((r) => r.dogs)),
      }),
      entries: list.map((r) => ({
        reportId: r.report_id,
        start: r.start_time,
        end: r.end_time,
        hasLocation: r.has_location,
        qualityFlagged: r.quality_flagged,
        ...(exporting && { withinPark: r.within_park }),
        photos: r.photos,
        ...(showCounts && { people: r.people, peopleWithDogs: r.people_with_dogs, dogs: r.dogs }),
      })),
    };
  });

  if (exporting) {
    // Use only the public entries above. Dates and times are validated on submission.
    const lines = [
      "visit_date,start_time,end_time,duration_minutes,people,people_with_dogs,dogs,counts_hidden,has_location,public_photo_count,within_park,quality_flagged",
    ];
    for (const day of result) {
      for (const entry of day.entries) {
        lines.push([
          day.date, entry.start, entry.end, visitDuration(day.date, entry.start, entry.end),
          entry.people, entry.peopleWithDogs, entry.dogs, entry.people === undefined,
          entry.hasLocation, entry.photos.length, entry.withinPark, entry.qualityFlagged,
        ].join(","));
      }
    }
    return publicExport(lines.join("\r\n") + "\r\n", today, format);
  }

  return Response.json(
    { today, from, days: result },
    { headers: { "cache-control": "no-store" } },
  );
}
