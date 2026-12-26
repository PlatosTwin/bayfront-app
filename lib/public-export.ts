import { strToU8, zipSync } from "fflate";
import { LIMITS, PARK } from "./park";

function readme(today: string) {
  return `# Bayfront Park Count

Mill Valley, California · Downloaded ${today} (Pacific time)

Each row represents one public visit report. Volunteers count each person
and dog once across the whole visit, including anyone who passes through.
The CSV covers all dates and excludes test reports.

## How to interpret these counts

The chart shows the highest single report each day for the selected group.
People may have arrived at different times. Longer visits can capture more
people, and overlapping reports can include the same people and dogs.
Adding reports can overstate daily use. A missing date means no reports.

## Dates and times

All dates and times use Pacific time (PT, \`${PARK.timeZone}\`), including
daylight saving time. The filename uses the download date (MM-DD-YYYY).

- \`visit_date\` is the day of the visit (YYYY-MM-DD).
- \`start_time\` and \`end_time\` use a 24-hour clock (HH:MM).
- \`duration_minutes\` is elapsed time in minutes. For a repeated hour in
  fall, the app uses the first occurrence.

## Counts

To help volunteers count independently, the three count fields stay blank
until midnight Pacific time at the end of the visit day. These rows have
\`counts_hidden=true\`. Download the data again after midnight to see the counts.
Reports for earlier visits show counts immediately, even if submitted today.
A zero means the volunteer reported zero.

- \`people\` includes the volunteer and everyone counted in \`people_with_dogs\`.
- \`people_with_dogs\` counts people accompanied by dogs.
- \`dogs\` counts all dogs observed during the visit.

## Data quality

\`quality_flagged\` is true when an organizer marks a report for
questionable data quality. Flagged reports remain in the data and contribute
to the highest counts shown on the chart.

\`awaiting_review\` is true when a count over ${LIMITS.largeCount} has not been
approved by an organizer. It stays out of the highest counts until then.
Organizers can exclude a false report. Excluded reports do not appear here.

## Location and privacy

\`has_location\` is true when the volunteer attached a location. Reports sent
before December 23, 2026 at 11:30 AM never show one, because the form then
said that only organizers could see it.
\`within_park\` compares that point with [Marin County's map of Bayfront Park](https://gis.marinpublic.com/arcgis/rest/services/MarinMap2/Open_Data_Download/MapServer/38),
including the dog park. Files downloaded before
December 25, 2026 at 3:41 PM Pacific time left out the dog park.

- \`true\` means the point is inside the park or on its boundary.
- \`false\` means the point is outside the park.
- A blank means the report has no location.

The device records its location when the volunteer shares it. GPS can be
imprecise, and a volunteer can file a report after leaving the park.

\`public_photo_count\` counts only photos the volunteer made public.
This download excludes coordinates, names, contact details, notes and photos.
`;
}

export function publicExport(csv: string, today: string, format: "csv" | "zip") {
  const [year, month, day] = today.split("-");
  const name = `bayfront-count-data-${month}-${day}-${year}`;
  const body = format === "zip"
    ? zipSync({ [`${name}.csv`]: strToU8(csv), "README.md": strToU8(readme(today)) })
    : csv;

  return new Response(body, {
    headers: {
      "content-type": format === "zip" ? "application/zip" : "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${name}.${format}"`,
      "cache-control": "public, max-age=0, must-revalidate",
      // Share one copy between downloads for a minute.
      "vercel-cdn-cache-control": "max-age=60",
    },
  });
}
