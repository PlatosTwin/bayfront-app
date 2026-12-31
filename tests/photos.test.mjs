// Run after npm run build. Only this test's local server can see the temporary database.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID, randomBytes, scryptSync } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { deflateSync, gzipSync } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";
import next from "next";
import sharp from "sharp";

const token = randomUUID();
const password = randomUUID();
const salt = randomBytes(16).toString("hex");
function passwordSetting() {
  const hash = scryptSync(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  return salt + ":" + hash.toString("hex");
}
const headers = { authorization: `Bearer ${token}` };
// Every CSV row ends with these. Most tests check only the columns before them.
const conditionColumns = "temperature_f,cloud_cover_percent,wind_mph,wind_gust_mph,wind_from,rain_12h_in,rain_24h_in,weather_hour,sunrise,sunset,mars_light_seconds,rain_1h_in";
const withoutConditions = csv => csv.replace(/(?:,[^,\r\n]*){12}(?=\r?$)/gm, "");
// Stands in for the National Weather Service. No test reaches the real one.
const weather = { requests: [], answer: () => new Response(null, { status: 404 }) };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!/^https:\/\/noaa-(rtma|mrms)-pds\.s3\.amazonaws\.com\//.test(url)) return realFetch(url, options);
  weather.requests.push({ url: String(url), options });
  return weather.answer(String(url), options);
};
let app, server, dir, origin, date, photo;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "bayfront-photo-test-"));
  Object.assign(process.env, {
    DATABASE_URL: "", PGLITE_DIR: dir, ADMIN_TOKEN: token, ORGANIZER_PASSWORD_HASH: passwordSetting(),
  });
  app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
  server = createServer(app.getRequestHandler()).listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  date = (await history()).today;
  const bytes = await sharp({ create: { width: 600, height: 400, channels: 3, background: "green" } })
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD0: { Artist: "Test Photographer", Make: "Test Camera" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 50/1 1/1",
        GPSLongitudeRef: "W", GPSLongitude: "122/1 30/1 1/1" },
    })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/">Test photo location</x:xmpmeta>')
    .jpeg().toBuffer();
  const meta = await sharp(bytes).metadata();
  assert.ok(meta.xmp && meta.icc && meta.exif.includes("Test Photographer"));
  assert.ok(meta.exif.includes(Buffer.from([0x25, 0x88])) || meta.exif.includes(Buffer.from([0x88, 0x25])));
  photo = new Blob([bytes], { type: "image/jpeg" });
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await app?.close();
  await globalThis.__bayfrontLocalDb?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
  // A timer left running keeps the finished tests open.
  assert.ok(!process.getActiveResourcesInfo().includes("Timeout"), "a timer is still running");
});

async function history() {
  const res = await fetch(origin + "/api/days");
  assert.equal(res.status, 200);
  return res.json();
}

async function checkCleanPhoto(response) {
  const bytes = Buffer.from(await response.arrayBuffer());
  const meta = await sharp(bytes).metadata();
  for (const key of ["exif", "xmp", "icc", "iptc", "orientation", "comments"]) {
    assert.equal(meta[key], undefined, key);
  }
  for (const marker of ["Test Photographer", "Test Camera", "Test photo location", "original-name.jpg"]) {
    assert.equal(bytes.includes(marker), false);
  }
  return meta;
}

// Keep same-day fixtures in the past even when the suite runs early in the morning.
function eveningTest(name, run) {
  test(name, async t => {
    const realNow = Date.now;
    t.mock.timers.enable({ apis: ["Date"], now: Date.parse(date + "T20:00:00-08:00") });
    // Only new Date() should report evening. PGlite uses Date.now() for its
    // database clock, which must keep running for Undo and report ordering.
    t.mock.method(Date, "now", realNow);
    await run(t);
  });
}

function save(people, files, sharePhotos, visitor = "192.0.2.1", start = "08:00") {
  const entry = JSON.stringify({
    date, start, end: "08:30", people, peopleWithDogs: 1, dogs: 1,
    name: "Private name", email: "private@example.org", sharePhotos,
    location: { lat: 37.89123, lng: -122.59 },
  });
  const data = new FormData();
  data.set("entry", entry);
  files.forEach(file => data.append("photo", file, "original-name.jpg"));
  return fetch(origin + "/api/entries", {
    method: "POST",
    body: files.length ? data : entry,
    headers: { "fly-client-ip": visitor, ...(!files.length && { "content-type": "application/json" }) },
  });
}

test("only a complete human BotID result allows a submission", async () => {
  const { canSubmit } = await import("../lib/bot-verdict.ts");
  const human = { isHuman: true, isBot: false, isVerifiedBot: false, bypassed: false };
  assert.equal(canSubmit(human), true);
  assert.equal(canSubmit({ ...human, bypassed: true }), false);
  assert.equal(canSubmit({ ...human, isVerifiedBot: true }), false);
  assert.equal(canSubmit({ ...human, isHuman: false, isBot: true }), false);
  for (const key of Object.keys(human)) {
    const incomplete = { ...human };
    delete incomplete[key];
    assert.equal(canSubmit(incomplete), false, `missing ${key}`);
    assert.equal(canSubmit({ ...human, [key]: !human[key] }), false, `unexpected ${key}`);
  }
});

eveningTest("today’s public reports show times and location presence without counts, peaks, or private photos", async () => {
  assert.equal((await save(1, [])).status, 201);
  assert.equal((await save(2, [photo])).status, 201);
  assert.equal((await save(3, [photo], "true")).status, 201);
  const result = await history();
  const reportIds = result.days[0].entries.map(entry => entry.reportId);
  assert.equal(new Set(reportIds).size, 3);
  assert.ok(reportIds.every(id => /^[\da-f-]{36}$/i.test(id)));
  assert.deepEqual(result.days[0], {
    date, reports: 3,
    entries: result.days[0].entries.map(({ reportId, weather, sunrise, sunset, marsLightSeconds }) => ({ reportId, start: "08:00", end: "08:30",
      hasLocation: true, qualityFlagged: false, photos: [], weather, sunrise, sunset, marsLightSeconds })),
  });
  assert.doesNotMatch(JSON.stringify(result), /Private name|private@|37\.89123|original-name/);

  const url = origin + "/api/export?entry=2&photo=1";
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(origin + "/api/photos/2")).status, 404);
  const image = await fetch(url, { headers });
  assert.equal(image.status, 200);
  assert.match(image.headers.get("cache-control"), /no-store/);
  const meta = await checkCleanPhoto(image);
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 400);
  assert.equal(meta.height, 600);
  assert.equal(meta.exif, undefined);
});

eveningTest("an explicit opt-in publishes thumbnails and photos in selection order", async () => {
  const second = new Blob([await sharp({ create: {
    width: 500, height: 300, channels: 3, background: "blue",
  } }).jpeg().toBuffer()], { type: "image/jpeg" });
  assert.equal((await save(4, [photo, second], true, undefined, "08:05")).status, 201);
  const row = (await history()).days[0].entries.find(entry => entry.start === "08:05");
  assert.equal(new Set(row.photos).size, 2);
  for (const [i, id] of row.photos.entries()) {
    const url = origin + "/api/photos/" + id;
    const full = await fetch(url);
    assert.equal(full.headers.get("content-type"), "image/jpeg");
    const meta = await checkCleanPhoto(full);
    assert.equal(meta.width, i === 0 ? 400 : 500);
    assert.equal(meta.exif, undefined);
    const thumb = await fetch(url + "?thumb");
    assert.equal((await checkCleanPhoto(thumb)).width, 240);
  }
  const csv = withoutConditions(await (await fetch(origin + "/api/export", { headers })).text());
  assert.match(csv, /photo_count,public_photo_count,is_test,quality_flagged,excluded,awaiting_approval,within_park/);
  assert.match(csv, /"2","2","false","false","false","false","false"$/m);
  assert.match(csv, /"1","0","false","false","false","false","false"$/m);
});

eveningTest("failed batches save nothing and a full batch is accepted", async () => {
  const before = (await history()).days[0].reports;
  const corrupt = new Blob([new Uint8Array([255, 216, 255, 0])], { type: "image/jpeg" });
  const large = new Blob([new Uint8Array(380001)], { type: "image/jpeg" });
  for (const files of [[photo, corrupt], [large], Array(11).fill(photo)]) {
    assert.equal((await save(5, files, true)).status, 400);
  }
  assert.equal((await history()).days[0].reports, before);
  assert.equal((await save(6, Array(10).fill(photo), true, undefined, "08:10")).status, 201);
  const row = (await history()).days[0].entries.find(entry => entry.start === "08:10");
  assert.equal(row.photos.length, 10);
});

test("the server bounds uploads even without a content length", async () => {
  const body = new ReadableStream({
    start(controller) {
      for (let i = 0; i < 65; i++) controller.enqueue(new Uint8Array(64_000));
      controller.close();
    },
  });
  // The server can reject the stream before the last chunk reaches it.
  // Don't reuse that socket for the next visit.
  const response = await fetch(origin + "/api/entries", {
    method: "POST", body, duplex: "half", headers: { connection: "close" },
  });
  assert.equal(response.status, 413);
  assert.match((await response.json()).error, /too large/);
});

eveningTest("notes stay private even when photos are public", async () => {
  const form = new FormData();
  form.set("entry", JSON.stringify({
    date, start: "09:00", end: "09:30", people: 5, peopleWithDogs: 2, dogs: 2,
    notes: "Private park observations", sharePhotos: true,
  }));
  form.append("photo", photo, "test.jpg");
  const response = await fetch(origin + "/api/entries", { method: "POST", body: form });
  assert.equal(response.status, 201);
  const publicData = await history();
  assert.doesNotMatch(JSON.stringify(publicData), /notes|Private park observations/);
  const row = publicData.days[0].entries.find(e => e.start === "09:00");
  assert.equal(row.photos.length, 1);
  assert.equal(row.hasLocation, false);
  assert.equal("people" in row, false);
  const csv = await (await fetch(origin + "/api/export", { headers })).text();
  assert.match(csv, /Private park observations/);
});

test("feedback is private, validates messages, and never adds a visit", async () => {
  const before = await history();
  const submit = (category, message, email = "", visit) => fetch(origin + "/api/feedback", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ category, message, email, visit }),
  });
  assert.equal((await submit("Unknown", "Not valid")).status, 400);
  assert.equal((await submit("Issue", "   ")).status, 400);
  assert.equal((await submit("Feedback", "hello", "invalid")).status, 400);
  assert.equal((await submit("Idea", "a".repeat(1501))).status, 400);
  assert.equal((await submit("Idea", "A park idea", "private@example.org")).status, 201);
  // Each message keeps its session. A missing or malformed ID never blocks one.
  const visit = { id: randomUUID(), qr: false };
  assert.equal((await submit("Issue", "=private", "", visit)).status, 201);
  assert.equal((await submit("Feedback", "Thanks!", "", { id: "nope", qr: false })).status, 201);
  const q = await globalThis.__bayfrontDb;
  assert.deepEqual(await q("select message, site_visit_id from feedback order by id"), [
    { message: "A park idea", site_visit_id: null },
    { message: "=private", site_visit_id: visit.id },
    { message: "Thanks!", site_visit_id: null },
  ]);
  assert.deepEqual(await history(), before);
  const url = origin + "/api/export?type=feedback";
  assert.equal((await fetch(url)).status, 401);
  const csv = await (await fetch(url, { headers })).text();
  assert.match(csv, /A park idea/);
  assert.match(csv, /"'=private"/);
  assert.doesNotMatch(csv, /Not valid|ip_hash/);
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const inbox = await (await fetch(origin + "/api/admin?view=feedback", { headers: { cookie } })).text();
  assert.match(inbox, /=private/);
  assert.ok(!csv.includes(visit.id) && !inbox.includes(visit.id));
  await auth("DELETE", null, cookie);
});

function auth(method, pass, cookie = "", site = origin) {
  return fetch(origin + "/api/admin", {
    method,
    headers: { origin: site, cookie, "content-type": "application/json" },
    body: method === "POST" ? JSON.stringify({ password: pass }) : undefined,
  });
}

test("only a current same-site session can read the organizer dashboard, CSVs, and attachments", async () => {
  const shell = await fetch(origin + "/admin");
  assert.equal(shell.status, 200);
  assert.equal(shell.headers.get("x-frame-options"), "DENY");
  assert.doesNotMatch(await shell.text(), /Private park observations|private@example.org/);
  assert.deepEqual(await (await fetch(origin + "/api/admin")).json(), { access: "login" });
  assert.equal((await fetch(origin + "/api/export?token=" + token)).status, 401);
  assert.equal((await auth("POST", password, "", "https://example.org")).status, 403);
  assert.equal((await auth("POST", "not the password")).status, 401);
  const login = await auth("POST", password);
  assert.equal(login.status, 200, await login.text());
  const setCookie = login.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  assert.match(setCookie, /Max-Age=28800/i);
  const cookie = setCookie.split(";")[0];
  const get = path => fetch(origin + path, { headers: { cookie } });
  const dashboard = await get("/api/admin");
  assert.match(dashboard.headers.get("cache-control"), /private, no-store/);
  const data = await dashboard.json();
  assert.equal(data.access, "granted");
  assert.equal(data.rows.length, data.totals.reports);
  assert.ok(data.rows.some(r => r.photos === 1 && r.shared === 0));
  assert.ok(data.rows.some(r => r.notes === "Private park observations"));
  assert.doesNotMatch(JSON.stringify(data), /ip_hash|user_agent|password_hash/);
  assert.ok((await (await get("/api/admin?view=feedback")).json()).rows.some(r => r.message === "A park idea"));
  const paths = ["/api/export", "/api/export?type=feedback", "/api/export?entry=2&photo=1"];
  for (const path of paths) {
    const res = await get(path);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control"), /private, no-store/);
    if (path.includes("photo=")) await checkCleanPhoto(res);
    else assert.match(await res.text(), /private@example.org/);
  }
  assert.equal((await auth("DELETE", null, cookie, "https://example.org")).status, 403);
  assert.equal((await auth("DELETE", null, cookie)).status, 200);
  for (const path of paths) assert.equal((await get(path)).status, 401);
  assert.deepEqual(await (await get("/api/admin")).json(), { access: "login" });
});

test("password rotation invalidates sessions and missing configuration fails closed", async () => {
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const state = async () => (await (await fetch(origin + "/api/admin", { headers: { cookie } })).json()).access;
  const original = process.env.ORGANIZER_PASSWORD_HASH;
  try {
    process.env.ORGANIZER_PASSWORD_HASH = randomBytes(16).toString("hex") + ":" + randomBytes(64).toString("hex");
    assert.equal(await state(), "login");
    delete process.env.ORGANIZER_PASSWORD_HASH;
    assert.equal(await state(), "unavailable");
    assert.equal((await auth("POST", password)).status, 503);
  } finally {
    process.env.ORGANIZER_PASSWORD_HASH = original;
  }
  await auth("DELETE", null, cookie);
});

eveningTest("report pages stay bounded and contain every report", async () => {
  // Populate two pages without exceeding the 20 visits per visitor limit.
  for (let i = 0; i < 15; i++) assert.equal((await save(10, [], false, "192.0.2.2")).status, 201);
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const get = query => fetch(origin + "/api/admin?" + query, { headers: { cookie } });
  const page = async n => (await (await get("page=" + n)).json());
  const first = await page(1);
  const second = await page(2);
  assert.equal(first.rows.length, 20);
  assert.equal(first.pages, 2);
  assert.equal(new Set([...first.rows, ...second.rows].map(r => r.id)).size, first.totals.reports);
  const sorted = await (await get("reportType=public&reportFlag=unflagged&sort=people")).json();
  assert.equal(sorted.matches, first.totals.reports);
  assert.equal(sorted.pages, 2);
  assert.ok(sorted.rows.every((r, i, rows) => !r.is_test && !r.quality_flagged && (!i || rows[i - 1].people >= r.people)));
  const oldest = await (await get("sort=oldest")).json();
  assert.equal(oldest.rows[0].id, second.rows.at(-1).id);
  const submitted = await (await get("sort=submitted")).json();
  assert.ok(submitted.rows.every((r, i, rows) => !i || rows[i - 1].created_at >= r.created_at));
  const dogs = await (await get("sort=dogs")).json();
  assert.ok(dogs.rows.every((r, i, rows) => !i || rows[i - 1].dogs >= r.dogs));
  // A tab opened before the headings could sort still sends the old names.
  for (const [old, current] of [["newest", "date-desc"], ["oldest", "date-asc"], ["people", "people-desc"]])
    assert.deepEqual((await (await get("sort=" + old)).json()).rows.map(r => r.id),
      (await (await get("sort=" + current)).json()).rows.map(r => r.id));
  for (const sort of ["people-up", "people-asc-asc", "constructor-asc", "-asc"])
    assert.equal((await get("sort=" + sort)).status, 400, sort);
  const empty = await (await get("reportFlag=flagged&page=99")).json();
  assert.deepEqual([empty.matches, empty.page, empty.pages, empty.rows], [0, 1, 1, []]);
  assert.equal((await get("sort=constructor")).status, 400);
  assert.equal((await get("reportType=unknown")).status, 400);
  assert.equal((await get("reportFlag=unknown")).status, 400);
  assert.equal((await get("has=constructor")).status, 400);
  assert.equal((await get("from=2026-02-30")).status, 400);
  await auth("DELETE", null, cookie);
});

eveningTest("test visits stay private and labeled in the dashboard, report CSV, and photo download", async () => {
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const get = path => fetch(origin + path, { headers: { cookie } });
  const dashboard = async () => (await get("/api/admin")).json();
  const submit = (notes, attach = false) => {
    const entry = JSON.stringify({
      date, start: "18:00", end: "19:00", people: 499, peopleWithDogs: 300, dogs: 400,
      notes, sharePhotos: true,
    });
    const form = new FormData();
    form.set("entry", entry);
    form.append("photo", photo, "park.jpg");
    return fetch(origin + "/api/entries", {
      method: "POST", body: attach ? form : entry,
      headers: { "fly-client-ip": "192.0.2.9", ...(!attach && { "content-type": "application/json" }) },
    });
  };
  const before = await history();
  const initial = await dashboard();
  assert.equal((await submit("##314##")).status, 201);
  assert.equal((await submit("phone ##314## camera", true)).status, 201);
  assert.equal((await submit("a".repeat(1000) + "##314##")).status, 400);
  assert.deepEqual(await history(), before);
  const data = await dashboard();
  assert.equal(data.totals.reports, initial.totals.reports);
  assert.equal(data.totals.tests, 2);
  assert.equal(data.rows.filter(r => r.is_test).length, 2);
  const tests = await (await get("/api/admin?reportType=test&reportFlag=unflagged")).json();
  assert.equal(tests.matches, 2);
  assert.ok(tests.rows.every(r => r.is_test && !r.quality_flagged));
  const test = data.rows.find(r => r.notes === "phone ##314## camera");
  assert.equal(test.is_test, true);
  assert.equal(test.label, "B");
  assert.equal(data.totals.publicReports, initial.totals.publicReports);
  const letters = await (await fetch(origin + "/api/admin?view=reports", {
    headers: { cookie, "x-search": encodeURIComponent("Report #b") },
  })).json();
  assert.deepEqual(letters.rows.map(row => row.id), [test.id]);
  assert.equal((await (await get("/api/admin?id=" + test.id)).json()).rows[0].label, "B");
  assert.equal(test.photos, 1);
  assert.equal(test.shared, 0);
  const image = await get(`/api/export?entry=${test.id}&photo=1`);
  assert.equal(image.status, 200);
  assert.match(image.headers.get("content-disposition"), /bayfront-test-B-1/);
  // Admin's lists show a small copy, even of a private photo, which has none stored.
  const { width, height } = await checkCleanPhoto(await get(`/api/export?entry=${test.id}&photo=1&thumb`));
  assert.equal(Math.max(width, height), 240);
  const full = await (await get("/api/export")).text(), csv = withoutConditions(full);
  assert.equal(full, await (await fetch(origin + "/api/export", { headers })).text());
  assert.ok(full.includes(`"${test.id}","B",`));
  assert.equal(csv.split("\n").filter(line => line.endsWith(',"true","false","false","false",')).length, 2);
  assert.match(csv, /"phone ##314## camera".*"1","0","true","false","false","false",$/m);
  assert.match(csv, /"##314##".*"0","0","true","false","false","false",$/m);
  assert.equal((await submit("314, #314#, or ##314#")).status, 201);
  assert.equal((await history()).days[0].reports, before.days[0].reports + 1);
  assert.equal((await dashboard()).totals.tests, 2);
  await auth("DELETE", null, cookie);
});

eveningTest("activity counts distinct visits and accepted saves, with private, aggregate-only results", async () => {
  const activity = origin + "/api/admin?view=activity";
  assert.deepEqual(await (await fetch(activity)).json(), { access: "login" });
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const stats = async () => {
    const response = await fetch(activity, { headers: { cookie } });
    assert.match(response.headers.get("cache-control"), /no-store/);
    const data = await response.json();
    assert.equal(data.view, "activity");
    assert.equal(data.today, date);
    return data.rows;
  };
  const event = (visit, stage, site = origin) => fetch(origin + "/api/visits", {
    method: "POST", headers: { origin: site, "content-type": "application/json" },
    body: JSON.stringify({ ...visit, stage }),
  });
  const submit = (visit, notes = "", people = 2) => fetch(origin + "/api/entries", {
    method: "POST", headers: { "fly-client-ip": "192.0.2.73", "content-type": "application/json" },
    body: JSON.stringify({ date, start: "09:00", end: "10:00", people, peopleWithDogs: 1, dogs: 2, notes, visit }),
  });
  const qr = { id: randomUUID(), qr: true };
  const direct = { id: randomUUID(), qr: false };
  const testVisit = { id: randomUUID(), qr: true };
  assert.equal((await event(qr, "open", "https://elsewhere.invalid")).status, 403);
  assert.equal((await event(qr, "save")).status, 400);
  assert.equal((await event(qr, "test")).status, 400);
  assert.equal((await event({ ...qr, id: "nope" }, "open")).status, 400);
  assert.equal((await event({ ...qr, padding: "a".repeat(2100) }, "open")).status, 400);
  assert.deepEqual(await stats(), []);
  for (const stage of ["open", "start", "start", "open"])
    assert.equal((await event(qr, stage)).status, 204);
  assert.equal((await event(direct, "open")).status, 204);
  assert.equal((await submit(qr, "", 0)).status, 400);
  const abandoned = { day: date, qr: false, device: "unknown", os: "unknown", visits: 1, started: 0, completed: 0, reports: 0 };
  assert.deepEqual(await stats(), [{ ...abandoned, qr: true, started: 1 }, abandoned]);
  assert.equal((await event(testVisit, "start")).status, 204);
  assert.equal((await submit(testVisit, "##314##")).status, 201);
  assert.equal((await submit(qr)).status, 201);
  assert.equal((await submit(qr)).status, 201);
  assert.equal((await submit(qr, "##314##")).status, 201);
  assert.equal((await event({ ...qr, qr: false }, "open")).status, 204);
  // Completion is recorded in after(), so allow the last write to finish.
  let rows = await stats();
  for (let i = 0; i < 30 && (rows[0]?.reports !== 2 || rows[0]?.visits !== 1); i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
    rows = await stats();
  }
  assert.deepEqual(rows, [{ ...abandoned, qr: true, started: 1, completed: 1, reports: 2 }, abandoned]);
  const csv = await (await fetch(origin + "/api/export", { headers })).text();
  assert.ok(!csv.includes(qr.id) && !csv.includes(testVisit.id));
  const q = await globalThis.__bayfrontDb;
  const linked = async id => (await q("select count(*)::int as n from entries where site_visit_id = $1", [id]))[0].n;
  assert.deepEqual([await linked(qr.id), await linked(testVisit.id), await linked(direct.id)], [3, 1, 0]);
  // A missing or malformed ID never blocks a report. Photo reports are linked too.
  const unlinked = async () => (await q("select count(*)::int as n from entries where site_visit_id is null"))[0].n;
  const before = await unlinked();
  assert.equal((await submit(undefined, "##314##")).status, 201);
  assert.equal((await submit({ id: "nope", qr: true }, "##314##")).status, 201);
  assert.equal(await unlinked(), before + 2);
  const form = new FormData();
  form.set("entry", JSON.stringify({ date, start: "09:00", end: "10:00", people: 2, peopleWithDogs: 1, dogs: 2,
    notes: "##314##", visit: testVisit }));
  form.append("photo", photo, "photo.jpg");
  assert.equal((await fetch(origin + "/api/entries", {
    method: "POST", headers: { "fly-client-ip": "192.0.2.73" }, body: form })).status, 201);
  assert.equal(await linked(testVisit.id), 2);
  for (const [url, options] of [["/api/days"], ["/api/admin?view=reports", { headers: { cookie } }]]) {
    const shown = await (await fetch(origin + url, options)).text();
    assert.ok(!shown.includes(qr.id) && !shown.includes(testVisit.id));
  }
  await auth("DELETE", null, cookie);
});

test("a browser visit survives reload, records only the first edit, and expires after inactivity", async t => {
  const calls = [];
  const store = new Map();
  const original = ["location", "sessionStorage"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  Object.defineProperty(globalThis, "location", { configurable: true, value: { hash: "#qr" } });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: k => store.get(k), setItem: (k, v) => store.set(k, v),
  } });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "/api/visits");
    calls.push(JSON.parse(options.body));
  });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { browserVisit } = await import("../lib/browser-visit.ts");
  const first = browserVisit("open");
  assert.equal(first.qr, true);
  location.hash = "#past";
  browserVisit("open");
  browserVisit("start");
  browserVisit("start");
  const { browserVisit: reloaded } = await import("../lib/browser-visit.ts?reload");
  assert.deepEqual(reloaded("open"), first);
  now += 25 * 60_000;
  reloaded("touch");
  now += 10 * 60_000;
  assert.deepEqual(reloaded("save"), first);
  now += 30 * 60_000;
  const second = reloaded("open");
  assert.notEqual(second.id, first.id);
  assert.equal(second.qr, false);
  assert.deepEqual(calls.map(c => c.stage), ["open", "start", "open", "open"]);
});

eveningTest("organizer summaries separate observation dates, overlaps, test data, and matching reports", async () => {
  for (const view of ["overview", "coverage", "quality", "health", "feedback"]) {
    const denied = await fetch(origin + "/api/admin?view=" + view);
    assert.deepEqual(await denied.json(), { access: "login" });
  }
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const get = async view => {
    const r = await fetch(origin + "/api/admin?view=" + view, { headers: { cookie } });
    assert.match(r.headers.get("cache-control"), /private, no-store/);
    return r.json();
  };
  const before = await get("coverage");
  const day = new Date(date + "T12:00:00Z").getUTCDay();
  const submit = (notes = "") => fetch(origin + "/api/entries", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.91" },
    body: JSON.stringify({ date, start: "03:50", end: "05:00", confirmed: true, people: notes ? 500 : 175,
      peopleWithDogs: 1, dogs: 2, notes, location: { lat: 37.8931, lng: -122.5207 } }),
  });
  for (const notes of ["", "", "##314##"]) assert.equal((await submit(notes)).status, 201);
  const overview = await get("overview");
  assert.equal(overview.summary.days.length, 14);
  assert.equal(overview.summary.days.at(-1).reports, overview.totals.reports);
  assert.equal(overview.summary.latest.people, 175);
  // Tests and counts awaiting approval stay out of the highs.
  assert.ok(overview.summary.days.at(-1).people < 150);
  assert.ok(overview.summary.days.at(-1).withDogs < 150);
  const coverage = (await get("coverage")).summary;
  assert.equal(coverage.reports, before.summary.reports + 2);
  assert.equal(coverage.weekdays.reduce((n, row) => n + row.days, 0), 30);
  assert.deepEqual(coverage.weekdays[day].hours.slice(3, 6), [1, 1, 0]);
  const { summary } = await get("quality");
  assert.equal(summary.reports, coverage.reports);
  assert.equal(summary.inside + summary.unknown + summary.outside, summary.reports);
  assert.ok(summary.odd >= 2 && summary.large >= 2 && summary.duplicates >= 2);
  const reviewed = [...summary.rows];
  for (let page = 2; page <= summary.pages; page++) {
    reviewed.push(...(await get("quality&page=" + page)).summary.rows);
  }
  assert.equal(new Set(reviewed.map(r => r.id)).size, summary.review);
  const matching = reviewed.filter(r => r.people === 175);
  assert.equal(matching.length, 2);
  assert.equal(matching[0].matches, 2);
  assert.deepEqual(matching[0].matching, [matching[1].id]);
  const detail = await get("reports&id=" + matching[0].id);
  assert.equal(detail.rows.length, 1);
  assert.equal(detail.rows[0].id, matching[0].id);
  assert.doesNotMatch(JSON.stringify(summary), /private@example|ip_hash|notes|email|user_agent|accuracy_m/);
  await auth("DELETE", null, cookie);
});

test("feedback status changes require a same-origin organizer and respect inbox filters", async () => {
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const url = origin + "/api/admin";
  const inbox = async filter => (await fetch(url + "?view=feedback&" + filter, { headers: { cookie } })).json();
  const first = await inbox("status=unread&category=Idea");
  assert.equal(first.rows.length, 1);
  const id = first.rows[0].id;
  const patch = (action, site = origin, session = cookie) => fetch(url, {
    method: "PATCH", headers: { cookie: session, origin: site, "content-type": "application/json" },
    body: JSON.stringify({ id, action }),
  });
  assert.equal((await patch("read", origin, "")).status, 401);
  assert.equal((await patch("resolve", "https://elsewhere.invalid")).status, 403);
  assert.equal((await patch("toString")).status, 400);
  assert.equal((await patch("delete")).status, 400);
  assert.equal((await patch("read")).status, 200);
  assert.equal((await inbox("status=unread")).totals.unread, first.totals.unread - 1);
  assert.equal((await patch("unread")).status, 200);
  assert.equal((await patch("resolve")).status, 200);
  assert.equal((await patch("resolve")).status, 200);
  const updated = await inbox("status=resolved&category=Idea");
  assert.equal(updated.rows[0].id, id);
  assert.equal(updated.rows[0].is_read, true);
  assert.equal((await inbox("status=open&category=Idea")).matches, 0);
  assert.equal((await patch("reopen")).status, 200);
  assert.equal((await inbox("status=open&category=Idea")).matches, 1);
  const csv = await fetch(origin + "/api/export?type=feedback", { headers: { cookie } });
  assert.match(await csv.text(), /is_read,resolved/);
  await auth("DELETE", null, cookie);
});

test("organizers can archive and restore feedback without losing it", async () => {
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const url = origin + "/api/admin";
  const inbox = async filter => (await fetch(url + "?view=feedback&" + filter, { headers: { cookie } })).json();
  const patch = (id, action) => fetch(url, {
    method: "PATCH", headers: { cookie, origin, "content-type": "application/json" },
    body: JSON.stringify({ id, action }),
  });
  const before = await inbox("status=all");
  const message = before.rows.find(row => !row.is_read);
  assert.equal((await patch(message.id, "archive")).status, 200);
  const after = await inbox("status=all");
  assert.equal(after.matches, before.matches - 1);
  assert.equal(after.totals.feedback, before.totals.feedback - 1);
  assert.equal(after.totals.archived, before.totals.archived + 1);
  assert.equal(after.totals.unread, before.totals.unread - 1);
  for (const status of ["unread", "open", "resolved"])
    assert.ok((await inbox("status=" + status)).rows.every(row => row.id !== message.id));
  assert.equal((await inbox("status=archived")).rows[0].id, message.id);
  assert.deepEqual((await inbox("id=" + message.id)).rows.map(row => row.id), [message.id]);
  assert.equal((await inbox("id=999999")).matches, 0);
  const csv = await (await fetch(origin + "/api/export?type=feedback", { headers })).text();
  assert.ok(csv.split("\n").some(line => line.startsWith(`"${message.id}",`) && line.endsWith(',"true"')));
  assert.equal((await patch(message.id, "unarchive")).status, 200);
  assert.equal((await inbox("status=all")).matches, before.matches);
  await auth("DELETE", null, cookie);
});

test("organizers can search, filter, export and update records together", async t => {
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const q = await globalThis.__bayfrontDb;
  const ids = [];
  for (const [day, name, phone, notes, flags] of [
    ["2020-03-01", "Search 100% Person", "(415) 555-0123", "Quiet_morning", ["large_count"]],
    ["2020-03-02", "Search other person", null, null, []],
  ]) ids.push((await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, name, phone, notes, flags)
    values ($1, '09:00', '09:30', 3, 1, 1, $2, $3, $4, $5) returning id::text`, [day, name, phone, notes, flags]))[0].id);
  const messages = (await q(`insert into feedback (category, message, email) values
    ('Idea', 'Searchable one', 'reader@example.org'), ('Idea', 'Searchable two', null) returning id::text`)).map(row => row.id);
  t.after(async () => {
    await q("delete from entries where id = any($1::bigint[])", [ids]);
    await q("delete from feedback where id = any($1::bigint[])", [messages]);
    await auth("DELETE", null, cookie);
  });
  const get = (path, search = "") => fetch(origin + path, { headers: { cookie, "x-search": encodeURIComponent(search) } });
  const found = async (query, search) => (await (await get("/api/admin?" + query, search)).json()).rows.map(row => row.id);
  const [first, second] = ids;

  assert.deepEqual(await found("view=reports", "SEARCH"), [second, first]);
  // Punctuation is literal, never a wildcard.
  assert.deepEqual(await found("view=reports", "h 100% p"), [first]);
  assert.deepEqual(await found("view=reports", "quiet%morning"), []);
  assert.deepEqual(await found("view=reports", "415.555.0123"), [first]);
  const [{ label }] = await q("select label from report_labels where id = $1", [second]);
  assert.deepEqual(await found("view=reports", "Report #" + label), [second]);
  assert.deepEqual(await found("view=reports&from=2020-03-01&to=2020-03-01"), [first]);
  const range = "view=reports&from=2020-03-01&to=2020-03-02";
  for (const filter of ["reportFlag=automatic", "reportFlag=large_count", "has=notes"])
    assert.deepEqual(await found(`${range}&${filter}`), [first], filter);
  assert.deepEqual(await found(`${range}&reportFlag=odd_hour`), []);
  assert.deepEqual(await found(`${range}&has=contact`), [second, first]);
  assert.deepEqual(await found("view=feedback", "reader@"), [messages[0]]);
  assert.equal((await fetch(origin + "/api/admin?view=reports", { headers: { cookie, "x-search": "%E0" } })).status, 400);

  const rows = async (path, search) => (await (await get(path, search)).text()).trim().split("\n").length - 1;
  assert.equal(await rows("/api/export?filtered=1&from=2020-03-01&to=2020-03-02", "100%"), 1);
  assert.equal(await rows("/api/export?type=feedback&filtered=1", "searchable"), 2);
  assert.equal((await get("/api/export?filtered=1&reportFlag=unknown")).status, 400);
  // The full export keeps ignoring filters.
  assert.equal(await rows("/api/export?from=2020-03-01&to=2020-03-01"), await rows("/api/export"));

  const patch = body => fetch(origin + "/api/admin", {
    method: "PATCH", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  assert.deepEqual(await (await patch({ ids: messages, action: "resolve" })).json(), { updated: 2 });
  assert.deepEqual(await found("view=feedback&status=resolved", "searchable"), messages.toReversed());
  for (const bad of [[], [messages[0], "x"], Array(21).fill(messages[0])])
    assert.equal((await patch({ ids: bad, action: "archive" })).status, 400);
});

test("Admin and the public CSV agree on which locations are inside the park", async t => {
  const { PARK_AREAS, metersToBoundary } = await import("../lib/boundary.ts");
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const q = await globalThis.__bayfrontDb;
  const [edgeLng, edgeLat] = PARK_AREAS[0][0];
  // Both county pieces have this vertex, partway along the edge they share.
  const [sharedLng, sharedLat] = PARK_AREAS[1].find(([x, y]) => x === -122.5251762 && y === 37.8941501);
  // The old check measured 500 m from a point that is itself outside the boundary.
  const places = { inside: [37.89615, -122.52545], dogs: [37.8930, -122.5249], shared: [sharedLat, sharedLng], hauke: [37.8975, -122.5232],
    edge: [edgeLat, edgeLng], near: [37.8931, -122.5207], far: [37.95, -122.6], none: [null, null] };
  const expected = { inside: true, dogs: true, shared: true, hauke: false, edge: true, near: false, far: false, none: null };
  const ids = {};
  for (const [name, [lat, lng]] of Object.entries(places)) {
    // Stored flags can disagree with the boundary in older reports.
    const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, lat, lng, name, flags)
      values ($1::date - 3, '10:07', $2, 3, 1, 1, $3, $4, 'Boundary check', $5) returning id::text`,
    [date, `10:${20 + Object.keys(ids).length}`, lat, lng, name === "inside" ? ["outside_park"] : []]);
    ids[name] = id;
  }
  t.after(async () => {
    await q("delete from entries where id = any($1::bigint[])", [Object.values(ids)]);
    await auth("DELETE", null, cookie);
  });
  const get = path => fetch(origin + path, { headers: { cookie, "x-search": "Boundary%20check" } });
  const reports = async query => (await (await get("/api/admin?view=reports" + query)).json()).rows;
  const names = rows => rows.map(row => Object.keys(ids).find(name => ids[name] === row.id)).sort();
  const cells = line => line.split(",").map(cell => cell.replaceAll('"', ""));
  const [columns, ...lines] = (await (await fetch(origin + "/api/days?format=csv")).text()).trim().split("\n").map(cells);
  const published = lines.filter(line => line[columns.indexOf("start_time")] === "10:07");
  assert.equal(published.length, Object.keys(places).length);
  const rows = await reports("");
  for (const [name, within] of Object.entries(expected)) {
    const row = rows.find(item => item.id === ids[name]);
    assert.equal(row.within_park, within, name);
    assert.deepEqual(row.flags, within === false ? ["outside_park"] : [], name);
    assert.equal("lat" in row || "lng" in row, false);
    const line = published[Object.keys(ids).indexOf(name)];
    assert.equal(line[columns.indexOf("within_park")], within === null ? "" : String(within), name);
  }
  assert.deepEqual(names(await reports("&location=inside")), ["dogs", "edge", "inside", "shared"]);
  assert.deepEqual(names(await reports("&location=outside")), ["far", "hauke", "near"]);
  assert.deepEqual(names(await reports("&reportFlag=outside_park")), ["far", "hauke", "near"]);
  assert.deepEqual(names(await reports("&location=none")), ["none"]);
  const [head, ...exported] = (await (await get("/api/export?filtered=1&location=outside")).text()).trim().split("\n").map(cells);
  assert.deepEqual(exported.map(line => [line[head.indexOf("flags")], line[head.indexOf("within_park")]]), Array(3).fill(["outside_park", "false"]));
  const quality = async page => (await (await get("/api/admin?view=quality&page=" + page)).json()).summary;
  const { pages } = await quality(1);
  const queue = (await Promise.all(Array.from({ length: pages }, (_, i) => quality(i + 1)))).flatMap(summary => names(summary.rows));
  assert.deepEqual(queue.filter(Boolean).sort(), ["far", "hauke", "near"]);
  assert.ok(metersToBoundary(edgeLat, edgeLng) < 0.01);
  const near = metersToBoundary(37.8931, -122.5207);
  assert.ok(near > 50 && near < 300, `${near} m`);
});

test("a checked report leaves the review queue until it is edited", async t => {
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const q = await globalThis.__bayfrontDb;
  const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, flags)
    values ($1::date - 1, '04:00', '04:30', 160, 2, 2, '{odd_hour,large_count}') returning id::text`, [date]);
  t.after(async () => {
    await q("delete from entries where id = $1", [id]);
    await auth("DELETE", null, cookie);
  });
  const get = async query => (await fetch(origin + "/api/admin?" + query, { headers: { cookie } })).json();
  const inQueue = async (queue = "open") => {
    for (let page = 1; ; page++) {
      const { rows, summary } = await get(`view=quality&queue=${queue}&page=${page}`);
      if (rows.some(row => row.id === id)) return true;
      if (page >= summary.pages) return false;
    }
  };
  const patch = (body, session = cookie, site = origin) => fetch(origin + "/api/admin", {
    method: "PATCH", headers: { cookie: session, origin: site, "content-type": "application/json" }, body: JSON.stringify({ id, ...body }),
  });
  const check = (changes = {}) => patch({ action: "set_checked", revision: 0, checked: true, editor: " Dana ", ...changes });
  const before = (await get("view=quality")).summary;
  assert.deepEqual([await inQueue(), await inQueue("checked")], [true, false]);
  assert.equal((await patch({ action: "set_checked", revision: 0, checked: true, editor: "Dana" }, "")).status, 401);
  assert.equal((await patch({ action: "set_checked", revision: 0, checked: true, editor: "Dana" }, cookie, "https://example.org")).status, 403);
  assert.equal((await check({ editor: " " })).status, 400);
  assert.equal((await check({ checked: "yes" })).status, 400);
  assert.equal((await check({ revision: 1 })).status, 409);
  assert.equal((await check({ id: "999999" })).status, 404);
  assert.equal((await check()).status, 200);
  assert.deepEqual([await inQueue(), await inQueue("checked")], [false, true]);
  const { summary } = await get("view=quality");
  assert.deepEqual([summary.review, summary.checked, summary.flagged], [before.review - 1, before.checked + 1, before.flagged]);
  const [row] = (await get("view=reports&id=" + id)).rows;
  assert.equal(row.checked_by, "Dana");
  assert.ok(row.checked_at);
  assert.doesNotMatch(JSON.stringify(await history()), /checked/);

  assert.equal((await check({ checked: false, editor: "" })).status, 200);
  assert.equal(await inQueue(), true);
  assert.equal((await check()).status, 200);
  const edit = await patch({ action: "edit_report", revision: 0, editor: "Lee", reason: "Typo", fields: {
    ...Object.fromEntries(["visit_date", "start_time", "end_time", "people", "people_with_dogs", "dogs"].map(key => [key, row[key]])),
    dogs: 3, notes: "", name: "", email: "", phone: "",
  } });
  assert.equal(edit.status, 200, await edit.text());
  assert.deepEqual([await inQueue(), await inQueue("checked")], [true, false]);
});

// Reports from the site's first week. The first two looked like typing mistakes. The others were
// unusual but plausible, and must not be flagged.
test("a possible typing mistake is flagged for organizers and changes nothing else", async t => {
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const q = await globalThis.__bayfrontDb;
  const ids = [];
  const add = async (day, start, end, people, withDogs, dogs, extra = {}) => {
    const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, notes, excluded, undo_until)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id::text`,
    [day, start, end, people, withDogs, dogs, extra.notes ?? null, extra.excluded ?? false, extra.undoUntil ?? null]);
    ids.push(id);
    return id;
  };
  t.after(async () => {
    await q("delete from entries where id = any($1::bigint[])", [ids]);
    await auth("DELETE", null, cookie);
  });
  const admin = async (id, query = "") => (await (await fetch(`${origin}/api/admin?view=reports&id=${id}${query}`, { headers: { cookie } })).json()).rows[0];
  const typo = async id => (await admin(id)).flags.includes("possible_typo");

  const lostDigit = await add("2020-04-21", "14:35", "15:05", 14, 1, 12);
  await add("2020-04-21", "14:45", "15:15", 12, 10, 12);
  const noDogs = await add("2020-04-24", "08:30", "08:45", 13, 0, 0);
  assert.equal(await typo(noDogs), false, "nothing to compare with yet");
  const beside = await add("2020-04-24", "08:20", "08:50", 12, 11, 13);
  const normal = [beside,
    await add("2020-04-24", "10:35", "11:05", 45, 20, 10),
    await add("2020-04-24", "11:00", "11:30", 10, 9, 7),
    await add("2020-04-24", "09:20", "10:20", 1, 0, 0),
    await add("2020-04-24", "08:55", "09:25", 6, 6, 8),
    await add("2020-04-22", "15:15", "15:45", 24, 22, 34),
    await add("2020-04-22", "07:00", "08:00", 1, 1, 2),
    // A dog walker with the most dogs Mill Valley allows.
    await add("2020-04-22", "09:00", "09:30", 1, 1, 6),
  ];
  assert.equal(await typo(lostDigit), true);
  assert.equal(await typo(noDogs), true);
  assert.deepEqual((await admin(noDogs)).same_time, { id: beside, dogs: 13 });
  for (const id of normal) assert.equal(await typo(id), false, id);

  // The exact limits: over six dogs a person, and ten dogs over ten shared minutes.
  assert.equal(await typo(await add("2020-04-25", "07:00", "07:30", 1, 1, 7)), true);
  for (const [i, [start, dogs, extra, expected]] of [
    ["09:20", 10, {}, true], ["09:21", 10, {}, false], ["09:20", 9, {}, false],
    ["09:20", 12, { notes: "Practice ##314##" }, false], ["09:20", 12, { excluded: true }, false],
    ["09:20", 12, { undoUntil: new Date(Date.now() + 60_000) }, false], ["09:20", 151, {}, false],
  ].entries()) {
    const day = `2020-05-0${i + 1}`;
    const id = await add(day, "09:00", "09:30", 4, 0, 0);
    await add(day, start, "10:00", 160, 100, dogs, { ...extra });
    // More than 150 people also waits for approval, so approve all but the case that tests it.
    if (dogs <= 150) await q("update entries set count_approved = true where visit_date = $1", [day]);
    assert.equal(await typo(id), expected, JSON.stringify([start, dogs, extra]));
  }

  const range = "&from=2020-04-21&to=2020-04-24";
  const filtered = await (await fetch(`${origin}/api/admin?view=reports&reportFlag=possible_typo${range}`, { headers: { cookie } })).json();
  assert.deepEqual(filtered.rows.map(row => row.id), [noDogs, lostDigit]);
  // The public sees the report and its counts as before.
  const lines = withoutConditions(await (await fetch(origin + "/api/days?format=csv")).text()).split("\n");
  assert.ok(lines.some(line => line.startsWith("2020-04-21,14:35,15:05,30,14,1,12,false,") && line.trim().endsWith(",false,false")));
  assert.doesNotMatch(lines.join() + JSON.stringify(await history()), /typo|mistake/);
});

test("a possible typing mistake adds a line to the usual alert, never another email", async t => {
  const real = globalThis.fetch, mail = [], ids = [];
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (String(url) !== "https://api.resend.com/emails") return real(url, options);
    mail.push(JSON.parse(options.body));
    return Promise.resolve(new Response("{}"));
  });
  const q = await globalThis.__bayfrontDb;
  Object.assign(process.env, { RESEND_API_KEY: "test-key", ALERT_EMAIL: "organizer@example.org" });
  t.after(async () => {
    for (const name of ["RESEND_API_KEY", "ALERT_EMAIL"]) delete process.env[name];
    await q("delete from entries where id = any($1::bigint[])", [ids]);
    await q("delete from limit_usage where key like 'alerts-%'");
  });
  const yesterday = new Date(Date.parse(date) - 864e5).toISOString().slice(0, 10);
  const send = async (people, peopleWithDogs, dogs, start = "05:10", end = "05:40") => {
    const before = mail.length;
    const res = await real(origin + "/api/entries", {
      method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.97" },
      body: JSON.stringify({ date: yesterday, start, end, people, peopleWithDogs, dogs }),
    });
    assert.equal(res.status, 201);
    for (let i = 0; i < 100 && mail.length === before; i++) await new Promise(resolve => setTimeout(resolve, 20));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(mail.length, before + 1);
    assert.deepEqual(mail[before].to, ["organizer@example.org"]);
    const id = mail[before].subject.match(/#(\d+)/)[1];
    ids.push(mail[before].text.match(/report=(\d+)/)[1]);
    return { id, notes: mail[before].text.match(/Possible typing mistake.*/g), ...mail[before] };
  };
  const lost = await send(14, 1, 12, "06:10", "06:40");
  assert.deepEqual(lost.notes, ["Possible typing mistake: 12 dogs for 1 person with dogs."]);
  assert.match(lost.html, /12 dogs for 1 person with dogs[^]*These counts could still be right/);
  const missed = await send(13, 0, 0);
  assert.equal(missed.notes, null);
  // The comparison often arrives second, so its alert names the earlier report, once.
  const beside = await send(12, 11, 13);
  assert.deepEqual(beside.notes, [`Possible typing mistake in report #${missed.id}: no dogs there, but this report counted 13 at the same time.`]);
  assert.equal((await send(12, 10, 12)).notes, null);
  const late = await send(9, 0, 0);
  assert.deepEqual(late.notes, [`Possible typing mistake: no dogs here, but report #${beside.id} counted 13 at the same time.`]);
});

eveningTest("report edits are validated, audited, and reflected in public data", async () => {
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const url = origin + "/api/admin";
  const q = await globalThis.__bayfrontDb;
  // An old, overlong visit like the ones organizers need to correct.
  const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, flags)
    values ($1::date - 5, '09:00', '17:00', 3, 1, 1, '{}') returning id::text`, [date]);
  const report = async () => (await (await fetch(url + "?view=reports&id=" + id, { headers: { cookie } })).json()).rows[0];
  const original = await report();
  assert.deepEqual([original.revision, original.edits], [0, []]);
  const fields = changes => ({
    visit_date: original.visit_date, start_time: "09:00", end_time: "17:00", people: 3, people_with_dogs: 1, dogs: 1,
    notes: "", name: "", email: "", phone: "", ...changes,
  });
  const edit = (changes, extra = {}, session = cookie, site = origin) => fetch(url, {
    method: "PATCH", headers: { cookie: session, origin: site, "content-type": "application/json" },
    body: JSON.stringify({
      action: "edit_report", id, revision: 0, editor: "Organizer", reason: "Visitor asked", fields: fields(changes), ...extra,
    }),
  });
  assert.equal((await edit({ end_time: "10:00" }, {}, "")).status, 401);
  assert.equal((await edit({ end_time: "10:00" }, {}, cookie, "https://elsewhere.invalid")).status, 403);
  for (const [changes, extra] of [
    [{}], [{ end_time: "10:00" }, { reason: " " }], [{ end_time: "10:00" }, { editor: "" }],
    [{ end_time: "12:00" }], [{ end_time: "08:00" }], [{ visit_date: "2999-01-01" }], [{ people: 0 }],
    [{ people: "4" }], [{ email: "nope" }], [{ notes: "##314##" }],
  ]) assert.equal((await edit(changes, extra)).status, 400, JSON.stringify([changes, extra]));
  assert.equal((await edit({ end_time: "10:00" }, { id: "999999" })).status, 404);
  for (const feedback of ["Report #1", "Feedback #999999", "soon"])
    assert.equal((await edit({ end_time: "10:00" }, { feedback })).status, 400, feedback);
  const [message] = await q("select id::text from feedback order by id limit 1");
  assert.deepEqual(await report(), original);

  // Counts on an overlong visit can change without first fixing its times.
  assert.equal((await edit({ people: 4 })).status, 200);
  assert.equal((await edit({ people: 5 })).status, 409);
  const long = "a".repeat(1000);
  assert.equal((await edit({ people: 4, end_time: "10:00", notes: long }, { revision: 1, reason: "Only 1 hour", feedback: `Feedback #${message.id}` })).status, 200);
  const updated = await report();
  assert.equal(updated.revision, 2);
  assert.equal(updated.end_time, "10:00");
  assert.deepEqual(updated.edits.map(e => [e.editor, e.reason]), [["Organizer", "Only 1 hour"], ["Organizer", "Visitor asked"]]);
  assert.deepEqual(updated.edits[0].changes, { end_time: ["17:00", "10:00"], notes: [null, long] });
  assert.deepEqual(updated.edits[1].changes, { people: [3, 4] });
  assert.deepEqual(updated.edits.map(e => e.feedback), [message.id, null]);

  const day = (await history()).days.find(d => d.date === original.visit_date);
  assert.ok(day.entries.some(e => e.end === "10:00" && e.people === 4));
  assert.doesNotMatch(JSON.stringify(await history()), /Only 1 hour|Organizer/);

  assert.equal((await edit({ start_time: "04:00", end_time: "05:00", people: 4, notes: long }, { revision: 2 })).status, 200);
  assert.deepEqual((await report()).flags, ["odd_hour"]);
  // Later tests count the fixtures they created.
  await q("delete from entries where id = $1", [id]);
  await auth("DELETE", null, cookie);
});

eveningTest("an edit takes five-minute times and leaves an older time alone", async t => {
  const q = await globalThis.__bayfrontDb;
  const [{ id, visit_date }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
    values ($1::date - 5, '09:13', '09:42', 3, 1, 1) returning id::text, visit_date::text`, [date]);
  t.after(() => q("delete from entries where id = $1", [id]));
  const { cookie } = await organizer("192.0.2.151");
  const edit = async (revision, changes) => {
    const res = await fetch(origin + "/api/admin", {
      method: "PATCH", headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ action: "edit_report", id, revision, editor: "Sam", reason: "Asked to", fields: {
        visit_date, start_time: "09:13", end_time: "09:42", people: 3, people_with_dogs: 1, dogs: 1,
        notes: "", name: "", email: "", phone: "", ...changes } }),
    });
    return [res.status, (await res.json()).error];
  };
  for (const changes of [{ start_time: "09:14" }, { end_time: "09:43" }, { start_time: "09:10", end_time: "09:41" }])
    assert.deepEqual(await edit(0, changes), [400, "Choose times in 5-minute steps, such as 2:05 or 2:10."]);
  assert.equal((await edit(0, { people: 4 }))[0], 200);
  assert.equal((await edit(1, { people: 4, end_time: "09:45" }))[0], 200);
  assert.deepEqual(await q("select start_time, end_time, people from entries where id = $1", [id]),
    [{ start_time: "09:13", end_time: "09:45", people: 4 }]);
});

test("health accepts only fixed client categories and groups events without private details", async () => {
  const phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
  const post = (body, site = origin, path = "diagnostics") => fetch(origin + "/api/" + path, {
    method: "POST", headers: { origin: site, "content-type": "application/json", "user-agent": phone },
    body: JSON.stringify(body),
  });
  assert.equal((await post({ code: "javascript" }, "https://elsewhere.invalid")).status, 403);
  for (const code of ["bot_report", "server_error", "report_error", "toString", "", 2])
    assert.equal((await post({ code })).status, 400);
  assert.equal((await post({ code: "javascript", message: "private@example.org" })).status, 400);
  assert.equal((await post({ code: "a".repeat(120) })).status, 413);
  for (const code of ["location_blocked", "javascript", "javascript", "javascript_start", "javascript_later", "javascript_outside"])
    assert.equal((await post({ code })).status, 204);
  assert.equal((await post({ id: randomUUID(), qr: false, stage: "open" }, origin, "visits")).status, 204);
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const get = async view => (await fetch(origin + "/api/admin?view=" + view, { headers: { cookie } })).json();
  const data = await get("health");
  assert.equal(data.recentErrors, false);
  assert.ok(data.latency >= 0);
  const js = data.rows.find(r => r.code === "javascript");
  assert.equal(js.count, 2);
  assert.ok(js.first <= js.last && js.day === date);
  assert.equal(js.browser, "Safari");
  assert.equal(js.os, "iOS");
  assert.ok(data.rows.some(r => r.code === "upload_rejected"));
  assert.ok(data.rows.some(r => r.code === "report_rejected"));
  assert.ok(data.rows.some(r => r.code === "feedback_rejected"));
  assert.doesNotMatch(JSON.stringify(data), /private@example|Mozilla|browser_version|Mobile\/|ip_hash|user_agent|iPhone/);
  assert.ok((await get("activity")).rows.some(r => r.device === "phone" && r.os === "iOS" && r.visits === 1));
  await auth("DELETE", null, cookie);
});

test("visits keep device, place, and browser details, and later events do not erase them", async () => {
  const android = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36";
  const id = randomUUID();
  const post = (body, extra = {}) => fetch(origin + "/api/visits", {
    method: "POST", headers: { origin, "content-type": "application/json", "user-agent": android, ...extra },
    body: JSON.stringify({ id, qr: true, ...body }),
  });
  const place = { "x-vercel-ip-country": "US", "x-vercel-ip-country-region": "CA", "x-vercel-ip-city": "San%20Rafael" };
  // An event without details arrives first and must not lock in Chrome's placeholders.
  assert.equal((await post({ stage: "start", details: "bad" }, place)).status, 204);
  assert.equal((await post({ stage: "open", details: {
    model: "Pixel 9", platformVersion: "16.0.0", screen: "412x915", language: "en\u0000-US", touch: 5, extra: "no",
  } })).status, 204);
  assert.equal((await post({ stage: "start" })).status, 204);
  // The server runs in this process and shares its connection.
  const q = await globalThis.__bayfrontDb;
  const [row] = await q("select * from site_visits where id = $1", [id]);
  assert.equal(row.device, "phone");
  assert.equal(row.os, "Android");
  assert.equal(row.os_version, "16.0.0");
  assert.equal(row.device_model, "Pixel 9");
  assert.match(row.browser, /Chrome/);
  assert.equal(row.user_agent, android);
  assert.deepEqual([row.country, row.region, row.city], ["US", "CA", "San Rafael"]);
  assert.deepEqual(row.details, { model: "Pixel 9", platformVersion: "16.0.0", screen: "412x915", language: "en-US" });
  assert.ok(row.opened_at && row.started_at && row.last_event_at >= row.opened_at);
  assert.equal(row.saved_at, null);

  const agents = [
    ["Macintosh; Intel Mac OS X 10_15_7", { touch: "5" }, "tablet", "iOS", null, "iPad"],
    ["Macintosh; Intel Mac OS X 10_15_7", { touch: "0", platformVersion: "27.2.0" }, "desktop", "macOS", "27.2.0", "Macintosh"],
    ["Windows NT 10.0; Win64; x64", { platformVersion: "15.0.0" }, "desktop", "Windows", "11", null],
    ["Windows NT 10.0; Win64; x64", { platformVersion: "10.0.0" }, "desktop", "Windows", "10", null],
  ];
  for (const [system, details, device, os, version, model] of agents) {
    const visit = { id: randomUUID() };
    const agent = { "user-agent": `Mozilla/5.0 (${system}) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36` };
    // The corrected values also replace those from an earlier event without details.
    await post({ ...visit, stage: "start" }, agent);
    await post({ ...visit, stage: "open", details }, agent);
    const [saved] = await q("select device, os, os_version, device_model from site_visits where id = $1", [visit.id]);
    assert.deepEqual(saved, { device, os, os_version: version, device_model: model });
  }
  const [kept, expired] = [randomUUID(), randomUUID()];
  for (const [old, days] of [[kept, 729], [expired, 731]])
    await q(`insert into site_visits (id, opened_on, qr, started, reports, test)
      values ($1, $2::date - $3::int, false, false, 0, false)`, [old, date, days]);
  const chromebook = randomUUID();
  await post({ id: chromebook, stage: "open" },
    { "user-agent": "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36" });
  assert.equal((await q("select os from site_visits where id = $1", [chromebook]))[0].os, "Chrome OS");
  assert.deepEqual(await q("select id from site_visits where id in ($1, $2)", [kept, expired]), [{ id: kept }]);
});

test("visits record only listed actions, count them for organizers, and delete them with the visit", async () => {
  const post = body => fetch(origin + "/api/visits", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const [visit, tester] = [{ id: randomUUID(), qr: false }, { id: randomUUID(), qr: false }];
  const send = (info, actions) => post({ ...info, stage: "actions", actions });
  const tap = (action, ago = 0) => ({ action, ago });
  for (const actions of [undefined, "past_open", [], [null], [tap("typed: hello")], [tap("toString")], [{ action: "past_open" }]])
    assert.equal((await send(visit, actions)).status, 400);
  // Actions can arrive before the open event.
  assert.equal((await send(visit, [tap("past_open", 60_000), tap("chart_day"), tap("chart_day", -5), tap("nope")])).status, 204);
  assert.equal((await post({ ...visit, stage: "open" })).status, 204);
  assert.equal((await send(visit, Array(25).fill(tap("day_toggle")))).status, 204);
  assert.equal((await send(tester, [tap("notes_open")])).status, 204);
  const q = await globalThis.__bayfrontDb;
  await q("update site_visits set test = true where id = $1", [tester.id]);
  const [row] = await q("select started, reports from site_visits where id = $1", [visit.id]);
  assert.deepEqual(row, { started: false, reports: 0 });
  const [{ age }] = await q(`select extract(epoch from now() - happened_at)::int as age
    from visit_actions where visit_id = $1 and action = 'past_open'`, [visit.id]);
  assert.ok(age >= 60 && age < 90);

  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const data = await (await fetch(origin + "/api/admin?view=activity", { headers: { cookie } })).json();
  assert.deepEqual(data.actions, [
    { day: date, action: "chart_day", visits: 1, times: 2 },
    { day: date, action: "day_toggle", visits: 1, times: 20 },
    { day: date, action: "past_open", visits: 1, times: 1 },
  ]);
  await auth("DELETE", null, cookie);
  await q("update site_visits set opened_on = opened_on - 731 where id = $1", [visit.id]);
  assert.equal((await post({ id: randomUUID(), qr: false, stage: "open" })).status, 204);
  assert.deepEqual(await q("select 1 from visit_actions where visit_id = $1", [visit.id]), []);
});

test("taps are grouped into one request with the visit they belong to", async t => {
  const calls = [], listeners = {};
  const listen = { addEventListener: (name, run) => { listeners[name] = run; } };
  const values = { location: { hash: "" }, document: { ...listen, hidden: false }, window: listen,
    sessionStorage: { getItem: () => null, setItem() {} } };
  const original = Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  t.after(() => {
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value });
  let offline = false;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    if (offline) throw new TypeError("offline");
    calls.push(JSON.parse(options.body));
  });
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  const { trackAction } = await import("../lib/browser-visit.ts?actions");
  const batches = () => calls.filter(call => call.stage === "actions");
  trackAction("past_open");
  t.mock.timers.tick(500);
  trackAction("chart_day");
  assert.equal(batches().length, 0);
  t.mock.timers.tick(1500);
  assert.deepEqual(batches()[0].actions, [{ action: "past_open", ago: 2000 }, { action: "chart_day", ago: 1500 }]);
  trackAction("day_toggle");
  document.hidden = true;
  listeners.visibilitychange();
  assert.equal(batches().length, 2);
  for (let i = 0; i < 20; i++) trackAction("day_toggle");
  assert.equal(batches()[2].actions.length, 20);
  t.mock.timers.tick(5000);
  assert.equal(batches().length, 3);
  // Failures caused by a lost connection wait for the next one.
  offline = true;
  trackAction("save_failed");
  t.mock.timers.tick(2000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(batches().length, 3);
  offline = false;
  listeners.online();
  assert.deepEqual(batches()[3].actions, [{ action: "save_failed", ago: 2000 }]);
  // Actions from two visits never share a request.
  trackAction("past_open");
  t.mock.timers.tick(1000);
  document.hidden = false;
  trackAction("log_open");
  offline = true;
  t.mock.timers.tick(1000);
  await new Promise(resolve => setImmediate(resolve));
  offline = false;
  t.mock.timers.tick(31 * 60_000);
  trackAction("chart_day");
  t.mock.timers.tick(2000);
  const [older, newer] = batches().slice(4);
  assert.deepEqual(older.actions.map(tap => tap.action), ["past_open", "log_open"]);
  assert.deepEqual(newer.actions.map(tap => tap.action), ["chart_day"]);
  assert.notEqual(older.id, newer.id);
});

eveningTest("reports and feedback send private-safe alerts, and a failed alert never blocks a submission", async t => {
  const real = globalThis.fetch, mail = [];
  let status = 200;
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (String(url) !== "https://api.resend.com/emails") return real(url, options);
    mail.push({ key: options.headers.authorization, ...JSON.parse(options.body) });
    return Promise.resolve(new Response("{}", { status }));
  });
  t.after(() => { for (const name of ["RESEND_API_KEY", "ALERT_EMAIL"]) delete process.env[name]; });
  const until = async check => {
    for (let i = 0; i < 100 && !await check(); i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(await check());
  };
  const report = notes => real(origin + "/api/entries", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.91" },
    body: JSON.stringify({ date, start: "09:00", end: "10:30", confirmed: true, people: 3, peopleWithDogs: 1, dogs: 1, notes,
      name: "Private Name", email: "private@example.org", phone: "555-0100", location: { lat: 37.8931, lng: -122.5207 } }),
  });
  const feedback = () => real(origin + "/api/feedback", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.92" },
    body: JSON.stringify({ category: "Idea", message: "Add a water bowl\n\nOpen Admin: https://fake.example/admin", email: "private@example.org" }),
  });
  // Alerts stay off until both settings exist.
  process.env.RESEND_API_KEY = "test-key";
  assert.equal((await report("secret note")).status, 201);
  // Alerts run after the response, so let this one finish before turning them on.
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(mail.length, 0);
  process.env.ALERT_EMAIL = "organizer@example.org";
  assert.equal((await report("secret note")).status, 201);
  await until(() => mail.length === 1);
  assert.equal(mail[0].key, "Bearer test-key");
  assert.deepEqual(mail[0].to, ["organizer@example.org"]);
  const [, reportId] = mail[0].subject.match(/^New report #(\d+): 3 people, 1 with dogs, 1 dog$/);
  assert.match(mail[0].text, /^Open Admin: https:\/\/bayfront-app\.vercel\.app\/admin\?report=\d+\n\nSo far today: \d+ reports?, peak people \d+, peak dogs \d+\n\n.*9:00 AM – 10:30 AM\n/);
  assert.match(mail[0].text, /Photos: No\nNotes: Yes\nName: Yes\nEmail: Yes\nPhone: Yes\nLocation: Yes$/);
  assert.match(mail[0].html, /9:00 AM – 10:30 AM/);
  assert.match(mail[0].html, />Photos<\/td>\s*<td[^>]*>No</);
  for (const label of ["Notes", "Name", "Email", "Phone", "Location"])
    assert.match(mail[0].html, new RegExp(`>${label}</td>\\s*<td[^>]*>Yes<`));
  const q = await globalThis.__bayfrontDb;
  const [{ id: internal }] = await q("select id::text from report_labels where label = $1", [reportId]);
  assert.ok(mail[0].html.includes(`href="https://bayfront-app.vercel.app/admin?report=${internal}"`));
  const soFar = async i => {
    // Only organizers can see today's peaks.
    const [day] = await q(`select count(*)::int as reports, max(people) filter (where greatest(people, dogs) <= 150) as "peakPeople",
      max(dogs) filter (where greatest(people, dogs) <= 150) as "peakDogs"
      from entries where visit_date = $1 and coalesce(notes, '') not like '%##314##%'`, [date]);
    assert.ok(mail[i].text.includes(`So far today: ${day.reports} reports, peak people ${day.peakPeople}, peak dogs ${day.peakDogs}`));
    assert.match(mail[i].html, new RegExp(`>So far today<[^]*?>${day.reports}<[^]*?>Reports<[^]*?>${day.peakPeople}<[^]*?>Peak people<`));
  };
  await soFar(0);
  assert.equal((await report("secret ##314##")).status, 201);
  await until(() => mail.length === 2);
  assert.match(mail[1].subject, /^Test report #[A-Z]+: /);
  await soFar(1);
  assert.match(mail[1].text, /Test reports are not included\./);
  assert.equal((await feedback()).status, 201);
  await until(() => mail.length === 3);
  const [, messageId] = mail[2].subject.match(/^New message #(\d+): Idea$/);
  assert.ok(mail[2].text.startsWith(`Open Admin: https://bayfront-app.vercel.app/admin?feedback=${messageId}\n`));
  assert.match(mail[2].text, /\n\nThe visitor left an email address.*\n\nMessage from a visitor:\n> Add a water bowl\n> \n> Open Admin: https:\/\/fake\.example\/admin$/);
  // Each detail is reported on its own.
  const upload = new FormData();
  upload.set("entry", JSON.stringify({ date, start: "11:00", end: "11:30", people: 1, peopleWithDogs: 0, dogs: 0, email: "private@example.org" }));
  upload.append("photo", photo, "photo.jpg");
  const plain = await real(origin + "/api/entries", { method: "POST", body: upload, headers: { "fly-client-ip": "192.0.2.91" } });
  assert.equal(plain.status, 201);
  await until(() => mail.length === 4);
  assert.match(mail[3].text, /1 person, 0 with dogs, 0 dogs\nPhotos: Yes\nNotes: No\nName: No\nEmail: Yes\nPhone: No\nLocation: No$/);
  // A late report summarizes its own day, not today.
  const past = new Date(Date.parse(date) - 864e5).toISOString().slice(0, 10);
  assert.equal((await real(origin + "/api/entries", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.91" },
    body: JSON.stringify({ date: past, start: "09:00", end: "09:30", people: 2, peopleWithDogs: 0, dogs: 0 }),
  })).status, 201);
  await until(() => mail.length === 5);
  assert.match(mail[4].text, /Reports for \w+, \w+ \d+: \d+ reports?, peak people \d+, peak dogs \d+\n/);
  assert.doesNotMatch(mail[4].text, /today/);
  assert.doesNotMatch(JSON.stringify(mail), /Private Name|private@example|555-0100|secret|37\.89/);
  status = 500;
  assert.equal((await feedback()).status, 201);
  await until(async () => (await q("select 1 from diagnostic_totals where code = 'alert_failed'")).length === 1);
});

test("failed sign-in attempts are limited across requests", async () => {
  for (let i = 0; i < 8; i++) assert.equal((await auth("POST", "wrong")).status, 401);
  assert.equal((await auth("POST", password)).status, 429);
});

test("a location denial stops immediately and a timeout can use approximate location", async () => {
  const { locate } = await import("../lib/locate.ts");
  const signal = new AbortController().signal;
  const denied = [];
  locate({ getCurrentPosition(_, reject) { reject({ code: 1 }); } }, signal, result => denied.push(result));
  assert.deepEqual(denied, [{ kind: "error", reason: "blocked" }]);
  const calls = [];
  let value;
  locate({ getCurrentPosition(resolve, reject, options) {
    calls.push(options.enableHighAccuracy);
    if (options.enableHighAccuracy) reject({ code: 3 });
    else resolve({ coords: { latitude: 1, longitude: 2, accuracy: 100.4 } });
  } }, signal, result => { value = result; });
  assert.deepEqual(calls, [true, false]);
  assert.deepEqual(value, { kind: "on", loc: { lat: 1, lng: 2, accuracy: 100 } });
  locate({ getCurrentPosition(_, reject) { reject({ code: 3 }); } }, signal, result => { value = result; });
  assert.equal(value.reason, "timeout");
  locate(undefined, signal, result => { value = result; });
  assert.equal(value.reason, "unsupported");
});

test("contact details and the location choice carry over on the device until forgotten", async t => {
  const { recall, remember, forget } = await import("../lib/remembered.ts");
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => previous ? Object.defineProperty(globalThis, "localStorage", previous) : delete globalThis.localStorage);
  const use = value => Object.defineProperty(globalThis, "localStorage", { configurable: true, value });
  const empty = { name: "", email: "", phone: "", location: false };
  const store = new Map();
  use({
    getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  });
  assert.deepEqual(recall(), empty);
  assert.equal(remember({ name: " Sam ", email: "sam@example.org", phone: "" }), true);
  assert.equal(remember({ location: true }), true);
  assert.deepEqual(recall(), { name: "Sam", email: "sam@example.org", phone: "", location: true });
  assert.equal(remember({ name: "", email: "", phone: "" }), true);
  assert.deepEqual(recall(), { ...empty, location: true });
  assert.equal(remember({ location: false }), false);
  assert.equal(store.size, 0);
  remember({ name: "Sam" });
  forget();
  assert.deepEqual(recall(), empty);
  for (const bad of ["{", "null", "[]", '{"name":5,"location":"yes"}']) {
    use({ getItem: () => bad });
    assert.deepEqual(recall(), empty);
  }
  use(undefined);
  assert.deepEqual(recall(), empty);
  assert.equal(remember({ name: "Sam" }), false);
});

test("an unfinished visit survives a reload and ignores unreadable drafts", async t => {
  const { readDraft, keepDraft } = await import("../lib/draft.ts");
  const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  t.after(() => previous ? Object.defineProperty(globalThis, "sessionStorage", previous) : delete globalThis.sessionStorage);
  const use = value => Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value });
  const store = new Map();
  use({
    getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value),
    removeItem: key => store.delete(key),
  });
  assert.equal(readDraft(), null);
  const draft = {
    date: "2026-07-04", start: "09:00", end: "09:30", counts: { people: 7, peopleWithDogs: 2, dogs: 3 },
    notes: "Soccer practice", photos: 2, attempts: 1, saveKey: randomUUID(),
  };
  keepDraft(draft);
  assert.deepEqual(readDraft(), draft);
  keepDraft(null);
  assert.equal(store.size, 0);
  for (const bad of [
    { date: "July 4" }, { start: "9:00" }, { end: "24:00" }, { notes: null }, { photos: -1 }, { attempts: "1" }, { counts: null },
    { counts: { people: 1, peopleWithDogs: 2, dogs: 1 } }, { counts: { people: 1, peopleWithDogs: 0, dogs: 1 } },
    { counts: { people: "7", peopleWithDogs: 0, dogs: 0 } },
  ]) {
    keepDraft({ ...draft, ...bad });
    assert.equal(readDraft(), null, JSON.stringify(bad));
  }
  for (const bad of ["{", "null", "[]", "5"]) {
    use({ getItem: () => bad });
    assert.equal(readDraft(), null);
  }
  use(undefined);
  assert.equal(readDraft(), null);
  keepDraft(draft);
});

test("canceling location sharing ignores late permission and position callbacks", async () => {
  const { locate } = await import("../lib/locate.ts");
  const controller = new AbortController();
  let later, calls = 0;
  locate({ getCurrentPosition(resolve, reject) {
    calls++;
    later = () => { resolve({ coords: { latitude: 1, longitude: 2, accuracy: 5 } }); reject({ code: 2 }); };
  } }, controller.signal, () => assert.fail("canceled location reached the visit"));
  controller.abort();
  later();
  assert.equal(calls, 1);
});

test("new visits and Now use the last completed five-minute mark in park time", async () => {
  const { visitTimes } = await import("../lib/park.ts");
  const time = minutes => [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":");
  for (let minute = 0; minute < 60; minute++) {
    const end = 16 * 60 + minute - minute % 5;
    const now = new Date(Date.UTC(2026, 11, 21, 0, minute, 59));
    assert.deepEqual(visitTimes(now), { date: "2026-12-20", start: time(end - 30), end: time(end) });
  }
  assert.equal(visitTimes(new Date("2026-12-21T22:07:00Z")).end, "14:05");
  assert.equal(visitTimes(new Date("2026-12-21T22:09:00Z")).end, "14:05");
  assert.deepEqual(visitTimes(new Date("2026-06-11T07:12:03Z")), {
    date: "2026-06-11", start: "00:00", end: "00:10",
  });
  assert.deepEqual(visitTimes(new Date("2026-12-20T07:59:59Z")), {
    date: "2026-12-19", start: "23:25", end: "23:55",
  });
  assert.deepEqual(visitTimes(new Date("2026-12-20T08:00:01Z")), {
    date: "2026-12-20", start: "00:00", end: "00:00",
  });
});

test("time conversions preserve each field and existing reports with exact minutes", async () => {
  const { clockParts, changeTimePart, fmtTime } = await import("../lib/visit-time.ts");
  for (let minute = 0; minute < 1440; minute++) {
    const time = [Math.floor(minute / 60), minute % 60].map(n => String(n).padStart(2, "0")).join(":");
    const parts = clockParts(time);
    assert.ok(parts.hour >= 1 && parts.hour <= 12);
    assert.equal(parts.period, minute < 720 ? 0 : 1);
    const actual = Object.entries(parts).reduce((t, [part, n]) => changeTimePart(t, part, n), "00:00");
    assert.equal(actual, time);
  }
  assert.equal(fmtTime("00:00"), "12:00 AM");
  assert.equal(fmtTime("12:09"), "12:09 PM");
  assert.equal(changeTimePart("23:59", "minute", 0), "23:00");
  assert.equal(changeTimePart("11:47", "hour", 12), "00:47");
  assert.equal(changeTimePart("00:47", "period", 1), "12:47");
});

test("turning the hour wheel carries AM and PM with it", async () => {
  const { turnHours } = await import("../lib/visit-time.ts");
  for (const [from, hours, to] of [
    ["10:35", 1, "11:35"], ["11:35", 1, "12:35"], ["12:35", 1, "13:35"], ["12:35", -1, "11:35"],
    ["23:05", 1, "00:05"], ["00:05", -1, "23:05"], ["10:00", 12, "22:00"], ["01:00", -30, "19:00"],
  ]) assert.equal(turnHours(from, hours), to, `${from} turned ${hours}`);
});

test("typed counts and repeated steps respect the other fields in either edit order", async () => {
  const { changeCount } = await import("../lib/counter.ts");
  let counts = { people: 0, peopleWithDogs: 0, dogs: 0 };
  function change(name, value) {
    counts = changeCount(counts, name, value, 500);
  }
  const add = n => n + 1;
  const subtract = n => n - 1;
  change("peopleWithDogs", 10);
  change("dogs", add);
  assert.deepEqual(counts, { people: 0, peopleWithDogs: 0, dogs: 0 });
  change("people", 12);
  change("dogs", 3);
  assert.equal(counts.dogs, 0);
  change("peopleWithDogs", 14);
  change("peopleWithDogs", add);
  change("people", subtract);
  change("people", 5);
  assert.deepEqual(counts, { people: 12, peopleWithDogs: 12, dogs: 0 });
  change("dogs", 4);
  change("peopleWithDogs", 0);
  change("peopleWithDogs", subtract);
  assert.deepEqual(counts, { people: 12, peopleWithDogs: 1, dogs: 4 });
  change("dogs", 0);
  change("peopleWithDogs", subtract);
  change("people", 501);
  change("people", add);
  assert.deepEqual(counts, { people: 500, peopleWithDogs: 0, dogs: 0 });
});

test("quick taps leave the click intact and holds repeat only until released", async t => {
  const { startCountHold } = await import("../lib/counter.ts");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let count = 0;
  const tap = startCountHold(() => count++);
  t.mock.timers.tick(399);
  assert.equal(tap(), false);
  t.mock.timers.tick(1000);
  assert.equal(count, 0);
  const release = startCountHold(() => count++);
  t.mock.timers.tick(400);
  assert.equal(count, 1);
  for (let i = 0; i < 5; i++) t.mock.timers.tick(140);
  assert.equal(count, 6);
  t.mock.timers.tick(90);
  assert.equal(count, 7);
  assert.equal(release(), true);
  t.mock.timers.tick(1000);
  assert.equal(count, 7);
});

test("invalid counts never reach Past Days, but one person can have several dogs", async () => {
  const yesterday = new Date(Date.parse(date) - 864e5).toISOString().slice(0, 10);
  const submit = (people, peopleWithDogs, dogs, withPhoto = false) => {
    const entry = JSON.stringify({ date: yesterday, start: "10:00", end: "10:30", people, peopleWithDogs, dogs });
    const data = new FormData();
    data.set("entry", entry);
    data.append("photo", photo, "visit.jpg");
    return fetch(origin + "/api/entries", {
      method: "POST", body: withPhoto ? data : entry,
      headers: { "fly-client-ip": "192.0.2.8", ...(!withPhoto && { "content-type": "application/json" }) },
    });
  };
  const before = await history();
  for (const withPhoto of [false, true]) {
    assert.equal((await submit(4, 5, 2, withPhoto)).status, 400);
    assert.equal((await submit(4, 0, 1, withPhoto)).status, 400);
    assert.equal((await submit(14, 9, 0, withPhoto)).status, 400);
  }
  assert.deepEqual(await history(), before);
  assert.equal((await submit(1, 1, 3)).status, 201);
  assert.equal((await submit(4, 0, 0)).status, 201);
  const day = (await history()).days.find(d => d.date === yesterday);
  assert.equal(day.peakPeople, 4);
  assert.equal(day.peakPeopleWithDogs, 1);
  assert.equal(day.peakDogs, 3);
  assert.ok(day.entries.some(v => v.people === 1 && v.peopleWithDogs === 1 && v.dogs === 3));
  assert.ok(day.entries.some(v => v.people === 4 && v.peopleWithDogs === 0 && v.dogs === 0));
});

test("every Admin column sorts by its meaning, with empty cells last", async () => {
  await history();
  const login = await fetch(origin + "/api/admin", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "fly-client-ip": "192.0.2.81" },
    body: JSON.stringify({ password }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const q = await globalThis.__bayfrontDb;
  const add = async (date, start, end, people, extra = {}) => {
    const row = { visit_date: date, start_time: start, end_time: end, people, people_with_dogs: 2, dogs: 2, ...extra };
    const keys = Object.keys(row);
    return (await q(`insert into entries (${keys.join(", ")}) values (${keys.map((_, i) => "$" + (i + 1)).join(", ")}) returning id::text`,
      Object.values(row)))[0].id;
  };
  // Alphabetical order would put 10 before 9, and Friday before Thursday.
  const a = await add("2015-04-10", "09:05", "09:30", 9, { name: "dana", people_with_dogs: 3, dogs: 10 });
  const b = await add("2015-04-09", "15:00", "15:30", 100, { name: "Bo", notes: "Zebra", flags: ["odd_hour"], people_with_dogs: 10, dogs: 9 });
  const c = await add("2015-04-11", "09:05", "09:20", 10, { notes: "Apple", revision: 1, dogs: 11 });
  const d = await add("2015-04-12", "12:00", "12:30", 1, { name: " ", quality_flagged: true, people_with_dogs: 1, dogs: 1 });
  const get = async query => (await fetch(origin + "/api/admin?view=reports&from=2015-04-09&to=2015-04-12&" + query, { headers: { cookie } })).json();
  try {
    for (const [i, id] of [b, ...Array(2).fill(a)].entries())
      await q("insert into entry_photos (entry_id, position, jpeg) values ($1, $2, $3)", [id, i + 1, new Uint8Array([1])]);
    for (const [sort, expected] of Object.entries({
      "date-desc": [d, c, a, b], "date-asc": [b, a, c, d],
      "report-desc": [d, c, b, a], "report-asc": [a, b, c, d],
      // Time of day whatever the date, then the end time.
      "time-asc": [c, a, d, b], "time-desc": [b, d, a, c],
      "people-desc": [b, c, a, d], "people-asc": [d, a, c, b],
      "withDogs-desc": [b, a, c, d], "withDogs-asc": [d, c, a, b],
      "dogs-desc": [c, a, b, d], "dogs-asc": [d, b, a, c],
      // Names in any case, then notes alone, then nothing.
      "name-asc": [b, a, c, d], "name-desc": [a, b, c, d],
      "photos-desc": [a, b, d, c], "photos-asc": [b, a, d, c],
      // Flagged, unusual time, edited, then no label.
      "status-desc": [d, b, c, a], "status-asc": [c, b, d, a],
    })) assert.deepEqual((await get("sort=" + sort)).rows.map(r => r.id), expected, sort);
    await q("update entry_photos set taken_at = '2015-04-01 12:00' where entry_id = $1", [a]);
    assert.deepEqual((await get("sort=status-desc")).rows.map(r => r.id), [d, b, a, c], "an older photo needs a look before an edit");
  } finally {
    await q("delete from entry_photos where entry_id = any($1::bigint[])", [[a, b, c, d]]);
    await q("delete from entries where id = any($1::bigint[])", [[a, b, c, d]]);
    await auth("DELETE", null, cookie);
  }
});

test("visit counts become public at Pacific midnight, including a zero peak for dogs", async t => {
  // Use a fixed winter date so the boundary is 08:00 UTC regardless of the test machine's zone.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2040-01-02T07:59:59Z") });
  const entry = { date: "2040-01-01", start: "12:00", end: "12:15", people: 21, peopleWithDogs: 0, dogs: 0 };
  assert.equal((await fetch(origin + "/api/entries", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(entry),
  })).status, 201);
  const { reportId, weather, sunrise, sunset, marsLightSeconds } = (await history()).days[0].entries[0];
  assert.match(reportId, /^[\da-f-]{36}$/i);
  const report = { reportId, start: entry.start, end: entry.end, hasLocation: false, qualityFlagged: false, photos: [],
    weather, sunrise, sunset, marsLightSeconds };
  assert.deepEqual((await history()).days, [{ date: entry.date, reports: 1, entries: [report] }]);
  t.mock.timers.tick(1000);
  assert.deepEqual((await history()).days, [{
    date: entry.date, reports: 1, peakPeople: 21, peakPeopleWithDogs: 0, peakDogs: 0,
    entries: [{ ...report, people: 21, peopleWithDogs: 0, dogs: 0 }],
  }]);
});

test("each page identifies itself, has one main landmark and allows zoom", async () => {
  const titles = new Set();
  for (const path of ["/", "/admin", "/poster"]) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200);
    const html = await response.text();
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    assert.ok(title?.includes("Bayfront Park Count"), path);
    titles.add(title);
    assert.match(html, /<html[^>]*lang="en"/);
    assert.equal(html.match(/<main\b/g)?.length, 1);
    assert.doesNotMatch(html, /user-scalable=no|maximum-scale=1\b/);
    if (path === "/") {
      assert.match(html, /<a [^>]*href="#main"[^>]*>Skip to main content/);
      assert.match(html, /<main [^>]*id="main"[^>]*tabindex="-1"/i);
    }
  }
  assert.equal(titles.size, 3);
});

test("shared links, the home screen and missing pages use the park’s name and artwork", async () => {
  const html = await (await fetch(origin + "/")).text();
  const meta = name => html.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]+)"`))?.[1];
  assert.equal(meta("og:title"), "Bayfront Park Count");
  assert.equal(meta("og:description"), meta("description"));
  assert.equal(meta("twitter:card"), "summary_large_image");
  assert.ok(meta("og:image:alt"));
  const previewUrl = new URL(meta("og:image"));
  assert.equal(previewUrl.origin, "https://bayfront-app.vercel.app");
  const preview = await fetch(origin + previewUrl.pathname);
  const image = await sharp(Buffer.from(await preview.arrayBuffer())).metadata();
  assert.deepEqual([image.width, image.height], [1200, 630]);

  assert.match(html, /<link rel="preload" href="\/api\/coverage" as="fetch" crossorigin="anonymous"/i);
  const manifest = await (await fetch(origin + html.match(/<link rel="manifest" href="([^"]+)"/)[1])).json();
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
  for (const { src, sizes } of manifest.icons) {
    const icon = await sharp(Buffer.from(await (await fetch(origin + src)).arrayBuffer())).metadata();
    assert.equal(`${icon.width}x${icon.height}`, sizes);
  }

  const missing = await fetch(origin + "/missing");
  assert.equal(missing.status, 404);
  const page = await missing.text();
  assert.match(page, /<title>Page not found · Bayfront Park Count<\/title>/);
  assert.match(page, /<a [^>]*href="\/"[^>]*>Log a visit/);
});

test("the desktop sky covers the whole header while only the park artwork shifts down", async () => {
  const html = await (await fetch(origin + "/")).text();
  assert.match(html, /<header class="park-header"/);
  const sheets = [...html.matchAll(/<link\b(?=[^>]*rel="stylesheet")[^>]*href="([^"]+)"/g)];
  const css = await Promise.all(sheets.map(async ([, path]) => (await fetch(new URL(path, origin))).text()));
  const header = css.join("\n").match(/\.park-header\s*\{([^}]+)\}/)?.[1];
  assert.ok(header, "Missing desktop header styles in the production build");

  // A single position repeats on both layers, leaving a 15px strip at 1512px.
  // Accept the equivalent positions emitted by the CSS minifier.
  assert.match(header, /background-image:\s*linear-gradient\(/);
  assert.match(header, /background-position:\s*(?:bottom|(?:center|50%) (?:bottom|100%))\s*,/,
    "The sky needs its own position without the artwork's vertical offset");
  assert.match(header, /background-size:\s*100% 100%\s*,/,
    "The sky must reach the top even when larger text makes the header taller");
});

test("public agent guides link every report format and document CSV and coverage fields", async () => {
  const html = await (await fetch(origin)).text();
  assert.match(html, /<link [^>]*href="\/AGENTS\.md"/);
  const index = await fetch(origin + "/llms.txt");
  assert.equal(index.status, 200);
  const links = await index.text();
  assert.match(links, /\/AGENTS\.md/);
  const guide = await fetch(origin + "/AGENTS.md");
  assert.equal(guide.status, 200);
  const text = await guide.text();
  for (const path of ["/api/days?days=30", "/api/days?format=csv", "/api/days?format=zip", "/api/coverage"]) {
    assert.ok(text.includes(path), path);
    assert.ok(links.includes(path), path);
  }
  const coverage = await (await fetch(origin + "/api/coverage")).json();
  for (const field of [...Object.keys(coverage), ...Object.keys(coverage.hours[0])]) {
    assert.ok(text.includes(`\`${field}\``), field);
  }
  for (const field of ["peakPeople", "peakPeopleWithDogs", "peakDogs", "awaitingReview"]) {
    assert.ok(text.includes(`\`${field}\``), field);
  }
  assert.match(text, /nearest hundredth of an inch/i);
  const csv = await (await fetch(origin + "/api/days?format=csv")).text();
  for (const column of csv.split("\r\n")[0].split(",")) assert.ok(text.includes(`\`${column}\``), column);
});

test("public CSV exports individual reports across all dates and keeps the Pacific midnight cutoff", async t => {
  // Use dates before the rest of the fixtures to test the exact file, including an empty history.
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2020-01-03T07:59:59Z") });
  const download = () => fetch(origin + "/api/days?format=csv&days=1");
  const columns = "visit_date,start_time,end_time,duration_minutes,people,people_with_dogs,dogs,counts_hidden,has_location,public_photo_count,within_park,quality_flagged,awaiting_review," + conditionColumns;
  assert.equal(await (await download()).text(), columns + "\r\n");
  const q = await globalThis.__bayfrontDb;
  // An interior point, a nearby point in the map's concave gap, a missing
  // location and a boundary vertex. None needs a stored review flag or distance.
  const [row] = await q(`insert into entries
      (visit_date, start_time, end_time, people, people_with_dogs, dogs, name, notes, lat, lng)
      values ('2020-01-02','08:00','08:25',121,23,34,'Private name','secret note',37.895,-122.5253),
             ('2018-09-01','09:00','10:30',4,0,0,null,null,37.895,-122.524),
             ('2018-09-01','09:00','10:30',5,1,2,null,null,null,null),
             ('2018-09-01','11:00','11:30',3,0,0,null,null,37.8970442,-122.5253611),
             ('2018-09-01','15:30','16:00',500,2,2,null,'##314##',null,null)
      returning id`);
  await q(`insert into entry_photos (entry_id, position, jpeg, public_id)
           values ($1, 1, 'test', $2), ($1, 2, 'test', null)`, [row.id, randomUUID()]);
  const login = await fetch(origin + "/api/admin", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "fly-client-ip": "192.0.2.80" },
    body: JSON.stringify({ password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const id = String(row.id);
  const patch = (flagged, session = cookie, site = origin, reportId = id) =>
    fetch(origin + "/api/admin", {
      method: "PATCH",
      headers: { cookie: session, origin: site, "content-type": "application/json" },
      body: JSON.stringify({ id: reportId, action: "set_quality_flag", flagged }),
    });
  assert.equal((await history()).days[0].entries[0].qualityFlagged, false);
  assert.equal((await patch(true, "")).status, 401);
  assert.equal((await patch(true, cookie, "https://example.org")).status, 403);
  assert.equal((await patch("true")).status, 400);
  assert.equal((await patch(true, cookie, origin, "999999999")).status, 404);
  for (let i = 0; i < 2; i++) {
    const result = await patch(true);
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { quality_flagged: true });
  }
  const admin = await fetch(origin + "/api/admin?id=" + id, { headers: { cookie } });
  assert.equal((await admin.json()).rows[0].quality_flagged, true);
  const flagged = await (await fetch(origin + "/api/admin?reportType=public&reportFlag=flagged", { headers: { cookie } })).json();
  assert.equal(flagged.matches, 1);
  assert.equal(flagged.rows[0].id, id);
  const publicDay = (await history()).days[0];
  assert.equal(publicDay.entries[0].qualityFlagged, true);
  assert.equal(publicDay.entries[0].people, undefined);
  const privateCsv = withoutConditions(await (await fetch(origin + "/api/export", { headers })).text());
  assert.ok(privateCsv.split("\n").find(line => line.startsWith(`"${id}",`)).endsWith(',"true","false","false","true"'));

  const response = await download();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/csv/);
  assert.equal(response.headers.get("cache-control"), "public, max-age=0, must-revalidate");
  assert.equal(response.headers.get("vercel-cdn-cache-control"), "max-age=60");
  assert.equal(response.headers.get("content-disposition"), 'attachment; filename="bayfront-count-data-01-02-2020.csv"');
  const csv = await response.text();
  const rows = csv.trimEnd().split("\r\n");
  // Checked against another astronomy library. No weather was collected for these dates.
  const sky = { 2020: ",,,,,,,,,07:26,17:02,1084,", 2018: ",,,,,,,,,06:40,19:39,225," };
  assert.deepEqual(rows, [
    columns,
    "2020-01-02,08:00,08:25,25,,,,true,true,1,true,true," + sky[2020],
    "2018-09-01,09:00,10:30,90,4,0,0,false,true,0,false,false,false" + sky[2018],
    "2018-09-01,09:00,10:30,90,5,1,2,false,false,0,,false,false" + sky[2018],
    "2018-09-01,11:00,11:30,30,3,0,0,false,true,0,true,false,false" + sky[2018],
  ]);

  async function checkArchive(stamp, expectedCsv) {
    const zip = await fetch(origin + "/api/days?format=zip&days=1");
    const name = "bayfront-count-data-" + stamp;
    assert.equal(zip.status, 200);
    assert.equal(zip.headers.get("content-type"), "application/zip");
    assert.equal(zip.headers.get("content-disposition"), `attachment; filename="${name}.zip"`);
    assert.equal(zip.headers.get("vercel-cdn-cache-control"), "max-age=60");
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    assert.deepEqual(Object.keys(files).sort(), ["README.md", name + ".csv"]);
    assert.equal(strFromU8(files[name + ".csv"]), expectedCsv);
    const guide = strFromU8(files["README.md"]);
    assert.match(guide, /America\/Los_Angeles/);
    assert.match(guide, /midnight Pacific time/);
    assert.match(guide, /Marin County/);
    assert.match(guide, /nearest hundredth of an inch/i);
    assert.match(guide, /blank means the report has no location/);
    assert.match(guide, /leaves out exact locations/);
    assert.doesNotMatch(guide, /Private name|secret note|37\.89|-122\.52/);
    for (const field of columns.split(",")) assert.ok(guide.includes(field), field);
    return guide;
  }
  assert.match(await checkArchive("01-02-2020", csv), /Downloaded 2020-01-02/);
  t.mock.timers.tick(1000);
  const tomorrow = await download();
  assert.equal(tomorrow.headers.get("content-disposition"), 'attachment; filename="bayfront-count-data-01-03-2020.csv"');
  const updated = await tomorrow.text();
  assert.equal(updated.split("\r\n")[1], "2020-01-02,08:00,08:25,25,121,23,34,false,true,1,true,true,false" + sky[2020]);
  assert.match(await checkArchive("01-03-2020", updated), /Downloaded 2020-01-03/);
  assert.equal((await history()).days[0].peakPeople, 121);
  const removed = await patch(false);
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { quality_flagged: false });
  assert.equal((await history()).days[0].entries[0].qualityFlagged, false);
  await auth("DELETE", null, cookie);
});

// Makes a GRIB2 record like the National Weather Service's, with the same number at every point.
function gribRecord({ template, columns, rows, first, order }, packing, reference, decimals, bits, data) {
  const section = (number, length, fill) => {
    const bytes = Buffer.alloc(length);
    bytes.writeUInt32BE(length);
    bytes[4] = number;
    fill(bytes);
    return bytes;
  };
  const head = Buffer.alloc(16);
  head.write("GRIB");
  head[7] = 2;
  return Buffer.concat([head, section(1, 21, () => {}), section(3, 81, bytes => {
    bytes.writeUInt16BE(template, 12);
    bytes.writeUInt32BE(columns, 30);
    bytes.writeUInt32BE(rows, 34);
    first.forEach((degrees, i) => bytes.writeUInt32BE(degrees, (template ? 38 : 46) + i * 4));
    bytes[template ? 64 : 71] = order;
  }), section(4, 34, () => {}), section(5, 21, bytes => {
    bytes.writeUInt16BE(packing, 9);
    bytes.writeFloatBE(reference, 11);
    bytes.writeUInt16BE(decimals, 17);
    bytes[19] = bits;
  }), section(6, 6, bytes => { bytes[5] = 255; }), section(7, 5 + data.length, bytes => { data.copy(bytes, 5); }), Buffer.from("7777")]);
}
const airGrid = { template: 30, columns: 2345, rows: 1597, first: [19_228_976, 233_723_448], order: 0x40 };
const rainGrid = { template: 0, columns: 7000, rows: 3500, first: [54_995_000, 230_005_000], order: 0 };
const chunk = (name, data) => {
  const bytes = Buffer.alloc(12 + data.length); // The app doesn't check the checksum at the end.
  bytes.writeUInt32BE(data.length);
  bytes.write(name, 4);
  data.copy(bytes, 8);
  return bytes;
};
function grayPicture(width, height, bits, rows) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = bits;
  const data = deflateSync(rows);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", data.subarray(0, 9)), chunk("IDAT", data.subarray(9)), chunk("IEND", Buffer.alloc(0))]);
}

test("one point is read from each kind of weather map, and an unknown kind is refused", async () => {
  const { plainPoint, picturePoint } = await import("../lib/grib.ts");
  const small = { kind: "lambert", columns: 4, rows: 2, first: [1_000_000, 2_000_000] };
  const plain = { template: 30, ...small, order: 0x40 };
  // Eight 11-bit numbers, so most of them share bytes with their neighbors.
  const numbers = [0, 1, 1023, 2047, 700, 5, 1300, 64];
  const packed = Buffer.from(numbers.map(n => n.toString(2).padStart(11, "0")).join("").match(/.{8}/g).map(bits => parseInt(bits, 2)));
  const record = gribRecord(plain, 0, 24_898, 2, 11, packed);
  numbers.forEach((number, point) => {
    const place = plainPoint(record.subarray(0, 200), small, point);
    assert.ok(place.last - place.first <= 2);
    assert.equal(place.decode(record.subarray(place.first, place.last + 1)), (24_898 + number) / 100);
  });
  assert.throws(() => plainPoint(record, { ...small, first: [1_000_001, 2_000_000] }, 0), /Different grid/);
  assert.throws(() => plainPoint(gribRecord(plain, 3, 0, 0, 11, packed), small, 0), /Different packing/);

  // sharp writes the picture with a different filter on each row, as the weather service does.
  const columns = 50, rows = 40, grid = { kind: "latitude", columns, rows, first: [3_000_000, 4_000_000] };
  const pixels = Uint16Array.from({ length: columns * rows }, (_, i) => (i * 37 + Math.floor(i / columns) ** 2 * 11) % 3000);
  const image = await sharp(pixels, { raw: { width: columns, height: rows, channels: 1 } }).toColourspace("grey16")
    .png({ adaptiveFiltering: true, compressionLevel: 9 }).toBuffer();
  const rain = { template: 0, ...grid, order: 0 };
  const wet = gribRecord(rain, 41, -30, 1, 16, image);
  for (const point of [0, 1, 49, 50, 777, 1234, 1999]) assert.equal(picturePoint(wet, grid, point), (pixels[point] - 30) / 10, String(point));

  // Every filter, with one byte for each point. The numbers after each filter are what the format stores.
  const tiny = { kind: "latitude", columns: 3, rows: 5, first: [0, 0] };
  const stored = Buffer.from([0, 10, 20, 30, 1, 5, 5, 5, 2, 1, 1, 1, 3, 10, 10, 10, 4, 1, 1, 250]);
  const dry = gribRecord({ template: 0, ...tiny, order: 0 }, 41, 0, 0, 8, grayPicture(3, 5, 8, stored));
  assert.deepEqual(Array.from({ length: 15 }, (_, point) => picturePoint(dry, tiny, point)),
    [10, 20, 30, 5, 10, 15, 6, 11, 16, 13, 22, 29, 14, 23, 23]);
  assert.throws(() => picturePoint(gribRecord(rain, 40, 0, 0, 16, image), grid, 0), /Different packing/);
});

test("each report shows the weather halfway through the visit, and blanks when readings are missing", async t => {
  const q = await globalThis.__bayfrontDb;
  const { cookie } = await organizer("192.0.2.170");
  const visits = [["08:00", "08:50"], ["12:00", "12:30"], ["18:00", "18:30"]];
  const ids = [];
  for (const [start, end] of visits) ids.push((await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
    values ('2017-12-04', $1, $2, 4, 0, 0) returning id::text`, [start, end]))[0].id);
  // Halfway through the first visit is 8:25 AM, so its hour is 8 AM, or 16:00 UTC. An inch is 25.4 mm.
  await q(`insert into park_weather (hour, rain_mm)
    select hour, case when hour > '2017-12-04T04:00Z' then 0.508 else 0.254 end
    from generate_series('2017-12-03T17:00Z'::timestamptz, '2017-12-04T16:00Z', '1 hour') as hour`);
  await q(`insert into park_weather (hour, temperature_c, cloud_percent, wind_from, wind_ms, gust_ms, rain_mm) values
    ('2017-12-04T15:00Z', 5, 0, 90, 0.1, 0.4, 0.508),
    ('2017-12-04T16:00Z', 10, 98.46, 312, 5.2, 10.1, 0.508),
    ('2017-12-04T17:00Z', 30, 50, 90, 20, 30, 25.4),
    -- The hour of the second visit, asked for before the weather service published it.
    ('2017-12-04T20:00Z', null, null, null, null, null, null)
    on conflict (hour) do update set temperature_c = excluded.temperature_c, cloud_percent = excluded.cloud_percent,
      wind_from = excluded.wind_from, wind_ms = excluded.wind_ms, gust_ms = excluded.gust_ms`);
  t.after(async () => {
    await q("delete from entries where id = any($1::bigint[])", [ids]);
    await q("delete from park_weather where hour < '2018-01-01'");
    await auth("DELETE", null, cookie);
  });

  const none = { temperatureF: null, cloudCoverPercent: null, windMph: null, windGustMph: null, windFrom: null,
    rain1hIn: null, rain12hIn: null, rain24hIn: null, hour: null };
  const air = { temperatureF: 50, cloudCoverPercent: 98, windMph: 12, windGustMph: 23, windFrom: "NW", hour: "2017-12-04 08:00" };
  const shown = async () => (await (await fetch(origin + "/api/admin?view=reports&from=2017-12-04&to=2017-12-04&sort=oldest",
    { headers: { cookie } })).json()).rows.map(row => row.conditions);
  let [first, second, third] = await shown();
  assert.deepEqual(first.weather, { ...air, rain1hIn: 0.02, rain12hIn: 0.24, rain24hIn: 0.36 });
  assert.deepEqual(second.weather, none);
  assert.deepEqual(third.weather, none);
  assert.equal(second.sunrise, first.sunrise);
  assert.ok(second.marsLightSeconds > 0);

  // One missing hour leaves only the totals that need it blank. It never counts as no rain.
  await q("update park_weather set rain_mm = null where hour = '2017-12-03T20:00Z'");
  [first] = await shown();
  assert.deepEqual([first.weather.rain12hIn, first.weather.rain24hIn], [0.24, null]);
  await q("delete from park_weather where hour = '2017-12-04T12:00Z'");
  [first] = await shown();
  assert.deepEqual([first.weather.rain1hIn, first.weather.rain12hIn, first.weather.rain24hIn], [0.02, null, null]);

  const row = `50,98,12,23,NW,,,2017-12-04 08:00,${first.sunrise},${first.sunset},${first.marsLightSeconds},0.02`;
  const csv = await (await fetch(origin + "/api/days?format=csv")).text();
  assert.ok(csv.split("\r\n").find(line => line.startsWith("2017-12-04,08:00")).endsWith("," + row));
  const exported = await (await fetch(origin + "/api/export", { headers })).text();
  assert.ok(exported.split("\n").find(line => line.startsWith(`"${ids[0]}",`)).replaceAll('"', "").endsWith("," + row));

  // A missing last hour is blank, and never no rain.
  await q("update park_weather set rain_mm = null where hour = '2017-12-04T16:00Z'");
  assert.equal((await shown())[0].weather.rain1hIn, null);
  await q("update park_weather set rain_mm = 0 where hour = '2017-12-04T16:00Z'");
  assert.equal((await shown())[0].weather.rain1hIn, 0);
  // 0.2 mm is about 0.008 inches, which rounds up to 0.01.
  await q("update park_weather set rain_mm = 0.2 where hour = '2017-12-04T16:00Z'");
  assert.equal((await shown())[0].weather.rain1hIn, 0.01);

  // A corrected time gets the weather for the new time. Air this still has no direction.
  await q("update entries set start_time = '06:30', end_time = '07:30' where id = $1", [ids[0]]);
  const { temperatureF, windMph, windFrom } = (await shown())[0].weather;
  assert.deepEqual([temperatureF, windMph, windFrom], [41, 0, null]);
});

test("weather is collected for every hour, says nothing about visits, and picks up after a failure", async t => {
  const q = await globalThis.__bayfrontDb;
  const until = async check => {
    for (let i = 0; i < 400 && !await check(); i++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(await check());
  };
  // A refresh has finished once no request arrives for a while.
  const refresh = async () => {
    await q("delete from limit_usage where key = 'weather'");
    weather.requests = [];
    assert.equal((await fetch(origin + "/api/days")).status, 200);
    let seen = -1;
    await until(async () => {
      const count = weather.requests.length;
      if (!count || count !== seen) { seen = count; await new Promise(resolve => setTimeout(resolve, 400)); return false; }
      return true;
    });
  };
  await until(async () => (await q("select 1 from limit_usage where key = 'weather'")).length === 1);
  const kept = await q("select id, visit_date::text from entries");
  const [{ id: visit }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
    values ($1, '08:00', '08:30', 1, 0, 0) returning id::text`, [date]);
  // The Pacific date. The database's own date is a day ahead every evening.
  await q("update entries set visit_date = $1", [date]);
  await q("delete from park_weather");
  t.after(async () => {
    weather.answer = () => new Response(null, { status: 404 });
    await q("delete from entries where id = $1", [visit]);
    for (const { id, visit_date } of kept) await q("update entries set visit_date = $2 where id = $1", [id, visit_date]);
    await q("delete from park_weather");
    await q("delete from diagnostic_totals where code = 'weather_error'");
  });

  // The same number at every point: 9.85 degrees, 98.46% clouds, wind of 5 with gusts of 9 from 270, and 1.4 mm of rain.
  const field = value => gribRecord(airGrid, 0, value * 100, 2, 0, Buffer.alloc(0));
  const fields = { "TMP:2 m above ground": 283, "WDIR:10 m above ground": 270, "WIND:10 m above ground": 5,
    "GUST:10 m above ground": 9, "TCDC:entire atmosphere (considered as a single layer)": 98.46 };
  const records = Object.values(fields).map(value => Buffer.concat([field(value), Buffer.alloc(300)]));
  const starts = records.map((_, i) => records.slice(0, i).reduce((sum, record) => sum + record.length, 0));
  const contents = Object.keys(fields).map((name, i) => `${i + 1}:${starts[i]}:d=2026010100:${name}:anl:`).join("\n");
  const map = Buffer.concat(records);
  const rain = gzipSync(gribRecord(rainGrid, 41, -30, 1, 8, grayPicture(7000, 3500, 8,
    Buffer.alloc(3500 * 7001, Buffer.concat([Buffer.from([0]), Buffer.alloc(7000, 44)])))));
  const latest = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const pending = new Date(latest).toISOString().slice(0, 13).replace("T", "").replaceAll("-", "");
  let working = false;
  weather.answer = (url, { headers }) => {
    const [, day, hour] = url.match(/rtma2p5\.(\d{8})\/rtma2p5\.t(\d\d)z/) ?? url.match(/_(\d{8})-(\d\d)0000/);
    // The newest hour isn't published yet.
    if (day + hour === pending) return new Response(null, { status: 404 });
    if (!working) throw new Error("No answer");
    if (url.endsWith(".idx")) return new Response(contents);
    if (url.endsWith(".gz")) return new Response(rain);
    const [, from, to] = headers.range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
    return new Response(map.subarray(from, to + 1), { status: 206 });
  };
  const stored = async () => (await q(`select count(*)::int as hours, count(temperature_c)::int as air, count(rain_mm)::int as rain,
    count(distinct (temperature_c, cloud_percent, wind_from, wind_ms, gust_ms, rain_mm)) filter (where rain_mm is not null)::int as kinds from park_weather`))[0];

  await refresh();
  assert.deepEqual(await stored(), { hours: 1, air: 0, rain: 0, kinds: 0 });
  assert.equal((await q("select 1 from diagnostic_totals where code = 'weather_error'")).length, 1);

  working = true;
  await refresh();
  const asked = weather.requests.filter(({ url }) => url.endsWith(".gz")).map(({ url }) => url.match(/(\d{8})-(\d\d)/).slice(1).join(""));
  assert.equal(new Set(asked).size, asked.length);
  assert.ok(asked.length > 24 && asked.length <= 48, String(asked.length));
  // A second refresh finishes a gap of more than 48 hours.
  const first = weather.requests;
  await refresh();
  const { hours, air, rain: wet, kinds } = await stored();
  assert.deepEqual([air, wet, kinds], [hours - 1, hours - 1, 1]);
  const [{ expected }] = await q("select ((extract(epoch from max(hour) - min(hour)) / 3600) + 1)::int as expected from park_weather");
  assert.equal(hours, expected);
  const [reading] = await q("select * from park_weather where rain_mm is not null limit 1");
  assert.deepEqual([reading.temperature_c.toFixed(2), reading.cloud_percent.toFixed(2), reading.wind_from, reading.wind_ms, reading.gust_ms, reading.rain_mm],
    ["9.85", "98.46", 270, 5, 9, 1.4]);
  // Each request has only a time and a place on the map.
  for (const { url, options } of first) {
    assert.match(url, /^https:\/\/noaa-(rtma-pds\.s3\.amazonaws\.com\/rtma2p5\.\d{8}\/rtma2p5\.t\d\dz\.2dvaranl_ndfd\.grb2_wexp(\.idx)?|mrms-pds\.s3\.amazonaws\.com\/CONUS\/MultiSensor_QPE_01H_Pass2_00\.00\/\d{8}\/MRMS_MultiSensor_QPE_01H_Pass2_00\.00_\d{8}-\d\d0000\.grib2\.gz)$/);
    assert.deepEqual(Object.keys(options.headers).filter(name => name !== "range"), ["user-agent"]);
    assert.equal(options.headers["user-agent"], "park-weather/1.0");
  }

  // Many readers cause no more requests. Ten minutes later, only the hour that was missing is asked for again.
  weather.requests = [];
  await Promise.all(Array.from({ length: 5 }, () => fetch(origin + "/api/days")));
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(weather.requests.length, 0);
  await refresh();
  assert.deepEqual([...new Set(weather.requests.map(({ url }) => url.match(/(\d{8})\/rtma2p5\.t(\d\d)|(\d{8})-(\d\d)/).slice(1).join("")))], [pending]);
});

eveningTest("a saved count survives closing the page and Undo withdraws only its own count and photos", async t => {
  const q = await globalThis.__bayfrontDb;
  const real = globalThis.fetch;
  const alerts = [];
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (String(url) !== "https://api.resend.com/emails") return real(url, options);
    alerts.push(JSON.parse(options.body).subject);
    return Promise.resolve(new Response("{}"));
  });
  process.env.RESEND_API_KEY = "test-key";
  process.env.ALERT_EMAIL = "organizer@example.org";
  t.after(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.ALERT_EMAIL;
  });
  const visit = { id: randomUUID(), qr: false };
  const entry = { date, start: "11:07", end: "11:39", people: 4, peopleWithDogs: 1, dogs: 2, visit };
  const post = body => real(origin + "/api/entries", {
    method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.126" },
  });
  const undo = saveKey => post({ undo: true, saveKey });
  const canceledKey = randomUUID();
  const form = new FormData();
  form.set("entry", JSON.stringify({ ...entry, saveKey: canceledKey, sharePhotos: true }));
  form.append("photo", photo, "photo.jpg");
  const before = await history();
  const saved = await real(origin + "/api/entries", { method: "POST", body: form });
  assert.equal(saved.status, 201);
  assert.deepEqual(await saved.json(), { ok: true, undoMs: 10000 });
  const [attachment] = await q(`select entry_id, public_id from entry_photos
    join entries on entries.id = entry_id where site_visit_id = $1`, [visit.id]);
  assert.ok(attachment.public_id);
  assert.equal((await real(origin + "/api/photos/" + attachment.public_id)).status, 404);
  assert.equal((await real(origin + "/api/export?entry=" + attachment.entry_id + "&photo=1", { headers })).status, 404);

  const kept = { ...entry, people: 8, saveKey: randomUUID() };
  assert.equal((await post(kept)).status, 201);
  const retry = await post(kept);
  assert.equal(retry.status, 200);
  assert.ok((await retry.json()).undoMs <= 10000);
  assert.deepEqual(await history(), before);
  assert.equal((await undo("invalid")).status, 400);
  assert.equal((await undo(canceledKey)).status, 200);
  assert.equal((await undo(canceledKey)).status, 200);
  assert.deepEqual(await q("select 1 from entry_photos where entry_id = $1", [attachment.entry_id]), []);
  assert.deepEqual(await q("select people from entries where site_visit_id = $1", [visit.id]), [{ people: 8 }]);
  assert.deepEqual(alerts, []);

  // No client request finalizes the submission.
  await new Promise(resolve => setTimeout(resolve, 10200));
  assert.equal((await undo(kept.saveKey)).status, 409);
  assert.equal((await history()).days[0].reports, before.days[0].reports + 1);
  assert.deepEqual(alerts.map(subject => subject.replace(/ #\d+/, "")), ["New report: 8 people, 1 with dogs, 2 dogs"]);
  assert.deepEqual(await q("select reports from site_visits where id = $1", [visit.id]), [{ reports: 1 }]);
});

test("submissions use an exact 48-hour start time cutoff in Pacific time", async t => {
  const { oldestVisitDate, visitCheck } = await import("../lib/park.ts");
  const post = start => fetch(origin + "/api/entries", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ date: "2020-01-08", start, end: "12:30", people: 1, peopleWithDogs: 0, dogs: 0 }),
  });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2020-01-10T20:00:00Z") });
  assert.equal((await post("12:00")).status, 201);
  const older = await post("11:59");
  assert.equal(older.status, 400);
  assert.match((await older.json()).error, /started within the past 48 hours/);
  t.mock.timers.tick(1);
  assert.equal((await post("12:00")).status, 400);
  assert.equal((await post("12:01")).status, 201);
  assert.equal(oldestVisitDate(new Date("2026-03-10T07:30:00Z")), "2026-03-07");
  assert.equal(visitCheck("2026-03-07", "12:00", "12:30", new Date("2026-03-09T20:00:00Z")).error, undefined);
  assert.equal(visitCheck("2026-10-31", "13:00", "13:30", new Date("2026-11-02T20:00:00Z")).error, undefined);
  assert.match(visitCheck("2026-03-08", "02:30", "03:30", new Date("2026-03-08T21:00:00Z")).error, /doesn’t exist/);
  assert.match(visitCheck("2026-11-01", "01:30", "02:00", new Date("2026-11-03T08:31:00Z")).error, /48 hours/);
});

test("public review requests reach the organizer inbox without changing the report", async () => {
  const before = await history();
  const reportId = before.days[0].entries[0].reportId;
  const q = await globalThis.__bayfrontDb;
  const [entry] = await q("select id::text from entries where public_report_id = $1", [reportId]);
  const [testEntry] = await q("select public_report_id::text from entries where notes = '##314##' limit 1");
  const message = "The count may include people outside the park.";
  const request = (id, text = message, site = "same-origin") => fetch(origin + "/api/feedback", {
    method: "POST",
    headers: { "content-type": "application/json", "sec-fetch-site": site, "fly-client-ip": "192.0.2.81" },
    body: JSON.stringify({ reportId: id, message: text, category: "Idea" }),
  });
  assert.equal((await request(reportId, " ")).status, 400);
  assert.equal((await request(String(entry.id))).status, 400);
  assert.equal((await request(randomUUID())).status, 404);
  assert.equal((await request(testEntry.public_report_id)).status, 404);
  assert.equal((await request(reportId, message, "cross-site")).status, 403);
  assert.equal((await request(reportId)).status, 201);
  assert.deepEqual(await history(), before);

  const login = await fetch(origin + "/api/admin", {
    method: "POST",
    headers: { origin, "content-type": "application/json", "fly-client-ip": "192.0.2.81" },
    body: JSON.stringify({ password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const inbox = origin + "/api/admin?view=feedback&category=Data%20quality";
  assert.deepEqual(await (await fetch(inbox)).json(), { access: "login" });
  const { rows } = await (await fetch(inbox, { headers: { cookie } })).json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].message, message);
  assert.equal(rows[0].category, "Data quality");
  assert.equal(rows[0].report_entry_id, entry.id);
  assert.equal(rows[0].resolved, false);
  await auth("DELETE", null, cookie);
});

test("the shared visit rules handle Pacific clock changes and warning thresholds", async () => {
  const { visitCheck, visitDuration, visitTimes, visitWarnings } = await import("../lib/park.ts");
  assert.equal(visitDuration("2026-03-08", "01:40", "03:10"), 30);
  assert.equal(visitDuration("2026-03-08", "01:40", "02:10"), 30);
  assert.equal(visitDuration("2026-11-01", "01:15", "02:00"), 105);
  const spring = new Date("2026-03-08T10:14:00Z");
  assert.deepEqual(visitTimes(spring), { date: "2026-03-08", start: "01:40", end: "03:10" });
  assert.equal(visitCheck("2026-03-08", "01:40", "03:10", spring).duration, 30);
  assert.match(visitCheck("2026-03-08", "01:40", "02:10", spring).error, /doesn’t exist/);
  const fall = new Date("2026-11-01T11:00:00Z");
  assert.equal(visitCheck("2026-11-01", "01:15", "02:00", fall).duration, 105);
  assert.match(visitCheck("2026-11-01", "01:15", "02:16", fall).error, /2 hours/);
  assert.deepEqual(visitWarnings(60, 50, 10, 50), []);
  assert.match(visitWarnings(61, 50, 10, 50)[0].message, /long visit \(61 minutes\)/);
  assert.match(visitWarnings(60, 51, 10, 50)[0].message, /51 people/);
  assert.match(visitWarnings(60, 50, 10, 51)[0].message, /51 dogs\./);
  assert.equal(visitWarnings(120, 51, 10, 52).length, 3);
  const alone = { icon: "user", message: "Are you sure you were the only person at the park from 2:00 PM to 2:30 PM?" };
  assert.deepEqual(visitWarnings(30, 1, 1, 1, "from 2:00 PM to 2:30 PM"), [alone]);
  assert.deepEqual(visitWarnings(90, 1, 1, 51, "from 2:00 PM to 2:30 PM").map(warning => warning.icon), ["clock", "paw", "user"]);
  assert.deepEqual(visitWarnings(30, 2, 1, 1), []);
  // More than six dogs for each person with dogs, asked once even when the dogs are also over 50.
  assert.deepEqual(visitWarnings(30, 14, 1, 6), []);
  assert.deepEqual(visitWarnings(30, 14, 3, 18), []);
  assert.deepEqual(visitWarnings(30, 14, 0, 0), []);
  const dogs = message => [{ icon: "paw", message, detail: "Is that right?" }];
  assert.deepEqual(visitWarnings(30, 14, 1, 7), dogs("You counted 7 dogs for 1 person with dogs."));
  assert.deepEqual(visitWarnings(30, 14, 1, 12), dogs("You counted 12 dogs for 1 person with dogs."));
  assert.deepEqual(visitWarnings(30, 14, 3, 19), dogs("You counted 19 dogs for 3 people with dogs."));
  assert.deepEqual(visitWarnings(30, 14, 2, 60), dogs("You counted 60 dogs for 2 people with dogs."));
});

test("the API rejects future visits and requires confirmation only for visits over an hour", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2021-01-10T20:00:00Z") });
  const submit = (start, end, confirmed, day = "2021-01-10") => fetch(origin + "/api/entries", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.97" },
    body: JSON.stringify({ date: day, start, end, confirmed, people: 51, peopleWithDogs: 1, dogs: 51 }),
  });
  for (const [start, end, confirmed, day, reason] of [
    ["11:00", "12:01", true, undefined, /end time.*future/],
    ["12:01", "12:02", true, undefined, /start time.*future/],
    ["08:00", "08:30", true, "2021-01-11", /date.*future/],
    ["12:00", "12:00", true, undefined, /after/],
    ["10:59", "12:00", undefined, undefined, /confirm/],
    ["10:00", "12:00", "true", undefined, /confirm/],
    ["09:59", "12:00", true, undefined, /2 hours/],
  ]) {
    const response = await submit(start, end, confirmed, day);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, reason);
  }
  assert.equal((await submit("11:00", "12:00")).status, 201);
  assert.equal((await submit("10:59", "12:00", true)).status, 201);
  assert.equal((await submit("10:00", "12:00", true)).status, 201);
});

test("coverage counts distinct observation minutes and reports across hourly boundaries", async () => {
  const { dailyCoverage, COVERAGE_GOAL } = await import("../lib/coverage.ts");
  const { hours } = dailyCoverage("2041-06-15", 19 * 60, [
    { start: 450, end: 480 }, { start: 475, end: 485 },
    { start: 483, end: 490 }, { start: 483, end: 490 },
    { start: 535, end: 540 }, { start: 595, end: 605 },
    { start: 940, end: 1040 }, { start: 1030, end: 1035 },
    { start: 415, end: 420 }, { start: 1080, end: 1090 },
  ]);
  assert.equal(COVERAGE_GOAL, 15);
  assert.deepEqual(hours.map(h => [h.hour, h.reports, h.minutes]), [
    [7, 2, 30], [8, 4, 15], [9, 1, 5], [10, 1, 5], [11, 0, 0], [12, 0, 0],
    [13, 0, 0], [14, 0, 0], [15, 1, 20], [16, 1, 60], [17, 2, 20],
  ]);
});

test("coverage prompts only request minutes that still fit before the hour ends", async () => {
  const { coveragePrompt } = await import("../lib/coverage.ts");
  const two = 14 * 60;
  assert.match(coveragePrompt(5, two + 49), /Another 10 min/);
  assert.match(coveragePrompt(5, two + 50), /Short counts/);
  assert.equal(coveragePrompt(5, two + 55), "5 min covered. Short counts help, too.");
  assert.match(coveragePrompt(0, two + 59), /short count/);
  assert.match(coveragePrompt(0, two + 60), /At the park now/);
  assert.match(coveragePrompt(14, 16 * 60 + 59), /Short counts/);
  assert.match(coveragePrompt(15, 16 * 60 + 59), /always welcome/);
});

test("public coverage shows only elapsed Pacific minutes from today's final, non-test reports", async t => {
  const today = "2041-06-15";
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(today + "T13:59:00Z") });
  const q = await globalThis.__bayfrontDb;
  await q(`insert into entries
      (visit_date, start_time, end_time, people, people_with_dogs, dogs, notes, quality_flagged, undo_until)
      values ('2041-06-14','08:00','09:00',101,88,77,null,false,null),
             ('2041-06-15','07:58','08:05',101,88,77,'private note',true,null),
             ('2041-06-15','08:03','08:12',101,88,77,null,false,null),
             ('2041-06-15','09:00','10:00',101,88,77,'##314##',false,null),
             ('2041-06-15','10:00','11:00',101,88,77,null,false,now() + interval '1 day'),
             ('2041-06-15','14:15','15:30',101,88,77,null,false,null),
             ('2041-06-15','16:00','16:20',101,88,77,null,false,null)`);
  const get = async () => {
    const res = await fetch(origin + "/api/coverage");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("cache-control"), /no-store/);
    return res.json();
  };
  const hours = Array.from({ length: 11 }, (_, i) => ({ hour: i + 7, reports: 0, minutes: 0 }));
  assert.deepEqual(await get(), { today, minute: 419, hours });
  t.mock.timers.setTime(Date.parse(today + "T21:32:00Z"));
  assert.deepEqual(await get(), { today, minute: 872, hours: hours.map(slot =>
    slot.hour === 7 ? { hour: 7, reports: 1, minutes: 2 } :
    slot.hour === 8 ? { hour: 8, reports: 2, minutes: 12 } :
    slot.hour === 14 ? { hour: 14, reports: 1, minutes: 17 } : slot,
  ) });
  t.mock.timers.setTime(Date.parse("2041-06-16T07:00:00Z"));
  assert.deepEqual(await get(), { today: "2041-06-16", minute: 0, hours });
});

test("quick durations use the latest Pacific five-minute mark and never shorten a visit", async () => {
  const { recentVisit, visitCheck } = await import("../lib/park.ts");
  const now = new Date("2026-12-21T22:09:59Z");
  for (const [duration, start] of [[15, "13:50"], [30, "13:35"], [60, "13:05"]]) {
    const visit = recentVisit(now, duration);
    assert.deepEqual(visit, { date: "2026-12-21", start, end: "14:05" });
    assert.deepEqual(visitCheck(visit.date, start, visit.end, now), { duration });
  }
  const early = new Date("2026-12-21T08:19:59Z");
  assert.equal(recentVisit(early, 30), null);
  assert.equal(recentVisit(early, 15).start, "00:00");
  assert.equal(recentVisit(new Date("2026-03-08T10:12:00Z"), 30).start, "01:40");
  assert.equal(recentVisit(new Date("2026-11-01T09:45:00Z"), 15), null);
  assert.equal(recentVisit(new Date("2026-11-01T10:05:00Z"), 30), null);
});

test("receipt credits distinct minutes only and identifies newly covered hours", async () => {
  const { coverageImpact } = await import("../lib/coverage.ts");
  const impact = (published, visit) => coverageImpact("2026-12-21", published, visit);
  const first = { start: 840, end: 850 };
  assert.deepEqual(impact([first], first), [{ hour: 14, minutes: 10, reached: false }]);
  assert.deepEqual(impact([first], { start: 845, end: 855 }), [{ hour: 14, minutes: 15, reached: true }]);
  assert.deepEqual(impact([{ start: 840, end: 860 }], first), [{ hour: 14, minutes: 20, reached: false }]);
  assert.deepEqual(impact([], { start: 830, end: 900 }), [
    { hour: 13, minutes: 10, reached: false }, { hour: 14, minutes: 60, reached: true },
  ]);
  assert.deepEqual(impact([], { start: 390, end: 420 }), []);
  assert.deepEqual(impact([], { start: 1080, end: 1110 }), []);
  assert.deepEqual(impact([], { start: 1030, end: 1035 }), [{ hour: 17, minutes: 5, reached: false }]);
});

// Sign in as an organizer from an address the other tests don't use.
async function organizer(visitor) {
  const login = await fetch(origin + "/api/admin", {
    method: "POST", headers: { origin, "content-type": "application/json", "fly-client-ip": visitor },
    body: JSON.stringify({ password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  return {
    cookie,
    get: async query => (await fetch(origin + "/api/admin?" + query, { headers: { cookie } })).json(),
    change: (id, change, body = {}, session = cookie, site = origin) => fetch(origin + "/api/admin", {
      method: "PATCH", headers: { cookie: session, origin: site, "content-type": "application/json" },
      body: JSON.stringify({ action: "change_report_status", id, change, editor: "Sam", reason: "Not a real visit", ...body }),
    }),
  };
}

test("an organizer can exclude a report from every public result and restore it", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2017-02-10T22:00:00Z") });
  const q = await globalThis.__bayfrontDb;
  const day = "2017-02-10";
  const [fake, real] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
    values ('2017-02-10','09:00','09:30',90,2,2), ('2017-02-10','11:00','11:30',10,2,2) returning id::text, public_report_id`);
  const publicId = randomUUID();
  await q("insert into entry_photos (entry_id, position, jpeg, thumbnail, public_id) values ($1, 1, 'full', 'small', $2)", [fake.id, publicId]);
  const { get, change } = await organizer("192.0.2.140");
  const shown = async () => ({
    reports: (await history()).days.find(d => d.date === day)?.reports ?? 0,
    csv: (await (await fetch(origin + "/api/days?format=csv")).text()).split("\r\n").filter(line => line.startsWith(day)).length,
    covered: (await (await fetch(origin + "/api/coverage")).json()).hours.map(hour => hour.reports).join(""),
    photo: (await fetch(origin + "/api/photos/" + publicId)).status,
    overview: (await get("view=overview")).summary.days.at(-1).people,
  });
  const before = { reports: 2, csv: 2, covered: "00101000000", photo: 200, overview: 90 };
  assert.deepEqual(await shown(), before);

  assert.equal((await change(fake.id, "exclude", {}, "")).status, 401);
  assert.equal((await change(fake.id, "exclude", {}, undefined, "https://example.org")).status, 403);
  assert.equal((await change(fake.id, "exclude", { reason: " " })).status, 400);
  assert.equal((await change(fake.id, "exclude", { editor: "" })).status, 400);
  assert.equal((await change(fake.id, "exclude", { feedback: "Feedback #999999" })).status, 400);
  assert.equal((await change(fake.id, "constructor")).status, 400);
  assert.equal((await change("999999999", "exclude")).status, 404);
  assert.deepEqual(await shown(), before);

  const original = await get("id=" + fake.id);
  // Repeating a request is safe and adds nothing to the history.
  for (let i = 0; i < 2; i++) assert.equal((await change(fake.id, "exclude")).status, 200);
  assert.deepEqual(await shown(), { reports: 1, csv: 1, covered: "00001000000", photo: 404, overview: 10 });
  const review = await fetch(origin + "/api/feedback", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.140" },
    body: JSON.stringify({ reportId: fake.public_report_id, message: "Check this" }),
  });
  assert.equal(review.status, 404);
  const [row] = (await get("id=" + fake.id)).rows;
  assert.equal(row.excluded, true);
  assert.equal(row.label, original.rows[0].label);
  assert.equal((await get("id=" + fake.id)).totals.publicReports, original.totals.publicReports - 1);
  assert.equal(row.revision, 0);
  assert.deepEqual(row.edits.map(({ editor, reason, changes }) => ({ editor, reason, changes })),
    [{ editor: "Sam", reason: "Not a real visit", changes: { excluded: [false, true] } }]);
  assert.deepEqual((await get("reportFlag=excluded")).rows.map(r => r.id), [fake.id]);
  const listed = (await get("reportType=public&from=2017-02-10&to=2017-02-10")).rows.map(r => r.id);
  assert.deepEqual(listed, [real.id]);
  const csv = withoutConditions(await (await fetch(origin + "/api/export", { headers })).text());
  assert.match(csv.split("\n").find(line => line.startsWith(`"${fake.id}",`)), /"true","false",$/);

  assert.equal((await change(fake.id, "restore")).status, 200);
  assert.deepEqual(await shown(), before);
  assert.equal((await get("id=" + fake.id)).rows[0].edits.length, 2);
});

test("a very large count stays out of the daily highs until an organizer approves it", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2016-02-11T22:00:00Z") });
  const q = await globalThis.__bayfrontDb;
  const rows = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, notes)
    values ('2016-02-10','09:00','09:30',500,500,500,null), ('2016-02-10','11:00','11:30',150,3,150,null),
           ('2016-02-09','11:00','11:30',2,1,151,null), ('2016-02-09','12:00','12:30',400,1,1,'##314##'),
           ('2016-02-11','09:00','09:30',300,1,1,null) returning id::text`);
  const ids = rows.map(row => row.id);
  const { get, change } = await organizer("192.0.2.141");
  const day = async date => (await history()).days.find(d => d.date === date);
  let held = await day("2016-02-10");
  assert.deepEqual([held.reports, held.peakPeople, held.peakPeopleWithDogs, held.peakDogs], [2, 150, 3, 150]);
  assert.deepEqual(held.entries.map(entry => entry.awaitingReview), [true, undefined]);
  // A day whose only count is held has no highs. It must not look like zero.
  const alone = await day("2016-02-09");
  assert.equal("peakPeople" in alone, false);
  assert.equal(alone.entries[0].dogs, 151);
  // Today's label would hint at the hidden count.
  assert.equal("awaitingReview" in (await day("2016-02-11")).entries[0], false);
  const csv = withoutConditions(await (await fetch(origin + "/api/days?format=csv")).text()).split("\r\n");
  assert.ok(csv.find(line => line.startsWith("2016-02-11")).endsWith(",false,"));
  assert.ok(csv.find(line => line.startsWith("2016-02-10,09:00")).endsWith(",false,true"));
  assert.deepEqual((await get("reportFlag=held&from=2016-02-09&to=2016-02-11&sort=oldest")).rows.map(r => r.id), [ids[2], ids[0], ids[4]]);

  assert.equal((await change(ids[0], "approve_count")).status, 200);
  held = await day("2016-02-10");
  assert.deepEqual([held.peakPeople, held.peakPeopleWithDogs, held.peakDogs], [500, 500, 500]);
  assert.equal(held.entries[0].awaitingReview, undefined);
  assert.deepEqual((await get("id=" + ids[0])).rows[0].edits[0].changes, { count_approved: [false, true] });
  // Entering a corrected count is a review, too.
  const edit = await fetch(origin + "/api/admin", {
    method: "PATCH", headers: { cookie: (await organizer("192.0.2.142")).cookie, origin, "content-type": "application/json" },
    body: JSON.stringify({ action: "edit_report", id: ids[2], revision: 0, editor: "Sam", reason: "Confirmed by phone", fields: {
      visit_date: "2016-02-09", start_time: "11:00", end_time: "11:30", people: 160, people_with_dogs: 1, dogs: 151,
      notes: "", name: "", email: "", phone: "" } }),
  });
  assert.equal(edit.status, 200);
  assert.equal((await day("2016-02-09")).peakPeople, 160);
});

test("public blur keeps both originals private and available to organizers", async () => {
  await history();
  const q = await globalThis.__bayfrontDb;
  const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
    values ('2016-01-10', '08:30', '08:45', 4, 0, 0) returning id::text`);
  const oldId = randomUUID(), newId = randomUUID();
  try {
    await q(`insert into entry_photos (entry_id, position, jpeg, thumbnail, public_id)
      values ($1, 1, 'original', 'original small', $2)`, [id, oldId]);
    await q(`update entry_photos set original_jpeg = jpeg, original_thumbnail = thumbnail,
      jpeg = 'blurred', thumbnail = 'blurred small', public_id = $2 where public_id = $1`, [oldId, newId]);
    const download = origin + `/api/export?entry=${id}&photo=1`;
    const { change, cookie } = await organizer("192.0.2.149");
    for (const hidden of [false, true]) {
      if (hidden) assert.equal((await change(id, "hide_photos")).status, 200);
      for (const thumb of [false, true]) {
        const suffix = thumb ? " small" : "";
        const publicUrl = key => origin + "/api/photos/" + key + (thumb ? "?thumb" : "");
        assert.equal((await fetch(publicUrl(oldId))).status, 404);
        const current = await fetch(publicUrl(newId));
        if (hidden) assert.equal(current.status, 404);
        else assert.equal(await current.text(), "blurred" + suffix);
        const url = download + (thumb ? "&thumb" : "");
        assert.equal((await fetch(url)).status, 401);
        const original = await fetch(url, { headers: { cookie } });
        assert.match(original.headers.get("cache-control"), /private, no-store/);
        assert.equal(await original.text(), "original" + suffix);
      }
    }
  } finally {
    await q("delete from entries where id = $1", [id]);
  }
});

eveningTest("an organizer can make a report’s photos private for good", async () => {
  const q = await globalThis.__bayfrontDb;
  assert.equal((await save(7, [photo, photo], true, "192.0.2.143", "08:12")).status, 201);
  const entry = async () => (await history()).days[0].entries.find(e => e.start === "08:12");
  const ids = (await entry()).photos;
  assert.equal(ids.length, 2);
  const [{ id }] = await q("select entry_id::text as id from entry_photos where public_id = $1", [ids[0]]);
  const { cookie, get, change } = await organizer("192.0.2.143");
  assert.equal((await change(id, "hide_photos")).status, 200);
  assert.equal((await change(id, "hide_photos")).status, 200);
  assert.deepEqual((await entry()).photos, []);
  for (const photoId of ids) for (const size of ["", "?thumb"])
    assert.equal((await fetch(origin + "/api/photos/" + photoId + size)).status, 404);
  const [row] = (await get("id=" + id)).rows;
  assert.deepEqual([row.photos, row.shared], [2, 0]);
  assert.deepEqual(row.edits.map(edit => edit.changes), [{ public_photos: [2, 0] }]);
  assert.equal((await fetch(origin + `/api/export?entry=${id}&photo=1`, { headers: { cookie } })).status, 200);
});

eveningTest("the hourly limit holds for simultaneous, withdrawn and repeated reports", async () => {
  const post = (visitor, body = {}) => fetch(origin + "/api/entries", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": visitor },
    body: JSON.stringify({ date, start: "07:00", end: "07:30", people: 2, peopleWithDogs: 0, dogs: 0, notes: "##314##", ...body }),
  });
  const together = await Promise.all(Array.from({ length: 30 }, () => save(3, [photo, photo, photo], false, "192.0.2.144")));
  assert.equal(together.filter(response => response.status === 201).length, 20);
  assert.equal(together.filter(response => response.status === 429).length, 10);

  const saveKey = randomUUID();
  assert.equal((await post("192.0.2.145", { saveKey })).status, 201);
  for (let i = 0; i < 19; i++) {
    const key = randomUUID();
    assert.equal((await post("192.0.2.145", { saveKey: key })).status, 201);
    assert.equal((await post("192.0.2.145", { undo: true, saveKey: key })).status, 200);
  }
  assert.equal((await post("192.0.2.145", { saveKey: randomUUID() })).status, 429);
  // The phone may never have seen the first response. Its count is already saved.
  assert.equal((await post("192.0.2.145", { saveKey })).status, 200);

  const messages = await Promise.all(Array.from({ length: 15 }, () => fetch(origin + "/api/feedback", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.146" },
    body: JSON.stringify({ category: "Idea", message: "Limit check" }),
  })));
  assert.equal(messages.filter(response => response.status === 201).length, 10);
});

eveningTest("photo storage has a daily limit that never blocks a count", async () => {
  const q = await globalThis.__bayfrontDb;
  const { LIMITS } = await import("../lib/park.ts");
  // Random pixels grow the most when a photo is encoded again.
  const pixels = Buffer.concat(Array.from({ length: 95 }, () => randomBytes(65536))).subarray(0, 1440 * 1440 * 3);
  let noisy;
  for (let quality = 1; quality < 60; quality++) {
    const next = await sharp(pixels, { raw: { width: 1440, height: 1440, channels: 3 } }).jpeg({ quality }).toBuffer();
    if (next.length > LIMITS.photoBytes) break;
    noisy = next;
  }
  const response = await save(12, [new Blob([noisy], { type: "image/jpeg" })], false, "192.0.2.147", "08:16");
  assert.equal(response.status, 201);
  const [{ size }] = await q("select max(octet_length(jpeg)) as size from entry_photos");
  assert.ok(size <= LIMITS.photoBytes);

  const [{ used }] = await q("select used::int from limit_usage where key = 'photos'");
  assert.ok(used > 0);
  await q("update limit_usage set used = $1 where key = 'photos'", [LIMITS.photoBytesPerDay]);
  const full = await save(12, [photo], false, "192.0.2.147", "08:18");
  assert.equal(full.status, 429);
  assert.match((await full.json()).error, /Remove the photos to save your count/);
  assert.equal((await save(12, [], false, "192.0.2.147", "08:18")).status, 201);
  // A new day starts a new total.
  await q("update limit_usage set started_at = now() - interval '25 hours' where key = 'photos'");
  assert.equal((await save(12, [photo], false, "192.0.2.147", "08:18")).status, 201);
});

eveningTest("repeat photo views check the current link without downloading unchanged bytes", async () => {
  assert.equal((await save(7, [photo], true, "192.0.2.148", "08:14")).status, 201);
  const [id] = (await history()).days[0].entries.find(e => e.start === "08:14").photos;
  for (const size of ["", "?thumb"]) {
    const response = await fetch(origin + "/api/photos/" + id + size);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-cache, must-revalidate");
    assert.equal(response.headers.get("vercel-cdn-cache-control"), "no-store");
    const tag = response.headers.get("etag");
    assert.ok(tag);
    const repeat = await fetch(response.url, { headers: { "if-none-match": tag } });
    assert.equal(repeat.status, 304);
  }
  for (const extra of ["?1", "?thumb&1", "?thumb=1"]) {
    const response = await fetch(origin + "/api/photos/" + id + extra);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("vercel-cdn-cache-control"), null);
  }
  // Photos stop loading for the day before they can use up the database’s downloads.
  const q = await globalThis.__bayfrontDb;
  const { LIMITS } = await import("../lib/park.ts");
  await q("update limit_usage set used = $1 where key = 'photo-reads'", [LIMITS.photoReadBytesPerDay]);
  const paused = await fetch(origin + "/api/photos/" + id);
  assert.equal(paused.status, 503);
  assert.equal(paused.headers.get("vercel-cdn-cache-control"), null);
  assert.equal((await fetch(origin + "/api/days")).status, 200);
  await q("delete from limit_usage where key = 'photo-reads'");
});

test("erasing a report or message also clears the times and device of its activity, but not the totals", async t => {
  const q = await globalThis.__bayfrontDb;
  const [first, second, other] = [randomUUID(), randomUUID(), randomUUID()], unlinked = [];
  for (const id of [first, second, other]) {
    await q(`insert into site_visits (id, opened_on, qr, started, reports, test, device, os, opened_at, started_at, saved_at, last_event_at,
        os_version, device_vendor, device_model, browser, browser_version, user_agent, country, region, city, details)
      values ($1, $2, true, true, 1, false, 'phone', 'iOS', now(), now(), now(), now(), '18', 'Apple', 'iPhone', 'Safari', '18', 'agent', 'US', 'CA', 'Mill Valley', '{"screen":"1x1"}')`, [id, date]);
    await q("insert into visit_actions (visit_id, action, happened_at) values ($1, 'past_open', now())", [id]);
  }
  const [{ id: report }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, site_visit_id)
    values ($1::date - 4, '06:05', '06:30', 3, 0, 0, $2) returning id::text`, [date, first]);
  const [{ id: message }] = await q(`insert into feedback (category, message, email, site_visit_id)
    values ('Idea', 'Hello', 'dana@example.org', $1) returning id::text`, [second]);
  t.after(async () => {
    await q("delete from entries where id = $1", [report]);
    await q("delete from feedback where id = $1", [message]);
    await q("delete from site_visits where id = any($1::uuid[])", [[first, second, other, ...unlinked]]);
  });
  const sessions = where => q(`select site_visits.*, opened_on::text as opened_on, action, visit_actions.id::int as action_id,
      to_char(happened_at at time zone 'America/Los_Angeles', 'YYYY-MM-DD HH24:MI:SS') as happened
    from site_visits join visit_actions on visit_id = site_visits.id where ${where}`);
  const session = async id => (await sessions(`site_visits.id = '${id}'`))[0];
  const untouched = await session(other);
  const { get, change, cookie } = await organizer("192.0.2.154");
  const totals = async () => { const { rows, actions } = await get("view=activity"); return { rows, actions }; };
  const before = await totals();
  assert.ok(before.rows.length && before.actions.length);
  const eraseMessage = body => fetch(origin + "/api/admin", {
    method: "PATCH", headers: { cookie, origin, "content-type": "application/json" },
    body: JSON.stringify({ action: "erase_feedback", id: message, email: true, message: false, editor: "Sam", reason: "Sender asked", ...body }),
  });
  // A refused request changes nothing.
  assert.equal((await change(report, "erase_contact", { revision: 7 })).status, 409);
  assert.equal((await eraseMessage({ reason: "" })).status, 400);
  for (const id of [first, second]) assert.equal((await session(id)).device_model, "iPhone");
  assert.equal((await change(report, "erase_contact", { revision: 0 })).status, 200);
  assert.equal((await eraseMessage({})).status, 200);
  assert.deepEqual(await sessions(`site_visits.id in ('${first}', '${second}')`), []);
  const kept = await sessions("opened_at is null and qr and reports = 1 and action = 'past_open'");
  unlinked.push(...kept.map(row => row.id));
  assert.equal(kept.length, 2);
  for (const { id, action_id, ...row } of kept) {
    // The database numbers actions in order, so an old number would show when they happened.
    assert.equal(action_id, 1, id);
    assert.deepEqual(Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)), {
      opened_on: date, qr: true, started: true, reports: 1, test: false, device: "phone", os: "iOS",
      action: "past_open", happened: date + " 00:00:00" });
  }
  assert.deepEqual(await session(other), untouched);
  assert.deepEqual(await totals(), before);
});

eveningTest("saving a visit again with different photos updates its one report", async t => {
  const q = await globalThis.__bayfrontDb;
  const keys = [];
  t.after(() => q("delete from entries where notes = 'Photo retry'"));
  const send = async (saveKey, files, extra = {}) => {
    const form = new FormData();
    const entry = JSON.stringify({ date, start: "06:10", end: "06:40", people: 5, peopleWithDogs: 0, dogs: 0, notes: "Photo retry", saveKey, ...extra });
    form.set("entry", entry);
    files.forEach(file => form.append("photo", file, "photo.jpg"));
    const response = await fetch(origin + "/api/entries", {
      method: "POST", body: files.length ? form : entry,
      headers: { "fly-client-ip": "192.0.2.155", ...(!files.length && { "content-type": "application/json" }) },
    });
    return { status: response.status, ...await response.json() };
  };
  const other = new Blob([await sharp({ create: { width: 30, height: 20, channels: 3, background: "#00f" } }).jpeg().toBuffer()], { type: "image/jpeg" });
  const report = async saveKey => {
    const rows = await q("select id::text, people from entries where undo_hash = encode(sha256($1::bytea), 'hex')", [Buffer.from(saveKey)]);
    assert.equal(rows.length, 1);
    const photos = await q("select position, jpeg, public_id, thumbnail from entry_photos where entry_id = $1 order by position", [rows[0].id]);
    return { id: rows[0].id, sizes: await Promise.all(photos.map(async ({ jpeg }) => (await sharp(jpeg).metadata()).width)),
      shared: photos.map(row => !!row.public_id && !!row.thumbnail) };
  };
  const key = () => { keys.push(randomUUID()); return keys.at(-1); };
  const first = key(), wide = (await sharp(Buffer.from(await photo.arrayBuffer())).autoOrient().toBuffer({ resolveWithObject: true })).info.width;

  // The first save works, but its answer is lost. The person adds other photos and keeps them private.
  assert.equal((await send(first, [photo, photo], { sharePhotos: true })).status, 201);
  const { id, shared } = await report(first);
  assert.deepEqual(shared, [true, true]);
  const again = await send(first, [other], { photosChanged: true });
  assert.deepEqual([again.status, again.photos], [200, { count: 1, shared: false }]);
  assert.deepEqual(await report(first), { id, sizes: [30], shared: [false] });
  // More photos than before, and public.
  assert.deepEqual((await send(first, [other, photo], { photosChanged: true, sharePhotos: true })).photos, { count: 2, shared: true });
  assert.deepEqual(await report(first), { id, sizes: [30, wide], shared: [true, true] });
  // Without a change, the answer says what the report has.
  assert.deepEqual((await send(first, [])).photos, { count: 2, shared: true });
  assert.deepEqual((await send(first, [], { photosChanged: true })).photos, { count: 0, shared: false });

  // A retry must not replace or delete a reviewed photo, even without an attempt lock.
  const reviewed = key();
  assert.equal((await send(reviewed, [photo], { sharePhotos: true })).status, 201);
  const saved = await report(reviewed);
  await q("update entry_photos set original_jpeg = jpeg, original_thumbnail = thumbnail where entry_id = $1", [saved.id]);
  await send(reviewed, [other], { photosChanged: true });
  await send(reviewed, [], { photosChanged: true });
  assert.deepEqual(await report(reviewed), saved);

  // The first save never arrived, so the retry has to add the visit.
  const lost = key();
  assert.equal((await send(lost, [other], { photosChanged: true })).status, 201);
  assert.deepEqual((await report(lost)).sizes, [30]);

  // Both attempts can arrive together. One report remains, with the later photos.
  const race = key();
  const both = await Promise.all([send(race, [photo]), send(race, [other], { photosChanged: true })]);
  assert.deepEqual(both.map(({ status }) => status).sort(), [200, 201]);
  assert.deepEqual((await report(race)).sizes, [30]);

  // A slow older try can't replace the photos of a newer one. The answer says what the report has.
  const late = key();
  assert.equal((await send(late, [photo], { attempt: 1, sharePhotos: true })).status, 201);
  assert.equal((await send(late, [other], { attempt: 3, photosChanged: true })).status, 200);
  assert.deepEqual((await send(late, [photo, photo], { attempt: 2, photosChanged: true, sharePhotos: true })).photos, { count: 1, shared: false });
  assert.deepEqual((await report(late)).sizes, [30]);
  assert.equal((await send(late, [], { attempt: 0 })).status, 400);
  // The same goes for a photo that the newer try left out.
  const removed = key();
  assert.equal((await send(removed, [], { attempt: 1 })).status, 201);
  assert.equal((await send(removed, [], { attempt: 3, photosChanged: true })).status, 200);
  assert.deepEqual((await send(removed, [photo], { attempt: 2, photosChanged: true, sharePhotos: true })).photos, { count: 0, shared: false });

  // Without room for more photos, the saved ones stay, and nobody is asked to remove theirs.
  await q("insert into limit_usage (key, started_at, used) values ('photos', now(), 25000000) on conflict (key) do update set used = 25000000, started_at = now()");
  const full = await send(late, [photo], { attempt: 4, photosChanged: true });
  assert.deepEqual([full.status, full.error], [429, "Your count is already saved, but we can’t store more photos today."]);
  assert.deepEqual((await report(late)).sizes, [30]);
  await q("delete from limit_usage where key = 'photos'");

  // A photo that can't be read changes nothing.
  assert.equal((await send(lost, [new Blob(["x"], { type: "image/jpeg" })], { photosChanged: true })).status, 400);
  // An organizer's decision about the photos stands, and the person is told.
  await send(lost, [other], { photosChanged: true, sharePhotos: true });
  await q("update entries set undo_until = now() where notes = 'Photo retry'");
  const { change } = await organizer("192.0.2.156");
  assert.equal((await change((await report(lost)).id, "hide_photos")).status, 200);
  await q("delete from entry_edits where entry_id = $1", [(await report(lost)).id]); // The report itself refuses, too.
  await q("update entries set checked_at = now() where undo_hash = encode(sha256($1::bytea), 'hex')", [Buffer.from(race)]);
  await q("update entries set excluded = true where undo_hash = encode(sha256($1::bytea), 'hex')", [Buffer.from(late)]);
  for (const handled of [lost, race, late]) {
    const refused = await send(handled, [photo], { photosChanged: true, sharePhotos: true, attempt: 9 });
    assert.deepEqual([refused.status, refused.error], [409, "Your count is already saved, but its photos can’t be changed now."]);
    const { sizes, shared } = await report(handled);
    assert.deepEqual([sizes, shared], [[30], [false]]);
    assert.equal((await send(handled, [])).status, 200);
  }
  assert.equal((await q("select count(*)::int as n from entries where notes = 'Photo retry'"))[0].n, keys.length);
});

eveningTest("erasing contact details clears old copies and stops an open editor from restoring them", async () => {
  const q = await globalThis.__bayfrontDb;
  const visit = randomUUID();
  const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, notes,
      name, email, phone, lat, lng, accuracy_m, distance_m, ip_hash, user_agent, site_visit_id, browser_id)
    values ($1::date - 6, '09:00', '09:30', 4, 1, 1, 'Call Dana', 'Dana', 'dana@example.org', '555-0199', 37.8931, -122.5207, 5, 9, 'hash', 'agent', $2, $2)
    returning id::text`, [date, visit]);
  const { get, change, cookie } = await organizer("192.0.2.150");
  const report = async () => (await get("view=reports&id=" + id)).rows[0];
  const edit = (revision, fields) => fetch(origin + "/api/admin", {
    method: "PATCH", headers: { cookie, origin, "content-type": "application/json" },
    body: JSON.stringify({ action: "edit_report", id, revision, editor: "Sam", reason: "Asked to", fields }),
  });
  const { visit_date, start_time, end_time, people_with_dogs, dogs, name, email } = await report();
  const fields = { visit_date, start_time, end_time, people: 5, people_with_dogs, dogs, name, email, phone: "555-0100", notes: "" };
  assert.equal((await edit(0, fields)).status, 200);
  const erase = body => change(id, "erase_contact", body);
  assert.equal((await erase({})).status, 400);
  assert.equal((await erase({ revision: 0 })).status, 409);
  assert.equal((await report()).phone, "555-0100");
  assert.equal((await erase({ revision: 1, reason: "Visitor asked" })).status, 200);

  const [row] = await q("select * from entries where id = $1", [id]);
  for (const key of ["name", "email", "phone", "lat", "lng", "accuracy_m", "distance_m", "ip_hash", "user_agent", "site_visit_id", "browser_id"])
    assert.equal(row[key], null, key);
  const saved = await report();
  assert.equal(saved.people, 5);
  assert.deepEqual(saved.edits.map(e => e.changes), [{ contact_erased: true }, { people: [4, 5], erased: true }]);
  assert.doesNotMatch(JSON.stringify(await q("select * from entry_edits where entry_id = $1", [id])), /Dana|dana@|555-0/);
  assert.equal((await edit(1, fields)).status, 409);
  await q("delete from entries where id = $1", [id]);
});

test("erasing feedback removes the chosen details and device links, and keeps a record", async t => {
  const q = await globalThis.__bayfrontDb;
  const add = async () => (await q(`insert into feedback (category, message, email, ip_hash, site_visit_id, resolved)
    values ('Idea', 'I am Dana Ortiz', 'dana@example.org', 'hash', $1, true) returning id::text`, [randomUUID()]))[0].id;
  const id = await add(), other = await add();
  t.after(() => q("delete from feedback where id = any($1::bigint[])", [[id, other]]));
  const { get, cookie } = await organizer("192.0.2.152");
  const erase = (body, session = cookie, site = origin) => fetch(origin + "/api/admin", {
    method: "PATCH", headers: { cookie: session, origin: site, "content-type": "application/json" },
    body: JSON.stringify({ action: "erase_feedback", id, email: true, message: false, editor: "Sam", reason: "Sender asked", ...body }),
  });
  const row = async key => (await q("select * from feedback where id = $1", [key]))[0];
  const untouched = await row(other);

  assert.equal((await erase({}, "")).status, 401);
  assert.equal((await erase({}, cookie, "https://example.org")).status, 403);
  for (const body of [{ email: "yes" }, { message: undefined }, { id: "x" }, { editor: " " }, { reason: "" }])
    assert.equal((await erase(body)).status, 400);
  assert.equal((await erase({ id: "999999" })).status, 404);
  assert.equal((await row(id)).email, "dana@example.org");

  assert.equal((await erase({})).status, 200);
  let saved = await row(id);
  assert.deepEqual([saved.email, saved.message, saved.ip_hash, saved.site_visit_id], [null, "I am Dana Ortiz", null, null]);
  // A repeated request adds no history.
  assert.equal((await erase({})).status, 409);
  assert.equal((await erase({ email: false })).status, 400);

  assert.equal((await erase({ email: false, message: true, reason: "Sender asked again" })).status, 200);
  saved = await row(id);
  assert.equal(saved.message, "");
  assert.doesNotMatch(JSON.stringify(saved), /Dana|dana@|hash"?:"hash/);
  const [shown] = (await get("view=feedback&id=" + id)).rows;
  assert.deepEqual([shown.category, shown.resolved, shown.has_device_details], ["Idea", true, false]);
  assert.deepEqual(shown.erasures.map(({ editor, reason, erased }) => ({ editor, reason, erased })), [
    { editor: "Sam", reason: "Sender asked", erased: ["email", "device"] },
    { editor: "Sam", reason: "Sender asked again", erased: ["message"] }]);
  assert.ok(shown.erasures.every(entry => !Number.isNaN(Date.parse(entry.at))));
  const csv = await (await fetch(origin + "/api/export?type=feedback", { headers: { cookie } })).text();
  assert.match(csv.split("\n").find(line => line.startsWith(`"${id}",`)), /,"Idea","",,"false","true",/);
  assert.deepEqual(await row(other), untouched);

  // The device link can go on its own.
  assert.equal((await erase({ id: other, email: false })).status, 200);
  saved = await row(other);
  assert.deepEqual([saved.email, saved.ip_hash, saved.site_visit_id, saved.erasures[0].erased], ["dana@example.org", null, null, ["device"]]);
});

eveningTest("old IP hashes and device details are deleted when What we store says, by a save or a new visit", async t => {
  const q = await globalThis.__bayfrontDb;
  const visits = [randomUUID(), randomUUID()];
  t.after(async () => {
    await q("delete from entries where notes = 'Age check'");
    await q("delete from feedback where message = 'Age check'");
    await q("delete from site_visits where id = any($1::uuid[])", [visits]);
  });
  const ages = [731, 729, 31, 29];
  const rows = async table => (await q(`select ip_hash is not null as ip, ${table === "entries" ? "user_agent is not null" : "true"} as agent,
    site_visit_id is not null as link from ${table} where ${table === "entries" ? "notes" : "message"} = 'Age check' order by created_at`))
    .map(({ ip, agent, link }) => [ip, agent, link]);
  const triggers = [
    async () => assert.equal((await save(2, [], false, "192.0.2.151", "07:55")).status, 201),
    async () => assert.equal((await fetch(origin + "/api/visits", {
      method: "POST", headers: { origin, "content-type": "application/json", "fly-client-ip": "192.0.2.151" },
      body: JSON.stringify({ id: visits[1], qr: false, stage: "open" }),
    })).status, 204),
  ];
  for (const trigger of triggers) {
    for (const age of [31, 28]) await q(`insert into diagnostic_totals (day, code, browser, os)
      values ($1::date - $2::int, 'photo_load', 'Other', 'Other')`, [date, age]);
    for (const age of ages) {
      await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, notes, ip_hash, user_agent, site_visit_id, created_at)
        values ($1::date - 6, '09:00', '09:30', 4, 0, 0, 'Age check', 'hash', 'agent', $2, now() - $3::int * interval '1 day')`, [date, visits[0], age]);
      await q(`insert into feedback (category, message, ip_hash, site_visit_id, created_at)
        values ('Idea', 'Age check', 'hash', $1, now() - $2::int * interval '1 day')`, [visits[0], age]);
    }
    await trigger();
    // The link on a message is the last thing to go.
    for (let i = 0; i < 100 && (await rows("feedback"))[0][2]; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(await rows("entries"), [[false, false, false], [false, true, true], [false, true, true], [true, true, true]]);
    assert.deepEqual(await rows("feedback"), [[false, true, false], [false, true, true], [false, true, true], [true, true, true]]);
    assert.equal((await q("select 1 from diagnostic_totals where code = 'photo_load'")).length, 1);
    await q("delete from diagnostic_totals where code = 'photo_load'");
    await q("delete from entries where notes = 'Age check'");
    await q("delete from feedback where message = 'Age check'");
  }
});

function sendVisit(start, { cookie, ...extra } = {}) {
  return fetch(origin + "/api/entries", {
    method: "POST", headers: { "content-type": "application/json", "fly-client-ip": "192.0.2.160", ...(cookie && { cookie }) },
    body: JSON.stringify({ date, start, end: "07:45", people: 2, peopleWithDogs: 0, dogs: 0, notes: "Browser check", ...extra }),
  });
}

eveningTest("a report gets a browser ID only under the notice, and only organizers see a match", async t => {
  const q = await globalThis.__bayfrontDb;
  const { STORAGE_NOTICE: storageNotice } = await import("../lib/notice.ts");
  t.after(() => q("delete from entries where notes = 'Browser check'"));
  const saved = async start => (await q("select id::text, browser_id from entries where notes = 'Browser check' and start_time = $1", [start]))[0];
  const cookieOf = response => response.headers.get("set-cookie")?.split(";")[0];

  assert.equal((await fetch(origin + "/")).headers.get("set-cookie"), null); // Looking at the site sets nothing.
  const first = await sendVisit("07:00", { storageNotice });
  assert.equal(first.status, 201);
  assert.match(first.headers.get("set-cookie"), /^bayfront-browser=[\da-f-]{36}; Max-Age=34560000; Path=\/; SameSite=Lax$/);
  const cookie = cookieOf(first), id = cookie.split("=")[1];
  assert.equal((await saved("07:00")).browser_id, id);

  // Each save keeps the same ID and starts the cookie's 400 days again.
  const again = await sendVisit("07:05", { storageNotice, cookie: "other=1; " + cookie });
  assert.equal(cookieOf(again), cookie);
  assert.equal((await saved("07:05")).browser_id, id);

  // A page opened before the notice changed gets no ID, even in a browser that already has one.
  for (const [start, notice] of [["07:10", undefined], ["07:15", 1], ["07:20", String(storageNotice)]]) {
    const old = await sendVisit(start, { storageNotice: notice, cookie });
    assert.equal(old.status, 201);
    assert.equal(old.headers.get("set-cookie"), null);
    assert.equal((await saved(start)).browser_id, null);
  }

  // Limits: a cleared cookie or another profile looks like a new browser. A damaged cookie is replaced.
  for (const [start, sent] of [["07:25", undefined], ["07:30", "bayfront-browser=not-an-id"]]) {
    const other = await sendVisit(start, { storageNotice, cookie: sent });
    assert.notEqual(cookieOf(other), cookie);
    assert.equal((await saved(start)).browser_id, cookieOf(other).split("=")[1]);
  }

  // A retry after a lost response sends back the ID already stored. Undo removes the stored copy.
  const saveKey = randomUUID();
  const lost = await sendVisit("07:35", { storageNotice, saveKey });
  const retry = await sendVisit("07:35", { storageNotice, saveKey });
  assert.equal(cookieOf(retry), cookieOf(lost));
  assert.equal((await sendVisit("07:35", { saveKey, undo: true })).status, 200);
  assert.equal(await saved("07:35"), undefined);

  const { get, cookie: session } = await organizer("192.0.2.161");
  const { id: one } = await saved("07:00"), { id: two } = await saved("07:05"), { id: none } = await saved("07:10");
  const report = async wanted => (await get("view=reports&id=" + wanted)).rows[0];
  assert.deepEqual((await report(one)).same_browser, { total: 1, ids: [two] });
  assert.deepEqual((await report(two)).same_browser, { total: 1, ids: [one] });
  assert.deepEqual((await report(none)).same_browser, { total: 0, ids: [] });

  // Later saves from the same browser never add an ID to a report sent without one.
  for (const start of ["07:10", "07:15", "07:20"]) assert.equal((await saved(start)).browser_id, null);

  // The ID itself never leaves the database, not even for organizers.
  const pages = await Promise.all([`/api/admin?view=reports&id=${one}`, "/api/export", "/api/days?days=30", "/api/days?format=csv", "/api/coverage"]
    .map(async path => (await fetch(origin + path, { headers: { cookie: session } })).text()));
  for (const page of pages) assert.ok(!page.includes(id));
  assert.doesNotMatch(pages[1], /browser_id/);
  assert.doesNotMatch(pages[2] + pages[3], /browser/);
});

eveningTest("browser IDs expire two years after each report was saved, and IP hashes still after 30 days", async t => {
  const q = await globalThis.__bayfrontDb;
  t.after(() => q("delete from entries where notes = 'Browser check'"));
  const browser = randomUUID();
  // The visit is dated a day before it was saved. The two years count from the save.
  const add = age => q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, notes, ip_hash, browser_id, created_at)
    select (at - interval '1 day')::date, '09:00', '09:30', 4, 0, 0, 'Browser check', 'hash', $1::uuid, at from (select now() - $2::interval as at) as saved
    returning id::text`, [browser, age]).then(([row]) => row.id);
  const expired = await add("2 years 1 minute"), nearly = await add("2 years -10 minutes");
  const month = await add("31 days"), recent = await add("29 days");
  const rows = async () => Object.fromEntries((await q(`select id::text, browser_id is not null as browser, ip_hash is not null as ip, people
    from entries where notes = 'Browser check' and created_at < now() - interval '1 day'`)).map(({ id, ...row }) => [id, row]));

  // An expired ID is never used, even before it is cleared.
  const { get } = await organizer("192.0.2.162");
  const same = async id => (await get("view=reports&id=" + id)).rows[0].same_browser;
  assert.equal((await rows())[expired].browser, true);
  assert.deepEqual(await same(recent), { total: 2, ids: [month, nearly] });
  assert.deepEqual(await same(expired), { total: 0, ids: [] });

  // Opening the site in a new tab clears it. The report and the other IDs stay.
  const visit = randomUUID();
  const opened = await fetch(origin + "/api/visits", {
    method: "POST", headers: { origin, "content-type": "application/json", "fly-client-ip": "192.0.2.163" },
    body: JSON.stringify({ id: visit, qr: false, stage: "open" }),
  });
  assert.equal(opened.status, 204);
  const until = async done => { for (let i = 0; i < 100 && !done(await rows()); i++) await new Promise(resolve => setTimeout(resolve, 20)); };
  await until(now => !now[expired].browser);
  let now = await rows();
  assert.deepEqual([expired, nearly, month, recent].map(id => now[id].browser), [false, true, true, true]);
  assert.equal(now[expired].people, 4);

  // So does saving a report, which also clears IP hashes after 30 days.
  await q("update entries set created_at = created_at - interval '11 minutes' where id = $1", [nearly]);
  assert.equal((await sendVisit("07:40")).status, 201);
  await until(now => !now[nearly].browser && !now[month].ip);
  now = await rows();
  assert.deepEqual([expired, nearly, month, recent].map(id => now[id].browser), [false, false, true, true]);
  assert.deepEqual([expired, nearly, month, recent].map(id => now[id].ip), [false, false, false, true]);
  await q("delete from site_visits where id = $1", [visit]);
});

test("the IP hash from a failed sign-in is cleared after a day, without another sign-in", async t => {
  const q = await globalThis.__bayfrontDb;
  const visit = randomUUID();
  t.after(async () => {
    await q("delete from organizer_attempts where ip_hash in ('old', 'new')");
    await q("delete from site_visits where id = $1", [visit]);
  });
  await q(`insert into organizer_attempts (ip_hash, started_at, attempts)
    values ('old', now() - interval '25 hours', 1), ('new', now() - interval '23 hours', 1)`);
  const opened = await fetch(origin + "/api/visits", {
    method: "POST", headers: { origin, "content-type": "application/json", "fly-client-ip": "192.0.2.164" },
    body: JSON.stringify({ id: visit, qr: false, stage: "open" }),
  });
  assert.equal(opened.status, 204);
  const left = async () => (await q("select ip_hash from organizer_attempts where ip_hash in ('old', 'new') order by 1")).map(row => row.ip_hash);
  for (let i = 0; i < 100 && (await left()).length > 1; i++) await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(await left(), ["new"]);
});

test("one address can start only so many activity sessions, and sessions already open keep working", async () => {
  const q = await globalThis.__bayfrontDb;
  const { LIMITS } = await import("../lib/park.ts");
  const post = (id, visitor, body = { stage: "open" }) => fetch(origin + "/api/visits", {
    method: "POST", headers: { origin, "content-type": "application/json", "fly-client-ip": visitor },
    body: JSON.stringify({ id, qr: false, ...body }),
  });
  const ids = Array.from({ length: LIMITS.sessionsPerIpPerHour + 15 }, () => randomUUID());
  const statuses = await Promise.all(ids.map(async id => (await post(id, "192.0.2.152")).status));
  assert.equal(statuses.filter(status => status === 204).length, LIMITS.sessionsPerIpPerHour);
  assert.equal(statuses.filter(status => status === 429).length, 15);
  const open = ids[statuses.indexOf(204)];
  const tap = { stage: "actions", actions: [{ action: "past_open", ago: 0 }] };
  assert.equal((await post(open, "192.0.2.152", tap)).status, 204);
  assert.equal((await post(randomUUID(), "192.0.2.152", tap)).status, 429);
  const other = randomUUID();
  assert.equal((await post(other, "192.0.2.153")).status, 204);
  await q("delete from site_visits where id = any($1::uuid[])", [[...ids, other]]);
});

eveningTest("a flood of alerts becomes one notice and resumes later", async t => {
  const q = await globalThis.__bayfrontDb;
  const { LIMITS } = await import("../lib/park.ts");
  const real = globalThis.fetch, mail = [];
  t.mock.method(globalThis, "fetch", (url, options) => {
    if (String(url) !== "https://api.resend.com/emails") return real(url, options);
    mail.push(JSON.parse(options.body));
    return Promise.resolve(new Response("{}"));
  });
  Object.assign(process.env, { RESEND_API_KEY: "test-key", ALERT_EMAIL: "organizer@example.org" });
  t.after(async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.ALERT_EMAIL;
    await q("delete from limit_usage where key like 'alerts-%'");
    await q("delete from feedback where message = 'Flood'");
  });
  await q("delete from limit_usage where key like 'alerts-%'");
  const flood = async (n, visitor) => {
    const responses = await Promise.all(Array.from({ length: n }, (_, i) => real(origin + "/api/feedback", {
      method: "POST", headers: { "content-type": "application/json", "fly-client-ip": `${visitor}${i}` },
      body: JSON.stringify({ category: "Idea", message: "Flood" }),
    })));
    assert.ok(responses.every(response => response.status === 201));
  };
  const settle = async expected => {
    for (let i = 0; i < 150 && mail.length < expected; i++) await new Promise(resolve => setTimeout(resolve, 20));
    await new Promise(resolve => setTimeout(resolve, 300));
    assert.equal(mail.length, expected);
  };
  await flood(LIMITS.alertsPerHour + 8, "198.51.100.");
  await settle(LIMITS.alertsPerHour + 1);
  const notices = () => mail.filter(({ subject }) => subject.startsWith("Email alerts paused"));
  assert.equal(notices().length, 1);
  assert.match(notices()[0].text, /20 alerts in an hour, so alerts are paused until \d+:\d\d [AP]M Pacific time\./);
  // An hour later alerts work again, until the daily limit.
  await q("update limit_usage set started_at = now() - interval '61 minutes' where key = 'alerts-hour'");
  await q("update limit_usage set used = $1 where key = 'alerts-day'", [LIMITS.alertsPerDay - 1]);
  await flood(4, "203.0.113.");
  await settle(LIMITS.alertsPerHour + 3);
  assert.equal(notices().length, 2);
  assert.match(notices()[1].text, /80 alerts in a day.* tomorrow\./);
});

test("sign-in attempts from many addresses share one limit, and signed-in organizers stay in", async () => {
  const q = await globalThis.__bayfrontDb;
  const { LIMITS } = await import("../lib/park.ts");
  await q("delete from limit_usage where key = 'signin'");
  const { get } = await organizer("192.0.2.154");
  const attempt = visitor => fetch(origin + "/api/admin", {
    method: "POST", headers: { origin, "content-type": "application/json", "fly-client-ip": visitor },
    body: JSON.stringify({ password: "wrong" }),
  });
  await q("update limit_usage set used = $1 where key = 'signin'", [LIMITS.signInsPer15Minutes - 2]);
  const statuses = await Promise.all([1, 2, 3, 4, 5].map(async i => (await attempt("192.0.2.16" + i)).status));
  assert.deepEqual(statuses.sort(), [401, 401, 429, 429, 429]);
  assert.equal((await get("view=overview")).access, "granted");
  await q("update limit_usage set started_at = now() - interval '16 minutes' where key = 'signin'");
  assert.equal((await attempt("192.0.2.166")).status, 401);
  await q("delete from limit_usage where key = 'signin'");
});

test("Vercel never hashes addresses with the public fallback salt", () => {
  // The module runs only on the server, so load it the way the server does.
  const hash = env => spawnSync(process.execPath, ["--conditions=react-server", "--input-type=module", "-e", `
    import { ipHashFor } from "./lib/submission.ts";
    const ip = "192.0.2.1";
    console.log(ipHashFor(new Request("http://localhost", { headers: { "x-vercel-forwarded-for": ip, "x-forwarded-for": ip } })));`],
  { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
  for (const env of [{}, { VERCEL: "1", IP_SALT: "secret" }]) assert.match(hash(env).stdout, /^[a-f0-9]{32}\n$/);
  for (const env of [{ VERCEL: "1" }, { VERCEL: "1", IP_SALT: "" }]) {
    const { status, stderr } = hash(env);
    assert.notEqual(status, 0);
    assert.match(stderr, /Configure IP_SALT/);
  }
});

// A photo as a phone saves it, with the given dates and a location.
const datedPhoto = async (original, edited = "2026:06:15 09:00:00") => new Blob([await sharp({
  create: { width: 40, height: 30, channels: 3, background: "#0a0" } }).withExifMerge({
  IFD0: { DateTime: edited }, ...(original && { IFD2: { DateTimeOriginal: original } }),
  IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 50/1 1/1" },
}).jpeg().toBuffer()], { type: "image/jpeg" });

test("the date a photo was taken is read from the file, and nothing else is", async () => {
  const { photoTakenAt, photoOrigin } = await import("../lib/photo-date.ts");
  const read = async blob => photoTakenAt(await blob.arrayBuffer());
  const dated = await datedPhoto("2024:02:29 14:03:59");
  assert.equal(await read(dated), "2024-02-29T14:03");
  // An edit date is not the date the photo was taken.
  assert.equal(await read(await datedPhoto(null)), null);
  for (const wrong of ["0000:00:00 00:00:00", "2026:02:30 10:00:00", "    :  :     :  :  "])
    assert.equal(await read(await datedPhoto(wrong)), null, wrong);
  // HEIC files hold the same block, after other bytes that can look like its start.
  const bytes = Buffer.from(await dated.arrayBuffer());
  const block = bytes.subarray(bytes.indexOf("Exif\0\0"));
  assert.equal(await read(new Blob(["....ftypheicExif....Exif\0\0junk", block])), "2024-02-29T14:03");
  // Files that are cut short, empty or plain never throw.
  for (let n = 0; n < 200; n += 7) assert.equal(await read(new Blob([block.subarray(0, n)])), null);
  assert.equal(await read(new Blob(["not a photo"])), null);
  // Some cameras write numbers in the other byte order.
  const big = Buffer.alloc(64);
  big.write("Exif\0\0MM\0*", 0, "latin1");
  const at = 6;
  big.writeUInt32BE(8, at + 4);
  big.writeUInt16BE(1, at + 8); big.writeUInt16BE(0x8769, at + 10); big.writeUInt32BE(22, at + 18);
  big.writeUInt16BE(1, at + 22); big.writeUInt16BE(0x9003, at + 24); big.writeUInt32BE(38, at + 32);
  big.write("2025:12:31 23:59:10", at + 38, "latin1");
  assert.equal(await read(new Blob([big])), "2025-12-31T23:59");

  assert.deepEqual(photoOrigin({ source: "camera", takenAt: "2026-06-15T14:03", lat: 37 }), { source: "camera", takenAt: "2026-06-15T14:03" });
  for (const bad of [undefined, null, 7, "camera", { source: "other", takenAt: "yesterday" }, { source: ["camera"], takenAt: "2026-02-30T10:00" }])
    assert.deepEqual(photoOrigin(bad), { source: null, takenAt: null });
});

eveningTest("photo dates are kept only under the notice, only for organizers, and flag an older photo", async t => {
  const q = await globalThis.__bayfrontDb;
  t.after(() => q("delete from entries where notes = 'Photo dates'"));
  const { addDays } = await import("../lib/park.ts");
  const before = addDays(date, -1) + "T23:59", during = date + "T00:00";
  const send = async (start, photoOrigins, extra = {}) => {
    const form = new FormData();
    form.set("entry", JSON.stringify({ date, start, end: "07:45", people: 2, peopleWithDogs: 0, dogs: 0, notes: "Photo dates",
      storageNotice: 3, sharePhotos: true, photoOrigins, ...extra }));
    for (let i = 0; i < 2; i++) form.append("photo", await datedPhoto("2020:01:01 10:00:00"), "photo.jpg");
    return fetch(origin + "/api/entries", { method: "POST", body: form, headers: { "fly-client-ip": "192.0.2.171" } });
  };
  const camera = { source: "camera", takenAt: null };
  assert.equal((await send("07:00", [camera, { source: "library", takenAt: before }])).status, 201);
  assert.equal((await send("07:05", [camera, { source: "library", takenAt: during }])).status, 201);
  // A page that showed the earlier notice still gets its browser ID, but its photos get no details.
  const earlier = await send("07:10", [camera, { source: "library", takenAt: before }], { storageNotice: 2 });
  assert.match(earlier.headers.get("set-cookie"), /^bayfront-browser=/);
  for (const [start, notice] of [["07:15", undefined], ["07:20", "3"]])
    assert.equal((await send(start, [camera, { source: "library", takenAt: before }], { storageNotice: notice })).status, 201);
  // A damaged list never blocks a count.
  assert.equal((await send("07:25", "nonsense")).status, 201);
  // Photos sent again after a lost answer bring their own details.
  const saveKey = randomUUID();
  assert.equal((await send("07:30", [camera, { source: "library", takenAt: before }], { saveKey })).status, 201);
  assert.equal((await send("07:30", [camera, camera], { saveKey, photosChanged: true, attempt: 2 })).status, 200);
  await q("update entries set undo_until = now() where notes = 'Photo dates'");

  const { get, cookie } = await organizer("192.0.2.172");
  const ids = await q("select id::text from entries where notes = 'Photo dates' order by start_time");
  const rows = await Promise.all(ids.map(async ({ id }) => (await get("view=reports&id=" + id)).rows[0]));
  const report = start => rows.find(row => row.start_time === start);
  const none = { source: null, taken_at: null }, noDate = { source: "camera", taken_at: null };
  assert.deepEqual(report("07:00").photo_details, [noDate, { source: "library", taken_at: before }]);
  assert.deepEqual(report("07:05").photo_details, [noDate, { source: "library", taken_at: during }]);
  for (const start of ["07:10", "07:15", "07:20", "07:25"]) assert.deepEqual(report(start).photo_details, [none, none], start);
  assert.deepEqual(report("07:30").photo_details, [noDate, noDate]);
  const flagged = rows.filter(row => row.flags.includes("older_photo")).map(row => row.start_time);
  assert.deepEqual(flagged, ["07:00"]);
  const filtered = await get("view=reports&reportFlag=older_photo");
  assert.deepEqual(filtered.rows.map(row => row.id), [report("07:00").id]);

  // The public never sees a photo's date, its button or the flag, even for a public photo.
  for (const path of ["/api/days?days=30", "/api/days?format=csv"]) {
    const text = await (await fetch(origin + path)).text();
    assert.doesNotMatch(text, /older_photo|taken|camera|library/);
  }
  const csv = await (await fetch(origin + "/api/export", { headers: { cookie } })).text();
  assert.equal(csv.match(/older_photo/g).length, 1);
  await checkCleanPhoto(await fetch(`${origin}/api/export?entry=${report("07:00").id}&photo=2`, { headers: { cookie } }));
});

test("organizer photo review protects originals, including on re-edits, stale saves and hiding", async t => {
  const q = await globalThis.__bayfrontDb;
  const { get, change, cookie } = await organizer("192.0.2.171");
  const before = (await get("view=overview")).totals.pendingPhotos;
  const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
    values ('2016-02-12', '08:30', '08:45', 3, 1, 1) returning id::text`);
  t.after(() => q("delete from entries where id = $1", [id]));
  const one = randomUUID(), two = randomUUID();
  const jpeg = await sharp(randomBytes(240 * 240 * 3), { raw: { width: 240, height: 240, channels: 3 } }).jpeg().toBuffer();
  const thumb = await sharp(jpeg).resize(120).jpeg().toBuffer();
  await q(`insert into entry_photos (entry_id, position, jpeg, thumbnail, public_id)
    values ($1,1,$2,$3,$4),($1,2,$2,$3,$5),($1,3,$2,null,null)`, [id, jpeg, thumb, one, two]);
  const queue = async () => (await get("view=photos")).rows.filter(row => row.entry === id);
  const original = (key, auth = true) => fetch(origin + "/api/admin/photos?id=" + key, { headers: auth ? { cookie } : {} });
  const update = (publicId, circles, token = cookie, site = origin) =>
    change(id, "", { action: "review_photo", publicId, circles }, token, site);
  assert.equal((await get("view=overview")).totals.pendingPhotos, before + 2);
  assert.deepEqual((await queue()).map(p => p.position), [1, 2]);
  assert.equal((await original(one, false)).status, 401);
  assert.equal((await update(one, [], "")).status, 401);
  assert.equal((await update(one, [], cookie, "https://other.invalid")).status, 403);
  for (const circles of [null, [1], [[-1,2,3]], [[12,241,20]], [[1,1,0]], [[1,1,241]], Array(65).fill([2,2,2])])
    assert.equal((await update(one, circles)).status, 400);
  for (const condition of ["excluded=true", "undo_until=now()+interval '1 day'", "notes='##314##'"]) {
    await q("update entries set " + condition + " where id=$1", [id]);
    assert.deepEqual(await queue(), []);
    assert.equal((await original(one)).status, 404);
    assert.equal((await update(one, [])).status, 409);
    await q("update entries set excluded=false,undo_until=null,notes=null where id=$1", [id]);
  }
  assert.equal((await update(two, [])).status, 200);
  assert.equal((await queue())[1].publicId, two);
  assert.equal((await queue())[1].reviewed, true);
  const publicUrl = (key, size = "") => origin + "/api/photos/" + key + size;
  let key = one;
  for (const marks of [[[0, 120, 18]], [[120, 120, 35]]]) {
    const old = key;
    const res = await update(key, marks);
    assert.equal(res.status, 200);
    const { photo: saved } = await res.json();
    assert.deepEqual(saved, (await queue())[0]);
    assert.deepEqual(saved.circles, marks);
    assert.ok(saved.reviewed && saved.blurred);
    key = saved.publicId;
    assert.notEqual(key, old);
    assert.equal((await update(old, marks)).status, 409);
    assert.equal((await update(key, [])).status, 409);
    const source = await original(key);
    assert.match(source.headers.get("cache-control"), /private, no-store/);
    assert.deepEqual(Buffer.from(await source.arrayBuffer()), jpeg);
    for (const size of ["", "?thumb"]) {
      assert.equal((await fetch(publicUrl(old, size), { headers: { "if-none-match": '"' + old + '"' } })).status, 404);
      const current = await fetch(publicUrl(key, size));
      const bytes = Buffer.from(await current.arrayBuffer());
      assert.equal((await sharp(bytes).metadata()).width, 240);
      assert.notDeepEqual(bytes, jpeg);
      const stored = await fetch(origin + "/api/export?entry=" + id + "&photo=1" + (size ? "&thumb" : ""), { headers: { cookie } });
      assert.deepEqual(Buffer.from(await stored.arrayBuffer()), size ? thumb : jpeg);
    }
  }
  assert.equal((await get("view=overview")).totals.pendingPhotos, before);
  assert.equal((await change(id, "hide_photos")).status, 200);
  assert.deepEqual(await queue(), []);
  assert.equal((await update(key, [[1,2,3]])).status, 409);
  assert.equal((await original(key)).status, 404);
});

test("a circle fully covers its core, fades outward by 55% and respects neighboring cores", async () => {
  const { blurPhoto } = await import("../lib/photo-blur.ts");
  const source = new Uint8ClampedArray(80 * 80 * 4);
  const index = (x, y) => (80 * y + x) * 4;
  for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) {
    const i = index(x, y);
    source[i] = (x + y) % 2 ? 255 : 0;
    source[i + 3] = 255;
  }
  const first = [40.5, 40.5, 10];
  const result = blurPhoto(source, 80, 80, [first]);
  assert.ok(result[index(50,40)] > 100 && result[index(50,40)] < 155);
  // These checkerboard pixels all start black. The fade weakens toward the outside.
  assert.ok(result[index(50,40)] > result[index(52,40)]);
  assert.ok(result[index(52,40)] > result[index(54,40)] && result[index(54,40)] > 0);
  assert.equal(result[index(56,40)], source[index(56,40)]);
  const both = blurPhoto(source, 80, 80, [first, [58.5, 40.5, 6], [0, 0, 6]]);
  assert.equal(both[index(50,40)], result[index(50,40)]);
  assert.ok(both[0] > 0);
  assert.equal(source[0], 0);
});

eveningTest("Paw parade counts each real submission once, including a report with multiple photos", async () => {
  const q = await globalThis.__bayfrontDb;
  const { TEST_VISIT_MARKER } = await import("../lib/park.ts");
  const entry = { date, start: "08:00", end: "08:30", people: 3, peopleWithDogs: 1, dogs: 2 };
  const post = async (fields, photos = 0) => {
    const body = JSON.stringify({ ...entry, ...fields });
    const data = new FormData();
    data.set("entry", body);
    for (let i = 0; i < photos; i++) data.append("photo", photo, "test.jpg");
    const res = await fetch(origin + "/api/entries", {
      method: "POST", body: photos ? data : body, headers: photos ? {} : { "content-type": "application/json" },
    });
    return { status: res.status, ...await res.json() };
  };
  const total = async () => (await q("select count(*)::int as n from entries where not excluded and strpos(coalesce(notes, ''), $1) = 0", [TEST_VISIT_MARKER]))[0].n;
  const seed = n => q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
    select '2010-10-20', '08:00', '08:30', 2, 1, 1 from generate_series(1, $1::int)`, [n]);
  const initial = await total();
  const target = Math.ceil((initial + 2) / 100) * 100;
  await seed(target - 2 - initial);
  await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, excluded)
    values ('2010-10-20','08:00','08:30',2,1,1,true)`);
  assert.equal((await post({ people: 0 })).status, 400);
  assert.deepEqual(await post({ notes: TEST_VISIT_MARKER }), { status: 201, ok: true });
  assert.deepEqual(await post({}), { status: 201, ok: true });
  const saveKey = randomUUID();
  const hundredth = await post({ saveKey }, 2);
  assert.deepEqual(hundredth, { status: 201, ok: true, undoMs: 10000, milestone: target });
  const retry = await post({ saveKey });
  assert.equal(retry.status, 200);
  assert.equal(retry.milestone, undefined);
  assert.equal((await post({ saveKey, undo: true })).status, 200);
  assert.deepEqual(await post({}), { status: 201, ok: true, milestone: target });
  assert.deepEqual(await post({}), { status: 201, ok: true });
  assert.equal(await total(), target + 1);

  await seed(98);
  const same = randomUUID();
  const race = await Promise.all([post({ saveKey: same }), post({ saveKey: same }), post({})]);
  assert.deepEqual(race.map(r => r.status).sort(), [200, 201, 201]);
  assert.deepEqual(race.filter(r => r.milestone).map(r => r.milestone), [target + 100]);
  assert.equal(await total(), target + 101);
  await post({ saveKey: same, undo: true });
});

test("report numbers skip tests and deleted keys, and letters continue past Z", async () => {
  const q = await globalThis.__bayfrontDb;
  const rows = await q(`select test_report_letters(n) as label from unnest(array[1,26,27,52,53,702,703]) n`);
  assert.deepEqual(rows.map(row => row.label), ["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  const real = await q(`select label from report_labels join entries using (id) where label ~ '^[0-9]' order by coalesce(undo_until, created_at), id`);
  assert.deepEqual(real.map(row => row.label), real.map((_, i) => String(i + 1)));
});
