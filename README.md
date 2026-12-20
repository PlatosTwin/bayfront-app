# Bayfront Park Count

A phone-first web app where neighbors log who they see at Bayfront Park in Mill Valley. People reach it from a QR code at the park or from a short address such as `survey.savebayfrontdogpark.org`.

- **Log a visit** with a date, time window, total people, people with dogs, and dogs. Tap a number to type or hold a button to count faster. People with dogs cannot exceed the total. Count at least one person with a dog before adding dogs. Optional visit notes and contact details stay private to organizers.
- **Photos** are optional. On phones, tap **Take photo** to use the camera or **Add photos** to choose several at once. Attach up to 10 per visit. Tap a thumbnail to review it or the × to remove it.
- **Past Days** shows visit times, counts and photos visitors chose to share. A camera beside the report total counts shared photos even when the day is collapsed. The 14-day chart shows the highest count each day.
- **Feedback** opens a private form below either tab. Visitors can describe an issue, suggest an idea or share feedback. They can leave an email for a reply. Sending feedback preserves any unfinished visit.
- **No accounts.** Anyone can log a visit, like the paper notebook.
- **Optional location.** It is used only to check quality later. The server works out the distance from the park and adds flags. It never blocks a report.
- **Printable QR sign** at `/poster`. Add `?url=https://...` to point the code at a different address.

## Test visits

Include `##314##` anywhere in Visit notes. Check that the button says **Save test visit**. The visit stays out of Past Days, public photo links, charts and report totals. Organizers see a **Test data** label and a separate test count. The reports CSV includes every visit. Filter `is_test` to `false` to analyze real visits. Test photo downloads have `test-` in the filename.

The marker is part of the saved note. It also applies to older notes containing that exact sequence. Test visits use storage and count toward submission limits like other visits.

## Photo privacy and storage

Photos start private on every visit. Turning on **Make photos public** makes all photos for that visit public when the count is saved. Removing the last attachment turns sharing off. Public photos are available by link even after the visit leaves the 30-day view.

The browser resizes photos before sending them. The server validates and re-encodes each JPEG, removing the original filename, EXIF location, camera tags and XMP metadata. A location explicitly shared on the form is separate from the photo. People or landmarks visible in the image remain visible. The app stores the count and its photos in one Postgres statement. Only shared photos get a public ID and thumbnail.

Photo storage counts toward the database quota. Monitor usage as visits accumulate. To take a shared visit's photos out of public view, an organizer with database access can set `public_id` and `thumbnail` to `NULL` in `entry_photos` for that `entry_id`. This keeps the organizer copies.

## Quality flags

Each report is saved with flags for later review. Organizers can see flags under report details and in the CSV export.

| Flag | Meaning |
|---|---|
| `outside_park` | The shared location is more than 500 m from the park |
| `odd_hour` | The visit starts before 5am or ends after 10pm |
| `large_count` | More than 150 people or dogs |
| `dogs_without_owners` | An older report counted dogs without any people with dogs. New reports reject this combination. |

The server keeps a salted hash of the IP address and the browser name with each report. Each IP address can submit up to 20 reports and 10 feedback messages per hour.

## Organizer dashboard

Open **Admin** at the bottom of the form or go to `/admin`. Sign in using the shared organizer password. Reports show visit notes and photos, including private photos. Expand the details for contact information. Choose **Feedback** to see ideas, issues and messages. **Export CSV** downloads all rows for the selected tab, including rows on other pages. Sign out on shared devices.

The dashboard uses a server-side session that expires after eight hours. Signing out revokes the current session. Set `ORGANIZER_PASSWORD_HASH` as a sensitive production variable before deploying. Use a random 16-byte salt and Node scrypt with N=32768, r=8, p=3 and a 64-byte output. Store the lowercase hex salt and derived key separated by a colon. Keep the password itself out of source and environment files. An absent or malformed hash disables sign-in. Deploying a new hash invalidates existing sessions on that deployment.

## Optional API export

`GET /api/export` returns the visit CSV, including private notes, contact details, location and flags. Use `?type=feedback` for a separate CSV with the date, category, message and optional email. Both exports require an organizer session or an API bearer token. Never include the token in a URL. Store downloaded files privately.

```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://<site>/api/export -o entries.csv
curl -H "Authorization: Bearer $ADMIN_TOKEN" "https://<site>/api/export?type=feedback" -o feedback.csv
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

Run `npm run build` followed by `npm test` to test uploads, notes, feedback, privacy, organizer access and size limits against a temporary local database.

## Hosting on Vercel

1. Connect the GitHub repository to Vercel and set `main` as the production branch.
2. Connect a production Postgres database using `DATABASE_URL`. The app creates its tables on first use. Keep local data and sample photos out of production.
3. Configure `ORGANIZER_PASSWORD_HASH` as described above. Set `IP_SALT` and the optional API token `ADMIN_TOKEN` to separate, long random values. Keep production secrets and data separate from preview deployments.
4. Check the park center before printing signs. Set `PARK_LAT`, `PARK_LNG` or `PARK_RADIUS_M` to adjust the location check.
5. Verify `/api/days` on the deployed site. Open `/poster` on the final public domain and scan the code before printing.
