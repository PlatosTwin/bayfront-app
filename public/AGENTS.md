# Bayfront Park Count public API

Volunteers report people and dogs they see at Bayfront Park in Mill Valley,
California. Read the public data with HTTP GET. No account, API key,
JavaScript or browser session is required.

**Automated access is read-only.** Bots and AI agents may read public pages,
photos, reports, and downloads. Leave all submissions to people. Do not
submit reports, feedback, or other forms, even on someone else's behalf.

## Choose a format

- [CSV](./api/days?format=csv) includes every public report, one row per
  visit. Use this format for the park boundary check or complete history.
- [ZIP](./api/days?format=zip) contains the same CSV and a README.
  Both filenames use the Pacific download date in MM-DD-YYYY format.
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

Dates and 24-hour times use Pacific time (`America/Los_Angeles`).
Count visibility depends on the visit date. Until midnight at the end of
that day, CSV counts are blank and JSON omits the counts and peaks.
Fetch again after midnight. A reported zero is a real value. A missing
date means no reports for that day in the requested range.

The CSV uses UTF-8, a header row and commas between fields.

| Column | Meaning |
| --- | --- |
| `visit_date` | Visit date in YYYY-MM-DD format |
| `start_time`, `end_time` | Local times in HH:MM format |
| `duration_minutes` | Elapsed minutes in Pacific time, using the first occurrence of a repeated hour |
| `people` | People observed, including the volunteer |
| `people_with_dogs` | Subset of people accompanied by dogs |
| `dogs` | Dogs observed |
| `counts_hidden` | True while the three counts are withheld |
| `has_location` | True if the volunteer attached a location. Always false for reports sent before December 23, 2026 at 11:30 AM Pacific time, when the form said only organizers could see it |
| `public_photo_count` | Number of photos shared publicly |
| `within_park` | True inside or on the park boundary, false outside, blank without a location |
| `quality_flagged` | True when an organizer flags a report for questionable data quality |
| `awaiting_review` | True when a count over 150 people or dogs has not been approved. Blank while counts are withheld |

JSON includes `today`, `from` and a `days` array. Each day has `date`,
`reports`, `entries` and, for earlier dates, `peakPeople`, `peakPeopleWithDogs` and `peakDogs`.
Each entry includes `reportId` (a public report identifier), `start`, `end`, `hasLocation`, `qualityFlagged` and
`photos` (public photo IDs). Earlier visits also include `people`,
`peopleWithDogs` and `dogs`. Flagged reports remain in the data and
contribute to daily peaks.

Counts over 150 people or dogs stay out of the peaks until an organizer
approves them. Their entries include `awaitingReview: true`. If a day has
only such reports, its peak fields are absent. Organizers can exclude a false
report from all public data. CSV and ZIP downloads can be a minute old.

## Interpret results

- Volunteers count each person and dog once over the entire visit,
  including everyone already there and everyone who passes through.
- Each peak field is the highest count for that group in one report.
  People may have arrived at different times. Visits can overlap, so
  adding reports can count the same people and dogs more than once.
- The boundary check uses the device location at the time of sharing and
  [Marin County’s park map](https://gis.marinpublic.com/arcgis/rest/services/MarinMap2/Open_Data_Download/MapServer/38),
  including the dog park. Files downloaded before December 25, 2026 at 3:41 PM
  Pacific time left out the dog park. GPS can be imprecise and volunteers can report after leaving the park.
- `has_location`, `hasLocation` and `within_park` say nothing about a location
  on reports sent before December 23, 2026 at 11:30 AM Pacific time.
- Public data excludes test reports, coordinates, contact details, and notes.
