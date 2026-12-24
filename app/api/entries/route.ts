import { alertReport } from "@/lib/alerts";
import { boundedPayload, ipHashFor } from "@/lib/submission";
import { checkBrowser } from "@/lib/bots";
import { recordAfter } from "@/lib/monitor";
import { after } from "next/server";
import { recordVisit, visitInfo } from "@/lib/traffic";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { db, type Query } from "@/lib/db";
import { LIMITS, PARK, TEST_VISIT_MARKER, VISIT_AGE_MESSAGE, distanceM, parkToday, visitStartError } from "@/lib/park";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REQUEST_BYTES = 4_000_000;
const UNDO_MS = 10_000;
const SAVE_KEY = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/;
type Rejection = "report_rejected" | "report_limit" | "upload_rejected" | "upload_size";

async function savedUndoWindow(q: Query, undoHash: string | null) {
  const [existing] = await q(`select greatest(0, extract(epoch from undo_until - clock_timestamp()) * 1000)::int as remaining
    from entries where undo_hash = $1`, [undoHash]);
  return existing ? Response.json({ ok: true, undoMs: existing.remaining }) : null;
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
    const jpeg = await image.clone()
      .resize(LIMITS.photoEdge, LIMITS.photoEdge, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 82 }).toBuffer();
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
  if (body.saveKey !== undefined && (typeof body.saveKey !== "string" || !SAVE_KEY.test(body.saveKey)))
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
      if (kept) return Response.json({ error: "The undo period ended. Your count is saved." }, { status: 409 });
      // Repeating Undo after the response was lost is safe. The report is already absent.
    }
    return Response.json({ ok: true });
  }

  const now = new Date();
  const today = parkToday(now);
  const date = typeof body.date === "string" ? body.date : "";
  if (!DATE.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)
    return bad("Pick a date.");
  if (date > today) return bad("The date can't be in the future.");

  const start = typeof body.start === "string" ? body.start : "";
  const end = typeof body.end === "string" ? body.end : "";
  if (!TIME.test(start) || !TIME.test(end)) return bad("Enter a start and end time.");
  if (end <= start) return bad("The end time must be after the start time.");
  const timeError = visitStartError(date, start, now);
  if (timeError) {
    if (timeError === VISIT_AGE_MESSAGE && undoHash) {
      // A lost response can be retried after the visit crosses the cutoff.
      const existing = await savedUndoWindow(await db(), undoHash);
      if (existing) return existing;
    }
    return bad(timeError);
  }

  const people = int(body.people);
  const withDogs = int(body.peopleWithDogs);
  const dogs = int(body.dogs);
  for (const n of [people, withDogs, dogs]) {
    if (!Number.isInteger(n) || n < 0 || n > LIMITS.maxCount)
      return bad(`Counts must be whole numbers from 0 to ${LIMITS.maxCount}.`);
  }
  if (people < 1) return bad("Count at least one person.");
  if (withDogs > people)
    return bad("People with dogs can't be more than the total number of people.");
  if (dogs > 0 && withDogs === 0)
    return bad("Count at least one person with a dog first.");
  if (withDogs > 0 && dogs === 0)
    return bad("Count at least one dog, or set People with dogs to 0.");

  const notes = text(body.notes, LIMITS.notes);
  // Never truncate a test marker and accidentally publish a visit.
  if (typeof body.notes === "string" && body.notes.includes(TEST_VISIT_MARKER) && !notes?.includes(TEST_VISIT_MARKER))
    return bad(`Keep the test marker within the first ${LIMITS.notes} characters of visit notes.`);
  const name = text(body.name, 120);
  const email = text(body.email, 200);
  const phone = text(body.phone, 40);
  if ([notes, name, email, phone].some(value => value?.includes("\0")))
    return bad("Check your notes and contact details.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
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

  // Quality flags for later review. They never block a report.
  const flags: string[] = [];
  if (distance !== null && distance > PARK.radiusM) flags.push("outside_park");
  if (start < "05:00" || end > "22:00") flags.push("odd_hour");
  if (people > LIMITS.largeCount || dogs > LIMITS.largeCount) flags.push("large_count");

  const ipHash = ipHashFor(req);
  const ua = req.headers.get("user-agent")?.slice(0, 300) ?? null;

  const q = await db();

  if (ipHash) {
    const [{ n }] = (await q(
      `select count(*)::int as n from entries
       where ip_hash = $1 and created_at > now() - interval '1 hour'`,
      [ipHash],
    )) as { n: number }[];
    if (n >= LIMITS.perIpPerHour)
      return bad("Lots of reports from this device in the last hour. Try again later.", 429, "report_limit");
  }

  const photos = [];
  const sharePhotos = body.sharePhotos === true && !notes?.includes(TEST_VISIT_MARKER);
  for (const file of files) {
    const photo = await cleanPhoto(file, sharePhotos);
    if (!photo) return bad(`Remove or replace photo ${photos.length + 1} and try again.`, 400, "upload_rejected");
    photos.push(photo);
  }

  const visit = visitInfo(body.visit);
  const insert = `insert into entries
      (visit_date, start_time, end_time, people, people_with_dogs, dogs,
       name, email, phone, lat, lng, accuracy_m, distance_m, ip_hash, user_agent, flags, notes, site_visit_id,
       undo_hash, undo_until)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
       case when $19::text is not null then clock_timestamp() + $20 * interval '1 millisecond' end)
     on conflict (undo_hash) do nothing returning id`;
  const fields = [date, start, end, people, withDogs, dogs, name, email, phone,
    lat, lng, accuracy, distance, ipHash, ua, flags, notes, visit?.id ?? null, undoHash, UNDO_MS];
  let saved;
  if (!photos.length) {
    [saved] = await q(insert, fields);
  } else {
    // One statement commits the count and all attachments together on both databases.
    const params: unknown[] = [...fields];
    const rows = photos.map(({ jpeg, thumbnail, publicId }, i) => {
      const n = params.length;
      params.push(jpeg, thumbnail, publicId);
      return `(${i + 1}, $${n + 1}::bytea, $${n + 2}::bytea, $${n + 3}::uuid)`;
    });
    [saved] = await q(
      `with saved as (${insert})
       insert into entry_photos (entry_id, position, jpeg, thumbnail, public_id)
       select saved.id, photo.* from saved cross join (values ${rows.join(",")}) as photo
       returning entry_id as id`,
      params,
    );
  }

  if (!saved) {
    // An identical retry after a lost response must not restart the timer or send a second alert.
    return await savedUndoWindow(q, undoHash) ??
      Response.json({ error: "This count was undone. Please save again." }, { status: 409 });
  }

  const stage = notes?.includes(TEST_VISIT_MARKER) ? "test" : "save";
  after(async () => {
    if (undoHash) {
      await delay(UNDO_MS);
      // Wait for any in-flight Undo to commit before counting or emailing the report.
      const [kept] = await q("select 1 from entries where id = $1 for update", [saved.id]);
      if (!kept) return;
    }
    await Promise.all([
      visit && recordVisit(q, visit, stage, req),
      alertReport(q, {
        date, today: date === parkToday(), start, end, people, withDogs, dogs, test: stage === "test",
        has: { photos: photos.length > 0, notes: !!notes, name: !!name, email: !!email, phone: !!phone, location: lat !== null },
      }),
    ]);
  });
  return Response.json(undoHash ? { ok: true, undoMs: UNDO_MS } : { ok: true }, { status: 201 });
}
