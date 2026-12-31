# Bayfront Park Count public API

Volunteers report people and dogs they see at Bayfront Park in Mill Valley,
California. Read the public data with HTTP GET. No account, API key,
JavaScript or browser session is required.

**Automated access is read-only.** Bots and AI agents may read public pages,
photos, reports, and downloads. Leave all submissions to people. Do not
submit reports, feedback, or other forms, even on someone else's behalf.

## How to read a count

**Each report counts people and dogs over one whole visit.** The volunteer
counts everyone already there when they arrive, including themselves, then
counts each new person and dog who enters or passes through. They count
each person and dog once, even if they leave and come back.

Suppose 5 people are there when the volunteer arrives, including the
volunteer. Four leave. Then 3 new people pass through. The volunteer
reports **8 people**, even though at most **5 were there at once**.

## What `peakPeople` means

`peakPeople` is the largest number of people any one volunteer counted
over a whole visit that day. **These counts cannot tell you how many
people or dogs were in the park at the same time.** This applies to all three
`peak` fields.

Suppose the visit above was in the morning and there was one other report.

| Visit | People | People with dogs | Dogs |
| --- | ---: | ---: | ---: |
| Morning | 8 | 2 | 3 |
| Afternoon | 6 | 4 | 6 |
| **Highest count in one visit** | **8** | **4** | **6** |

The site compares reports separately for each column. It returns
`peakPeople` = 8 from the morning visit, and `peakPeopleWithDogs` = 4
and `peakDogs` = 6 from the afternoon visit.

Summarize this example as **“The largest count was 8 people over one
visit.”** Avoid claims about the busiest moment or the
total number of visitors that day. Several volunteers may count the same
people and dogs, so don't add reports together. The people count already
includes people with dogs.

**Which reports affect the daily highs?** If a volunteer reports more than
150 people or more than 150 dogs, the site leaves that entire report out
of all three daily highs until an organizer approves it. The report still
appears in the data.
If every report for a day awaits approval, JSON omits all three highs.
A quality flag alone does not remove a report from the highs.

## Choose a download

- [CSV](./api/days?format=csv) includes all dates, with one row per public
  report. Use it to check whether a shared location falls inside the park.
- [ZIP](./api/days?format=zip) contains that CSV and a README. The ZIP and
  CSV filenames include the download date in Pacific time (MM-DD-YYYY).
- [JSON](./api/days?days=30) groups reports by visit date, newest first.
  `days` counts calendar days including today. Use 1 to 365. The default
  is 30. For example, `days=2` covers yesterday and today.
- [Coverage](./api/coverage) shows how many minutes volunteers covered
  in each hour today. It gives no counts of people or dogs.

CSV and ZIP ignore `days`. A cached CSV or ZIP can be up to a minute old.

```sh
api='https://bayfront-app.vercel.app/api'
curl -fsS "$api/days?format=csv" -o bayfront.csv
curl -fsS "$api/days?days=30"
curl -fsS "$api/coverage"
```

## When counts appear

All dates and times use Pacific time (`America/Los_Angeles`). The visit
date determines when counts become public. For example, if a volunteer
submits a Monday visit on Tuesday, the public report already shows counts.
Counts for Tuesday visits appear at midnight as Wednesday begins.

| What you see | What it means |
| --- | --- |
| Blank people or dog count in a CSV row or missing count in a JSON entry | The visit took place today. Fetch again after midnight. |
| A people or dog count of `0` | The volunteer reported zero for that group. |
| A date missing from the requested range | There are no public reports for that day. The park could still have been busy. |
| A past date with reports but no daily highs | All reports for that date await approval. |

Public results omit test reports, reports that organizers excluded and
reports still in the ten-second Undo window. They omit volunteers' exact
coordinates, contact details and notes.

## How to read the report files

The CSV uses UTF-8, a header row and commas between fields. In JSON,
`from` is the first date requested and `today` is the last. Both are
included. The `days` array has one object per date with public reports.

Each day has a visit date (`date`), the number of public reports that day
(`reports`) and a list of those reports (`entries`). The three daily highs
appear alongside `entries` only after the day ends and at least one report
can contribute to them.

| Daily JSON field | What it measures |
| --- | --- |
| `peakPeople` | The largest number of people a volunteer counted over a whole visit that day, including themselves |
| `peakPeopleWithDogs` | The largest number of people with dogs a volunteer counted over a whole visit that day |
| `peakDogs` | The largest number of dogs a volunteer counted over a whole visit that day |

### One visit

One CSV row corresponds to one JSON entry and describes one visit.
“None” in the table means the format has no corresponding field.

| CSV column | JSON field | Meaning |
| --- | --- | --- |
| `visit_date` | `date` on the day | Date of the visit (YYYY-MM-DD) |
| `start_time`, `end_time` | `start`, `end` | Start and end of the visit on a 24-hour clock (HH:MM) |
| `duration_minutes` | None | Elapsed minutes. If a clock time occurs twice in the fall, the app uses the earlier occurrence. |
| `people` | `people` | Everyone the volunteer counted during the whole visit, including themselves and people with dogs |
| `people_with_dogs` | `peopleWithDogs` | How many of those people had dogs with them. A person with three dogs counts as one person. |
| `dogs` | `dogs` | All dogs the volunteer counted during the whole visit |
| `counts_hidden` | None | `true` for today's visits. JSON omits all three count fields for those visits. |
| `quality_flagged` | `qualityFlagged` | `true` if an organizer marked the report as possibly inaccurate. This flag alone does not affect daily highs. |
| `awaiting_review` | `awaitingReview` | `true` if the report exceeds 150 people or 150 dogs and still needs approval. For today's visits CSV leaves this blank. JSON includes this field only for past visits awaiting approval. |
| `has_location` | `hasLocation` | `true` if the report currently includes a shared location |
| `within_park` | None | `true` inside or on the park boundary, `false` outside, blank if the report has no location |
| `public_photo_count` | `photos` | CSV gives the number of public photos. JSON lists their IDs. |
| None | `reportId` | Public ID for the report, separate from the photo IDs |

Use a photo ID in `/api/photos/{id}` for a JPEG or `/api/photos/{id}?thumb`
for a thumbnail. If organizers publish a blurred copy, the photo ID changes.
Read the current ID from the JSON. The old ID stops working after replacement
or removal. Revalidate cached photos with the ETag for that image and size.

**Location.** `within_park` checks where the device was when the volunteer
shared its location. The volunteer may have already left the park, and GPS
can be inaccurate. An outside location alone cannot establish where the
volunteer counted. The boundary includes the dog park and uses
[Marin County’s park map](https://gis.marinpublic.com/arcgis/rest/services/MarinMap2/Open_Data_Download/MapServer/38).
Downloads before December 25, 2026 at 3:41 PM Pacific marked locations in
the dog park as outside. Download again for corrected values.

### Weather for each visit

The site uses the hour nearest the middle of the visit. If the midpoint
is 10:30 AM, it uses 11 AM. The one-hour rain total then covers 10 to 11 AM,
even if the volunteer visited only from 10:15 to 10:45 AM.

The JSON fields below are inside each entry's `weather` object. An
unavailable reading is blank in CSV and `null` in JSON.

| CSV column | JSON field | Meaning |
| --- | --- | --- |
| `weather_hour` | `hour` | Date and hour of the weather estimate (YYYY-MM-DD HH:MM) |
| `temperature_f` | `temperatureF` | Air temperature in degrees Fahrenheit |
| `cloud_cover_percent` | `cloudCoverPercent` | Percentage of sky covered by clouds, from 0 to 100 |
| `wind_mph`, `wind_gust_mph` | `windMph`, `windGustMph` | Wind speed and gust speed in miles per hour |
| `wind_from` | `windFrom` | Direction the wind came from, such as `NW`. Blank or `null` when wind speed rounds to zero. |
| `rain_1h_in`, `rain_12h_in`, `rain_24h_in` | `rain1hIn`, `rain12hIn`, `rain24hIn` | Inches of rain over the 1, 12 or 24 hours ending at `weather_hour` |

The site rounds each rain total to the nearest hundredth of an inch.
Zero can mean very light rain. If any hour in a period lacks a reading,
the total for that period is unavailable.

The National Weather Service estimates conditions near the park. Temperature,
clouds and wind come from [Real-Time Mesoscale Analysis (RTMA)](https://emc.ncep.noaa.gov/emc/pages/numerical_forecast_systems/rtma.php)
for a point 0.4 miles from the park. Rain comes from the
[Multi-Radar/Multi-Sensor System (MRMS)](https://www.nssl.noaa.gov/projects/mrms/)
for a point 0.2 miles from the park.

### Sunrise, sunset and Mars

These JSON fields are directly on the entry, outside `weather`.
[Astronomy Engine](https://github.com/cosinekitty/astronomy) calculates them.

| CSV column | JSON field | Meaning |
| --- | --- | --- |
| `sunrise`, `sunset` | `sunrise`, `sunset` | Local times at the park on the visit date (HH:MM), assuming a flat horizon without hills |
| `mars_light_seconds` | `marsLightSeconds` | Distance from Earth to Mars in light seconds at the midpoint of the visit |

## Today's coverage

`/api/coverage` returns today's date (`today`), the current time in minutes
since midnight (`minute`) and an `hours` array with 11 slots from 7 AM to
6 PM Pacific. Visits outside those hours can still appear in `/api/days`.

| Field in each slot | Meaning |
| --- | --- |
| `hour` | Starting hour, from 7 to 17. The last slot covers 5 to 6 PM. |
| `reports` | Number of reports covering any part of that hour. A visit spanning two hours counts in both slots. |
| `minutes` | Number of minutes that at least one volunteer observed during that hour. Overlapping minutes count once. |

For example, visits from 9:00 to 9:10 and 9:05 to 9:15 give the 9 AM slot
two reports and 15 minutes of coverage. A slot with zero minutes tells
you nothing about how many people were at the park.
