# Bayfront Park Count

A one-page, phone-first web app where neighbors log who they see at Bayfront Park in Mill Valley. People reach it from a QR code at the park or from a short address such as `survey.savebayfrontdogpark.org`.

It does what the Dec 16, 2026 email to the Save Bayfront Dog Park team proposed:

- **Log a visit:** a date, a time window (from, to), total people, people with dogs, and dogs. Name, email and phone are optional, and only organizers can see them.
- **Past days:** a public view of the counts. A 14-day chart shows the most people at once each day. Each day lists its reports on a timeline. This view never shows names, contact details or locations.
- **No accounts.** Anyone can log a visit, like the paper notebook.
- **Optional location.** It is used only to check quality later. The server works out the distance from the park and adds flags. It never blocks a report.
- **Printable QR sign** at `/poster`. Add `?url=https://...` to point the code at a different address.

## Quality flags

Each report is saved with flags for later review. Flags are only shown in the organizer export.

| Flag | Meaning |
|---|---|
| `outside_park` | The shared location is more than 500 m from the park |
| `odd_hour` | The visit starts before 5am or ends after 10pm |
| `large_count` | More than 150 people or dogs |
| `dogs_without_owners` | Dogs were counted but no people with dogs |

The server also keeps a salted hash of the IP address and the browser name, and it allows at most 20 reports per device per hour.

## Organizer export

`GET /api/export` returns every field as a CSV file, including contact details, location and flags. Send the `ADMIN_TOKEN` as a bearer token:

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://<site>/api/export -o entries.csv
```

## Run it locally

```bash
npm install
npm run dev
```

With no `DATABASE_URL`, the app uses PGlite, a Postgres that runs inside Node and stores its data in `./.data/pglite`. No setup is needed.

## Hosting: Vercel (chosen) or Fly

| | Monthly cost | Notes |
|---|---|---|
| **Vercel Hobby + Neon Postgres free tier** | $0 | Scales to zero. The Hobby plan is for non-commercial use, which fits a volunteer project. |
| Fly.io machine + Postgres | about $2–5 | Fly has no free tier for new accounts. The app can run there in `STANDALONE=1` mode as a Docker image. |

To deploy on Vercel:

1. Push this repository to GitHub and import it in Vercel. Or run `vercel` from this folder.
2. Add a Neon Postgres database from the Vercel Marketplace. It sets `DATABASE_URL`. The table is created on first use.
3. Set these environment variables:
   - `ADMIN_TOKEN`: a long random string for the export.
   - `IP_SALT`: another long random string.
   - Optional: `PARK_LAT`, `PARK_LNG`, `PARK_RADIUS_M`. The default center is approximate, so check it on a map.
4. Point a subdomain such as `survey.savebayfrontdogpark.org` at the project. Add a CNAME record to `cname.vercel-dns.com` at the domain's DNS host.
5. Open `/poster` on the live site and print the sign.

## Not in v0

- "Continue with Google" sign-in. It is optional in the proposal and needs a Google OAuth client.
- A screen where organizers review flagged reports. For now, use the CSV export.
