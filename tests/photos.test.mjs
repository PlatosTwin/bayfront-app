// Run after npm run build. Only this test's local server can see the temporary database.
import assert from "node:assert/strict";
import { randomUUID, randomBytes, scryptSync } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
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
  if (dir) await rm(dir, { recursive: true, force: true });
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

function save(people, files, sharePhotos, visitor = "192.0.2.1") {
  const entry = JSON.stringify({
    date, start: "08:00", end: "08:30", people, peopleWithDogs: 1, dogs: 1,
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

test("regular visits and private photos have the same public fields", async () => {
  assert.equal((await save(1, [])).status, 201);
  assert.equal((await save(2, [photo])).status, 201);
  assert.equal((await save(3, [photo], "true")).status, 201);
  const result = await history();
  assert.equal(result.days[0].reports, 3);
  for (const row of result.days[0].entries) assert.deepEqual(row.photos, []);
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

test("an explicit opt-in publishes thumbnails and photos in selection order", async () => {
  const second = new Blob([await sharp({ create: {
    width: 500, height: 300, channels: 3, background: "blue",
  } }).jpeg().toBuffer()], { type: "image/jpeg" });
  assert.equal((await save(4, [photo, second], true)).status, 201);
  const row = (await history()).days[0].entries.find(entry => entry.people === 4);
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
  const csv = await (await fetch(origin + "/api/export", { headers })).text();
  assert.match(csv, /photo_count,public_photo_count,is_test/);
  assert.match(csv, /"2","2","false"$/m);
  assert.match(csv, /"1","0","false"$/m);
});

test("failed batches save nothing and a full batch is accepted", async () => {
  const before = (await history()).days[0].reports;
  const corrupt = new Blob([new Uint8Array([255, 216, 255, 0])], { type: "image/jpeg" });
  const large = new Blob([new Uint8Array(380001)], { type: "image/jpeg" });
  for (const files of [[photo, corrupt], [large], Array(11).fill(photo)]) {
    assert.equal((await save(5, files, true)).status, 400);
  }
  assert.equal((await history()).days[0].reports, before);
  assert.equal((await save(6, Array(10).fill(photo), true)).status, 201);
  const row = (await history()).days[0].entries.find(entry => entry.people === 6);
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

test("notes stay private even when photos are public", async () => {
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
  assert.equal(publicData.days[0].entries.find(e => e.start === "09:00").photos.length, 1);
  const csv = await (await fetch(origin + "/api/export", { headers })).text();
  assert.match(csv, /Private park observations/);
});

test("feedback is private, validates messages, and never adds a visit", async () => {
  const before = await history();
  const submit = (category, message, email = "") => fetch(origin + "/api/feedback", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ category, message, email }),
  });
  assert.equal((await submit("Unknown", "Not valid")).status, 400);
  assert.equal((await submit("Issue", "   ")).status, 400);
  assert.equal((await submit("Feedback", "hello", "invalid")).status, 400);
  assert.equal((await submit("Idea", "a".repeat(1501))).status, 400);
  assert.equal((await submit("Idea", "A park idea", "private@example.org")).status, 201);
  assert.equal((await submit("Issue", "=private")).status, 201);
  assert.equal((await submit("Feedback", "Thanks!")).status, 201);
  assert.deepEqual(await history(), before);
  const url = origin + "/api/export?type=feedback";
  assert.equal((await fetch(url)).status, 401);
  const csv = await (await fetch(url, { headers })).text();
  assert.match(csv, /A park idea/);
  assert.match(csv, /"'=private"/);
  assert.doesNotMatch(csv, /Not valid|ip_hash/);
});

function auth(method, pass, cookie = "", site = origin) {
  return fetch(origin + "/api/admin", {
    method,
    headers: { origin: site, cookie, "content-type": "application/json" },
    body: method === "POST" ? JSON.stringify({ password: pass }) : undefined,
  });
}

test("only a current same-site session can read the organizer dashboard, CSVs and attachments", async () => {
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

test("report pages stay bounded and contain every report", async () => {
  // Populate two pages without exceeding the 20 visits per visitor limit.
  for (let i = 0; i < 15; i++) assert.equal((await save(10, [], false, "192.0.2.2")).status, 201);
  const login = await auth("POST", password);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const page = async n => (await (await fetch(origin + "/api/admin?page=" + n, { headers: { cookie } })).json());
  const first = await page(1);
  const second = await page(2);
  assert.equal(first.rows.length, 20);
  assert.equal(first.pages, 2);
  assert.equal(new Set([...first.rows, ...second.rows].map(r => r.id)).size, first.totals.reports);
  await auth("DELETE", null, cookie);
});

test("test visits stay private and labeled in the dashboard, report CSV and photo download", async () => {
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
  const test = data.rows.find(r => r.notes === "phone ##314## camera");
  assert.equal(test.is_test, true);
  assert.equal(test.photos, 1);
  assert.equal(test.shared, 0);
  const image = await get(`/api/export?entry=${test.id}&photo=1`);
  assert.equal(image.status, 200);
  assert.match(image.headers.get("content-disposition"), /bayfront-test-/);
  const csv = await (await get("/api/export")).text();
  assert.equal(csv, await (await fetch(origin + "/api/export", { headers })).text());
  assert.equal(csv.split("\n").filter(line => line.endsWith(',"true"')).length, 2);
  assert.match(csv, /"phone ##314## camera".*"1","0","true"$/m);
  assert.match(csv, /"##314##".*"0","0","true"$/m);
  assert.equal((await submit("314, #314# or ##314#")).status, 201);
  assert.equal((await history()).days[0].reports, before.days[0].reports + 1);
  assert.equal((await dashboard()).totals.tests, 2);
  await auth("DELETE", null, cookie);
});

test("activity counts distinct visits and accepted saves, with private, aggregate-only results", async () => {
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
  assert.equal((await event({ ...qr, padding: "a".repeat(300) }, "open")).status, 400);
  assert.deepEqual(await stats(), []);
  for (const stage of ["open", "start", "start", "open"])
    assert.equal((await event(qr, stage)).status, 204);
  assert.equal((await event(direct, "open")).status, 204);
  assert.equal((await submit(qr, "", 0)).status, 400);
  const abandoned = { day: date, qr: false, visits: 1, started: 0, completed: 0, reports: 0 };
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
  await auth("DELETE", null, cookie);
});

test("a browser visit survives reload, records only the first edit and expires after inactivity", async t => {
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

test("new visits and Now use the last five-minute mark in park time", async () => {
  const { visitTimes } = await import("../lib/park.ts");
  const pad = n => String(n).padStart(2, "0");
  for (let minute = 0; minute < 60; minute++) {
    const rounded = Math.floor(minute / 5) * 5;
    const now = new Date(Date.UTC(2026, 11, 21, 0, minute, 59));
    assert.deepEqual(visitTimes(now), {
      date: "2026-12-20",
      start: rounded < 30 ? `15:${pad(rounded + 30)}` : `16:${pad(rounded - 30)}`,
      end: `16:${pad(rounded)}`,
    });
  }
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
  const submit = (people, peopleWithDogs, dogs, withPhoto = false) => {
    const entry = JSON.stringify({ date, start: "10:00", end: "10:30", people, peopleWithDogs, dogs });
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
  }
  assert.deepEqual(await history(), before);
  assert.equal((await submit(1, 1, 3)).status, 201);
  assert.equal((await submit(4, 0, 0)).status, 201);
  const visits = (await history()).days[0].entries;
  assert.ok(visits.some(v => v.people === 1 && v.peopleWithDogs === 1 && v.dogs === 3));
});
