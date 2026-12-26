# Bayfront Park Count public API

Volunteers report people and dogs they see at Bayfront Park in Mill Valley,
California. Read the public data with HTTP GET. No account, API key,
JavaScript or browser session is required.

**Automated access is read-only.** Bots and AI agents may read public pages,
photos, reports, and downloads. Leave all submissions to people. Do not
submit reports, feedback, or other forms, even on someone else's behalf.

## Choose a format

- [CSV](./api/days?format=csv) has one row for each public report from every
  date. Only CSV and ZIP say whether a shared location was inside the park.
- [ZIP](./api/days?format=zip) contains the same CSV and a guide to its
  columns. The date in each filename is the day of the download, in Pacific
  time (MM-DD-YYYY).
- [JSON](./api/days?days=30) groups recent reports by visit date, newest
  first. Set `days` to an integer from 1 to 365, including today. The
  default is 30. The CSV and ZIP ignore the date range.

Run these examples in a terminal to save CSV or print JSON.

```sh
api='https://bayfront-app.vercel.app/api/days'
curl -fsS "$api?format=csv" -o bayfront.csv
curl -fsS "$api?days=30"
```

## Read the data

All dates and times are Pacific time (`America/Los_Angeles`), on a 24-hour
clock. Counts for today's visits stay hidden until midnight Pacific time.
Until midnight, the CSV leaves today's counts blank, and JSON leaves out
today's counts and peaks. To get today's counts, fetch the data again after
midnight. A zero means the volunteer looked and counted none. If a date is
missing, the public data has no reports for that date.

The CSV uses UTF-8, a header row and commas between fields.

| Column | Meaning |
| --- | --- |
| `visit_date` | Visit date in YYYY-MM-DD format |
| `start_time`, `end_time` | Local times in HH:MM format |
| `duration_minutes` | Length of the visit in minutes. When clocks go back in fall, one hour happens twice. The app assumes the visit was in the first of those two hours |
| `people` | Everyone the volunteer counted, including the volunteer |
| `people_with_dogs` | How many of those people had a dog with them |
| `dogs` | Number of dogs |
| `counts_hidden` | True until midnight for today's visits, while the three counts are blank |
| `has_location` | True if the report has a location that the volunteer shared |
| `public_photo_count` | Number of photos the volunteer made public |
| `within_park` | True if the shared location is inside the park or on its boundary, false if outside, blank if the report has no location |
| `quality_flagged` | True when an organizer thinks the report may be inaccurate |
| `awaiting_review` | True when a report has more than 150 people or dogs and no organizer has approved the count. Blank while counts are hidden |

JSON includes `today`, `from` and a `days` array. Each day has `date`,
`reports`, `entries` and, for earlier dates, `peakPeople`, `peakPeopleWithDogs` and `peakDogs`.
Each entry includes `reportId` (a public report identifier), `start`, `end`, `hasLocation`, `qualityFlagged` and
`photos` (public photo IDs). Earlier visits also include `people`,
`peopleWithDogs` and `dogs`. Flagged reports stay in the data and count
toward the peaks, unless they are waiting for approval.

A report with more than 150 people or dogs stays out of the peaks until an
organizer approves the count. Before approval, the entry includes
`awaitingReview: true`. If every report on a day is waiting for approval,
JSON leaves out that day's peaks. Organizers can exclude a false
report from all public data. CSV and ZIP downloads can be a minute old.

## Interpret results

- Volunteers count each person and dog once over the entire visit,
  including everyone already there and everyone who passes through.
- Each peak field is the highest count for that group in one report.
  People may have arrived at different times. Visits can overlap, so
  adding reports can count the same people and dogs more than once.
- `within_park` compares the location the volunteer shared with
  [Marin County’s park map](https://gis.marinpublic.com/arcgis/rest/services/MarinMap2/Open_Data_Download/MapServer/38),
  including the dog park. Files downloaded before December 25, 2026 at 3:41 PM
  Pacific time show `false` for locations in the dog park. GPS can be wrong,
  and volunteers can send a report after leaving the park.
- Public data leaves out test reports, reports that organizers excluded,
  reports sent in the last ten seconds (which can still be undone), exact
  locations, contact details and notes.
