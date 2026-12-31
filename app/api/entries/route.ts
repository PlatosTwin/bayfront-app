import { alertReport } from "@/lib/alerts";
import { boundedPayload, ipHashFor } from "@/lib/submission";
import { checkBrowser } from "@/lib/bots";
import { recordAfter } from "@/lib/monitor";
import { after } from "next/server";
import { recordVisit, visitInfo } from "@/lib/traffic";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { db, PHOTOS_FIXED, type Query } from "@/lib/db";
import { forgetOldDetails, reserve } from "@/lib/limits";
import { browserIdCookie, requestBrowserId } from "@/lib/browser-id";
import { toldAbout } from "@/lib/notice";
import { photoOrigin } from "@/lib/photo-date";
import { LIMITS, PARK, TEST_VISIT_MARKER, VISIT_AGE_MESSAGE, countError, distanceM, parkToday, reviewFlags, visitCheck } from "@/lib/park";
import { isDate, isEmail, isTime, isUuid } from "@/lib/validate";

const MAX_REQUEST_BYTES = 4_000_000;
const UNDO_MS = 10_000;
type Rejection = "report_rejected" | "report_limit" | "upload_rejected" | "upload_size" | "photo_storage";

const withBrowserId = (id: unknown) => typeof id === "string" ? { headers: { "set-cookie": browserIdCookie(id) } } : {};

type Saved = { remaining: number; browser_id: string | null; photo_attempt: number; photos: { count: number; shared: boolean } };

async function savedReport(q: Query, undoHash: string | null) {
  const [existing] = await q(`select greatest(0, extract(epoch from undo_until - clock_timestamp()) * 1000)::int as remaining,
      browser_id, photo_attempt,
      (select json_build_object('count', count(*)::int, 'shared', count(public_id) > 0) from entry_photos where entry_id = entries.id) as photos
    from entries where undo_hash = $1`, [undoHash]);
  return existing as Saved | undefined;
}

// The first response may have been lost with its cookie, so send the same ID again. The first save may
// also have kept photos that the page no longer has, so say which photos the report holds.
const alreadySaved = ({ remaining, photos, browser_id }: Saved) =>
  Response.json({ ok: true, undoMs: remaining, photos }, withBrowserId(browser_id));

type Photo = { jpeg: Buffer; thumbnail: Buffer | null; publicId: string | null } & ReturnType<typeof photoOrigin>;

// Adds the photos to the query's values and returns a list of rows for them.
function photoRows(photos: Photo[], params: unknown[]) {
  return photos.map(({ jpeg, thumbnail, publicId, source, takenAt }, i) => {
    const n = params.push(jpeg, thumbnail, publicId, source, takenAt);
    return `(${i + 1}, $${n - 4}::bytea, $${n - 3}::bytea, $${n - 2}::uuid, $${n - 1}::text, $${n}::text::timestamp)`;
  }).join(",");
}

// The first save may have worked although its answer never arrived. If the person chose photos again
// since, give that report the latest ones. A report an organizer has handled stays as it is.
async function replacePhotos(q: Query, undoHash: string | null, attempt: number, photos: Photo[]) {
  // Claim the report first. An older attempt that arrives late then can't replace newer photos, and
  // the second statement sees every photo that an attempt before this one saved.
  const [claimed] = await q(`update entries set photo_attempt = $2
    where undo_hash = $1 and photo_attempt <= $2 and revision = 0 and not excluded and checked_at is null
      and not exists (select 1 from entry_photos where entry_id = entries.id and (original_jpeg is not null or photo_reviewed_at is not null))
      and not exists (select 1 from entry_edits where entry_id = entries.id) returning id`, [undoHash, attempt]);
  if (!claimed) return false;
  const params: unknown[] = [claimed.id, attempt, photos.length];
  await q(`with kept as (
      select id from entries where id = $1 and photo_attempt = $2 for update
    ), extra as (
      delete from entry_photos using kept where entry_id = kept.id and position > $3::int
    )${photos.length ? `, added as (
      insert into entry_photos (entry_id, position, jpeg, thumbnail, public_id, source, taken_at)
      select kept.id, photo.* from kept cross join (values ${photoRows(photos, params)}) as photo
      on conflict (entry_id, position) do update
        set jpeg = excluded.jpeg, thumbnail = excluded.thumbnail, public_id = excluded.public_id,
          source = excluded.source, taken_at = excluded.taken_at
    )` : ""} select id from kept`, params);
  return true;
}

function int(v: unknown) {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) ? n : NaN;
}

function text(v: unknown, max: number) {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t.length ? t : null;
}

async function cleanPhoto(file: FormDataEntryValue, shared: boolean) {
  if (typeof file === "string" || file.type !== "image/jpeg" || file.size > LIMITS.photoBytes)
    return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;

  // Decode and re-encode on the server, too. Never store original metadata or filenames.
  const { default: sharp } = await import("sharp");
  try {
    const image = sharp(bytes, { limitInputPixels: LIMITS.photoEdge ** 2, failOn: "warning" }).autoOrient();
    const resized = image.clone()
      .resize(LIMITS.photoEdge, LIMITS.photoEdge, { fit: "inside", withoutEnlargement: true });
    let jpeg;
    // Encoding again can make a detailed photo larger than the one that was sent.
    for (const quality of [82, 65, 45, 25]) {
      jpeg = await resized.clone().jpeg({ quality }).toBuffer();
      if (jpeg.length <= LIMITS.photoBytes) break;
    }
    if (!jpeg || jpeg.length > LIMITS.photoBytes) return null;
    const thumbnail = shared
      ? await image.resize(240, 240, { withoutEnlargement: true }).jpeg().toBuffer()
      : null;
    return { jpeg, thumbnail, publicId: shared ? randomUUID() : null };
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  function bad(message: string, status = 400, code: Rejection = "report_rejected") {
    if (status !== 403) recordAfter(req, code);
    return Response.json({ error: message }, { status });
  }

  if (req.headers.get("sec-fetch-site") === "cross-site") return bad("Open the visit form to save a count.", 403);
  const blocked = await checkBrowser(req);
  if (blocked) return blocked;
  let body: Record<string, unknown>;
  let files: FormDataEntryValue[] = [];
  try {
    const payload = boundedPayload(req, MAX_REQUEST_BYTES);
    if (payload.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const form = await payload.formData();
      files = form.getAll("photo");
      if (!files.length || files.length > LIMITS.photos)
        return bad(`Attach between 1 and ${LIMITS.photos} photos.`, 400, "upload_rejected");
      body = JSON.parse(String(form.get("entry")));
    } else {
      body = await payload.json();
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return bad("Invalid visit.");
  } catch (error) {
    const upload = req.headers.get("content-type")?.startsWith("multipart/form-data");
    if (error instanceof RangeError)
      return bad("This visit is too large. Try removing a photo.", 413, upload ? "upload_size" : "report_rejected");
    return bad("We couldn’t read this visit. Please try again.", 400, upload ? "upload_rejected" : "report_rejected");
  }

  // One random key per draft. It never appears in a URL, report, or export.
  if (body.saveKey !== undefined && !isUuid(body.saveKey))
    return bad("Invalid save key.");
  const undoHash = typeof body.saveKey === "string" ? createHash("sha256").update(body.saveKey).digest("hex") : null;
  if (body.undo === true) {
    if (!undoHash) return bad("Missing save key.");
    const q = await db();
    // The foreign key deletes the attachments in the same transaction.
    const [removed] = await q(
      "delete from entries where undo_hash = $1 and undo_until > clock_timestamp() returning id", [undoHash],
    );
    if (!removed) {
      const [kept] = await q("select 1 from entries where undo_hash = $1", [undoHash]);
      if (kept) return Response.json({ error: "It’s too late to undo. Your count is saved." }, { status: 409 });
      // Repeating Undo after the response was lost is safe. The report is already absent.
    }
    return Response.json({ ok: true });
  }

  // Set when the photos differ from those sent before with this key.
  const photosChanged = body.photosChanged === true;
  // Counts the tries to save this visit, so the latest one wins. Older pages don't send it.
  const attempt = int(body.attempt);
  if (body.attempt !== undefined && !(attempt > 0 && attempt < PHOTOS_FIXED)) return bad("Invalid visit.");
  const { date, start, end } = body;
  if (!isDate(date)) return bad("Pick a date.");
  if (!isTime(start) || !isTime(end)) return bad("Enter a start and end time.");
  const check = visitCheck(date, start, end, new Date());
  if (check.error) {
    // A lost response can be retried after the visit crosses the cutoff.
    const existing = check.error === VISIT_AGE_MESSAGE && undoHash ? await savedReport(await db(), undoHash) : undefined;
    if (!existing) return bad(check.error);
    if (!photosChanged) return alreadySaved(existing);
  }
  if (check.duration > LIMITS.confirmMinutes && body.confirmed !== true)
    return bad("Please confirm that your visit lasted more than 1 hour.");

  const people = int(body.people);
  const withDogs = int(body.peopleWithDogs);
  const dogs = int(body.dogs);
  const invalid = countError(people, withDogs, dogs);
  if (invalid) return bad(invalid);

  const notes = text(body.notes, LIMITS.notes);
  // Never truncate a test marker and accidentally publish a visit.
  if (typeof body.notes === "string" && body.notes.includes(TEST_VISIT_MARKER) && !notes?.includes(TEST_VISIT_MARKER))
    return bad(`Keep the test marker within the first ${LIMITS.notes} characters of visit notes.`);
  const name = text(body.name, LIMITS.name);
  const email = text(body.email, LIMITS.email);
  const phone = text(body.phone, LIMITS.phone);
  if ([notes, name, email, phone].some(value => value?.includes("\0")))
    return bad("Check your notes and contact details.");
  if (email && !isEmail(email))
    return bad("That email address doesn't look right.");

  // Optional location. The server works out the distance itself.
  let lat: number | null = null;
  let lng: number | null = null;
  let accuracy: number | null = null;
  let distance: number | null = null;
  const loc = body.location as Record<string, unknown> | null | undefined;
  if (loc && typeof loc.lat === "number" && typeof loc.lng === "number") {
    if (Math.abs(loc.lat) <= 90 && Math.abs(loc.lng) <= 180) {
      lat = loc.lat;
      lng = loc.lng;
      accuracy = typeof loc.accuracy === "number" && Number.isFinite(loc.accuracy) && loc.accuracy >= 0
        ? loc.accuracy : null;
      distance = Math.round(distanceM(lat, lng, PARK.lat, PARK.lng));
    }
  }

  const flags = reviewFlags({ start, end, people, dogs });

  const ipHash = ipHashFor(req);
  const ua = req.headers.get("user-agent")?.slice(0, 300) ?? null;

  const q = await db();

  // A retry after a lost response is already saved. It needs no new share of the limits.
  const retried = undoHash && await savedReport(q, undoHash);
  if (retried && !photosChanged) return alreadySaved(retried);

  if (!retried && ipHash && !await reserve(q, "report:" + ipHash, { max: LIMITS.perIpPerHour, seconds: 3600 }))
    return bad("Too many reports from your internet connection in the past hour. Please try again later.", 429, "report_limit");

  const photos: Photo[] = [];
  const sharePhotos = body.sharePhotos === true && !notes?.includes(TEST_VISIT_MARKER);
  // A page opened before the notice about photo dates sends none. Ignore any that arrive with it.
  const origins = toldAbout(3, body.storageNotice) && Array.isArray(body.photoOrigins) ? body.photoOrigins : [];
  for (const file of files) {
    const photo = await cleanPhoto(file, sharePhotos);
    if (!photo) return bad(`Remove or replace photo ${photos.length + 1} and try again.`, 400, "upload_rejected");
    photos.push({ ...photo, ...photoOrigin(origins[photos.length]) });
  }
  const photoBytes = photos.reduce((sum, { jpeg, thumbnail }) => sum + jpeg.length + (thumbnail?.length ?? 0), 0);
  if (photoBytes && !await reserve(q, "photos", { max: LIMITS.photoBytesPerDay, seconds: 86_400 }, photoBytes))
    return bad(retried || await savedReport(q, undoHash) ? "Your count is already saved, but we can’t store more photos today."
      : "We can’t store more photos today. Remove the photos to save your count.", 429, "photo_storage");

  async function answerRetry() {
    let report = await savedReport(q, undoHash);
    // Claim the report even without photos, so an older try can’t attach any later.
    if (report && photosChanged) {
      const replaced = await replacePhotos(q, undoHash, attempt || 1, photos);
      report = await savedReport(q, undoHash);
      // If a newer try won, the answer says what that one saved.
      const newer = report && report.photo_attempt > (attempt || 1) && report.photo_attempt < PHOTOS_FIXED;
      if (report && !replaced && !newer && (photos.length || report.photos.count))
        return bad("Your count is already saved, but its photos can’t be changed now.", 409);
    }
    return report ? alreadySaved(report)
      : Response.json({ error: "This count was undone. Please save again." }, { status: 409 });
  }
  if (retried) return answerRetry();

  const visit = visitInfo(body.visit);
  // A page opened before the notice about browser IDs gets none, even if the browser already has one.
  const browserId = toldAbout(2, body.storageNotice) ? requestBrowserId(req) ?? randomUUID() : null;
  const insert = `insert into entries
      (visit_date, start_time, end_time, people, people_with_dogs, dogs,
       name, email, phone, lat, lng, accuracy_m, distance_m, ip_hash, user_agent, flags, notes, site_visit_id,
       undo_hash, undo_until, browser_id, photo_attempt)
     select $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
       case when $19::text is not null then clock_timestamp() + $20 * interval '1 millisecond' end, $21, $22 from candidate
     on conflict (undo_hash) do nothing returning id`;
  const fields = [date, start, end, people, withDogs, dogs, name, email, phone,
    lat, lng, accuracy, distance, ipHash, ua, flags, notes, visit?.id ?? null, undoHash, UNDO_MS, browserId, attempt || 0];
  const stage = notes?.includes(TEST_VISIT_MARKER) ? "test" : "save";
  // Count and insert under one lock. Returning from saved gives one receipt
  // even with several photos, and none for a duplicate key.
  const params: unknown[] = [...fields, stage === "save"];
  const attachments = photos.length ? `, attached as (
    insert into entry_photos (entry_id, position, jpeg, thumbnail, public_id, source, taken_at)
    select saved.id, photo.* from saved cross join (values ${photoRows(photos, params)}) as photo
  )` : "";
  const [saved] = await q(`with candidate as materialized (
      select case when $23::boolean then next_report_milestone() end as milestone
    ), saved as (${insert})${attachments}
    select saved.id, candidate.milestone from saved cross join candidate`, params);

  // A retry after a lost response must not restart the timer or send a second alert.
  if (!saved) return answerRetry();

  after(async () => {
    if (undoHash) {
      await delay(UNDO_MS);
      // Wait for any in-flight Undo to commit before counting or emailing the report.
      const [kept] = await q("select 1 from entries where id = $1 for update", [saved.id]);
      if (!kept) return;
    }
    await Promise.all([
      forgetOldDetails(q),
      visit && recordVisit(q, visit, stage, req),
      alertReport(q, {
        id: String(saved.id), date, today: date === parkToday(), start, end, people, withDogs, dogs, test: stage === "test",
        held: stage !== "test" && Math.max(people, dogs) > LIMITS.largeCount,
        has: { photos: photos.length > 0, notes: !!notes, name: !!name, email: !!email, phone: !!phone, location: lat !== null },
      }),
    ]);
  });
  return Response.json({
    ok: true,
    ...(undoHash && { undoMs: UNDO_MS }),
    ...(saved.milestone != null && { milestone: Number(saved.milestone) }),
  }, { status: 201, ...withBrowserId(browserId) });
}
