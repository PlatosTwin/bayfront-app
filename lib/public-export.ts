import { strToU8, zipSync } from "fflate";
import { LIMITS, PARK } from "./park";

function readme(today: string) {
  return `# Bayfront Park Count

Mill Valley, California · Downloaded ${today} (Pacific time)

Each row in the CSV file is one public report. Volunteers count each person
and dog once over their whole visit, including anyone who passes through.
The file covers all dates and leaves out test reports.

## How to interpret these counts

Suppose 5 people are at the park when the volunteer arrives, including
the volunteer. Four leave. Then 3 new people pass through. The volunteer
reports 8 people, even though at most 5 were there at once.

The Highest counts chart compares whole visits. It shows the highest
count in one visit each day for the group you select. Different visits
can have the highest counts for people, people with dogs and dogs.
Reports awaiting approval stay out of the chart.

Don't add reports together to get a daily total. The same people and
dogs may appear in several reports. Longer visits can include more
people. If a date is missing, the public data has no reports for that
day. The park may still have been busy.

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
inaccurate. A flag alone does not exclude a report from the file or chart.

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

The weather is for the hour nearest the middle of the visit, halfway between
\`start_time\` and \`end_time\`. A blank means the weather was not available. A
blank never means zero.

- \`temperature_f\` is the temperature in degrees Fahrenheit.
- \`cloud_cover_percent\` is how much of the sky clouds covered, from 0 to 100.
- \`wind_mph\` is the wind speed and \`wind_gust_mph\` is the speed of gusts, in
  miles per hour.
- \`wind_from\` is the direction the wind came from, such as \`NW\`. The column
  is blank when the wind speed is 0.
- \`rain_12h_in\` and \`rain_24h_in\` are the inches of rain in the 12 and 24
  hours before \`weather_hour\`. The site rounds all rain totals to the
  nearest hundredth of an inch. If one hour is missing, the total is blank.
- \`rain_1h_in\`, the last column, is the inches of rain in the hour before
  \`weather_hour\`.
- \`weather_hour\` is the hour that the weather is for (YYYY-MM-DD HH:MM).
- \`sunrise\` and \`sunset\` are the times at the park on the visit date
  (HH:MM). They are calculated for a flat horizon, without the hills.
- \`mars_light_seconds\` is the distance from Earth to Mars in light seconds,
  at the middle of the visit.
  One light second is the distance light travels in a second, about 186,000
  miles. This column is just for fun.

The weather is an official estimate, not a reading from a sensor at the park.
Every hour the National Weather Service combines readings from weather
stations, radar and satellites, and estimates the weather between them.
Temperature, clouds and wind come from the
[Real-Time Mesoscale Analysis (RTMA)](https://emc.ncep.noaa.gov/emc/pages/numerical_forecast_systems/rtma.php),
for a point 0.4 miles from the park. Rain comes from the
[Multi-Radar/Multi-Sensor System (MRMS)](https://www.nssl.noaa.gov/projects/mrms/),
for a point 0.2 miles from the park.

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
