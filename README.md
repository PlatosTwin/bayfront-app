# Bayfront Park Count

Neighbors count people and dogs at Bayfront Park in Mill Valley, California. No account needed.

[Log a visit](https://bayfront-app.vercel.app/#log) · [Coverage](https://bayfront-app.vercel.app/#coverage) · [Past Days](https://bayfront-app.vercel.app/#past) · [Print a QR sign](https://bayfront-app.vercel.app/poster) · [Save Bayfront Dog Park](https://www.savebayfrontdogpark.org/)

## Log a visit

1. Log a visit that started within the past 48 hours. Set **From** and **To** on the same date in Pacific time. Both times must be at or before now. The form suggests a 30-minute visit ending at the last five-minute mark. For today, tap **15 min**, **30 min** or **60 min** to set both times. The shortcuts and **Now** round down, so 2:09 becomes 2:05. You can still edit either time.
2. Count everyone already there *and everyone who passes through* during your visit. Include yourself in **Total people**. Enter **People with dogs** before adding dogs. Tap a number to type, or hold **+** or **−** to count faster.
3. On a phone, you can attach up to 10 images with **Take photo** or **Add photos**. Review the sharing setting and tap **Save count**.
4. Check the details if prompted. Confirm visits longer than one hour. The app rejects visits longer than two hours and warns when you enter more than 50 people or more than 50 dogs. Choose **Keep editing** to correct a mistake.
5. The confirmation appears as soon as the count is saved. For today’s visits during coverage hours, it shows how much of each hour is covered, including your visit. The public board updates after the ten-second Undo window. Tap **×**, tap outside the notification, or press Escape to dismiss it. **Undo** stays on the confirmation for the rest of the ten seconds. You can start another visit immediately.

## Find a time to help

Open **Coverage** to see today’s hourly reports from 8 AM to 5 PM Pacific. Tap the hint above today’s visit form to reach the same view. You can switch tabs without losing your draft. No signup is needed.

An hour is covered when reports account for at least 15 distinct minutes in that hour. For example, visits from 2:00 to 2:10 and 2:05 to 2:15 cover 15 minutes together. A visit that crosses an hour boundary contributes only the minutes spent in each hour. The progress total includes completed hours only. The current hour is highlighted and future hours show **Upcoming**.

The current-hour hint and the board refresh every minute while visible and when you return to the tab. They include flagged reports and exclude tests and reports still within the Undo window. The public [coverage feed](https://bayfront-app.vercel.app/api/coverage) gives the Pacific date, minutes since midnight, and each hour’s report count and observed minutes. People and dog counts stay hidden.

## What people can see

**Past Days** shows 30 days of visit times and shared photos. Today’s visits show **Submitted**. We hide their counts until midnight Pacific time to help everyone count independently. Counts for earlier visits appear immediately, even if someone logs them today.

The 14-day **Highest counts** chart shows each past day’s highest single report for **People**, **People with dogs**, or **Dogs**. A check mark means someone reported a visit today. Select a day to see its reports.

### How to interpret these counts

Each report covers a whole visit. For example, ten people might leave before another ten arrive, giving a count of 20. Longer visits can capture more people. Different reports can supply the highest count for each group. People with dogs are part of the total people count.

Visits can overlap. Adding reports can count the same people and dogs twice. A missing day means nobody reported. Flagged reports still contribute to the chart. You can request a review of a report from Past Days.

### Download the data

On desktop, open **Data export** above **Highest counts**. Choose **Export CSV (.zip)** to download `bayfront-count-data-mm-dd-yyyy.csv` and a `README.md` that explains the columns and privacy rules. The CSV includes one row per public report for all dates, even when you select a single day.

Filenames use the download date in Pacific time. Visit dates use `YYYY-MM-DD`, and times use the 24-hour Pacific clock. Each row includes the duration in minutes, the three counts, whether a location was attached, and the number of shared photos. Today’s count fields stay blank with `counts_hidden=true` until midnight Pacific time. Download again after midnight to get those counts. A zero means the observer reported zero.

**Photos start private.** Turning on **Make photos public** shares every photo on that visit. Public links keep working after the visit leaves Past Days. The app strips original filenames and embedded metadata, including GPS tags. People and places in the image remain visible.

**Only organizers can see notes, contact details, coordinates, and feedback.** A pin in Past Days shows that a report includes a location. The number beside the pin in the day’s heading tells you how many reports include one.

The CSV field `within_park` is `true` for a point inside or on the mapped boundary of Bayfront Park, `false` for a point outside, and blank without a location. The database checks the attached point against a [saved copy](lib/bayfront-park.json) of [Marin County’s park map](https://gis.marinpublic.com/arcgis/rest/services/MarinMap2/Open_Data_Download/MapServer/38). GPS can be imprecise, and volunteers can report a visit after leaving. The organizer review flag uses a separate distance check.

**Your device remembers your contact details.** After you save a visit, the browser keeps your name, email, and phone number for the next one. It keeps your choice to share location as soon as you make it, but never the location itself. If you shared last time, starting the form attaches your current location. Tap **Forget** under **Contact & location** to clear all of this.

Send **Feedback** from any tab without losing your draft.

## Public API

The [agent guide](public/AGENTS.md) lists the public fields and query options. The site serves it at `/AGENTS.md` and links to it from `/llms.txt` and the desktop **Data export** panel.

Use these read-only URLs without an API key. The first returns the full CSV, including `within_park`. The second returns the Past Days JSON grouped by visit date, including whether each report has a location. Set `days` from 1 to 365 for JSON. The default is 30.

```sh
api='https://bayfront-app.vercel.app/api/days'
curl -fsS "$api?format=csv" -o bayfront.csv
curl -fsS "$api?days=30"
```

Both formats exclude test visits and coordinates. Until midnight Pacific time, today's count fields are blank in CSV and omitted in JSON.

## For organizers

Sign in to [Admin](https://bayfront-app.vercel.app/admin) to review counts and site activity. Sessions last eight hours. Sign out on shared devices. All dates and hours use Pacific time.

| Section | What to look for |
| --- | --- |
| Overview | Today’s reports, weekly comparisons, highest counts, and the latest submission. Switch the 14-day chart between reports, people, people with dogs, and dogs. |
| Reports | All reports, including labeled tests and private photos. Expand a report to see contact details and flags. |
| Coverage | Days and hours with few observations in the last 30 days. A cell counts distinct dates with any overlap in that hour. A dash means no observation. |
| Data quality | Location and count flags, plus possible duplicates with the same visit date, times, and counts. Open a report to check it. Flags leave reports intact. |
| Activity | Visits, starts, completions, and trends by source, device type, and operating system. It also shows how often people used the main controls, except the count buttons. A visit with multiple saves counts as one completion. |
| Feedback | Filter by category or status. Mark messages read or unread, resolve them, or reopen them. Status is shared across organizers. Resolving also marks a message read. |
| System health | Check database response time and review issues by category, browser, and operating system. The dot turns amber for server errors recorded in the last hour. |

**Export all CSV** in Reports and Feedback includes every page regardless of filters. Keep downloads private. Observation summaries exclude test reports and use the visit date. Site activity excludes test-only visits and uses the date the browser tab first opened.

A random ID in session storage groups activity in one browser tab until 30 minutes of inactivity. The activity table stores the ID, day, QR source flag, form and test flags, number of saves, and:

- times of the first event, first edit, first save, and last event;
- device type, vendor, and model, operating system, browser, their versions, and the user-agent string;
- approximate country, region, and city, which Vercel derives from the connection;
- language, time zone, screen and window size, pixel ratio, touch points, connection type, color scheme, whether the site was opened from the home screen, and the referring site’s host name.

A second table, `visit_actions`, stores the time of each action from a [fixed list](lib/actions.ts), such as opening Past Days, selecting a chart day, or a failed save. It never stores typed text, counts, visit dates or times, or photos. A visit keeps about 500 actions at most, and they are deleted with it.

Details a browser does not share stay empty. iPhones never share their model, and some browsers report an older, fixed system version. The tables contain no contact details, IP address, or precise location. Admin shows the last 30 days. The tables keep visits for two years, and the next activity event deletes older ones. Counts are approximate because browsers can block tracking or clear storage.

Each report and feedback message stores the ID of the session that sent it in a `site_visit_id` column. This ties it, including any name and contact details, to that session’s device, city, and actions. The link is empty for older rows and when the browser sends no ID. It appears only in the database, never in the public pages, Admin, or the CSV. To list the actions behind report 42:

```sql
select a.happened_at, a.action
from entries e
join visit_actions a on a.visit_id = e.site_visit_id
where e.id = 42
order by a.happened_at, a.id;
```

For a feedback message, use `feedback` in place of `entries`.

**Email alerts** go to one organizer address for each new report and feedback message. Report alerts open with the day so far: the number of reports, peak people, and peak dogs, including the new report but not test reports. A report for an earlier date shows that date’s totals instead. They then show the visit date and time, the counts, and a yes or no for photos, notes, name, email, phone, and location. Feedback alerts include the feedback text. The name and contact fields, visit notes, and location stay in Admin. Feedback text is sent as written. Set the keys for Production only. Resend’s free plan stops at 100 emails a day, and alerts past a limit are not sent later. Test visits also send an alert, labeled **Test report**. A failed alert never blocks a submission and appears in System health.

To **log a test visit**, enter `##314##` in **Visit notes** and confirm the button reads **Save test visit**. The visit and its photos stay out of public results. Admin labels it **Test data**. Filter the reports CSV to `is_test = false` before analyzing counts. Tests still use storage and count toward submission limits.

The [QR sign](https://bayfront-app.vercel.app/poster) opens the visit form with the `#qr` tag. Older signs still work and appear under **Direct or other**. For a different destination, append `?url=` and a URL-encoded link. Some long links need the center for scanning, so the paw disappears. Scan a proof copy before printing more signs.

## Run locally

From the repository root, use Node.js 24 and npm. Leave `DATABASE_URL` unset to use local Postgres via PGlite in `.data/pglite`.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). If macOS reports an FSEvent error, run `WATCHPACK_POLLING=true npm run dev -- --webpack`.

Build before running the tests. They create and remove their own local database.

```sh
npm run lint
npm run build
npm test
```

See the [design guide](DESIGN.md) for layout and interaction checks.

## Deployment

Vercel deploys `main` from GitHub. The app creates its tables on first use. Keep production secrets separate from local and preview settings.

On Vercel, [BotID Basic](https://vercel.com/docs/botid) checks report, feedback, activity, diagnostic, and sign-in requests. These POST routes require a completed human check. They reject verified bots, other detected bots, skipped checks, and incomplete results. If verification fails, the server declines the request. Bots and agents can still read public pages, photos, and data through GET requests. Leave system environment variables and OIDC enabled. Local builds skip BotID.

| Server variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon Postgres connection string. Required on Vercel. |
| `ORGANIZER_PASSWORD_HASH` | Enables Admin sign-in. Store the hash only. |
| `IP_SALT` | Random secret for hashing IP addresses used to limit submissions. |
| `ADMIN_TOKEN` | Optional, separate random secret for scripted exports. |
| `RESEND_API_KEY`, `ALERT_EMAIL` | Optional. Together they turn on [email alerts](lib/alerts.ts) through [Resend](https://resend.com). |
| `ALERT_FROM` | Optional sender on a domain verified in Resend. The default sender only reaches the address on the Resend account. |
| `PARK_LAT`, `PARK_LNG`, `PARK_RADIUS_M` | Optional overrides for the [park center and review radius](lib/park.ts). |

<details>
<summary>Organizer access, exports, and data review</summary>

### Set or change the organizer password

Run this in Bash or Zsh to generate the [sign-in hash](lib/organizer.ts). Store the output as `ORGANIZER_PASSWORD_HASH` in Vercel or in `.env.local` for local development.

```sh
(
  printf 'Organizer password: '
  IFS= read -rs password || exit 1
  printf '\n'
  [ -n "$password" ] || exit 1
  printf '%s' "$password" | node -e '
    const crypto = require("node:crypto")
    const salt = crypto.randomBytes(16).toString("hex")
    const password = require("node:fs").readFileSync(0)
    const key = crypto.scryptSync(password, salt, 64, {
      N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024
    })
    console.log(salt + ":" + key.toString("hex"))
  '
)
```

Deploying a new hash invalidates existing sessions on that deployment. Missing or malformed hashes disable sign-in.

### Scripted exports

Send `Authorization: Bearer <ADMIN_TOKEN>` in the request header. Keep the token out of URLs. The [export endpoint](app/api/export/route.ts) also accepts an organizer session.

| GET request | Download |
| --- | --- |
| `/api/export` | Reports CSV, including private fields, flags, photo counts, and test status |
| `/api/export?type=feedback` | Feedback CSV, including optional email addresses and read and resolution status |
| `/api/export?entry=42&photo=2` | Second photo for report 42. Use the report `id` and a number from 1 to `photo_count`. |

### Monitoring

[Diagnostic events](lib/diagnostics.ts) cover browser errors, location issues, failed requests, photo errors, bot blocks, and server failures. The app saves daily totals and first and last times for each category and browser/OS family. The diagnostic table never receives exception text, URLs, stacks, form fields, IP addresses, or device identifiers.

Repeated events are limited. Older data expires from the 30-day view and is deleted on the next diagnostic write or health check. The database check runs when you open or refresh System health. If the database is down, Admin may also be unavailable. Check [Vercel logs](https://vercel.com/docs/logs/runtime) for recent server failures. Offline browser events can be lost when the tab closes.

### Review flags and storage

[Review flags](app/api/entries/route.ts) never block a report.

| Flag | Default condition |
| --- | --- |
| `outside_park` | Shared location more than 500 m from the park center |
| `odd_hour` | Start before 5 AM or end after 10 PM |
| `large_count` | More than 150 people or dogs |

Reports store a salted IP hash and the browser's user-agent string. Each IP address can submit 20 visits and 10 feedback messages per hour.

To unpublish photos and retain organizer copies, a database administrator can set `public_id` and `thumbnail` to `NULL` for the matching `entry_id` in `entry_photos`.

</details>
