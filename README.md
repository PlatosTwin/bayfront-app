# Bayfront Park Count

A one-page, phone-first web app where neighbors log who they see at Bayfront Park in Mill Valley. People reach it from a QR code at the park or from a short address such as `survey.savebayfrontdogpark.org`.

It does what the Dec 16, 2026 email to the Save Bayfront Dog Park team proposed:

- **Log a visit:** a date, a time window (from, to), total people, people with dogs, and dogs. Name, email and phone are optional, and only organizers can see them.
- **Photos** are optional. On phones, tap **Take photo** to use the camera or **Add photos** to choose several at once. Attach up to 10 per visit. Tap a thumbnail to review it or the × to remove it.
- **Past days** shows visit times, counts and photos visitors chose to share. The 14-day chart shows the highest count each day. Contact fields and device coordinates stay private.
- **No accounts.** Anyone can log a visit, like the paper notebook.
- **Optional location.** It is used only to check quality later. The server works out the distance from the park and adds flags. It never blocks a report.
- **Printable QR sign** at `/poster`. Add `?url=https://...` to point the code at a different address.

## Photo privacy and storage

Photos start private on every visit. Turning on **Show photos in Past days** makes all photos for that visit public when the count is saved. Removing the last attachment turns sharing off. Public photos are available by link even after the visit leaves the 30-day view.

The browser resizes photos before sending them. The server validates and re-encodes each JPEG without its original filename or embedded location data. People or landmarks visible in the image remain visible. The app stores the count and its photos in one Postgres statement. Only shared photos get a public ID and thumbnail.

Photo storage counts toward the database quota. Monitor usage as visits accumulate. To take a shared visit's photos out of public view, an organizer with database access can set `public_id` and `thumbnail` to `NULL` in `entry_photos` for that `entry_id`. This keeps the organizer copies.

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

The CSV includes `photo_count` and `public_photo_count`. To download an attachment, use the entry's `id` and a photo number from 1 through `photo_count`. For example, this downloads the second photo from entry 42.

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  "https://<site>/api/export?entry=42&photo=2" \
  -o bayfront-42-2.jpg
```

## Run it locally

```bash
npm install
npm run dev
```

With no `DATABASE_URL`, the app uses PGlite, a Postgres that runs inside Node and stores its data in `./.data/pglite`. No setup is needed.

Run `npm run build` followed by `npm test` to test uploads, privacy, organizer access and size limits against a temporary local database.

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
