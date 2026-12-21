# Bayfront Park Count

Neighbors count people and dogs at Bayfront Park in Mill Valley, California. No account needed.

[Log a visit](https://bayfront-app.vercel.app/#log) · [Past Days](https://bayfront-app.vercel.app/#past) · [Print a QR sign](https://bayfront-app.vercel.app/poster) · [Save Bayfront Dog Park](https://www.savebayfrontdogpark.org/)

## Log a visit

1. Choose today or any of the previous seven days. Set **From** and **To** in five-minute steps using Pacific time. The form suggests a 30-minute visit ending at the last five-minute mark. For today’s visits, **Now** rounds down the same way.
2. Count yourself in **Total people**. Enter **People with dogs** before adding dogs. Tap a number to type, or hold **+** or **−** to count faster.
3. On a phone, you can attach up to 10 images with **Take photo** or **Add photos**. Review the sharing setting and tap **Save count**.

## What people can see

**Past Days** shows 30 days of visit times, counts and shared photos. The 14-day **Daily peaks** chart shows each day’s highest single count of **People** or **Dogs**. Select a day to see its reports.

**Photos start private.** Turning on **Make photos public** shares every photo on that visit. Public links keep working after the visit leaves Past Days. The app strips original filenames and embedded metadata, including GPS tags. People and places in the image remain visible.

**Only organizers can see notes, contact details, location and feedback.** Sharing location is optional and helps organizers check the distance from the park. Send **Feedback** from either tab without losing your draft.

## For organizers

Sign in to [Admin](https://bayfront-app.vercel.app/admin) to review **Reports** and **Feedback**. Expand a report for contact details and review flags. Each tab’s **Export CSV** includes all pages. Keep downloads private. Sessions last eight hours. Sign out on shared devices.

**Activity** shows visits to either public tab, visits with a form edit and visits with a saved count. Completion is the share of visits with at least one successful save. Multiple saves count as one completion. Visits with only test reports are excluded. Periods use the day the visit began in Pacific time.

A random ID in session storage groups activity in one browser tab until 30 minutes of inactivity. The activity table stores the ID, day, QR source flag, form and test flags, and number of saves. It contains no contact details, location, IP address or report IDs. The next activity event clears visits older than the 30-day window. Counts are approximate because browsers can block tracking or clear storage.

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

On Vercel, [BotID Basic](https://vercel.com/docs/botid) checks report, feedback, activity and sign-in requests. Leave system environment variables and OIDC enabled. Public pages remain discoverable. Local builds skip BotID.

| Server variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon Postgres connection string. Required on Vercel. |
| `ORGANIZER_PASSWORD_HASH` | Enables Admin sign-in. Store the hash only. |
| `IP_SALT` | Random secret for hashing IP addresses used to limit submissions. |
| `ADMIN_TOKEN` | Optional, separate random secret for scripted exports. |
| `PARK_LAT`, `PARK_LNG`, `PARK_RADIUS_M` | Optional overrides for the [park center and review radius](lib/park.ts). |

<details>
<summary>Organizer access, exports and data review</summary>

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
| `/api/export` | Reports CSV, including private fields, flags, photo counts and test status |
| `/api/export?type=feedback` | Feedback CSV, including optional email addresses |
| `/api/export?entry=42&photo=2` | Second photo for report 42. Use the report `id` and a number from 1 to `photo_count`. |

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
