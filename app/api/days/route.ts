import { connection } from "next/server";
import { db, IS_TEST_VISIT } from "@/lib/db";
import { addDays, parkToday, TEST_VISIT_MARKER } from "@/lib/park";
import { minutes } from "@/lib/visit-time";

// Only photos explicitly shared with the public have a public_id.

type Row = {
  date: string;
  start_time: string;
  end_time: string;
  people: number;
  people_with_dogs: number;
  dogs: number;
  has_location: boolean;
  photos: string[];
};

export async function GET(req: Request) {
  await connection();
  const url = new URL(req.url);
  const exportCsv = url.searchParams.get("format") === "csv";
  const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 365);
  const today = parkToday();
  const from = exportCsv ? null : addDays(today, -(days - 1));

  const q = await db();
  const rows = (await q(
    `select visit_date::text as date, start_time, end_time,
            people, people_with_dogs, dogs, (lat is not null and lng is not null) as has_location,
            array(select public_id::text from entry_photos
                  where entry_id = entries.id and public_id is not null
                  order by position) as photos
     from entries
     where ($2::date is null or visit_date >= $2) and visit_date <= $3 and not (${IS_TEST_VISIT})
     order by visit_date desc, start_time, end_time, id`,
    [TEST_VISIT_MARKER, from, today],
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
        peakDogs: Math.max(...list.map((r) => r.dogs)),
      }),
      entries: list.map((r) => ({
        start: r.start_time,
        end: r.end_time,
        hasLocation: r.has_location,
        photos: r.photos,
        ...(showCounts && { people: r.people, peopleWithDogs: r.people_with_dogs, dogs: r.dogs }),
      })),
    };
  });

  if (exportCsv) {
    // Use only the public entries above. Dates and times are validated on submission.
    const lines = [
      "visit_date,start_time,end_time,duration_minutes,people,people_with_dogs,dogs,counts_hidden,has_location,public_photo_count",
    ];
    for (const day of result) {
      for (const entry of day.entries) {
        lines.push([
          day.date, entry.start, entry.end, minutes(entry.end) - minutes(entry.start),
          entry.people, entry.peopleWithDogs, entry.dogs, entry.people === undefined,
          entry.hasLocation, entry.photos.length,
        ].join(","));
      }
    }
    const [year, month, day] = today.split("-");
    return new Response(lines.join("\r\n") + "\r\n", {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="bayfront-count-data-${month}-${day}-${year}.csv"`,
        "cache-control": "no-store",
      },
    });
  }

  return Response.json(
    { today, from, days: result },
    { headers: { "cache-control": "no-store" } },
  );
}
