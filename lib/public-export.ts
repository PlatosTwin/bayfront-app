import { strToU8, zipSync } from "fflate";
import { LIMITS, PARK } from "./park";

function readme(today: string) {
  return `# Bayfront Park Count

Mill Valley, California · Downloaded ${today} (Pacific time)

Each row in the CSV file is one public report. Volunteers count each person
and dog once over their whole visit, including anyone who passes through.
The file covers all dates and leaves out test reports.

## How to interpret these counts

The Highest counts chart on the site shows the largest number in any one
report each day. Don't add reports together to get a daily total. Two visits
can overlap, so the same people and dogs can be in both reports. People in
one report may have arrived at different times, and longer visits can
include more people. If a date is missing, the public data has no
reports for that day. The park may still have been busy.

## Dates and times

All dates and times are Pacific time (\`${PARK.timeZone}\`), including
daylight saving time. The date in the filename is the day you downloaded
the file (MM-DD-YYYY).

- \`visit_date\` is the day of the visit (YYYY-MM-DD).
- \`start_time\` and \`end_time\` use a 24-hour clock (HH:MM).
- \`duration_minutes\` is the length of the visit in minutes. When clocks go
  back in fall, one hour happens twice. The app assumes the visit was in
  the first of those two hours.

## Counts

- \`people\` is everyone the volunteer counted, including the volunteer and
  everyone in \`people_with_dogs\`.
- \`people_with_dogs\` is the number of people who had a dog with them.
- \`dogs\` is the number of dogs.

A zero means the volunteer looked and counted none.

\`counts_hidden\` is \`true\` for today's visits. Their three counts stay blank
until midnight Pacific time, so nobody is influenced by other people's counts.
To get today's counts, download the data again after midnight. Counts from
earlier dates are never hidden, even in a report sent today.

## Data quality

\`quality_flagged\` is \`true\` when an organizer thinks the report may be
inaccurate. Flagged reports stay in this file and in the Highest counts chart.

\`awaiting_review\` is \`true\` when a report has more than ${LIMITS.largeCount} people or dogs
and no organizer has approved the count yet. The chart leaves the report out
until an organizer approves the count. The column is blank while counts are
hidden.

Organizers can exclude a false report. This file leaves out excluded reports.

## Location and privacy

\`has_location\` is \`true\` when the report has a location that the
volunteer shared.

\`within_park\` says whether the shared location is inside the park. The app
compares the location with [Marin County's map of Bayfront Park](https://gis.marinpublic.com/arcgis/rest/services/MarinMap2/Open_Data_Download/MapServer/38),
including the dog park.

- \`true\` means the location is inside the park or on its boundary.
- \`false\` means the location is outside the park.
- A blank means the report has no location, because the volunteer didn't
  share one or an organizer erased it.

Files downloaded before December 25, 2026 at 3:41 PM Pacific time show
\`false\` for locations in the dog park. Download the data again to get the
corrected values.

A location outside the park doesn't prove a false report. GPS can be wrong,
and a volunteer can send a report after leaving the park.

\`public_photo_count\` is the number of photos the volunteer made public.

## Weather, sun and Mars

These columns describe the moment halfway between \`start_time\` and
\`end_time\`. A blank means there was no usable reading. A blank never means zero.

- \`temperature_f\` is the temperature in degrees Fahrenheit.
- \`cloud_cover\` is \`clear\`, \`mostly clear\`, \`partly cloudy\`,
  \`mostly cloudy\`, \`overcast\`, or \`obscured\` when fog or smoke hid the
  sky. Airport sensors don't see clouds above 12,000 feet.
- \`wind_mph\` is the wind speed in miles per hour, and 0 means no wind.
  \`wind_gust_mph\` is the speed of gusts, and is blank if there were none.
- \`wind_from\` is the direction the wind came from, such as \`NW\`, or
  \`variable\`. The column is blank when there was no wind.
- \`rain_12h_in\` and \`rain_24h_in\` are the inches of rain in the 12 and 24
  hours before that moment. The gauge reports once an hour, so each period can
  start and end up to 30 minutes early or late. Less than 0.01 inch counts as
  0. If one hourly report is missing, the total is blank.
- \`weather_observed_at\` is the time of the temperature, cloud and wind
  reading (YYYY-MM-DD HH:MM). The site uses the reading closest to the
  middle of the visit, and none from more than an hour away.
- \`weather_station\` is the airport that measured temperature, clouds and wind.
  \`KDVO\` is Gnoss Field in Novato, 18 miles from the park.
- \`rain_station\` is the airport that measured the rain. \`KOAK\` is Oakland
  airport, 20 miles from the park.
- \`sunrise\` and \`sunset\` are the times at the park on the visit date
  (HH:MM). They are calculated for a flat horizon, without the hills.
- \`mars_light_seconds\` is the distance from Earth to Mars in light seconds.
  One light second is the distance light travels in a second, about 186,000
  miles. This column is just for fun.

The weather at the park can differ from the weather at the airports. Rain
varies most, because hills make some places much wetter than others.

Weather readings come from the National Weather Service's
[Aviation Weather Center](https://aviationweather.gov/data/metar/?ids=KDVO,KOAK).
Sunrise, sunset and the distance to Mars are calculated with
[Astronomy Engine](https://github.com/cosinekitty/astronomy).

This file leaves out exact locations, names, contact details, notes and photos.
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
