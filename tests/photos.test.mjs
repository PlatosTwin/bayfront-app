// Run after npm run build. Only this test's local server can see the temporary database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import next from "next";
import sharp from "sharp";

const token = randomUUID();
const headers = { authorization: `Bearer ${token}` };
let app, server, dir, origin, date, photo;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "bayfront-photo-test-"));
  Object.assign(process.env, { DATABASE_URL: "", PGLITE_DIR: dir, ADMIN_TOKEN: token });
  app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
  server = createServer(app.getRequestHandler()).listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  date = (await history()).today;
  const bytes = await sharp({ create: { width: 600, height: 400, channels: 3, background: "green" } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer();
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

function save(people, files, sharePhotos) {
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
    ...(files.length ? { body: data } : { body: entry, headers: { "content-type": "application/json" } }),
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
  const meta = await sharp(await image.arrayBuffer()).metadata();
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
    const meta = await sharp(await full.arrayBuffer()).metadata();
    assert.equal(meta.width, i === 0 ? 400 : 500);
    assert.equal(meta.exif, undefined);
    const thumb = await fetch(url + "?thumb");
    assert.equal((await sharp(await thumb.arrayBuffer()).metadata()).width, 240);
  }
  const csv = await (await fetch(origin + "/api/export", { headers })).text();
  assert.match(csv, /photo_count,public_photo_count/);
  assert.match(csv, /"2","2"$/m);
  assert.match(csv, /"1","0"$/m);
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
