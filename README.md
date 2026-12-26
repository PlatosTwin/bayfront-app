# Bayfront Park Count

Neighbors count people and dogs at Bayfront Park in Mill Valley, California. No account needed.

[Log a visit](https://bayfront-app.vercel.app/#log) · [Coverage](https://bayfront-app.vercel.app/#coverage) · [Past Days](https://bayfront-app.vercel.app/#past) · [Print a QR sign](https://bayfront-app.vercel.app/poster) · [Save Bayfront Dog Park](https://www.savebayfrontdogpark.org/)

## Log a visit

1. **Set the time.** The form suggests the last 30 minutes, starting no earlier than midnight. For today, tap **15 min**, **30 min** or **60 min** to set both times. Like **Now**, these shortcuts round the end down to the latest five-minute mark. At 2:09 PM, **15 min** selects 1:50–2:05 PM. The times stay put while you count. Tap **From** or **To** to edit either one. AM and PM change as you scroll the hour between 11 and 12.
2. **Count everyone already there** *and everyone who passes through* during your visit. Include yourself in **Total people**. **People with dogs** is part of that total. Enter it before adding dogs. One person can bring several dogs. Tap a number to type or hold **+** or **−** to count faster.
3. **Add optional details.** Tap **Visit notes** to start typing, or open **Contact & location**. On a phone, use **Take photo** or **Add photos** for up to 10 images. Photos start private.
4. **Save count.** Check any warnings and confirm or choose **Keep editing**. The confirmation appears immediately. Use **Undo** within ten seconds to withdraw the report and return to your draft. You can dismiss the notification with **×**, a tap outside it or Escape. Undo stays on the confirmation for the remaining time.

**If the page reloads before you save,** the date, times, counts and notes come back. Add any photos again. Contact details you typed for the first time and an attached location aren’t kept. Choose **Start over** to clear the count.

Visits must start within the past 48 hours and fit on one Pacific calendar date. Both times must be at or before now. The shortcuts appear only for today. One is unavailable if the full interval cannot be entered on that date. Visits over one hour need confirmation and the maximum is two hours. The app asks you to check counts over 50 people or 50 dogs. It also asks about more than six dogs for each person with dogs. If the count is right, tap **Confirm and save**. If you count only one person, it asks whether you were the only person there and reminds you to include everyone who passes through. If several of these apply, the app lists each one with its own icon. Each field allows up to 500.

## Find a time to help

Open [Coverage](https://bayfront-app.vercel.app/#coverage) to see nine hourly slots from 8 AM to 5 PM Pacific every day. No signup or shift commitment is needed. You can log visits outside those hours, too.

- **Now** marks the current hour. **Count needed** means nobody has reported yet. A partial hour shows the number of reports and minutes covered. Short counts help.
- A **check mark** means at least 15 distinct minutes are covered. Additional reports are welcome. The progress total includes only completed hours.
- **No reports** marks a past hour with no observations. **Upcoming** marks a future hour.

Overlapping minutes count once. Visits from 2:00 to 2:10 and 2:05 to 2:15 cover 15 minutes together. A visit from 2:50 to 3:10 contributes ten minutes to each hour.

During coverage hours, the hint above the form shows the current hour’s reports and suggests how you can help. Tap it to open Coverage without losing your draft. The hint and board refresh every minute during those hours and when you return to the tab. Once the hint appears, it stays while you count, even if coverage can’t load or the hours end. If a refresh fails, Coverage and Past Days keep the last numbers and say **Couldn’t refresh**.

For a visit that overlaps today’s coverage hours, the confirmation shows progress for each hour it touches when coverage data is available. It includes your visit right away. The public board includes it after the ten-second Undo window closes. Flagged reports count toward coverage. Test visits stay private.

## What people can see

**Past Days** shows 30 days of visit times and shared photos. Each day’s timeline runs from 6 AM to 10 PM, or midnight to midnight if a visit falls outside those hours. Today’s visits show **Submitted**. We hide their counts until midnight Pacific time to help everyone count independently. After the Undo window closes, a report for an earlier date shows its counts even if someone logged it today.

The 14-day **Highest counts** chart shows each past day’s highest single report for **People**, **People with dogs**, or **Dogs**. A check mark means someone reported a visit today. Select a day to see its reports.

### How to interpret these counts

Each report covers a whole visit. For example, ten people might leave before another ten arrive, giving a count of 20. Longer visits can capture more people. Different reports can supply the highest count for each group. People with dogs are part of the total people count.

Visits can overlap. Adding reports can count the same people and dogs twice. A missing day means nobody reported. The park may still have been busy. Flagged reports still contribute to the chart. A count over 150 people or dogs shows **Awaiting review** and stays out of the chart until an organizer approves it. Organizers can also exclude a false report from public results. To ask the organizers to review a report, tap **Flag** beside it in Past Days. If you close the form before sending, your message stays until you reload or close the page.

The counting rules have changed since the site opened. Check the [changelog](CHANGELOG.md) before you compare reports from different dates.

### Download the data

On desktop, open **Data export** above **Highest counts**. Choose **Export CSV (.zip)** to download `bayfront-count-data-mm-dd-yyyy.csv` and a `README.md` that explains the columns and privacy rules. The CSV includes one row per public report for all dates, even when you select a single day.

Filenames use the download date in Pacific time. Visit dates use `YYYY-MM-DD`, and times use the 24-hour Pacific clock. Each row includes the duration in minutes, the three counts, whether a location was attached, and the number of shared photos. `awaiting_review` marks counts over 150 that no organizer has approved. Downloads can be up to a minute old. Today’s count fields stay blank with `counts_hidden=true` until midnight Pacific time. Download again after midnight to get those counts. A zero means the observer reported zero.

### Privacy and sharing

Turning on **Make photo public** or **Make photos public** shares every photo on that visit. Public links keep working after the visit leaves Past Days. The app strips original filenames and embedded metadata, including GPS tags. People and places in the image remain visible.

**Only organizers can see notes, contact details, coordinates, and feedback.** A pin in Past Days shows that a report includes a location. The number beside the pin in the day’s heading tells you how many reports include one.

The CSV field `within_park` is `true` for a point inside or on the mapped boundary of Bayfront Park, `false` for a point outside, and blank without a location. The database checks the attached point against a [saved copy](lib/bayfront-park.json) of [Marin County’s park map](https://gis.marinpublic.com/arcgis/rest/services/MarinMap2/Open_Data_Download/MapServer/38). The county maps the park in two pieces, Bayfront Park and Dog Park, and both count. Hauke Park and the Mill Valley–Sausalito Path beside the park don’t. GPS can be imprecise, and volunteers can report a visit after leaving. Admin uses the same check for its **Inside park** and **Outside park** labels.

**Your device remembers your contact details.** After you save a visit, the browser keeps your name, email, and phone number for the next one. It keeps your choice to share location as soon as you make it, but never the location itself. If you shared last time, the form says so and requests a fresh location when you save. Opening the page or filling in the form never asks for access. If no location arrives within 15 seconds, the count saves without one and the confirmation says so. Tap **Forget** under **Contact & location** to clear all of this, along with the browser ID below.

**Each saved report carries a random browser ID for two years.** It helps organizers spot repeat reports over many months. The server creates the ID when a browser first saves a report. Looking at the site doesn’t create one. The ID stands for a browser profile, not a person or device. It still links every report saved from that profile, so a name on one can point to the others. See [how it expires and what it can’t show](#browser-ids).

**What we store**, below the form on every tab, tells visitors what the site keeps, who can see it and how to ask for their details to be erased. Update [it](app/what-we-store.tsx) whenever stored data changes. If the change stores something new or keeps it longer, raise the version in [`lib/notice.ts`](lib/notice.ts) and apply it only to reports sent under the new notice.

**An unfinished visit stays in its browser tab.** The date, times, counts and notes are kept there until you save, choose **Start over** or close the tab. Some browsers bring them back when they reopen a closed tab. The tab also remembers how far you scrolled in each section, so Back and a reload return to the same place.

Send **Feedback** from any tab without losing your draft.

## Add it to your home screen

If you count often, add the site to your phone’s home screen. On iPhone, tap **Share**, then **Add to Home Screen**. In Chrome on Android, open the menu and tap **Add to Home screen**. It opens full screen and still needs a connection.

## Public API

The [agent guide](public/AGENTS.md) lists the public fields and query options. The site serves it at `/AGENTS.md` and links to it from `/llms.txt` and the desktop **Data export** panel.

These read-only endpoints work without an API key. All exclude test visits, reports that organizers excluded, reports still in the Undo window, coordinates and contact details.

| Request | Result |
| --- | --- |
| [`/api/coverage`](https://bayfront-app.vercel.app/api/coverage) | Today’s Pacific date, minutes since midnight and nine hourly slots. Each slot has an hour, number of reports and distinct observed minutes. No people or dog counts. |
| [`/api/days?days=30`](https://bayfront-app.vercel.app/api/days?days=30) | Reports grouped by visit date. Choose 1–365 days. The default is 30. Today’s counts and daily highs are omitted until Pacific midnight. |
| [`/api/days?format=csv`](https://bayfront-app.vercel.app/api/days?format=csv) | All public reports, including `within_park`. Today’s count fields stay blank until Pacific midnight. |
| [`/api/days?format=zip`](https://bayfront-app.vercel.app/api/days?format=zip) | The same CSV bundled with a guide to its columns. |

```sh
api='https://bayfront-app.vercel.app/api'
curl -fsS "$api/coverage"
curl -fsS "$api/days?days=30"
curl -fsS "$api/days?format=csv" -o bayfront.csv
```

## For organizers

Sign in to [Admin](https://bayfront-app.vercel.app/admin) to review counts and site activity. Sessions last eight hours. Sign out on shared devices. All dates and hours use Pacific time.

| Section | What to look for |
| --- | --- |
| Overview | Today’s reports, weekly comparisons, highest counts, and the latest submission. Switch the 14-day chart between reports, people, people with dogs, and dogs. Select a day to list its reports. |
| Reports | All reports, including labeled tests and private photos. [Search and filter](#work-through-reports-and-messages) them, and open a row to see its details. **Inside park** and **Outside park** compare the shared location with the park’s boundary. No label means no location was shared. [Edit a report](#correct-a-report) to fix a mistake. |
| Coverage | The last 30 days by weekday and hour. Each cell counts dates with any observation during that hour, even under 15 minutes. A dash means no observation. Switch from 6 AM–10 PM to **All 24 hours**. |
| Data quality | Location, time and count flags, [possible typing mistakes](#review-flags-and-storage), plus possible duplicates with the same visit date, times, and counts. Each row says why it’s there and which report it matches. Open it to check, flag or edit it. **Mark checked** clears it from the queue for every organizer. Choose **Checked** to see those reports or put one back. Editing a checked report puts it back too. Checks and flags leave reports intact, but a count over 150 needs [approval](#control-what-the-public-sees). |
| Activity | Visits, starts, completions, and trends by source, device type, and operating system. It also shows how often people used the main controls, except the count buttons. A visit with multiple saves counts as one completion. |
| Feedback | Search, or filter by category or status. Mark messages read or unread, resolve them, or reopen them. Select an email address to reply from your own mail app. Archive a message to move it out of the inbox and its counts. Find it under **Archived** to restore it. Status is shared across organizers. Resolving or archiving also marks a message read. |
| System health | Check database response time and review issues by category, browser, and operating system. The dot turns amber for server errors recorded in the last hour. |

### Work through reports and messages

On a wide window, Reports, Data quality and Feedback show one line per record. Select a line to open it in place. Up, Down, Home and End move between lines, and Enter opens or closes one. Narrow windows and very large text show full cards instead.

- **Search** looks through names, email addresses, phone numbers, notes and report IDs. In Feedback, it looks through messages, email addresses and IDs. The search never appears in the page address.
- **Any date** limits reports by visit date. Pick a recent range, or **Choose dates…** to set your own. Other filters cover tests, flags, location, photos, notes, contact details and edited reports. **Flagged by organizers** means someone chose **Flag for questionable data quality**. **Any automatic flag** covers the [review flags](#review-flags-and-storage) the app adds.
- **Export shown** downloads only the records that match, across every page.
- In Feedback, tick several messages to mark them read, resolve them or archive them together. This needs a wide window.

The browser’s Back button returns to the previous section with its filters, open row and scroll position. A reload keeps the section and filters. Admin asks before it discards unsaved changes to a report.

### Find a record

Each report and message has an ID, such as **Report #42** or **Feedback #17**, with a button to copy it. Type the number into **Search** in Reports or Feedback. Archived messages show up too. Alert emails show the ID and link to that record after sign-in. IDs never appear on public pages.

### Correct a report

Choose **Edit report** in Reports, or open a report from a feedback message first. You can change the date, times, counts, notes and contact details. Enter your name and a reason, then **Save changes**. To record which message asked for the change, enter its ID under **Feedback ID**. It’s filled in when you open the report from that message, and **Edit history** links back to it. Public pages show the new values right away, and downloads within a minute. Today’s counts stay hidden until midnight.

Edits follow the same count and time rules as new visits, except the 48-hour limit. Only changed values are checked. Editing updates the location, time and count review flags but keeps your quality flag. Changing a count also approves it. It can't turn a real visit into a test visit or the reverse, and it can't change photos or location.

Each save records the time, name, reason, and old and new values. Read them under **Edit history**. Only **Erase contact details** removes values from this history. Names are typed by the editor because organizers share one password. The history appears only in Admin, not in CSV exports. **Mark checked** stores the name typed on that browser and the time. Putting a report back in the queue or editing it erases both. They also appear only in Admin.

### Control what the public sees

Open a report to use these actions. Each asks for your name and a reason, and appears under **Edit history**.

| Action | Result |
| --- | --- |
| Exclude from public results | Removes a false report and its photos from Past Days, coverage, highest counts, observation summaries and public downloads. The report stays in Admin. Choose **Restore to public results** to undo it. |
| Approve large count | Adds a count over 150 people or dogs to the highest counts. Until then, the report is public but marked **Awaiting review**. |
| Make photos private | Removes every photo on the report from public view. Organizers keep them. This can't be undone. |
| Erase contact details | Permanently removes the name, email, phone, location, IP hash, browser ID, browser details and the link to the visitor's site activity. It also removes old names, contact details and notes from **Edit history**. The counts, photos and current notes stay. Edit the notes first if they name someone. This also works on test reports, and on reports with no contact details but a link to a device. |

Erasing doesn't change feedback messages, alert emails already sent, copies you downloaded or database backups. **Edit history** records only that an erasure happened, so keep personal details out of the reason.

Someone who saved a photo's direct link may still be able to open it for about an hour after either action removes it, because Vercel keeps a temporary copy. Use the flag filter in Reports to list excluded reports or large counts awaiting approval.

**Export all CSV** in Reports and Feedback includes every page regardless of filters. Keep downloads private. Observation summaries exclude test reports and use the visit date. Site activity excludes test-only visits and uses the date the browser tab first opened.

A random ID in session storage groups activity in one browser tab until 30 minutes of inactivity. The activity table stores the ID, day, QR source flag, form and test flags, number of saves, and:

- times of the first event, first edit, first save, and last event;
- device type, vendor, and model, operating system, browser, their versions, and the user-agent string;
- approximate country, region, and city, which Vercel derives from the connection;
- language, time zone, screen and window size, pixel ratio, touch points, connection type, color scheme, whether the site was opened from the home screen, and the referring site’s host name.

A second table, `visit_actions`, stores the time of each action from a [fixed list](lib/actions.ts), such as opening Past Days, selecting a chart day, or a failed save. It never stores typed text, counts, visit dates or times, or photos. A visit keeps about 500 actions at most, and they are deleted with it.

Details a browser does not share stay empty. iPhones never share their model, and some browsers report an older, fixed system version. The tables contain no contact details, IP address, or precise location. Admin shows the last 30 days. The tables keep visits for two years, and the next activity event deletes older ones. Counts are approximate because browsers can block tracking or clear storage.

Each report and feedback message stores the ID of the session that sent it in a `site_visit_id` column. This ties it, including any name and contact details, to that session’s device, city, and actions. The link is empty for older rows, when the browser sends no ID, and [after two years](#review-flags-and-storage). It appears only in the database, never in the public pages, Admin, or the CSV. To list the actions behind report 42:

```sql
select a.happened_at, a.action
from entries e
join visit_actions a on a.visit_id = e.site_visit_id
where e.id = 42
order by a.happened_at, a.id;
```

For a feedback message, use `feedback` in place of `entries`.

**Email alerts** go to one organizer address for each new report and feedback message. Report alerts wait for the Undo window to close. Undoing a report cancels its alert. Report alerts open with the day so far: the number of reports, peak people, and peak dogs, including the new report but not test reports. A report for an earlier date shows that date’s totals instead. They then show the visit date and time, the counts, and a yes or no for photos, notes, name, email, phone, and location. Feedback alerts include the feedback text. The name and contact fields, visit notes, and location stay in Admin. Feedback text is sent as written. Set the keys for Production only. After 20 alerts in an hour or 80 in a day, one email says alerts are paused and until when. Skipped alerts are not sent later, but their reports and messages are in Admin. Test visits also send an alert, labeled **Test report**. An alert for a count over 150 says that it needs approval. An alert also says when its counts, or an earlier report from the same time, look like a [possible typing mistake](#review-flags-and-storage). This never sends an extra email. A failed alert never blocks a submission and appears in System health.

To **log a test visit**, enter `##314##` in **Visit notes** and confirm the button reads **Save test visit**. The visit and its photos stay out of public results. Admin labels it **Test data**. Filter the reports CSV to `is_test = false` before analyzing counts. Tests still use storage and count toward submission limits.

The [QR sign](https://bayfront-app.vercel.app/poster) opens the visit form with the `#qr` tag. Older signs still work and appear under **Direct or other**. For a different page on this site, append `?url=` and a URL-encoded link. Links to other sites are refused. Some long links need the center for scanning, so the paw disappears. Scan a proof copy before printing more signs.

## Run locally

Use Node.js 24 and npm from the repository root. The commands below use local Postgres via PGlite in `.data/pglite` and disable email alerts, even if you have credentials in `.env.local`.

```sh
npm ci
DATABASE_URL='' RESEND_API_KEY='' ALERT_EMAIL='' npm run dev
```

Open [localhost:3000](http://localhost:3000). If macOS reports an FSEvent error, add `WATCHPACK_POLLING=true` before `npm` and append `-- --webpack` to the dev command.

Build before running the tests. They create and remove their own local database. Keep alert credentials empty so test submissions cannot send email.

```sh
npm run lint
DATABASE_URL='' RESEND_API_KEY='' ALERT_EMAIL='' npm run build
DATABASE_URL='' RESEND_API_KEY='' ALERT_EMAIL='' npm test
npx playwright install chromium
npm run test:browser
```

`npm test` covers the API, stored data and shared rules. `npm run test:browser` opens the built app in Chromium at phone sizes. It checks saving, the time picker, location prompts, focus, large text, scrolling, failed connections and whether anything jumps or flashes. It also checks Admin at desktop sizes. You need to install Chromium only once per Playwright version. The browser tests imitate iPhone taps and address bars, so still try changes on a real phone.

GitHub [runs lint, the build, type checks and both test commands](.github/workflows/tests.yml) on every pull request and after each merge to `main`. The browser tests run alongside the other checks. The required **Tests** check passes only when both halves pass.

Before shipping UI changes, follow the [accessibility checklist](CLAUDE.md) and [design guide](DESIGN.md#check-the-interface). Check keyboard navigation, focus, screen-reader announcements, contrast and reduced motion. Test Larger Text separately from page zoom.

<details>
<summary>Checking the paw-print Easter egg</summary>

Each tap on the **Coverage** or **Past Days** tab has a 10% chance of starting a trail while none is running. The prints fade as they walk from lower left to upper right. They ignore taps, stay out of the accessibility tree and disappear entirely with reduced motion enabled.

</details>

## Deployment

Vercel deploys `main` from GitHub. The app creates its tables on first use. It records that setup in `schema_versions` and runs it again only when a release changes the tables. If you remove a table or column by hand, delete the rows in `schema_versions` too, and the next server to start will restore it, without its old data. Keep production secrets separate from local and preview settings.

On Vercel, [BotID Basic](https://vercel.com/docs/botid) checks report, feedback, activity, diagnostic, and sign-in requests. These POST routes require a completed human check. They reject verified bots, other detected bots, skipped checks, and incomplete results. If verification fails, the server declines the request. Bots and agents can still read public pages, photos, and data through GET requests. The [security headers](next.config.ts) let pages load scripts only from this site, which includes the bot check. Leave system environment variables and OIDC enabled. Local builds skip BotID.

| Server variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon Postgres connection string. Required on Vercel. |
| `ORGANIZER_PASSWORD_HASH` | Enables Admin sign-in. Store the hash only. |
| `IP_SALT` | Random secret for hashing IP addresses used to limit submissions. Required on Vercel. Without it, submissions and sign-in fail. |
| `ADMIN_TOKEN` | Optional, separate random secret for scripted exports. |
| `RESEND_API_KEY`, `ALERT_EMAIL` | Optional. Together they turn on [email alerts](lib/alerts.ts) through [Resend](https://resend.com). |
| `ALERT_FROM` | Optional sender on a domain verified in Resend. The default sender only reaches the address on the Resend account. |
| `PARK_LAT`, `PARK_LNG` | Optional overrides for the [point](lib/park.ts) that `distance_m` in the private CSV is measured from. |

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

Each IP address gets eight sign-in attempts in 15 minutes, and everyone together gets 100. Past that, nobody can sign in until the 15 minutes end, but organizers who are already signed in stay in. System health shows when this happens.

### Scripted exports

Send `Authorization: Bearer <ADMIN_TOKEN>` in the request header. Keep the token out of URLs. The [export endpoint](app/api/export/route.ts) also accepts an organizer session.

| GET request | Download |
| --- | --- |
| `/api/export` | Reports CSV, including private fields, flags, photo counts, and test status |
| `/api/export?type=feedback` | Feedback CSV, including optional email addresses and read and resolution status |
| `/api/export?filtered=1&from=2026-06-01&to=2026-06-30` | Reports matching the filters, with the same names as in [`lib/records.ts`](lib/records.ts). Also works with `type=feedback`. |
| `/api/export?entry=42&photo=2` | Second photo for report 42. Use the report `id` and a number from 1 to `photo_count`. |

### Monitoring

[Diagnostic events](lib/diagnostics.ts) cover browser errors, location issues, failed requests, photo errors, bot blocks, and server failures. The app saves daily totals and first and last times for each category and browser/OS family. The diagnostic table never receives exception text, URLs, stacks, form fields, IP addresses, or device identifiers.

Repeated events are limited. Older data expires from the 30-day view and is deleted on the next diagnostic write or health check. The database check runs when you open or refresh System health. If the database is down, Admin may also be unavailable. Check [Vercel logs](https://vercel.com/docs/logs/runtime) for recent server failures. Offline browser events can be lost when the tab closes.

### Review flags and storage

[Review flags](lib/park.ts) never block a report.

| Flag | Default condition |
| --- | --- |
| `outside_park` | Shared location outside the [park’s boundary](#privacy-and-sharing). Checked whenever a report is read, so it always matches `within_park`. |
| `odd_hour` | Start before 5 AM or end after 10 PM |
| `large_count` | More than 150 people or dogs. The count also stays out of the highest counts until an organizer approves it. |
| `possible_typo` | More than six dogs for each person with dogs, the [most Mill Valley allows](https://ecode360.com/44314207) one person to walk. Or no dogs, while another report that overlaps it by at least 10 minutes counted 10 or more. |

A `possible_typo` flag is a reason to look, not proof of a mistake. It leaves the report, its counts and the public pages alone, and visitors never see it. Like `outside_park`, it is worked out whenever a report is read. An earlier report can gain the flag when a later one arrives. Tests, excluded reports and large counts awaiting approval are never used for the comparison. It misses many mistakes, such as a wrong total of people. Change its numbers in [`LIMITS`](lib/park.ts).

Before a visit is saved, the form asks visitors to confirm more than six dogs for each person with dogs. A confirmed count still gets the flag. The form never compares a visit with other reports, because that would reveal a hidden count.

Reports store a salted IP hash and the browser's user-agent string. IP hashes are cleared after 30 days. The user-agent string and the link to the visitor’s site activity are cleared after 730 days, along with the link on a feedback message. Clearing runs when anyone saves a visit or opens the site in a new tab. The reports and messages stay. Each IP address can submit 20 visits and 10 feedback messages and start 60 activity sessions per hour. The hour starts with the first one, and undone visits still count. The [limits](lib/limits.ts) table keeps a salted IP hash for about a day.

### Browser IDs

A browser ID is a random value in a cookie named `bayfront-browser`, with a copy in the report’s `browser_id` column. The two copies expire separately.

| Copy | When it ends |
| --- | --- |
| On a report | Two calendar years after that report was saved, to the minute. A report saved at 3 PM on March 5, 2027 loses its ID at 3 PM on March 5, 2029. The visit date and later saves don’t change this. |
| In the browser | 400 days after the last save, the longest Chrome allows. Each save starts the 400 days again and keeps the same ID. **Forget** or clearing cookies ends it at once. |

- From that moment, Admin ignores the report’s ID. The app erases it the next time anyone saves a report or opens the site in a new tab. The report and its counts stay.
- Two reports can be matched until the older one is two years old. Someone who keeps saving keeps the same ID for longer than two years, but the database never matches reports more than two years apart.
- **Forget** doesn’t change reports already sent. They keep the old ID until it expires or an organizer uses **Erase contact details**. The next save creates a new ID.
- **Undo** removes the report and its copy. The browser keeps its cookie.
- Reports saved before the notice about browser IDs have none. Neither do reports from a page that was opened before then. Feedback never gets one.
- Database backups can hold an erased ID for a short time longer.

Admin shows **Same browser profile as** with links to the latest five reports. It never shows the ID, and the ID is not in any export or public result.

**A match doesn’t prove the same person or device.** Several people can share a profile. **No match proves nothing.** The same person gets a different ID in another browser, profile or device, in a private window, in the home screen app on an iPhone, or after clearing cookies. A browser that blocks cookies gets a new ID with every report. Someone trying to hide repeats can do any of these.

### Photo storage

Photos share the database with the counts, so they have daily limits. New photos can use 25 MB a day across all visitors. After that, the form asks people to remove photos and save the count alone. Photo views can read 150 MB a day from the database, not counting repeat views that Vercel serves. After that, photos stop loading until the next day and counts keep working. The server also keeps each photo within 380 KB. Change these numbers in [`LIMITS`](lib/park.ts).

To take photos down, use **Make photos private** in Admin.

</details>
