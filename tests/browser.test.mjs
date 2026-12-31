// Run after npm run build. Opens the built app in Chromium, at phone sizes unless noted.
// Saves are answered here, so these tests never add a report.
import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import next from "next";
import sharp from "sharp";
import { chromium } from "playwright";
import { dailyCoverage } from "../lib/coverage.ts";

const today = "2026-06-15";
const afternoon = new Date("2026-06-15T21:03:00Z"); // 2:03 PM Pacific
const yesterday = {
  date: "2026-06-14", reports: 1, peakPeople: 12, peakPeopleWithDogs: 3, peakDogs: 4,
  entries: [{ reportId: "1", start: "16:00", end: "16:30", hasLocation: false, qualityFlagged: false, photos: [],
    people: 12, peopleWithDogs: 3, dogs: 4 }],
};
const phone = { width: 390, height: 664 };
const conditions = {
  weather: { temperatureF: 61, cloudCoverPercent: 30, windMph: 12, windGustMph: 21, windFrom: "WNW", rain1hIn: 0.01, rain12hIn: 0.02, rain24hIn: 0.05,
    hour: "2026-06-14 16:00" },
  sunrise: "05:47", sunset: "20:34", marsLightSeconds: 1034,
};
let app, server, dir, origin, browser;
// The server collects weather after a page opens. No test reaches the real service.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) =>
  /^https:\/\/noaa-/.test(url) ? new Response(null, { status: 404 }) : realFetch(url, options);

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "bayfront-browser-test-"));
  const salt = "0".repeat(32);
  const hash = scryptSync("organizer", salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }).toString("hex");
  Object.assign(process.env, { DATABASE_URL: "", PGLITE_DIR: dir, RESEND_API_KEY: "", ALERT_EMAIL: "",
    ORGANIZER_PASSWORD_HASH: `${salt}:${hash}` });
  app = next({ dev: false, hostname: "127.0.0.1" });
  await app.prepare();
  server = createServer(app.getRequestHandler()).listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  await app?.close();
  await globalThis.__bayfrontLocalDb?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
  // A timer left running keeps the finished tests open.
  assert.ok(!process.getActiveResourcesInfo().includes("Timeout"), "a timer is still running");
});

// iPhone browsers don't focus a tapped button. The nearest focusable area around it gets focus.
function focusLikeIPhone() {
  document.addEventListener("mousedown", event => {
    const button = event.target.closest("button");
    if (!button) return;
    event.preventDefault();
    button.parentElement.closest("[tabindex], main")?.focus({ preventScroll: true });
  }, true);
}

// Answer "allow" or "deny", or leave the prompt open with "ignore".
function fakeLocation(answer) {
  window.locationRequests = 0;
  Object.defineProperty(navigator, "geolocation", { value: {
    getCurrentPosition(found, failed) {
      window.locationRequests++;
      if (answer === "allow") found({ coords: { latitude: 37.8931, longitude: -122.5207, accuracy: 9 } });
      if (answer === "deny") failed({ code: 1 });
    },
  } });
}

async function open(t, { size = phone, textSize = 17, location, shared = false, draft, iPhone = false, view = "", motion = false, mobile = true } = {}) {
  const context = await browser.newContext({ viewport: size, hasTouch: mobile, isMobile: mobile, reducedMotion: motion ? "no-preference" : "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.clock.install({ time: afternoon });
  if (iPhone) await page.addInitScript(focusLikeIPhone);
  if (location) await page.addInitScript(fakeLocation, location);
  await page.addInitScript(([shared, draft]) => {
    if (shared) localStorage.setItem("bayfront-details", JSON.stringify({ location: true }));
    if (draft) sessionStorage.setItem("bayfront-draft", JSON.stringify(draft));
  }, [shared, draft]);
  // Tests change these to fail a request or change its answer.
  const api = { offline: false, coverage: dailyCoverage(today, 14 * 60 + 3, []), days: [yesterday] };
  const answer = json => route => api.offline ? route.abort() : route.fulfill({ json: json(route) });
  await page.route("**/api/coverage", answer(() => api.coverage));
  await page.route("**/api/days?*", answer(() => ({ today, from: "2026-05-17", days: api.days })));
  const saves = [];
  await page.route("**/api/entries", route => {
    saves.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { ok: true, undoMs: 10_000 } });
  });
  await page.goto(`${origin}/${view}`);
  await page.locator(view ? "main .card:visible" : "#people").first().waitFor();
  // iOS sets this unit from the phone's text size.
  await page.addStyleTag({ content: `:root { --type-unit: ${textSize / 17}px !important; }` });
  return { page, api, saves, dialog: page.getByRole("dialog", { name: /^Check/ }), save: page.locator("button.save") };
}

async function count(page, people) {
  await page.locator("#people").fill(String(people));
  await page.locator("#people").blur();
}

const focused = page => page.evaluate(() => {
  const element = document.activeElement;
  return { name: element.id || element.className || element.localName, ring: getComputedStyle(element).outlineStyle !== "none" };
});
const savedHeading = page => page.getByRole("heading", { name: "Count saved" });
const locationRequests = page => page.evaluate(() => window.locationRequests);

describe("the app in a browser", { concurrency: 4 }, () => {
  test("one person needs confirmation and two people don't", async t => {
    const { page, saves, dialog, save } = await open(t);
    await count(page, 1);
    await save.focus();
    await page.keyboard.press("Enter");
    await dialog.getByText("Are you sure you were the only person at the park from 1:30 PM to 2:00 PM?").waitFor();
    assert.equal(await dialog.locator("em").innerText(), "and everyone who passes through while you’re there");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator("#people").inputValue(), "1");
    assert.equal((await focused(page)).name, "btn primary save");
    assert.equal(saves.length, 0);

    await count(page, 2);
    await save.click();
    await savedHeading(page).waitFor();
    assert.equal(saves.length, 1);
  });

  test("many dogs for each person with dogs need one confirmation, even after a failed save", async t => {
    const counts = { people: 14, peopleWithDogs: 1, dogs: 12 };
    const { page, saves, dialog, save } = await open(t, {
      draft: { date: today, start: "13:30", end: "14:00", notes: "", photos: 0, saveKey: null, counts },
    });
    await save.focus();
    await page.keyboard.press("Enter");
    await dialog.getByRole("heading", { name: "Check your visit" }).waitFor();
    assert.deepEqual(await dialog.locator("li p").allInnerTexts(), ["You counted 12 dogs for 1 person with dogs.", "Is that right?"]);
    const edit = dialog.getByRole("button", { name: "Keep editing" });
    // Without a background of its own, a button gets the browser's grey.
    assert.equal(await edit.evaluate(element => getComputedStyle(element).backgroundColor), "rgba(0, 0, 0, 0)");
    await edit.click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator("#dogs").inputValue(), "12");
    assert.equal((await focused(page)).name, "btn primary save");
    assert.equal(saves.length, 0);

    // Lose the connection for one save. The count should stay, and the retry should reuse its key.
    const keys = [];
    await page.route("**/api/entries", route => {
      keys.push(route.request().postDataJSON().saveKey);
      return keys.length === 1 ? route.abort() : route.fallback();
    });
    await save.click();
    await dialog.getByRole("button", { name: "Confirm and save" }).click();
    await page.getByText("We can’t tell if your count was saved.").waitFor();
    assert.equal(await page.locator("#dogs").inputValue(), "12");
    await save.click();
    await dialog.getByRole("button", { name: "Confirm and save" }).click();
    await savedHeading(page).waitFor();
    assert.equal(saves.length, 1);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1]);
    const { people, peopleWithDogs, dogs, confirmed } = saves[0];
    assert.deepEqual({ people, peopleWithDogs, dogs, confirmed }, { ...counts, confirmed: true });
  });

  test("six dogs for each person with dogs save without a question", async t => {
    const { page, saves, save } = await open(t, {
      draft: { date: today, start: "13:30", end: "14:00", notes: "", photos: 0, saveKey: null, counts: { people: 14, peopleWithDogs: 2, dogs: 12 } },
    });
    await save.click();
    await savedHeading(page).waitFor();
    assert.equal(saves.length, 1);
  });

  const threeIssues = {
    date: "2026-06-14", start: "14:00", end: "15:30", notes: "", photos: 0, saveKey: null,
    counts: { people: 1, peopleWithDogs: 1, dogs: 51 },
  };
  for (const [size, textSize] of [
    [phone, 17], [{ width: 320, height: 568 }, 17], [{ width: 320, height: 740 }, 34],
    [{ width: 320, height: 740 }, 53], [{ width: 195, height: 370 }, 17], // The last is a phone at 200% zoom.
  ]) {
    test(`the check screen fits ${size.width}px with ${textSize}pt text and starts at its heading`, async t => {
      const { page, saves, dialog, save } = await open(t, { size, textSize, draft: threeIssues });
      await save.click();
      await dialog.getByRole("heading", { name: "Check 3 things" }).waitFor();
      assert.equal(await dialog.locator("li svg").count(), 3);
      await dialog.getByText("That was a long visit (90 minutes).").waitFor();
      await dialog.getByText("Are you sure you were at the park that long?").waitFor();
      await dialog.getByText("You counted 51 dogs for 1 person with dogs.").waitFor();
      const layout = await dialog.evaluate(element => ({
        scrolled: element.scrollTop,
        overflow: [element, ...element.querySelectorAll("li, li div, li p")].some(part => part.scrollWidth > part.clientWidth),
        page: document.documentElement.scrollWidth - innerWidth,
      }));
      assert.deepEqual(layout, { scrolled: 0, overflow: false, page: 0 });

      for (const name of ["Keep editing", "Confirm and save"]) {
        await page.keyboard.press("Tab");
        const button = await dialog.getByRole("button", { name }).evaluate(element => {
          const { top, bottom, height } = element.getBoundingClientRect();
          return { focused: element === document.activeElement, visible: top >= 0 && bottom <= innerHeight, tall: height >= 44 };
        });
        assert.deepEqual(button, { focused: true, visible: true, tall: true }, name);
      }
      await page.keyboard.press("Enter");
      await savedHeading(page).waitFor();
      assert.equal(saves[0].confirmed, true);
    });
  }

  test("only controls show a focus ring", async t => {
    const { page, dialog, save } = await open(t);
    await count(page, 1);
    // Keyboard use makes the browser show rings. Then leave focus where an iPhone tap would.
    await page.keyboard.press("Tab");
    await page.evaluate(() => {
      document.querySelector("main").focus();
      document.querySelector("button.save").click();
    });
    await dialog.waitFor();
    assert.deepEqual(await focused(page), { name: "review-title", ring: false });
    await dialog.getByRole("button", { name: "Keep editing" }).evaluate(button => button.click());
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(await focused(page), { name: "main", ring: false });
    await save.focus();
    assert.deepEqual(await focused(page), { name: "btn primary save", ring: true });
  });

  for (const input of ["mouse", "touch", "keyboard"]) {
    test(`the focus ring shows only for a keyboard after closing something with a ${input}`, async t => {
      const keyboard = input === "keyboard";
      const button = (page, name) => page.getByRole("button", { name }).first();
      const press = async target => {
        if (keyboard) {
          await target.focus();
          await target.page().keyboard.press("Enter");
        } else await (input === "touch" ? target.tap() : target.click());
      };
      const closed = async (page, name, what) => {
        const state = await page.evaluate(() => {
          const element = document.activeElement;
          const ring = [element, element.closest(".picker")].some(e => e && getComputedStyle(e).outlineStyle !== "none");
          return { name: element.getAttribute("aria-label") || element.innerText, ring };
        });
        assert.match(state.name, name, `focus after ${what}`);
        assert.equal(state.ring, keyboard, `ring after ${what}`);
      };
      const { page, dialog, save } = await open(t);
      const escape = () => page.keyboard.press("Escape");
      if (keyboard) await page.keyboard.press("Tab");

      for (const [opener, close, focus] of [["What we store", "Close", /^What we store/], ["Feedback", "Close feedback", /^\s*Feedback/]]) {
        for (const leave of [() => press(button(page, close)), escape]) {
          await press(page.getByRole("button", { name: opener, exact: true }));
          await page.locator("dialog[open]").waitFor();
          await leave();
          await page.locator("dialog[open]").waitFor({ state: "detached" });
          await closed(page, focus, opener);
        }
      }
      for (const leave of [() => press(button(page, "Done")), () => press(button(page, /^Now/)), escape]) {
        await press(page.locator("button[name=end]"));
        await page.getByRole("dialog", { name: "To time" }).waitFor();
        await leave();
        await page.getByRole("dialog", { name: "To time" }).waitFor({ state: "detached" });
        await closed(page, /To/, "the time picker");
      }
      await count(page, 1);
      for (const leave of [() => press(button(page, "Keep editing")), escape]) {
        await press(save);
        await dialog.waitFor();
        await leave();
        await dialog.waitFor({ state: "hidden" });
        await closed(page, /Save count/, "Check your visit");
      }

      const { page: past } = await open(t, { view: "#past" });
      if (keyboard) await past.keyboard.press("Tab");
      const day = past.locator(".chart button:enabled").first();
      await press(day);
      await press(button(past, "All days"));
      await closed(past, /12 people/, "All days");
      await press(past.locator(".report-review"));
      await past.locator("dialog[open]").waitFor();
      await past.keyboard.press("Escape");
      await past.locator("dialog[open]").waitFor({ state: "detached" });
      await closed(past, /^Flag/, "the flag form");
    });
  }

  test("the focus ring returns with the Tab key, and typing doesn't bring it back", async t => {
    const { page } = await open(t);
    const link = page.getByRole("button", { name: "What we store" });
    await page.getByRole("button", { name: "Visit notes" }).click();
    const notes = page.locator("#visit-notes textarea");
    await notes.pressSequentially("Hi");
    await page.keyboard.press("Enter");
    await link.focus();
    assert.equal((await focused(page)).ring, false);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.deepEqual(await focused(page), { name: "what-we-store", ring: true });
    for (const key of ["PageUp", "ArrowDown"]) {
      await page.locator("button[name=start]").click();
      const wheel = page.locator(".time-wheel:focus");
      const ring = () => wheel.evaluate(element => getComputedStyle(element).outlineStyle !== "none");
      assert.equal(await ring(), false);
      await page.keyboard.press(key);
      assert.equal(await ring(), true, `ring after ${key}`);
      await page.keyboard.press("Escape");
    }
    await page.locator("#people").click();
    assert.equal((await focused(page)).ring, true, "a field being typed in keeps its ring");
    await page.locator("select[name=date]").focus();
    assert.equal(await page.locator(".picker.date").evaluate(e => getComputedStyle(e).outlineStyle), "none");
  });

  for (const iPhone of [true, false]) {
    test(`Now sets the time and the picker closes ${iPhone ? "on an iPhone" : "in other browsers"}`, async t => {
      const { page } = await open(t, { iPhone });
      const from = page.locator("button[name=start]");
      const picker = page.getByRole("dialog", { name: "From time" });
      assert.match(await from.innerText(), /1:30 PM/);
      await from.tap();
      await picker.getByRole("button", { name: /^Now/ }).tap();
      await picker.waitFor({ state: "detached" });
      assert.match(await from.innerText(), /2:00 PM/);

      await from.tap();
      await picker.waitFor();
      await from.tap();
      await picker.waitFor({ state: "detached" });

      await from.tap();
      await picker.waitFor();
      await page.getByText("Mill Valley, California").tap();
      await picker.waitFor({ state: "detached" });
    });
  }

  test("photo guidance and the remembered location stay separate at phone text sizes", async t => {
    for (const [width, textSize] of [[390, 19], [320, 17], [390, 28], [320, 34], [320, 53], [195, 17], [1280, 17]]) {
      const { page } = await open(t, { size: { width, height: 720 }, textSize, shared: true, mobile: width < 600 });
      const card = page.locator(".extras");
      const location = card.locator(".contact:visible");
      await location.waitFor();
      const contact = card.getByRole("button", { name: "Contact & location" });
      if (width === 390 && textSize === 19) {
        await contact.press("Enter");
        await card.locator('input[name="name"]').fill("Pat");
        await contact.tap();
        await location.waitFor();
        const lines = await contact.evaluate(button => {
          const range = document.createRange();
          range.selectNodeContents([...button.childNodes].find(n => n.textContent.includes("Contact")));
          return range.getClientRects().length;
        });
        assert.equal(lines, 1, "leave room for Contact & location and its checkmark");
      }
      if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/spacing-${width}-${textSize}.png` });
      assert.ok(await location.evaluate(el => parseFloat(getComputedStyle(el).borderTopWidth) > 0));
      const tip = card.locator(".photo-guide summary");
      for (const expanded of [false, true]) {
        if (expanded) {
          await tip.press("Enter");
          await card.locator(".photo-guide details p").waitFor();
          // WebKit can break a line early with "pretty" even when Chromium fills it.
          const reflowed = await card.locator("p:visible").evaluateAll(paragraphs =>
            paragraphs.filter(p => getComputedStyle(p).textWrapStyle !== "auto").map(p => p.textContent));
          assert.deepEqual(reflowed, [], "Let each line of help text use the available width");
        }
        const guide = await card.locator(".photo-guide").boundingBox();
        const note = await location.boundingBox();
        assert.ok(note.y >= guide.y + guide.height - 1);
        assert.ok(Math.abs(note.x - guide.x) < 1 && Math.abs(note.width - guide.width) < 1);
        assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth));
        assert.ok((await tip.boundingBox()).height >= 44 && (await contact.boundingBox()).height >= 44);
      }
    }
  });

  test("a remembered location waits for the save", async t => {
    const { page, saves, dialog, save } = await open(t, { location: "allow", shared: true });
    await page.locator(".contact:not([hidden])", { hasText: "We’ll add your location when you save your count." }).waitFor();
    await page.locator("button[name=start]").tap();
    await page.getByRole("button", { name: /^Now/ }).tap();
    await page.getByRole("button", { name: "Last 15 minutes" }).tap();
    await page.getByRole("button", { name: "One more: Total people" }).tap();
    await save.tap();
    await dialog.waitFor();
    assert.equal(await locationRequests(page), 0);
    await dialog.getByRole("button", { name: "Confirm and save" }).tap();
    await savedHeading(page).waitFor();
    assert.equal(await locationRequests(page), 1);
    assert.equal(saves.length, 1);
    assert.deepEqual(saves[0].location, { lat: 37.8931, lng: -122.5207, accuracy: 9 });
    await page.getByText("Location attached").waitFor();
  });

  for (const answer of ["deny", "ignore"]) {
    test(`a count still saves when the location prompt gets the answer "${answer}"`, async t => {
      const { page, saves, save } = await open(t, { location: answer, shared: true });
      await count(page, 3);
      await save.click();
      if (answer === "ignore") {
        await page.getByRole("button", { name: "Getting your location…" }).waitFor();
        assert.equal(saves.length, 0);
        await page.clock.fastForward(15_000);
      }
      await savedHeading(page).waitFor();
      await page.getByText("We saved your count without your location.").waitFor();
      assert.equal(saves.length, 1);
      assert.equal(saves[0].location, null);
      // Saying no is remembered. Missing the prompt is not a no.
      const remembered = await page.evaluate(() => localStorage.getItem("bayfront-details") ?? "");
      assert.equal(remembered.includes('"location":true'), answer === "ignore");
    });
  }

  test("a blocked location explains both iPhone settings, and the count still saves", async t => {
    const { page, saves, save } = await open(t, { location: "deny", size: { width: 320, height: 568 }, textSize: 53 });
    await count(page, 3);
    await page.getByRole("button", { name: /^Contact/ }).click();
    await page.getByRole("switch", { name: "Share current location" }).click();
    const notice = page.locator(".location-notice");
    await notice.getByText("Safari’s setting for this site.").waitFor();
    await notice.getByText("The iPhone’s own setting.").waitFor();
    await notice.getByText("reload the page").waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page scrolls sideways");
    await notice.getByRole("button", { name: "Try again" }).click();
    assert.equal(await locationRequests(page), 2);
    assert.equal(await page.locator("#people").inputValue(), "3");
    await save.click();
    await savedHeading(page).waitFor();
    assert.equal(saves[0].location, null);
  });

  test("a save interrupted by a reload or a lost connection can't add the visit twice", async t => {
    const { page, saves, save } = await open(t, { location: "allow", shared: true });
    const keys = [];
    let interrupt = "reload";
    await page.route("**/api/entries", route => {
      keys.push(route.request().postDataJSON().saveKey);
      if (interrupt === "reload") return; // The answer never arrives.
      return interrupt === "offline" ? route.abort() : route.fallback();
    });
    await count(page, 7);
    const sent = page.waitForRequest("**/api/entries");
    await save.click();
    await sent;
    await page.reload();
    await page.getByText("We kept your unfinished count.").waitFor();
    assert.equal(await page.locator("#people").inputValue(), "7");

    interrupt = "offline";
    await save.click();
    await page.getByText("We can’t tell if your count was saved.").waitFor();
    interrupt = null;
    await save.click();
    await savedHeading(page).waitFor();
    assert.equal(saves.length, 1);
    assert.equal(keys.length, 3);
    assert.deepEqual(new Set(keys), new Set([saves[0].saveKey]));
  });

  test("photo guidance stays visible and links to removal instructions without losing the draft", async t => {
    for (const [width, textSize] of [[320, 17], [320, 28], [320, 34], [320, 53], [195, 17], [1280, 17]]) {
      const { page } = await open(t, { size: { width, height: 640 }, textSize, iPhone: width === 320, mobile: width < 600 });
      const rules = page.getByText("Only share photos you have permission to share.", { exact: false });
      assert.ok(await rules.isVisible());
      assert.match(await rules.innerText(), /Avoid recognizable faces, especially children’s/);
      const tip = page.getByText("How do I remove a public photo?");
      const link = page.getByRole("link", { name: /instructions in What we store/ });
      assert.ok(!(await link.isVisible()));
      const contact = page.getByRole("button", { name: "Contact & location" });
      await contact.click();
      assert.ok((await tip.boundingBox()).y < (await page.locator("#contact-info").boundingBox()).y);
      await contact.click();
      await page.locator('input[type=file][multiple]').setInputFiles("public/icon-192.png");
      const share = page.getByRole("switch", { name: "Make photo public" });
      assert.equal(await share.getAttribute("aria-checked"), "false");
      await share.click();
      assert.match(await page.locator("#share-hint").innerText(), /save a copy/);
      await tip.press("Enter");
      assert.ok((await tip.boundingBox()).height >= 44 && (await link.boundingBox()).height >= 44);
      if (process.env.SHOTS) await page.locator(".extras").screenshot({ path: `${process.env.SHOTS}/photo-guide-${width}-${textSize}.png` });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 320) await link.tap();
      else await link.press("Enter");
      const dialog = page.getByRole("dialog", { name: "What we store" });
      await dialog.waitFor();
      assert.equal((await focused(page)).name, "erase-details");
      assert.ok(await dialog.locator("h3:focus").evaluate(h => {
        const box = h.parentElement.getBoundingClientRect(), top = h.getBoundingClientRect().top;
        return top >= box.top - 1 && top < box.bottom;
      }));
      assert.match(await dialog.innerText(), /make all photos from that visit private/);
      await page.keyboard.press("Escape");
      assert.ok(await link.evaluate(el => el === document.activeElement));
      if (width < 600) await tip.tap();
      else await tip.click();
      assert.ok(await rules.isVisible() && !(await link.isVisible()));
      assert.equal(await share.getAttribute("aria-checked"), "true");
      await page.getByRole("button", { name: "Remove photo 1" }).click();
      assert.ok(await rules.isVisible() && !(await share.isVisible()));
      await page.waitForFunction(() => document.activeElement === document.querySelector(".photo-actions button:last-child"));
    }
  });

  test("photos added again after an interrupted save go to the same report", async t => {
    const { page, save } = await open(t);
    const sent = [];
    let answer = null;
    await page.route("**/api/entries", route => {
      const body = route.request().postDataBuffer().toString("latin1");
      const { saveKey, photosChanged, people } = JSON.parse(body.match(/\{"saveKey".*\}/)[0]);
      sent.push({ saveKey, photosChanged, people });
      if (answer === "offline") return route.abort();
      if (answer) return route.fulfill(answer); // Otherwise the answer never arrives.
    });
    const pixel = { name: "park.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") };
    const addPhoto = async n => {
      await page.locator("input[type=file][multiple]").setInputFiles(pixel);
      await page.getByText(`${n} of 10 photos`).waitFor();
    };
    const next = () => page.waitForRequest("**/api/entries");
    await count(page, 7);
    await addPhoto(1);
    let request = next();
    await save.click();
    await request;
    await page.reload();
    await page.getByText("Please add your photos again.").waitFor();
    await addPhoto(1);
    answer = "offline";
    await save.click();
    await page.getByText("We can’t tell if your count was saved.").waitFor();
    // Sending the same photos once more still says that they changed, as the last try may not have arrived.
    answer = { status: 200, json: { ok: true, undoMs: 0, photos: { count: 1, shared: false } } };
    await save.click();
    await savedHeading(page).waitFor();
    await page.getByText("1 photo saved for organizers only").waitFor();
    assert.deepEqual(sent.map(({ photosChanged }) => photosChanged), [false, true, true]);
    assert.equal(new Set(sent.map(({ saveKey }) => saveKey)).size, 1);
  });

  test("each photo is sent with its date and button, but without the file’s hidden details", async t => {
    const { default: sharp } = await import("sharp");
    const buffer = await sharp({ create: { width: 60, height: 40, channels: 3, background: "#0a0" } }).withExifMerge({
      IFD0: { Artist: "Hidden name" }, IFD2: { DateTimeOriginal: "2026:06:10 08:30:15" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 50/1 1/1" },
    }).jpeg().toBuffer();
    const plain = await sharp(buffer).jpeg().toBuffer();
    const { page, save } = await open(t);
    let body;
    await page.route("**/api/entries", route => {
      body = route.request().postDataBuffer().toString("latin1");
      return route.fulfill({ status: 201, json: { undoMs: 0 } });
    });
    await count(page, 3);
    await page.locator("input[type=file][capture]").setInputFiles({ name: "new.jpg", mimeType: "image/jpeg", buffer: plain });
    await page.getByText("1 of 10 photos").waitFor();
    await page.locator("input[type=file][multiple]").setInputFiles({ name: "old.jpg", mimeType: "image/jpeg", buffer });
    await page.getByText("2 of 10 photos").waitFor();
    await save.click();
    await savedHeading(page).waitFor();
    const entry = JSON.parse(body.match(/\{"saveKey".*\}/)[0]);
    assert.deepEqual(entry.photoOrigins, [{ source: "camera", takenAt: null }, { source: "library", takenAt: "2026-06-10T08:30" }]);
    assert.doesNotMatch(body, /Hidden name|Exif|old\.jpg|2026:06:10/);
  });

  test("changing a count after an interrupted save makes it a new visit", async t => {
    const { page, saves, save } = await open(t);
    await page.route("**/api/entries", route => route.abort(), { times: 1 });
    await count(page, 7);
    const lost = page.waitForRequest("**/api/entries");
    await save.click();
    const first = (await lost).postDataJSON().saveKey;
    await page.getByText("We can’t tell if your count was saved.").waitFor();
    await count(page, 8);
    await save.click();
    await savedHeading(page).waitFor();
    assert.notEqual(saves[0].saveKey, first);
    assert.equal(saves[0].photosChanged, false);
  });

  test("turning location off before saving sends no location", async t => {
    const { page, saves, save } = await open(t, { location: "allow", shared: true });
    await page.getByRole("button", { name: "Contact & location" }).click();
    const share = page.getByRole("switch", { name: "Share current location" });
    assert.equal(await share.getAttribute("aria-checked"), "true");
    await share.click();
    assert.equal(await share.getAttribute("aria-checked"), "false");
    await count(page, 3);
    await save.click();
    await savedHeading(page).waitFor();
    assert.equal(await locationRequests(page), 0);
    assert.equal(saves[0].location, null);
  });

  // The place and height of everything on the page.
  const layout = page => page.evaluate(() => [...document.querySelectorAll("header, header *, .shell *")]
    .filter(element => element.getClientRects().length)
    .map(element => {
      const { top, height } = element.getBoundingClientRect();
      return `${element.localName}.${element.getAttribute("class") ?? ""} ${Math.round(top + scrollY)} ${Math.round(height)}`;
    }));
  async function shrinkAddressBar(page, width, height) {
    await page.setViewportSize({ width, height });
    // The status bar space can appear at the same time.
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 47, topMax: 47 } });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }

  for (const [name, width, short, tall] of [
    ["a small iPhone", 375, 553, 667], ["an iPhone", 390, 664, 797], ["a large iPhone", 430, 739, 882], ["an Android phone", 412, 730, 839],
  ]) {
    test(`the form stays still when the address bar shrinks on ${name}`, async t => {
      const { page } = await open(t, { size: { width, height: short } });
      await page.locator("a.coverage-hint").waitFor();
      const resting = await layout(page);
      await shrinkAddressBar(page, width, tall);
      assert.deepEqual(await layout(page), resting);
    });
  }

  for (const [view, loaded] of [["#coverage", ".coverage-date time"], ["#past", ".day-card"], ["saved", ".visit-receipt"]]) {
    test(`${view} stays still when the address bar shrinks`, async t => {
      const { page, save } = await open(t, { view: view === "saved" ? "" : view });
      if (view === "saved") {
        await count(page, 2);
        await save.click();
        await savedHeading(page).waitFor();
      }
      await page.locator(loaded).first().waitFor();
      await page.waitForFunction(() => !document.querySelector(".skeleton"));
      const resting = await layout(page);
      await shrinkAddressBar(page, 390, 797);
      assert.deepEqual(await layout(page), resting);
    });
  }

  test("the Highest counts card has even spacing", async t => {
    const { page } = await open(t, { view: "#past" });
    const guide = page.getByText("How to interpret these counts");
    await guide.waitFor();
    const space = await page.evaluate(() => {
      const around = (text, box) => {
        const range = document.createRange();
        range.selectNodeContents(text);
        const inner = range.getBoundingClientRect(), outer = box.getBoundingClientRect();
        return { left: inner.left - outer.left, right: outer.right - inner.right, top: inner.top - outer.top, bottom: outer.bottom - inner.bottom };
      };
      const summary = document.querySelector(".chart-guide summary");
      return {
        buttons: [...document.querySelectorAll(".metrics button")].map(button => around(button, button)),
        above: around(summary.firstChild, summary).top,
        below: around(summary.firstChild, summary.closest(".card")).bottom,
      };
    });
    assert.equal(space.buttons.length, 3);
    for (const { left, right } of space.buttons)
      assert.ok(Math.min(left, right) >= 12 && Math.abs(left - right) <= 2, `button text has ${left}px and ${right}px beside it`);
    assert.ok(Math.abs(space.above - space.below) <= 5, `the guide has ${space.above}px above and ${space.below}px below`);
  });

  // Open the From picker at a time. turn() scrolls a wheel by rows, as a finger would.
  async function openWheels(t, start, options) {
    const { page } = await open(t, { ...options, draft: {
      date: today, start, end: "14:00", notes: "", photos: 0, saveKey: null, counts: { people: 2, peopleWithDogs: 0, dogs: 0 },
    } });
    const from = page.locator("button[name=start]");
    await from.tap();
    const wheel = name => page.getByRole("spinbutton", { name, exact: true });
    await wheel("Hour").waitFor();
    return {
      page, wheel,
      turn: (name, rows) => wheel(name).evaluate((element, rows) => {
        element.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "touch", bubbles: true }));
        element.scrollTop += rows * element.firstElementChild.getBoundingClientRect().height;
      }, rows),
      // The button, the bold rows and the rows resting in the middle must all agree.
      shows: async time => {
        await page.waitForFunction(time => {
          const wheels = [...document.querySelectorAll(".time-wheel")];
          const resting = wheels.map(element => element.children[
            Math.round(element.scrollTop / element.firstElementChild.getBoundingClientRect().height)]);
          const [hour, minute, period] = resting.map(row => row.textContent);
          return document.querySelector("button[name=start]").innerText.includes(time)
            && `${hour}:${minute} ${period}` === time && resting.every(row => row.className === "chosen");
        }, time, { timeout: 3000 }).catch(async () => assert.fail(`expected ${time}, got ${(await from.innerText()).replace(/\s+/g, " ")}`));
      },
    };
  }

  test("AM and PM follow the hour wheel in both directions", async t => {
    const { page, turn, shows } = await openWheels(t, "10:00");
    for (const time of ["11:00 AM", "12:00 PM", "1:00 PM"]) { await turn("Hour", 1); await shows(time); }
    for (const time of ["12:00 PM", "11:00 AM"]) { await turn("Hour", -1); await shows(time); }
    // A fast flick can pass whole half days between two scroll events.
    await turn("Hour", 12);
    await shows("11:00 PM");
    await turn("Hour", 1);
    await shows("12:00 AM");
    await turn("Hour", -1);
    await shows("11:00 PM");
    // Near the end of the list the wheel returns to its middle, which must not change the time.
    await turn("Hour", 14);
    await shows("1:00 PM");
    await page.waitForTimeout(400);
    await shows("1:00 PM");
    await turn("Hour", -2);
    await shows("11:00 AM");
    // AM or PM can still be set by hand, and the hour carries on from there.
    await turn("AM or PM", 1);
    await shows("11:00 PM");
    await turn("Hour", 1);
    await shows("12:00 AM");
  });

  test("AM and PM follow the hour from the keyboard", async t => {
    const { page, wheel, shows } = await openWheels(t, "10:00");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await shows("12:00 PM");
    assert.equal(await wheel("Hour").getAttribute("aria-valuetext"), "12 PM");
    await page.keyboard.press("ArrowDown");
    await shows("11:00 AM");
    for (let press = 0; press < 50; press++) await page.keyboard.press("ArrowUp");
    await shows("1:00 PM");
    // Home and End pick 1 and 12 without crossing into the other half of the day.
    await page.keyboard.press("End");
    await shows("12:00 PM");
    await page.keyboard.press("Home");
    await shows("1:00 PM");
    await page.keyboard.press("Escape");
    assert.match(await page.locator("button[name=start]").innerText(), /10:00 AM/);
  });

  test("the AM and PM wheel rolls over once without flickering", async t => {
    const { page, wheel, turn, shows } = await openWheels(t, "11:00", { motion: true });
    await page.evaluate(() => {
      window.frames = [];
      window.rolls = [];
      const wheel = document.querySelector(".time-wheel:last-child");
      wheel.scrollTo = options => {
        window.rolls.push(options);
        Element.prototype.scrollTo.call(wheel, options);
      };
      (function record() {
        window.frames.push([document.querySelector("button[name=start]").innerText.match(/\d+:\d+ .M/)[0], wheel.scrollTop]);
        requestAnimationFrame(record);
      })();
    });
    await turn("Hour", 1);
    await shows("12:00 PM");
    await page.waitForTimeout(400);
    const frames = await page.evaluate(() => window.frames);
    assert.deepEqual([...new Set(frames.map(([time]) => time))], ["11:00 AM", "12:00 PM"]);
    const tops = frames.map(([, top]) => top);
    assert.ok(tops.every((top, index) => !index || top >= tops[index - 1]), `the wheel went back: ${tops}`);
    const end = tops.at(-1);
    assert.ok(end > 0, "the wheel should reach PM");
    // The roll lasts a few frames, and a busy computer can miss them all. Check what the app asked for instead.
    assert.deepEqual(await page.evaluate(() => window.rolls), [{ top: end, behavior: "smooth" }], "the wheel should roll once, not jump");
    // Turning back partway through the roll must not leave the wheels disagreeing.
    await turn("Hour", -1);
    await page.waitForTimeout(60);
    await turn("Hour", 1);
    await page.waitForTimeout(60);
    await turn("Hour", -1);
    await shows("11:00 AM");
    await page.waitForTimeout(400);
    await shows("11:00 AM");
    // Setting it by hand during the roll wins.
    await turn("Hour", 1);
    await page.waitForTimeout(60);
    await wheel("AM or PM").getByText("AM", { exact: true }).dispatchEvent("click");
    await page.waitForTimeout(400);
    await shows("12:00 AM");
  });

  test("a late scroll from the roll can't undo AM or PM picked by hand", async t => {
    const { page, turn, shows } = await openWheels(t, "11:00", { motion: true });
    await turn("Hour", 1);
    await shows("12:00 PM");
    // When the page pauses mid-roll, the browser can finish the roll after the tap.
    await page.evaluate(() => {
      const wheel = document.querySelector(".time-wheel:last-child");
      const pm = wheel.scrollTop;
      wheel.firstElementChild.click();
      wheel.scrollTop = pm;
    });
    await page.waitForTimeout(400);
    await shows("12:00 AM");
    // Turning the wheel by hand still works afterwards.
    await turn("AM or PM", 1);
    await shows("12:00 PM");
  });

  test("open time pickers stay inside the page on phones", async t => {
    for (const [width, textSize] of [[320, 17], [320, 53], [390, 17], [390, 34]]) {
      const { page } = await open(t, { size: { width, height: 664 }, textSize });
      for (const name of ["start", "end"]) {
        await page.locator(`button[name=${name}]`).tap();
        const box = await page.locator(".time-panel").boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= width, `${name} runs from ${box.x} to ${box.x + box.width} at ${width}px and ${textSize}pt`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `page width with ${name} open`);
        await page.keyboard.press("Escape");
      }
    }
  });

  test("an open time picker follows a rotation but not the address bar", async t => {
    const { page } = await open(t, { size: { width: 390, height: 500 } });
    await page.locator("button[name=start]").tap();
    const picker = page.getByRole("dialog", { name: "From time" });
    await picker.waitFor();
    const top = () => picker.evaluate(element => Math.round(element.getBoundingClientRect().top));
    await picker.evaluate(element => scrollBy(0, element.getBoundingClientRect().top + 40));
    assert.equal(await top(), -40, "the picker should start partly out of view");
    await shrinkAddressBar(page, 390, 560);
    assert.equal(await top(), -40);
    await page.setViewportSize({ width: 740, height: 340 });
    await page.waitForFunction(() => {
      const { top } = document.querySelector(".time-panel").getBoundingClientRect();
      return top >= 0 && top < innerHeight;
    });
  });

  const topOf = locator => locator.evaluate(element => Math.round(element.getBoundingClientRect().top + scrollY));
  // Ask for fresh data, as coming back to the tab does.
  const refresh = async (page, path) => {
    const settled = Promise.race([page.waitForResponse(path), page.waitForEvent("requestfailed")]);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await settled;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  // Enough days to scroll through.
  const manyDays = Array.from({ length: 20 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 5, 14 - i)).toISOString().slice(0, 10);
    return { ...yesterday, date, entries: [{ ...yesterday.entries[0], reportId: String(i + 1) }] };
  });

  test("Past Days keeps its choices and an open flag form when Undo ends", async t => {
    const { page, save } = await open(t);
    await count(page, 2);
    await save.click();
    await savedHeading(page).waitFor();
    await page.getByRole("link", { name: "See past days" }).click();
    await page.getByRole("button", { name: "Dogs", exact: true }).click();
    await page.locator(".chart button:enabled").click();
    await page.getByRole("button", { name: "Flag", exact: true }).click();
    const message = page.getByLabel("What do you think is wrong with this report?");
    await message.fill("This looks too high");
    const refreshed = page.waitForResponse("**/api/days?days=30");
    await page.clock.fastForward(11_000);
    await refreshed;
    await page.waitForTimeout(100);
    assert.equal(await message.inputValue(), "This looks too high");
    assert.equal(await page.locator(".metrics [aria-pressed=true]").innerText(), "Dogs");
    assert.equal(await page.locator(".chart [aria-pressed=true]").count(), 1);
  });

  for (const [size, textSize] of [[phone, 17], [{ width: 320, height: 568 }, 17], [phone, 28]]) {
    test(`the counters stay put when coverage fails, recovers or ends at ${size.width}px and ${textSize}pt`, async t => {
      const { page, api } = await open(t, { size, textSize });
      const hint = page.locator("a.coverage-hint");
      await hint.getByText("No reports yet for 2–3 PM").waitFor();
      const top = await topOf(page.locator("#people"));
      api.offline = true;
      await refresh(page, "**/api/coverage");
      assert.equal(await topOf(page.locator("#people")), top, "after a failed refresh");
      api.offline = false;
      api.coverage = dailyCoverage(today, 18 * 60, []);
      await refresh(page, "**/api/coverage");
      assert.equal(await topOf(page.locator("#people")), top, "after 6 PM");
    });
  }

  test("the counters stay put when coverage never loads", async t => {
    const { page, api } = await open(t, { view: "#coverage" });
    const top = await (async () => {
      await page.locator(".tabs a").first().click();
      await page.locator("a.coverage-hint").waitFor();
      return topOf(page.locator("#people"));
    })();
    api.offline = true;
    await page.reload();
    await page.locator("#people").waitFor();
    await page.waitForFunction(() => !document.querySelector(".coverage-hint-loading"));
    await page.locator(".tabs a").first().click();
    assert.equal(await topOf(page.locator("#people")), top);
  });

  test("choosing another date leaves the counters in place", async t => {
    const { page } = await open(t);
    await page.locator("a.coverage-hint").waitFor();
    const top = await topOf(page.locator("#people"));
    for (const day of ["2026-06-14", "2026-06-13", today]) {
      await page.locator("select[name=date]").selectOption(day);
      assert.equal(await topOf(page.locator("#people")), top, day);
    }
    await page.locator("select[name=date]").selectOption("2026-06-14");
    assert.equal(await page.getByRole("button", { name: "Last 30 minutes" }).count(), 0);
  });

  test("the saved screen is never drawn at the form's scroll position", async t => {
    const { page, save } = await open(t);
    await count(page, 2);
    await page.evaluate(() => {
      scrollTo(0, 9999);
      // Runs after React changes the page and before the browser draws it.
      new MutationObserver((_, observer) => {
        const receipt = document.querySelector(".visit-receipt");
        if (!receipt) return;
        window.firstTop = Math.round(receipt.getBoundingClientRect().top);
        observer.disconnect();
      }).observe(document.querySelector("main"), { childList: true, subtree: true });
    });
    await save.click();
    await savedHeading(page).waitFor();
    await page.waitForFunction(() => window.firstTop !== undefined);
    assert.ok(await page.evaluate(() => window.firstTop) >= 0, "the receipt first appeared cut off at the top");
  });

  for (const [width, textSize] of [[390, 17], [320, 17], [320, 28], [320, 34], [320, 53], [195, 17], [1024, 17]]) {
    test(`Paw parade receipt at ${width}px and ${textSize}pt`, async t => {
      const motion = width === 390;
      const { page, save } = await open(t, { size: { width, height: 740 }, textSize, motion, mobile: width < 600 });
      await page.route("**/api/entries", route => route.fulfill({ status: 201, json: { ok: true, undoMs: 10000, milestone: 1000 } }), { times: 1 });
      await count(page, 2);
      await save.focus();
      await page.keyboard.press("Enter");
      const heading = savedHeading(page);
      await heading.waitFor();
      assert.ok(await heading.evaluate(el => el === document.activeElement));
      assert.equal(await heading.getAttribute("aria-describedby"), "report-milestone");
      assert.equal(await page.locator("#report-milestone").textContent(), "That was our 1,000th report! Keep it up.");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const confetti = page.locator(".paw-confetti");
      if (motion) {
        await confetti.waitFor();
        assert.equal(await confetti.evaluate(el => getComputedStyle(el).pointerEvents), "none");
        await page.clock.fastForward(3000);
        await confetti.waitFor({ state: "detached" });
      } else assert.equal(await confetti.count(), 0);
      for (const label of ["See past days", "See today’s coverage", "Undo"]) {
        await page.keyboard.press("Tab");
        const target = page.getByRole(label === "Undo" ? "button" : "link", { name: label });
        assert.ok(await target.evaluate(el => el === document.activeElement && el.offsetHeight >= 44), label);
        assert.ok((await focused(page)).ring);
      }
      await page.keyboard.press("Enter");
      await save.waitFor();
      assert.equal(await page.locator("#people").inputValue(), "2");
      await save.click();
      await heading.waitFor();
      assert.equal(await page.locator("#report-milestone, .paw-confetti").count(), 0);
    });
  }

  for (const [size, textSize] of [[phone, 17], [{ width: 320, height: 740 }, 34]]) {
    test(`buttons on the saved screen stay put at ${size.width}px and ${textSize}pt`, async t => {
      const { page, api, save } = await open(t, { size, textSize });
      // Hold the coverage answer until the screen is up.
      let release;
      const held = new Promise(resolve => { release = resolve; });
      const earlier = { ...yesterday, date: today, entries: [{ ...yesterday.entries[0], start: "13:05", end: "13:20" }] };
      api.days = [earlier];
      await page.route("**/api/days?days=1", async route => { await held; await route.fallback(); });
      await count(page, 2);
      await save.click();
      await savedHeading(page).waitFor();
      const undo = page.getByRole("button", { name: "Undo" }), feedback = page.getByRole("button", { name: "Leave feedback" });
      const coverage = page.getByRole("link", { name: "See today’s coverage" }), footer = page.getByRole("button", { name: "What we store" });
      const places = async () => [await topOf(savedHeading(page)), await topOf(coverage), await topOf(footer)];
      const before = await places(), undoTop = await topOf(undo);
      release();
      await page.getByText("1–2 PM is now covered").or(page.getByText("1–2 PM is covered")).waitFor();
      assert.deepEqual([...await places(), await topOf(undo)], [...before, undoTop], "when coverage arrives");
      // A tap elsewhere used to leave a small Undo in a large empty space.
      await savedHeading(page).click();
      assert.equal(await topOf(undo), undoTop, "after a tap elsewhere");
      assert.ok(await page.locator(".save-toast").isVisible(), "a tap elsewhere hid the Undo message");
      assert.equal(await feedback.count(), 0, "feedback waits for Undo to end");
      await page.clock.fastForward(11_000);
      await feedback.waitFor();
      assert.equal(await undo.count(), 0);
      assert.deepEqual(await places(), before, "when Undo ends");
      const gap = await topOf(page.getByText("How have you liked using this web app?")) - await topOf(coverage)
        - (await coverage.boundingBox()).height;
      assert.ok(gap < 60, `Undo left a ${Math.round(gap)}px gap`);
    });
  }

  for (const [time, hour, visit] of [["2026-06-15T14:15:00Z", 7, "7–8 AM"], ["2026-06-16T00:15:00Z", 17, "5–6 PM"]]) {
    test(`coverage includes ${visit} on the form, on Coverage and after saving`, async t => {
      const { page, api, save } = await open(t);
      api.coverage = dailyCoverage(today, hour * 60 + 15, []);
      await page.clock.setSystemTime(new Date(time));
      await page.reload();
      await page.locator("a.coverage-hint").getByText(`No reports yet for ${visit}`).click();
      await page.locator(".coverage-board li[aria-current]").getByText(`${visit} · Now`).waitFor();
      await page.locator(".tabs a").first().click();
      await page.getByRole("button", { name: "15 min" }).click();
      await count(page, 2);
      await save.click();
      await page.getByText(`${visit} is now covered`).waitFor();
    });
  }

  test("focus moves to the heading if Undo ends while its button has focus", async t => {
    const { page, save } = await open(t);
    await count(page, 2);
    await save.click();
    await page.getByRole("button", { name: "Undo" }).focus();
    await page.clock.fastForward(11_000);
    await page.getByRole("button", { name: "Leave feedback" }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Count saved");
    await page.getByRole("status").getByText("Undo has ended.").waitFor();
  });

  test("a tap meant for Undo doesn't open feedback as Undo ends", async t => {
    const { page, save } = await open(t, { motion: true });
    await count(page, 2);
    await save.click();
    await savedHeading(page).waitFor();
    await page.clock.fastForward(11_000);
    const events = await page.locator(".receipt-feedback:not(.away)").evaluate(async element => {
      const [enter] = element.getAnimations();
      enter.pause();
      const at = time => { enter.currentTime = time; return getComputedStyle(element).pointerEvents; };
      return [at(0), at(300), at(499)];
    });
    assert.deepEqual(events, ["none", "none", "auto"]);
  });

  test("a failed refresh keeps Coverage and Past Days on screen", async t => {
    const { page, api } = await open(t, { view: "#coverage" });
    await page.getByText("No reports").first().waitFor();
    api.offline = true;
    await refresh(page, "**/api/coverage");
    await page.getByText("Couldn’t refresh").waitFor();
    assert.ok(await page.locator(".coverage-board li").count() === 11);

    api.offline = false;
    await page.locator(".tabs a").nth(2).click();
    await page.locator(".day-card").waitFor();
    await page.locator(".tabs a").first().click();
    api.offline = true;
    await page.locator(".tabs a").nth(2).click();
    const retry = page.getByRole("button", { name: "Try again" });
    await retry.waitFor();
    assert.equal(await page.locator(".day-card").count(), 1);
    api.offline = false;
    await retry.click();
    await page.getByText("Highest number in any one report each day").waitFor();
    await retry.waitFor({ state: "detached" });
  });

  test("Back and a reload return to the same place, and a tapped tab starts at the top", async t => {
    const { page, api } = await open(t);
    api.days = manyDays;
    // The app scrolls when the next frame is laid out, just after the cards join the page.
    const place = () => page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(Math.round(scrollY))))));
    const past = page.locator(".tabs a").nth(2);
    await past.evaluate(link => link.click());
    await page.locator(".day-card").nth(19).waitFor();
    assert.equal(await place(), 0);
    await page.evaluate(() => scrollTo(0, 1500));
    await page.waitForTimeout(100);
    await page.reload();
    await page.locator(".day-card").nth(19).waitFor();
    assert.equal(await place(), 1500);
    await page.evaluate(() => document.querySelector(".tabs a").click());
    await page.locator("#people").waitFor();
    assert.equal(await place(), 0);
    await page.goBack();
    await page.locator(".day-card").nth(19).waitFor();
    assert.equal(await place(), 1500);
    // The browser can restore it alone in Chromium. The app must not depend on that.
    assert.equal(await page.evaluate(() => history.scrollRestoration), "manual");
  });

  test("a day whose only count awaits review shows no high", async t => {
    const { page, api } = await open(t);
    const { peakPeople, peakPeopleWithDogs, peakDogs, ...day } = yesterday;
    api.days = [{ ...day, entries: [{ ...day.entries[0], people: 400, awaitingReview: true }] }];
    await page.locator(".tabs a").nth(2).click();
    await page.locator(".day-card").getByText("Awaiting review").waitFor({ state: "attached" });
    const bar = page.getByRole("button", { name: "Jun 14, 1 report, awaiting review" });
    await bar.tap();
    await page.getByText("Awaiting organizer review.").waitFor();
    assert.equal(await page.locator(".chart-card .bar").filter({ hasText: "400" }).count(), 0);
  });

  for (const [width, textSize, flagged] of [[390, 17, true], [390, 17, false], [320, 17, true], [390, 28, true], [390, 53, true], [320, 53, false]]) {
    test(`one button collapses and expands all days at ${width}px and ${textSize}pt ${flagged ? "with" : "without"} the flag line`, async t => {
      const { page, api } = await open(t, { size: { width, height: 664 }, textSize });
      api.days = [14, 13, 12, 11, 10, 9, 8, 7].map((day, i) => ({
        ...yesterday, date: `2026-06-${String(day).padStart(2, "0")}`,
        entries: [{ ...yesterday.entries[0], reportId: String(i), qualityFlagged: flagged && i === 0 }],
      }));
      await page.locator(".tabs a").nth(2).click();
      const all = page.locator(".days-bar button");
      const openDays = () => page.locator(".day-head[aria-expanded=true]").count();
      const place = () => page.evaluate(() => {
        const bar = document.querySelector(".days-bar"), button = bar.querySelector("button");
        const { top, right, width } = button.getBoundingClientRect();
        return { top, right, width, bar: bar.getBoundingClientRect().height, page: document.documentElement.scrollWidth };
      });
      await all.waitFor();
      assert.equal(await page.locator(".flag-legend").count(), flagged ? 1 : 0);
      await all.evaluate(button => window.scrollBy(0, button.getBoundingClientRect().top - 200));
      const before = await place();
      assert.ok(before.right <= width && before.page === width, "the page is wider than the phone");
      const tapHeight = await all.evaluate(button => parseFloat(getComputedStyle(button, "::after").height));
      assert.ok(tapHeight >= 44, `the tap area is ${tapHeight}px tall`);

      // Any open day means there is still something to collapse.
      await page.locator(".day-head").first().evaluate(button => button.click());
      assert.equal(await openDays(), 7);
      await all.focus();
      assert.equal(await all.getAttribute("aria-label"), "Collapse all days");
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Expand all days" }).waitFor();
      assert.equal(await openDays(), 0);
      assert.equal(await page.locator(".days-bar [role=status]").textContent(), "All days collapsed");
      assert.deepEqual(await place(), before);
      assert.ok(await all.evaluate(button => button === document.activeElement));

      await all.tap();
      await page.getByRole("button", { name: "Collapse all days" }).waitFor();
      assert.equal(await openDays(), 8);
      assert.equal(await page.locator(".days-bar [role=status]").textContent(), "All days expanded");
      assert.deepEqual(await place(), before);
    });
  }

  test("a day chosen in the chart starts open, and closed days stay closed afterwards", async t => {
    const { page, api } = await open(t);
    api.days = [yesterday, { ...yesterday, date: "2026-06-13", entries: [{ ...yesterday.entries[0], reportId: "2" }] }];
    await page.locator(".tabs a").nth(2).click();
    await page.getByRole("button", { name: "Collapse all days" }).tap();
    await page.locator("#peak-2026-06-13").tap();
    await page.locator(".day-card.selected .day-head[aria-expanded=true]").waitFor();
    assert.equal(await page.locator(".days-bar").count(), 0);
    await page.getByRole("button", { name: "All days", exact: true }).tap();
    await page.getByRole("button", { name: "Expand all days" }).waitFor();
    assert.equal(await page.locator(".day-head[aria-expanded=false]").count(), 2);
  });

  test("closing the flag form hides the tip and keeps the message", async t => {
    const { page } = await open(t, { view: "#past" });
    const flag = page.getByRole("button", { name: "Flag", exact: true });
    const message = page.getByLabel("What do you think is wrong with this report?");
    await flag.tap();
    await message.fill("Too high");
    await page.getByRole("button", { name: "Close review request" }).tap();
    await message.waitFor({ state: "hidden" });
    assert.equal((await focused(page)).name, "report-review");
    assert.equal(await page.locator("[role=tooltip]:visible").count(), 0);
    await flag.tap();
    assert.equal(await message.inputValue(), "Too high");
    await page.keyboard.press("Escape");
    // A keyboard visitor still gets the tip.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await page.getByText("Ask the organizers to check this report.").waitFor();
  });

  test("each report shows its weather, and the planet gives the distance to Mars by tap, mouse and keyboard", async t => {
    for (const [size, textSize] of [[phone, 17], [{ width: 320, height: 664 }, 28], [{ width: 320, height: 664 }, 53]]) {
      const { page, api } = await open(t, { size, textSize });
      const missing = { ...conditions, weather: { ...conditions.weather, windMph: null, windGustMph: null, windFrom: null, rain1hIn: null, rain12hIn: null, rain24hIn: null } };
      const none = Object.fromEntries(Object.keys(conditions.weather).map(key => [key, null]));
      const entry = (reportId, details) => ({ ...yesterday.entries[0], reportId, ...details });
      api.days = [{ ...yesterday, reports: 3, entries: [entry("1", conditions), entry("2", missing), entry("3", { ...conditions, weather: none })] },
        // The site stops asking for missing weather three days after a visit.
        { ...yesterday, date: "2026-06-11", reports: 4, entries: [entry("4", missing), entry("5", { ...conditions, weather: none }),
          // Gusts can blow when the steady wind rounds to 0.
          entry("6", { ...conditions, weather: { ...conditions.weather, windMph: 0, windFrom: null, windGustMph: 6 } }),
          entry("7", { ...conditions, weather: { ...conditions.weather, windGustMph: null } })] }];
      await page.locator(".tabs a").nth(2).click();
      const rows = page.locator(".entries li");
      const lines = n => rows.nth(n).locator(".conditions > span").evaluateAll(spans => spans.map(span =>
        [...span.querySelectorAll(".piece")].map(piece => piece.textContent).join(" ").replaceAll("\u00a0", " ") || span.textContent));
      const spoken = n => rows.nth(n).locator(".conditions .sr-only").allTextContents();
      await rows.first().waitFor();
      const sun = "Sunrise 5:47 AM · Sunset 8:34 PM";
      assert.deepEqual(await lines(0), ["61°F · Mostly clear · WNW wind 12, gusts 21 mph", "Rain 0.01 in (1 hr) · 0.02 in (12 hr) · 0.05 in (24 hr)", sun]);
      assert.deepEqual(await lines(1), ["61°F · Mostly clear · Wind not in yet", "Rain not in yet", sun]);
      assert.deepEqual(await lines(2), ["Weather not in yet", sun]);
      assert.deepEqual(await lines(3), ["61°F · Mostly clear · Wind not available", "Rain not available", sun]);
      assert.deepEqual(await lines(4), ["Weather not available", sun]);
      // A screen reader gets words in place of the short forms.
      assert.deepEqual(await spoken(0), ["61 degrees Fahrenheit. Mostly clear. Wind 12 miles per hour from the west-northwest, gusts 21 miles per hour.",
        "Rain: 0.01 inches in the last hour, 0.02 inches in the last 12 hours, 0.05 inches in the last 24 hours."]);
      assert.deepEqual(await spoken(1), ["61 degrees Fahrenheit. Mostly clear. Wind not in yet.", "Rain not in yet."]);
      assert.equal((await spoken(5))[0], "61 degrees Fahrenheit. Mostly clear. No steady wind, gusts 6 miles per hour.");
      assert.equal(await rows.first().locator(".conditions [aria-hidden=true] .piece").count(), 7);
      assert.equal((await lines(5))[0], "61°F · Mostly clear · No wind, gusts 6 mph");
      assert.equal((await lines(6))[0], "61°F · Mostly clear · WNW wind 12 mph, gusts not available");

      // Air, rain and sun each start a line of their own, on a phone and on a computer.
      const rowsOf = () => rows.evaluateAll(items => items.map(item => {
        const boxes = [...item.querySelectorAll(".conditions > span")].map(span => span.getBoundingClientRect());
        return boxes.every((box, i) => box.left === boxes[0].left && (!i || box.top >= boxes[i - 1].bottom));
      }));
      assert.deepEqual(await rowsOf(), Array(7).fill(true));
      await page.setViewportSize({ width: 1100, height: 900 });
      assert.deepEqual(await rowsOf(), Array(7).fill(true));
      await page.setViewportSize(size);

      // A long line breaks between readings. Only a reading wider than the card breaks inside.
      assert.deepEqual(await rows.locator(".piece").evaluateAll(pieces => pieces.filter(piece => {
        const { height } = piece.getBoundingClientRect();
        piece.style.whiteSpace = "nowrap";
        const line = piece.getBoundingClientRect();
        piece.style.whiteSpace = "";
        return height > line.height + 1 && line.width <= piece.closest(".conditions").clientWidth;
      }).map(piece => piece.textContent)), []);

      const planet = rows.first().getByRole("button", { name: "Distance to Mars" }), tip = rows.first().getByRole("tooltip");
      const text = "Mars was 1,034 light seconds from Earth halfway through this visit. Light takes about 17 minutes to travel that far.";
      await planet.tap();
      assert.equal(await tip.innerText(), text);
      const box = await tip.boundingBox(), icon = await planet.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= size.width, JSON.stringify(box));
      assert.ok(box.y + box.height <= icon.y + 4, "the tip covers the planet");
      assert.equal(await page.evaluate(() => innerWidth), size.width);
      const target = await planet.evaluate(button => getComputedStyle(button, "::after").width);
      assert.ok(parseFloat(target) >= 44, target);
      await page.keyboard.press("Escape");
      await tip.waitFor({ state: "hidden" });
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await tip.waitFor();
      assert.equal((await focused(page)).ring, true);
      await page.keyboard.press("Tab");
      await tip.waitFor({ state: "hidden" });
      await planet.hover();
      await tip.waitFor();
      await page.mouse.move(0, 0);
      await tip.waitFor({ state: "hidden" });
      assert.equal(await page.getByRole("link", { name: /^(temperature, clouds and wind|rain) \(opens/ }).count(), 2);
    }
  });

  for (const [view, name] of [["#past", "Past Days"], ["#coverage", "Coverage"], ["", "Log a visit"]]) {
    test(`${name} is the marked tab before the app starts`, async t => {
      const context = await browser.newContext({ viewport: phone });
      t.after(() => context.close());
      const page = await context.newPage();
      await page.route("**/*.js", route => route.abort());
      await page.goto(`${origin}/${view}`, { waitUntil: "commit" });
      await page.locator(".foot").waitFor();
      assert.deepEqual((await page.locator(".tabs [aria-current]").allInnerTexts()).map(text => text.trim()), [name]);
      const photo = await page.locator("link[rel=preload][as=image]").evaluateAll(links =>
        links.filter(link => matchMedia(link.media).matches).map(link => link.getAttribute("href")));
      assert.deepEqual(photo, ["/bayfront-park-small.webp"]);
    });
  }

  test("a photo that is ready shows no loading label", async t => {
    const { page, api } = await open(t);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    api.days = [{ ...yesterday, entries: [{ ...yesterday.entries[0], photos: ["a", "b"] }] }];
    await page.route("**/api/photos/*", route => route.fulfill({ path: "public/icon-192.png", contentType: "image/png" }));
    await page.locator(".tabs a").nth(2).click();
    await page.getByRole("button", { name: /^View photo 1/ }).click();
    await page.waitForFunction(() => document.querySelector(".photo-viewer img")?.complete);
    const flashed = await page.evaluate(async () => {
      document.querySelector('[aria-label="Next photo"]').click();
      await new Promise(resolve => setTimeout(resolve, 500));
      let seen = false;
      new MutationObserver(() => {
        seen ||= !!document.querySelector(".photo-viewer .photo-wait")?.checkVisibility({ visibilityProperty: true });
      }).observe(document.querySelector(".photo-viewer"), { childList: true, subtree: true });
      document.querySelector('[aria-label="Previous photo"]').click();
      await new Promise(resolve => setTimeout(resolve, 100));
      return seen;
    });
    assert.equal(flashed, false);
  });

  test("the privacy note and What we store share a line, or wrap without overflowing", async t => {
    for (const [width, textSize, view, oneLine] of [
      [375, 17, "", true], [390, 17, "", true], [390, 17, "#coverage", true], [390, 17, "#past", true], [1280, 17, "", true],
      [320, 17, "", false], [390, 28, "", false], [320, 34, "", false], [320, 53, "", false], [195, 17, "", false],
    ]) {
      const { page } = await open(t, { size: { width, height: 740 }, textSize, view });
      // System fonts differ between computers. Space the text to match Apple’s, using widths from a screenshot of the old layout.
      await page.evaluate(() => {
        for (const [selector, words, weight, size, width] of [
          [".privacy-note", "Notes, contact info, and coordinates stay private.", 400, 13, 297],
          [".what-we-store", "What we store", 600, 14, 96],
        ]) {
          const sample = document.createElement("span");
          sample.textContent = words;
          sample.style.cssText = `position: absolute; white-space: nowrap; font-size: ${size}px; font-weight: ${weight}`;
          document.body.append(sample);
          const spacing = (width - sample.getBoundingClientRect().width) / words.length / size;
          sample.remove();
          document.querySelector(selector).style.letterSpacing = `${spacing}em`;
        }
      });
      const note = await page.locator(".privacy-note").boundingBox();
      const link = await page.getByRole("button", { name: "What we store" }).boundingBox();
      const name = `${width}px at ${textSize}pt ${view}`;
      assert.ok(link.height >= 44, name);
      if (oneLine) {
        assert.ok(Math.abs(note.y + note.height / 2 - link.y - link.height / 2) <= 1, `${name} is not on one line`);
        assert.ok(link.x >= note.x + note.width + 7, `${name} overlaps`);
      } else {
        assert.ok(link.y >= note.y + note.height, `${name} did not wrap below the note`);
        assert.ok(Math.abs(link.x + link.width / 2 - width / 2) <= 1, `${name} is not centered`);
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} scrolls sideways`);
    }
  });

  test("What we store opens by keyboard, fits large text and returns focus", async t => {
    for (const [size, textSize] of [[{ width: 320, height: 640 }, 17], [{ width: 320, height: 640 }, 53], [{ width: 1280, height: 800 }, 17]]) {
      const { page } = await open(t, { size, textSize });
      const link = page.getByRole("button", { name: "What we store" });
      assert.ok((await link.boundingBox()).height >= 44);
      await link.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "What we store" });
      await dialog.waitFor();
      const extra = await dialog.evaluate(element => element.scrollWidth - element.clientWidth);
      assert.ok(extra <= 0, `${extra}px too wide at ${textSize}pt`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/store-${size.width}-${textSize}.png` });
      await page.keyboard.press("Escape");
      assert.equal((await focused(page)).name, "what-we-store");
    }
  });

  test("dragging in a pop-up never moves the page behind it", async t => {
    for (const [name, size] of [["What we store", phone], ["Feedback", phone], ["Feedback", { width: 390, height: 360 }],
      ["photo", phone], ["Check your visit", phone]]) {
      const { page, dialog, save } = await open(t, { size });
      const label = `${name} at ${size.height}px`;
      // iPhones can scroll a page whose overflow is hidden. Imitate that here.
      await page.addStyleTag({ content: "body { overflow: visible !important; }" });
      if (name === "photo") {
        await page.locator("input[type=file]").last().setInputFiles("public/icon-192.png");
        await page.getByRole("button", { name: /^View photo/ }).tap();
      } else if (name === "Check your visit") {
        await count(page, 1);
        await save.tap();
        await dialog.waitFor();
      } else await page.getByRole("button", { name, exact: true }).tap();
      const popup = page.locator("dialog[open]");
      await popup.waitFor();
      const start = await page.evaluate(() => {
        window.scrollTo(0, 150);
        window.places = [];
        window.addEventListener("scroll", () => window.places.push(window.scrollY));
        return window.scrollY;
      });
      assert.ok(start > 100, `${label}: the page should have room to scroll both ways`);
      await page.waitForTimeout(100);
      await page.evaluate(() => { window.places = []; });
      const touch = await page.context().newCDPSession(page);
      const drag = async (x, y, distance) => {
        const send = (type, touchPoints) => touch.send("Input.dispatchTouchEvent", { type, touchPoints });
        await send("touchStart", [{ x, y }]);
        for (let i = 1; i <= 5; i++) await send("touchMove", [{ x, y: y + distance * i / 5 }]);
        await send("touchEnd", []);
        await page.waitForTimeout(60);
      };
      if (name === "Feedback") await page.getByLabel("Message", { exact: true }).evaluate(field => field.focus({ preventScroll: true }));
      const box = await popup.boundingBox();
      const middle = box.y + box.height / 2;
      // Up at the top, down, again during the momentum, the heading and the backdrop.
      for (const [x, y, distance] of [[195, middle, 150], [195, middle, -150], [195, middle, -150], [195, middle, -150],
        [195, middle, 150], [195, middle, 150], [195, middle, 150], [100, box.y + 25, 200], [100, box.y + 25, -60],
        [5, middle, 150], [5, middle, -150]]) await drag(x, y, distance);
      await page.waitForTimeout(200);
      assert.deepEqual(await page.evaluate(() => window.places), [], `${label}: the page moved`);
      await page.keyboard.press("Escape");
      await popup.waitFor({ state: "detached" });
      // Closing a photo returns focus to its button, which can move the page first.
      const closed = await page.evaluate(() => window.scrollY);
      await drag(195, size.height / 2, 100);
      await page.waitForFunction(from => window.scrollY < from, closed);
    }
  });

  test("a form can move while the phone's keyboard is open, but its heading holds the page", async t => {
    const { page } = await open(t);
    await page.getByRole("button", { name: "Feedback", exact: true }).tap();
    await page.locator("dialog[open]").waitFor();
    const held = selector => page.locator(`dialog[open] ${selector}`).first().evaluate(element => {
      const { x, y } = element.getBoundingClientRect();
      const finger = new Touch({ identifier: 1, target: element, clientX: x + 5, clientY: y + 5 });
      const send = type => element.dispatchEvent(new TouchEvent(type, { touches: [finger], bubbles: true, cancelable: true }));
      send("touchstart");
      return !send("touchmove");
    });
    const keyboard = height => page.evaluate(height => {
      Object.defineProperty(visualViewport, "height", { configurable: true, value: innerHeight - height });
      visualViewport.dispatchEvent(new Event("resize"));
    }, height);
    assert.equal(await held("textarea"), true);
    await keyboard(300);
    assert.equal(await held("textarea"), false);
    assert.equal(await held("h2"), true);
    await keyboard(0);
    assert.equal(await held("textarea"), true);
  });

  test("the flag form keeps room to scroll on a sideways phone with the largest text", async t => {
    const { page } = await open(t, { view: "#past", size: { width: 640, height: 360 }, textSize: 53 });
    await page.getByRole("button", { name: "Flag", exact: true }).tap();
    const room = await page.locator("dialog[open] form").evaluate(form => form.clientHeight);
    assert.ok(room >= 150, `only ${room}px to scroll`);
  });

  test("a long pop-up keeps its heading in place and its scroll bar clear of the corners", async t => {
    for (const [size, textSize] of [[phone, 17], [{ width: 320, height: 640 }, 53], [{ width: 1280, height: 800 }, 17]]) {
      const { page } = await open(t, { size, textSize });
      await page.getByRole("button", { name: "What we store" }).click();
      const dialog = page.getByRole("dialog", { name: "What we store" });
      await dialog.waitFor();
      // The arrow keys and Page Down work without pressing Tab first.
      await page.keyboard.press("End");
      const places = await dialog.evaluate(async element => {
        const scroller = [...element.querySelectorAll("*")].find(e =>
          e.scrollHeight > e.clientHeight + 1 && getComputedStyle(e).overflowY === "auto");
        if (!scroller) return null;
        for (let i = 0; i < 300 && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1; i++) await new Promise(requestAnimationFrame);
        const card = element.getBoundingClientRect(), text = scroller.getBoundingClientRect();
        const close = element.querySelector("button").getBoundingClientRect();
        return { top: text.top - card.top, bottom: card.bottom - text.bottom, side: card.right - text.right,
          close: close.top - card.top, last: card.bottom - scroller.lastElementChild.getBoundingClientRect().bottom };
      });
      const name = `${size.width}px at ${textSize}pt`;
      assert.ok(places, `${name}: only the text should scroll`);
      assert.ok(places.top >= 14 && places.bottom >= 12, `${name}: the bar reaches a corner`);
      assert.ok(Math.abs(places.side) <= 1, `${name}: the bar should sit at the card's edge`);
      assert.ok(places.close >= 0 && places.close < 30, `${name}: the close button moved`);
      assert.ok(places.last >= 0, `${name}: the last line is cut off`);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "What we store" }).click();
      await page.getByRole("heading", { name: "Reports you send" }).waitFor();
      assert.equal(await dialog.locator(".dialog-scroll").evaluate(e => e.scrollTop), 0, `${name}: reopening should start at the top`);
    }
  });

  test("the browser ID arrives with a save, survives a reload and goes with Forget", async t => {
    const { STORAGE_NOTICE } = await import("../lib/notice.ts");
    const { browserIdCookie } = await import("../lib/browser-id.ts");
    const { page, saves, save } = await open(t);
    const ids = async () => (await page.context().cookies()).filter(cookie => cookie.name === "bayfront-browser").map(cookie => cookie.value);
    await page.route("**/api/entries", route => {
      saves.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, headers: { "set-cookie": browserIdCookie("11111111-1111-4111-8111-111111111111") }, json: { undoMs: 0 } });
    });
    const forget = page.getByRole("button", { name: "Forget saved contact details, location choice and browser ID" });
    const contact = page.getByRole("button", { name: "Contact & location" });
    await contact.click();
    await page.getByText("This browser remembers your contact details and location choice for next time. Saving a count also gives this browser a random ID.").waitFor();
    assert.equal(await forget.count(), 0);
    assert.deepEqual(await ids(), []);
    await count(page, 2);
    await save.click();
    await savedHeading(page).waitFor();
    assert.equal(saves[0].storageNotice, STORAGE_NOTICE);
    assert.equal((await ids()).length, 1);

    // Someone who left no contact details can still clear the ID, by keyboard.
    await page.reload();
    await contact.click();
    await forget.focus();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/forget.png` });
    await page.keyboard.press("Enter");
    await page.getByText("This browser no longer has your contact details, location choice or browser ID.").waitFor();
    assert.deepEqual(await ids(), []);
    assert.equal(await forget.count(), 0);
    await page.reload();
    await contact.click();
    assert.equal(await forget.count(), 0);
  });

  test("the browser keeps the time of a save only while it can be undone", async t => {
    const { page, save } = await open(t);
    const key = "bayfront-history-refresh";
    const kept = () => page.evaluate(key => localStorage.getItem(key), key);
    const saveVisit = async () => {
      await count(page, 2);
      await save.click();
      await savedHeading(page).waitFor();
      assert.ok(await kept()); // Another tab needs it to show the report on time.
    };
    await saveVisit();
    await page.clock.runFor(10_100);
    assert.equal(await kept(), null);

    // A tab closed in those ten seconds can't clear it. The next page does.
    await page.evaluate(key => localStorage.setItem(key, String(Date.now() - 60_000)), key);
    await page.reload();
    await page.locator("#people").waitFor();
    await page.waitForFunction(key => localStorage.getItem(key) === null, key);

    // A page reloaded during the ten seconds clears it when they end.
    await saveVisit();
    await page.reload();
    await page.locator("#people").waitFor();
    assert.ok(await kept());
    await page.clock.runFor(10_100);
    assert.equal(await kept(), null);

    // A newer save in another tab keeps its own time.
    await saveVisit();
    const newer = await page.evaluate(key => {
      const deadline = String(Number(localStorage.getItem(key)) + 5_000);
      localStorage.setItem(key, deadline);
      return deadline;
    }, key);
    await page.clock.runFor(10_100);
    assert.equal(await kept(), newer);

    // Forget clears it at once, even if the save was in another tab.
    await page.evaluate(key => {
      localStorage.setItem("bayfront-details", JSON.stringify({ name: "Dana" }));
      localStorage.setItem(key, String(Date.now() + 9_000));
    }, key);
    await page.reload();
    await page.getByRole("button", { name: "Contact & location" }).click();
    assert.ok(await kept());
    await page.getByRole("button", { name: /^Forget/ }).click();
    assert.equal(await kept(), null);
  });

  test("Past Days in another tab refreshes when a new save becomes final", async t => {
    const { page } = await open(t);
    await page.evaluate(() => localStorage.setItem("bayfront-history-refresh", String(Date.now() + 6_000)));
    const other = await page.context().newPage();
    await other.clock.install({ time: await page.evaluate(() => Date.now()) });
    let loads = 0;
    await other.route("**/api/days?*", route => {
      loads++;
      return route.fulfill({ json: { today, from: "2026-05-17", days: [yesterday] } });
    });
    const first = other.waitForResponse("**/api/days?*");
    await other.goto(origin + "/#past");
    await first;
    assert.equal(loads, 1);
    const refreshed = other.waitForResponse("**/api/days?*");
    await other.clock.runFor(6_500);
    await refreshed;
    assert.equal(loads, 2);
  });

  test("What we store says what a browser ID means and how long it lasts", async t => {
    const { page } = await open(t);
    await page.getByRole("button", { name: "What we store" }).click();
    const note = (await page.getByRole("dialog", { name: "What we store" }).innerText()).replace(/\s+/g, " ");
    for (const text of ["save the ID with your report", "stands for a browser profile, not a person or device",
      "delete the ID from each report two years after you send that report", "for up to 400 days after your last report",
      "Reports sent before we added browser IDs on December 25, 2026 have no ID"])
      assert.ok(note.includes(text), text);
  });

  test("What we store says that looking at the site is recorded, and where feedback goes", async t => {
    const { page } = await open(t);
    await page.getByRole("button", { name: "What we store" }).click();
    const note = (await page.getByRole("dialog", { name: "What we store" }).innerText()).replace(/\s+/g, " ");
    for (const text of ["each time you use this site, even if you never send anything", "link to your report or message, two years after you used this site",
      "keep the code for about a day after you use this site", "link your report or message to your activity record",
      "with your report or message for about a month", "erase your feedback message and email address",
      "email a copy of your message to an organizer", "called Resend delivers the email", "keeps an unfinished report with its notes",
      "whether that location was inside the park", "date, times and counts of each new report", "The report keeps its counts, notes, photos and photo dates",
      "save the date and time when the photo was taken, if the photo file includes them", "even if you make the photo public",
      "don’t read or save the location stored inside a photo file",
      "loses its exact times, city, browser and device model"])
      assert.ok(note.includes(text), text);
  });

  test("the feedback forms limit their privacy promise to this site", async t => {
    const { page } = await open(t, { view: "#past" });
    await page.getByRole("button", { name: "Flag", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Ask organizers to check a report" });
    await review.waitFor();
    assert.match(await review.innerText(), /On this site, only organizers can read your request\./);
    await page.getByRole("button", { name: "Close review request" }).click();
    await page.locator(".feedback-open").click();
    const feedback = page.getByRole("dialog", { name: "Share feedback" });
    await feedback.waitFor();
    assert.match(await feedback.innerText(), /On this site, only organizers can read your message\./);
  });

  test("the chart guide keeps a space after the count limit", async t => {
    const { page } = await open(t, { view: "#past" });
    await page.getByText("How to interpret these counts").click();
    await page.getByText("Counts over 150 are left out until an organizer approves them.").waitFor();
  });

  test("the sign doesn't promise that a shared location stays private", async t => {
    const { page } = await open(t);
    await page.goto(`${origin}/poster`);
    await page.getByText("Sharing your contact details or location is optional.").waitFor();
    assert.equal(await page.getByText("stay private").count(), 0);
  });

  test("the sign links only to this site", async t => {
    const { page } = await open(t);
    const poster = query => page.goto(`${origin}/poster${query}`);
    for (const url of ["https://example.org/", "//example.org", "javascript:alert(1)", "https://bayfront-app.vercel.app@example.org/"]) {
      await poster("?url=" + encodeURIComponent(url));
      await page.getByText("This sign can only link to Bayfront Park Count.").waitFor();
      assert.equal(await page.locator(".url a").count(), 0);
      assert.equal(await page.getByRole("button", { name: "Print this sign" }).isDisabled(), true);
    }
    for (const [query, href] of [["", `${origin}/#qr`], ["?url=" + encodeURIComponent("https://bayfront-app.vercel.app/#past"), "https://bayfront-app.vercel.app/#past"]]) {
      await poster(query);
      assert.equal(await page.locator(".url a").getAttribute("href"), href);
    }
  });

  test("pages run without loading scripts from other sites", async t => {
    const { page } = await open(t);
    for (const path of ["/", "/admin", "/poster"]) {
      const blocked = [];
      page.removeAllListeners("console");
      page.on("console", message => { if (/Content Security Policy/.test(message.text())) blocked.push(message.text()); });
      await page.goto(origin + path);
      await page.locator("main").waitFor();
      assert.deepEqual(blocked, [], path);
      await page.route("https://scripts.example/**", route => route.fulfill({ contentType: "text/javascript", body: "window.outside = true" }));
      const loaded = await page.evaluate(() => new Promise(resolve => {
        const script = document.createElement("script");
        script.src = "https://scripts.example/x.js";
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.head.append(script);
      }));
      assert.equal(loaded, false, path);
    }
  });

  test("an iPhone can't turn the park's place name into a link before the page starts", async t => {
    const context = await browser.newContext({ viewport: phone, hasTouch: true, isMobile: true });
    t.after(() => context.close());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    // Safari adds the link once the page loads, unless the page turns that off. On a slow phone,
    // that can be before React starts, so add it as soon as the text arrives.
    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        const place = document.querySelector(".park-header p");
        if (!place || !document.querySelector(".tabs")) return;
        observer.disconnect();
        window.linksChecked = true;
        if (document.querySelector('meta[name="format-detection"]')?.content.includes("address=no")) return;
        const link = document.createElement("a");
        link.append(place.lastChild);
        place.append(link);
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    await page.goto(origin);
    await page.locator("#people").waitFor();
    assert.equal(await page.evaluate(() => window.linksChecked), true);
    assert.deepEqual(errors, []);
    const setting = await page.locator('meta[name="format-detection"]').getAttribute("content");
    for (const kind of ["telephone", "date", "address", "email"]) assert.match(setting, new RegExp(`${kind}=no`));
  });

  for (const [view, address, code] of [["#coverage", "/api/coverage", "coverage_load"], ["#past", "/api/days", "past_days_load"]]) {
    test(`reloading ${view} while it loads isn't recorded as a failure`, async t => {
      const context = await browser.newContext({ viewport: phone, hasTouch: true, isMobile: true });
      t.after(() => context.close());
      const page = await context.newPage();
      await page.clock.install({ time: afternoon });
      // Safari fails unfinished requests just before the page goes away. Chromium doesn't.
      await page.addInitScript(address => {
        const realFetch = window.fetch;
        window.fetch = (url, options) => {
          if (String(url) === "/api/diagnostics") {
            const reports = JSON.parse(sessionStorage.getItem("reports") ?? "[]");
            sessionStorage.setItem("reports", JSON.stringify([...reports, JSON.parse(options.body).code]));
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (!String(url).startsWith(address)) return realFetch(url, options);
          return new Promise((_, reject) => {
            window.failLoad = () => reject(new TypeError("Load failed"));
            window.addEventListener("beforeunload", window.failLoad);
          });
        };
      }, address);
      const reports = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("reports") ?? "[]"));
      await page.goto(`${origin}/${view}`);
      await page.waitForFunction(() => window.failLoad);
      await page.reload();
      await page.waitForFunction(() => window.failLoad);
      assert.deepEqual(await reports(), []);
      // A failure while the page stays open still counts.
      await page.evaluate(() => window.failLoad());
      await page.getByRole("button", { name: "Try again" }).waitFor();
      await page.clock.fastForward(5000);
      await page.waitForFunction(() => sessionStorage.getItem("reports"));
      assert.deepEqual(await reports(), [code]);
    });
  }

  test("an error in a page's code gets a label for where it came from, and nothing else", async t => {
    const labels = async (setUp, act) => {
      const context = await browser.newContext({ viewport: phone, hasTouch: true, isMobile: true });
      t.after(() => context.close());
      const page = await context.newPage();
      const sent = [];
      page.on("request", request => {
        if (request.url().endsWith("/api/diagnostics")) sent.push(request.postDataJSON());
      });
      await page.route("**/api/diagnostics", route => route.fulfill({ status: 204 }));
      if (setUp) await setUp(page);
      const first = page.waitForRequest("**/api/diagnostics");
      await page.goto(origin);
      await page.locator("#people").waitFor();
      if (act) await page.evaluate(act);
      await first;
      return sent;
    };
    // Changing the page's text before React starts makes React report an error.
    const starting = await labels(page => page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        const place = document.querySelector(".park-header p");
        if (!place || !document.querySelector(".tabs")) return;
        observer.disconnect();
        const link = document.createElement("a");
        link.append(place.lastChild);
        place.append(link);
      }).observe(document, { childList: true, subtree: true });
    }));
    assert.deepEqual(starting, [{ code: "javascript_start" }]);
    // The page's own code hits a missing browser feature.
    const later = await labels(null, () => {
      HTMLDialogElement.prototype.showModal = undefined;
      document.querySelector(".what-we-store").click();
    });
    assert.deepEqual(later, [{ code: "javascript_later" }]);
    const outside = await labels(null, () => {
      const script = document.createElement("script");
      script.textContent = "throw new Error('private https://bayfront.invalid/_next/')\n//# sourceURL=webkit-masked-url://hidden/";
      document.head.append(script);
    });
    assert.deepEqual(outside, [{ code: "javascript_outside" }]);
  });

  test("What we store explains the counts of problems", async t => {
    const { page } = await open(t);
    await page.getByRole("button", { name: "What we store" }).click();
    const note = (await page.getByRole("dialog", { name: "What we store" }).innerText()).replace(/\s+/g, " ");
    for (const text of ["a daily count of that kind of problem", "one of three labels", "such as a browser extension",
      "don’t save the text of an error message", "delete each daily count after about a month"])
      assert.ok(note.includes(text), text);
  });

  test("opening Feedback on a desktop doesn't shift the page", async t => {
    const desktop = await chromium.launch({ ignoreDefaultArgs: ["--hide-scrollbars"] });
    t.after(() => desktop.close());
    const page = await desktop.newPage({ viewport: { width: 1200, height: 700 } });
    await page.goto(origin);
    await page.locator("#people").waitFor();
    const left = () => page.locator(".shell").evaluate(element => element.getBoundingClientRect().left);
    assert.ok(await page.evaluate(() => innerWidth > document.documentElement.clientWidth), "a scrollbar should take up space");
    const before = await left();
    await page.locator(".feedback-open").click();
    await page.getByRole("dialog", { name: "Share feedback" }).waitFor();
    assert.equal(await left(), before);
  });
});

// These use the real API and this run's temporary database.
describe("Admin on a desktop", () => {
  before(async () => {
    await fetch(origin + "/api/days?days=1");
    const q = await globalThis.__bayfrontDb;
    for (let i = 1; i <= 30; i++) await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, name, email, notes, flags)
      values ((now() at time zone 'America/Los_Angeles')::date - 1, '09:00', '09:30', $1, 1, 1, $2, $3, $4, $5)`,
    [i, i === 7 ? "Dana Ortiz" : null, i === 7 ? "dana@example.org" : null, i === 3 ? "Foggy morning" : null, i > 28 ? ["odd_hour"] : []]);
    for (let i = 1; i <= 5; i++) await q("insert into feedback (category, message) values ('Idea', $1)", [`Message ${i}`]);
  });

  async function reportLabel(id) {
    const q = await globalThis.__bayfrontDb;
    return (await q("select label from report_labels where id = $1", [id]))[0].label;
  }

  async function admin(t, path = "") {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(`${origin}/admin${path}`);
    await page.getByLabel("Password").fill("organizer");
    await page.keyboard.press("Enter");
    await page.locator(".admin-nav").waitFor();
    const section = name => page.locator(".admin-nav button", { hasText: name }).click();
    const matches = text => page.locator(".filters [role=status]", { hasText: text }).waitFor();
    const row = id => page.locator(`.record-row[data-id="${id}"]`);
    return { page, section, matches, row };
  }

  test("the photo picker keeps its caret inset and clear of a two-digit selection", async t => {
    const q = await globalThis.__bayfrontDb;
    const jpeg = await sharp("public/bayfront-park-small.webp").resize(240).jpeg().toBuffer();
    const added = await q(`insert into entry_photos (entry_id, position, jpeg, thumbnail, public_id)
      select id, n, $1, $1, gen_random_uuid() from (select id from entries order by id limit 6) reports
      cross join generate_series(1, 10) n returning entry_id`, [jpeg]);
    t.after(() => q("delete from entry_photos where entry_id = any($1::bigint[])", [added.map(r => r.entry_id)]));
    const { page } = await admin(t, "?view=photos");
    const picker = page.getByRole("combobox", { name: "Jump to photo" });
    await picker.waitFor();
    assert.equal(await picker.locator("option:checked").innerText(), "1 of 60");
    if (process.env.SHOTS) await page.locator(".photo-navigation .photo-group").screenshot({ path: process.env.SHOTS + "/picker.png" });
    await picker.press("Enter");
    await picker.press("Escape");
    assert.ok(await picker.evaluate(el => el === document.activeElement));
    await picker.selectOption("59");
    await page.locator(".photo-navigation p", { hasText: "Photo 10" }).waitFor();
    assert.equal(await picker.locator("option:checked").innerText(), "60 of 60");
    await page.locator(".photo-review canvas").press("Enter");
    assert.equal(await picker.locator("option:checked").innerText(), "60 of 60 •");
    if (process.env.SHOTS) await picker.screenshot({ path: process.env.SHOTS + "/last-photo.png" });
    const style = await picker.evaluate(el => {
      const css = getComputedStyle(el);
      return { icon: css.backgroundImage, position: css.backgroundPositionX, space: parseFloat(css.paddingRight) };
    });
    assert.notEqual(style.icon, "none");
    assert.match(style.position, /12px/);
    assert.ok(style.space >= 32);
    const arrows = page.locator(".photo-navigation button");
    for (const [width, size] of [[320, 17], [320, 28], [320, 34], [320, 53], [195, 17]]) {
      await page.setViewportSize({ width, height: 720 });
      await page.addStyleTag({ content: `:root { --type-unit: ${size / 17}px !important }` });
      assert.equal((await arrows.first().boundingBox()).y, (await arrows.last().boundingBox()).y);
      assert.ok(await picker.evaluate(el => {
        const ctx = document.createElement("canvas").getContext("2d");
        const css = getComputedStyle(el);
        ctx.font = css.font;
        return ctx.measureText(el.selectedOptions[0].text).width <=
          el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      }), width + "/" + size);
      if (process.env.SHOTS) await page.locator(".photo-navigation .photo-group").screenshot({
        path: process.env.SHOTS + "/nav-" + width + "-" + size + ".png",
      });
    }
  });

  test("review public photos by pointer and keyboard, keep drafts and reopen saved circles", async t => {
    const q = await globalThis.__bayfrontDb;
    const [{ id }] = await q("select id from entries order by id limit 1");
    const jpeg = await sharp("public/bayfront-park-small.webp").resize(720,480).jpeg().toBuffer();
    await q(`insert into entry_photos (entry_id, position, jpeg, thumbnail, public_id)
      values ($1,1,$2,$2,gen_random_uuid()), ($1,2,$2,$2,gen_random_uuid())`, [id, jpeg]);
    t.after(() => q("delete from entry_photos where entry_id=$1", [id]));
    const { page, section } = await admin(t);
    await section("Photos");
    const panel = page.locator(".photo-review");
    const button = name => panel.getByRole("button", { name, exact: true });
    const canvas = panel.locator("canvas");
    const circles = panel.locator(".photo-plane circle");
    await canvas.waitFor();
    const { x, y, width, height } = await canvas.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
    await page.mouse.move(x + width * .55, y + height / 2);
    await page.mouse.up();
    await circles.waitFor();
    assert.ok(Math.abs(Number(await circles.getAttribute("r")) - 36) < 2);
    await canvas.press("Enter");
    assert.equal(await circles.count(), 2);
    await button("Undo").click();
    await button("Zoom in").click();
    await button("Fit photo").click();
    await button("Before").click();
    const pixels = () => canvas.evaluate(c => c.toDataURL());
    const original = await pixels();
    await button("After").click();
    await page.waitForFunction(src => document.querySelector(".photo-review canvas").toDataURL() !== src, original);
    await button("Draw").click();
    await page.keyboard.press("ArrowRight");
    await button("Looks good").waitFor();
    await page.keyboard.press("ArrowLeft");
    await circles.waitFor();
    for (const [width, size] of [[1440,17], [320,17], [320,28], [320,34], [320,53], [195,17]]) {
      await page.setViewportSize({width, height: width > 600 ? 900 : 720});
      await page.addStyleTag({content: `:root { --type-unit: ${size/17}px !important }`});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + "/" + size);
      assert.ok(await panel.locator("button, select, summary").evaluateAll(controls =>
        controls.every(c => c.getBoundingClientRect().height >= 44)), width + "/" + size);
      if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/review-${width}-${size}.png`, fullPage: true});
    }
    await page.setViewportSize({width: 1280, height: 850});
    await button("Save & next").click();
    await button("Looks good").click();
    await panel.getByText("All caught up").waitFor();
    assert.equal(await page.locator(".admin-nav button", {hasText:"Photos"}).locator(".unread").count(), 0);
    await page.reload();
    await panel.getByRole("button", { name: /^Reviewed/ }).click();
    await circles.waitFor();
    await canvas.press("Shift+ArrowLeft");
    assert.ok(await button("Save & next").isEnabled());
    await canvas.press("Delete");
    assert.ok(await button("Save & next").isDisabled());
    await button("Undo").click();
    await button("Save & next").click();
    await panel.getByText(/Photo 2/).waitFor();
  });

  test("a search stays out of the address and survives a reload", async t => {
    const { page, section, matches } = await admin(t);
    await section("Reports");
    await matches("30 of 30");
    await page.getByRole("searchbox").fill("dana@example.org");
    await matches("1 of 30");
    assert.equal(new URL(page.url()).search, "?view=reports");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export 1 shown" }).click();
    const file = await (await download).createReadStream();
    const csv = Buffer.concat(await file.toArray()).toString();
    assert.equal(csv.trim().split("\n").length, 2);
    assert.match(csv, /Dana Ortiz/);
    await page.reload();
    await matches("1 of 30");
    assert.equal(await page.getByRole("searchbox").inputValue(), "dana@example.org");
  });

  test("a record number finds its record from either list", async t => {
    const { page, section, matches, row } = await admin(t);
    const q = await globalThis.__bayfrontDb;
    const [{ id }] = await q("insert into feedback (category, message, is_read, archived) values ('Idea', 'Old one', true, true) returning id::text");
    t.after(() => q("delete from feedback where id = $1", [id]));
    await section("Reports");
    await page.getByLabel("Search").fill("Report #7");
    await matches("1 of 30");
    await row(7).waitFor();
    await page.getByLabel("Search").fill("Feedback #" + id);
    await page.getByRole("button", { name: `Open Feedback #${id}` }).click();
    await page.getByText("Old one").waitFor();
    await section("Feedback");
    await page.getByLabel("Search").fill(id);
    await row(id).waitFor();
  });

  test("lettered tests open from search and from their original numeric links", async t => {
    const q = await globalThis.__bayfrontDb;
    const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, notes)
      values (current_date - 1, '09:00', '09:30', 2, 1, 1, '##314##') returning id::text`);
    t.after(() => q("delete from entries where id = $1", [id]));
    const { page, section, matches, row } = await admin(t, "?report=" + id);
    await page.getByRole("button", { name: "Copy ID for report #A" }).waitFor();
    await section("Reports");
    await page.getByLabel("Search").fill("Report #A");
    await matches("1 of 31 reports · 30 public · 0 excluded · 1 test");
    await row(id).getByRole("button", { name: /Report #A/ }).click();
    await row(id).getByRole("button", { name: "Edit report #A" }).waitFor();
  });

  test("dates start empty and choosing them shows filled fields", async t => {
    const { page, section, matches } = await admin(t);
    await section("Reports");
    await matches("30 of 30");
    // Safari shows today's date in an empty field, as if a filter were on.
    assert.equal(await page.locator("input[type=date]").count(), 0);
    const dates = page.getByRole("combobox", { name: "Visit date" });
    await dates.selectOption({ label: "Today" });
    await matches("0 of 30");
    await dates.selectOption("custom");
    for (const label of ["From", "To"]) assert.match(await page.getByLabel(label, { exact: true }).inputValue(), /^\d{4}-/);
    await dates.selectOption({ label: "Last 7 days" });
    await matches("30 of 30");
    await page.getByRole("button", { name: "Clear filters" }).click();
    assert.equal(await dates.inputValue(), "");
  });

  test("the flag filter finds the reports Data quality counts", async t => {
    const { page, section, matches } = await admin(t);
    await section("Data quality");
    assert.equal(await page.locator(".admin-metrics div", { hasText: "Automatic flags" }).locator("dd").evaluate(e => e.firstChild.data), "2");
    await section("Reports");
    await page.getByRole("combobox", { name: "Flags" }).selectOption("automatic");
    await matches("2 of 30");
  });

  test("the headings sort every report, not just the page shown", async t => {
    const { page, section, matches, row } = await admin(t);
    await section("Reports");
    await matches("30 of 30");
    const heading = name => page.getByRole("group", { name: "Sort reports" }).getByRole("button", { name });
    const first = id => page.locator(`.record-list > .record-row:nth-child(2)[data-id="${id}"]`).waitFor();
    const sorted = text => page.locator(".sort-headings [role=status]", { hasText: text }).waitFor();
    assert.equal(await page.getByRole("combobox", { name: "Sort reports" }).count(), 0, "headings replace the menu in a wide window");
    await page.getByRole("button", { name: "Next" }).click();
    await row(1).waitFor();
    await heading("People").click();
    await first(30);
    await sorted("Sorted by people, most first");
    await heading("People, sorted most first").press("Enter");
    await first(1);
    assert.equal(await heading("People, sorted fewest first").evaluate(e => e === document.activeElement), true);
    // The order stays through a new search, a reload, Clear filters and Back.
    await page.getByRole("searchbox").fill("o");
    await heading("Name and notes").click();
    await matches("2 of 30");
    await first(7);
    await sorted("A to Z");
    await page.reload();
    await matches("2 of 30");
    await sorted("A to Z");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await matches("30 of 30");
    await first(7);
    await section("Overview");
    await page.goBack();
    await sorted("A to Z");
    // A narrow window shows whole cards, with a menu in place of the headings.
    await page.setViewportSize({ width: 700, height: 900 });
    const menu = page.getByRole("combobox", { name: "Sort reports" });
    assert.equal(await menu.inputValue(), "name-asc");
    await menu.selectOption("people-desc");
    await first(30);
  });

  test("Data quality sorts with the same headings", async t => {
    const { page, section } = await admin(t);
    await section("Data quality");
    const ids = expected => page.waitForFunction(ids => [...document.querySelectorAll(".record-row")].map(r => r.dataset.id).join() === ids, expected);
    await ids("30,29");
    await page.getByRole("button", { name: "People", exact: true }).click();
    await ids("30,29");
    await page.getByRole("button", { name: "People, sorted most first" }).click();
    await ids("29,30");
  });

  test("each measure in the Overview chart opens the reports for a day", async t => {
    const { page, section, row } = await admin(t);
    for (const [measure, sort] of [["withDogs", "people with dogs, most"], ["reports", "visit date, newest"]]) {
      await section("Overview");
      await page.getByRole("combobox", { name: "Daily measure" }).selectOption(measure);
      await page.locator(".trend button").nth(-2).click();
      await row(30).waitFor();
      await page.locator(".sort-headings [role=status]", { hasText: `Sorted by ${sort} first` }).waitFor();
    }
  });

  test("Back returns to the same row and scroll position", async t => {
    const { page, section, row } = await admin(t);
    const q = await globalThis.__bayfrontDb;
    await q("update feedback set report_entry_id = 5 where id = 1");
    await page.setViewportSize({ width: 1440, height: 420 });
    await section("Feedback");
    await row(1).locator(".record-line").click();
    await row(1).getByRole("button", { name: /View report #5/ }).click();
    await page.getByRole("button", { name: "Edit report #5" }).waitFor();
    const scrolled = await page.evaluate(() => window.history.length);
    await page.goBack();
    await row(1).locator("[aria-expanded=true]").waitFor();
    await page.waitForFunction(() => scrollY > 0 && document.activeElement.closest(".record-row")?.dataset.id === "1");
    assert.equal(page.url(), `${origin}/admin?view=feedback`);
    await page.goForward();
    await page.getByRole("button", { name: "← Back to Feedback" }).click();
    await row(1).locator("[aria-expanded=true]").waitFor();
    assert.equal(await page.evaluate(() => window.history.length), scrolled);
  });

  test("Admin shows the focus ring only for a keyboard after a form closes", async t => {
    const { page, section, row } = await admin(t);
    await section("Reports");
    const report = row(30);
    await report.locator(".record-line").click();
    for (const name of ["Edit report #30", "Exclude from public results"]) {
      const opener = report.getByRole("button", { name, exact: true });
      for (const keyboard of [false, true]) {
        for (const leave of [() => page.keyboard.press("Escape"), () => keyboard ? page.keyboard.press("Escape")
          : report.getByRole("button", { name: "Cancel" }).click()]) {
          if (keyboard) {
            await opener.focus();
            await page.keyboard.press("Enter");
          } else await opener.click();
          await report.locator(".report-editor").waitFor();
          await leave();
          await report.locator(".report-editor").waitFor({ state: "detached" });
          assert.ok(await opener.evaluate(element => element === document.activeElement), `focus after ${name}`);
          assert.equal((await focused(page)).ring, keyboard, `ring after ${name}`);
        }
      }
    }
  });

  test("unsaved edits need confirmation and survive a narrower window", async t => {
    const { page, section, row } = await admin(t, "?view=reports");
    let accept = false;
    const asked = [];
    page.on("dialog", dialog => {
      asked.push(dialog.message());
      return accept ? dialog.accept() : dialog.dismiss();
    });
    await row(30).locator(".record-line").click();
    await row(30).getByRole("button", { name: "Edit report #30" }).click();
    const people = page.getByLabel("Total people");
    await people.fill("12");
    await page.keyboard.press("Escape");
    await section("Feedback");
    assert.equal(asked.length, 2);
    await page.setViewportSize({ width: 600, height: 800 });
    assert.equal(await people.inputValue(), "12");
    accept = true;
    await section("Feedback");
    await row(5).waitFor({ state: "attached" });
    assert.equal(asked.length, 3);
  });

  test("messages can be handled in a row by keyboard or together", async t => {
    const { page, section, matches, row } = await admin(t);
    await section("Feedback");
    await page.getByRole("combobox", { name: "Message status" }).selectOption("unread");
    await matches("5 of 5");
    await row(5).locator(".record-line").focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await row(4).getByRole("button", { name: "Mark read" }).focus();
    await page.keyboard.press("Enter");
    await matches("4 of 5");
    // The message left the list, so focus moves to the one that took its place.
    await page.waitForFunction(() => document.activeElement.closest(".record-row")?.dataset.id === "3");
    await page.getByRole("checkbox", { name: "Select feedback #3" }).check();
    await page.getByRole("checkbox", { name: "Select feedback #2" }).check();
    await page.locator(".bulk-actions").getByRole("button", { name: "Archive" }).click();
    await matches("2 of 3");
    await page.locator(".bulk-actions [role=status]", { hasText: "2 messages archived" }).waitFor({ state: "attached" });
  });

  test("a checked report leaves the queue and can be put back", async t => {
    const { page, section, row } = await admin(t);
    await section("Data quality");
    await row(30).locator(".record-line").click();
    await row(30).getByRole("button", { name: "Mark checked" }).click();
    await page.keyboard.press("Escape");
    assert.match(await page.evaluate(() => document.activeElement.innerText), /Mark checked/);
    await page.keyboard.press("Enter");
    await page.getByLabel("Your name").fill("Dana");
    await page.keyboard.press("Enter");
    await page.getByText("1 report to check · 1 checked").waitFor();
    assert.equal(await row(30).count(), 0);
    await page.waitForFunction(() => document.activeElement.closest(".record-row")?.dataset.id === "29");
    await page.getByRole("combobox", { name: "Queue" }).selectOption("checked");
    await row(30).locator(".record-line").click();
    await row(30).getByText("Checked by Dana").waitFor();
    await row(30).getByRole("button", { name: "Put back in review queue" }).click();
    await page.getByText("Reports you mark as checked appear here.").waitFor();
    await page.getByText("2 reports to check · 0 checked").waitFor();
    // The name is remembered, so the next check takes one step.
    await page.getByRole("combobox", { name: "Queue" }).selectOption("open");
    await row(29).locator(".record-line").click();
    await row(29).getByRole("button", { name: "Mark checked" }).click();
    await page.getByText("1 report to check · 1 checked").waitFor();
  });

  test("record lists fit narrow windows and large text", async t => {
    const { page, section, row } = await admin(t);
    for (const [width, textSize, lines] of [[1100, 17, true], [720, 17, false], [320, 17, false], [320, 53, false], [1440, 53, false]]) {
      await page.setViewportSize({ width, height: 800 });
      await page.addStyleTag({ content: `:root { --type-unit: ${textSize / 17}px !important; }` });
      for (const [name, id] of [["Reports", 30], ["Feedback", 5]]) {
        await section(name);
        await row(id).waitFor();
        assert.equal(await row(id).locator(".record-line").isVisible(), lines, `${name} at ${width}px`);
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(extra <= 0, `${name} is ${extra}px too wide at ${width}px with ${textSize}pt text`);
      }
    }
  });

  test("a possible typing mistake says why and opens the report it was compared with", async t => {
    const q = await globalThis.__bayfrontDb;
    const add = async (start, end, people, withDogs, dogs) => (await q(`insert into entries
      (visit_date, start_time, end_time, people, people_with_dogs, dogs)
      values ((now() at time zone 'America/Los_Angeles')::date - 3, $1, $2, $3, $4, $5) returning id::text`, [start, end, people, withDogs, dogs]))[0].id;
    const beside = await add("08:20", "08:50", 12, 11, 13);
    const missed = await add("08:30", "08:45", 13, 0, 0);
    const lost = await add("14:35", "15:05", 14, 1, 12);
    t.after(() => q("delete from entries where id = any($1::bigint[])", [[beside, missed, lost]]));
    const { page, section, row } = await admin(t);
    await section("Data quality");
    await row(lost).locator(".record-line").focus();
    await page.keyboard.press("Enter");
    await row(lost).getByText("Possible typing mistake: 12 dogs for 1 person with dogs. The count could still be right.").waitFor();
    assert.equal(await row(beside).count(), 0);
    await row(missed).locator(".record-line").focus();
    await page.keyboard.press("Enter");
    await row(missed).getByText(`no dogs here, but report #${await reportLabel(beside)} counted 13 at the same time`).waitFor();
    await row(missed).getByRole("button", { name: `Open report #${await reportLabel(beside)}` }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: `Edit report #${await reportLabel(beside)}` }).waitFor();
  });

  test("Admin says when each photo was taken and points out an older one", async t => {
    const q = await globalThis.__bayfrontDb;
    const [{ id, day, old }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
      values ((now() at time zone 'America/Los_Angeles')::date - 3, '09:00', '09:30', 21, 1, 1)
      returning id::text, visit_date::text as day, (visit_date - 6)::text as old`);
    t.after(() => q("delete from entries where id = $1", [id]));
    const { default: sharp } = await import("sharp");
    const jpeg = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#0a0" } }).jpeg().toBuffer();
    const add = (position, source, taken) => q("insert into entry_photos (entry_id, position, jpeg, source, taken_at) values ($1, $2, $3, $4, $5::text::timestamp)",
      [id, position, jpeg, source, taken]);
    await add(1, "camera", null);
    await add(2, "library", day + "T09:12");
    await add(3, "library", old + "T14:05");
    const { page, section, row } = await admin(t);
    await section("Data quality");
    await page.getByText("1 with an older photo").waitFor();
    await row(id).locator(".record-line").focus();
    await page.keyboard.press("Enter");
    const lines = row(id).locator(".photo-details li");
    const { fullDate } = await import("../lib/format.ts");
    assert.deepEqual(await lines.allTextContents(), [
      "Photo 1: added with Take photo, no date in the file",
      `Photo 2: added with Add photos, taken ${fullDate(day)} at 9:12 AM`,
      `Photo 3: added with Add photos, taken ${fullDate(old)} at 2:05 PM, before the visit date`,
    ]);
    for (const [name, width, textSize] of [["desktop", 1440, 17], ["phone", 390, 17], ["narrow", 320, 53]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.addStyleTag({ content: `:root { --type-unit: ${textSize / 17}px !important; }` });
      await lines.last().scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} scrolls sideways`);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/photo-dates-${name}.png` });
    }
    // Photos sent before the notice changed say nothing about dates.
    await q("update entry_photos set source = null, taken_at = null where entry_id = $1", [id]);
    await page.goto(`${origin}/admin?report=${id}`);
    await page.getByRole("button", { name: `Edit report #${await reportLabel(id)}` }).waitFor();
    assert.equal(await lines.count(), 0);
  });

  test("Admin links reports from one browser profile without calling it proof", async t => {
    const q = await globalThis.__bayfrontDb;
    const ids = (await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, browser_id)
      select (now() at time zone 'America/Los_Angeles')::date - 3, '09:00', '09:30', 100 + n, 1, 1, '22222222-2222-4222-8222-222222222222'
      from generate_series(1, 7) as n returning id::text`)).map(row => row.id);
    t.after(() => q("delete from entries where id = any($1::bigint[])", [ids]));
    const { page } = await admin(t, `?report=${ids[0]}`);
    const line = page.locator(".record-contact", { hasText: "Same browser profile as 6 other reports. Sharing a browser profile doesn’t prove the same person or device." });
    await line.waitFor();
    assert.equal(await line.getByRole("button").count(), 5);
    await line.getByText("Showing the latest 5.").waitFor();
    // A report with nothing else to erase still offers to erase its browser ID.
    await page.getByRole("button", { name: "Erase contact details" }).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin.png` });
    await line.getByRole("button", { name: `#${await reportLabel(ids[6])}` }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: `Edit report #${await reportLabel(ids[6])}` }).waitFor();
  });

  test("a report with only device details can be erased, as What we store promises", async t => {
    const q = await globalThis.__bayfrontDb;
    const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, user_agent, site_visit_id)
      values ((now() at time zone 'America/Los_Angeles')::date - 3, '09:00', '09:30', 3, 1, 1, 'agent', gen_random_uuid()) returning id::text`);
    t.after(() => q("delete from entries where id = $1", [id]));
    const { page } = await admin(t, `?report=${id}`);
    const erase = page.getByRole("button", { name: "Erase contact details" });
    await erase.focus();
    await page.keyboard.press("Enter");
    const form = page.getByRole("form", { name: `Erase contact details, report #${await reportLabel(id)}` });
    await form.locator("input[name=editor]").fill("Dana");
    await form.locator("input[name=reason]").fill("Visitor asked");
    await page.keyboard.press("Enter");
    await page.getByRole("status").getByText("Contact details erased").waitFor();
    await erase.waitFor({ state: "detached" });
    assert.deepEqual(await q("select user_agent, site_visit_id from entries where id = $1", [id]), [{ user_agent: null, site_visit_id: null }]);
  });

  test("an organizer can approve, exclude and restore a report by keyboard", async t => {
    const q = await globalThis.__bayfrontDb;
    const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs, flags)
      values ((now() at time zone 'America/Los_Angeles')::date - 2, '09:00', '09:30', 400, 1, 1, '{large_count}') returning id`);
    const { page, section, matches, row } = await admin(t);
    const report = row(id);
    const press = async name => {
      await report.getByRole("button", { name, exact: true }).focus();
      await page.keyboard.press("Enter");
    };
    const focus = () => page.evaluate(() => document.activeElement.dataset.change ?? document.activeElement.name ?? "");
    await section("Reports");
    await page.getByRole("combobox", { name: "Flags" }).selectOption("held");
    await matches("1 of 31");
    await page.getByRole("combobox", { name: "Flags" }).selectOption("large_count");
    await report.locator(".record-line").focus();
    await page.keyboard.press("Enter");
    await press("Exclude from public results");
    assert.equal(await focus(), "editor");
    await page.keyboard.press("Escape");
    assert.equal(await focus(), "exclude");

    for (const [name, done] of [["Approve large count", "Count approved"],
      ["Exclude from public results", "Excluded from public results"], ["Restore to public results", "Restored to public results"]]) {
      await press(name);
      await report.getByLabel("Your name").fill("Pat");
      await report.getByLabel("Reason for change").fill("Checked with the visitor");
      await page.keyboard.press("Enter");
      await report.locator(".edit-status", { hasText: done }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.textContent), "Edit report");
    }
    await report.getByText("Edit history (3)").waitFor();
    assert.equal(await report.getByRole("button", { name: "Approve large count" }).count(), 0);

    await press("Exclude from public results");
    for (const [width, textSize] of [[390, 17], [320, 17], [320, 28], [320, 34], [320, 53], [1440, 53]]) {
      await page.setViewportSize({ width, height: 800 });
      await page.addStyleTag({ content: `:root { --type-unit: ${textSize / 17}px !important; }` });
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(extra <= 0, `the form is ${extra}px too wide at ${width}px with ${textSize}pt text`);
      const short = await report.locator(".report-editor button, .report-editor input").evaluateAll(all =>
        all.filter(element => element.getBoundingClientRect().height < 44).length);
      assert.equal(short, 0, `touch targets at ${width}px`);
      if (process.env.SHOTS) await report.locator(".report-editor").screenshot({ path: `${process.env.SHOTS}/form-${width}-${textSize}.png` });
    }
  });

  test("an edit offers five-minute times and keeps an older time until someone changes it", async t => {
    const q = await globalThis.__bayfrontDb;
    const [{ id }] = await q(`insert into entries (visit_date, start_time, end_time, people, people_with_dogs, dogs)
      values ((now() at time zone 'America/Los_Angeles')::date - 2, '11:13', '11:45', 3, 1, 1) returning id::text`);
    t.after(() => q("delete from entries where id = $1", [id]));
    const { page } = await admin(t, `?report=${id}`);
    const edit = page.getByRole("button", { name: `Edit report #${await reportLabel(id)}` });
    const form = page.getByRole("form", { name: `Edit report #${await reportLabel(id)}` });
    const start = form.getByRole("button", { name: "Start time" });
    const wheel = name => form.getByRole("spinbutton", { name, exact: true });
    const shows = time => form.getByRole("button", { name: `Start time ${time}` }).waitFor();
    const visits = [], questions = [];
    page.on("request", request => { if (request.url().endsWith("/api/visits")) visits.push(request.postData()); });
    page.on("dialog", dialog => { questions.push(dialog.message()); return dialog.accept(); });

    await edit.press("Enter");
    // An iPhone opens its calendar as soon as the date has focus, so start on the form itself.
    assert.equal(await page.evaluate(() => document.activeElement.className), "report-editor");
    assert.equal(await form.evaluate(e => getComputedStyle(e).outlineStyle), "none");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.name), "visit_date");
    // Opening and closing the picker changes nothing, so leaving asks nothing.
    await start.press("Enter");
    assert.equal(await wheel("Minute").locator(".chosen").count(), 0);
    assert.equal(await form.getByRole("button", { name: "Now" }).count(), 0);
    await wheel("Hour").press("Enter");
    await shows("11:13 AM");
    await page.keyboard.press("Escape");
    await form.waitFor({ state: "detached" });
    assert.deepEqual(questions, []);

    await edit.press("Enter");
    await start.press("Enter");
    await wheel("Minute").press("ArrowDown");
    await shows("11:10 AM");
    await page.keyboard.press("Escape");
    await shows("11:13 AM");
    assert.match(await page.evaluate(() => document.activeElement.innerText), /Start time/);
    // Tapping the row the wheel already rests on chooses it.
    await start.press("Enter");
    await wheel("Minute").locator("span").nth(3 * 12 + 2).click();
    await shows("11:10 AM");
    await wheel("Minute").press("Enter");
    await page.keyboard.press("Escape");
    await form.waitFor({ state: "detached" });
    assert.deepEqual(questions, ["Discard your changes to this report?"]);

    await edit.press("Enter");
    await start.press("Enter");
    await wheel("Minute").press("ArrowUp");
    await wheel("Minute").press("Enter");
    await shows("11:15 AM");
    await form.getByLabel("Your name").fill("Dana");
    await form.getByLabel("Reason for change").fill("Visitor asked");
    await page.keyboard.press("Enter");
    await form.waitFor({ state: "detached" });
    assert.deepEqual(await q("select start_time, end_time from entries where id = $1", [id]), [{ start_time: "11:15", end_time: "11:45" }]);
    // An organizer's taps never count as a visitor's.
    await page.waitForTimeout(2200);
    assert.deepEqual(visits, []);
  });

  test("Admin's lists load small photos and open the full size", async t => {
    const q = await globalThis.__bayfrontDb;
    const photo = await sharp({ create: { width: 1440, height: 1080, channels: 3, background: "#486" } }).jpeg().toBuffer();
    await q("insert into entry_photos (entry_id, position, jpeg) values (12, 1, $1)", [photo]);
    t.after(() => q("delete from entry_photos where entry_id = 12"));
    const { page } = await admin(t, "?report=12");
    const width = async image => {
      await image.evaluate(e => e.decode());
      return image.evaluate(e => e.naturalWidth);
    };
    const small = page.getByRole("button", { name: "View photo 1 of 1, Report #12" });
    assert.equal(await width(small.locator("img")), 240);
    await small.click();
    assert.equal(await width(page.locator(".photo-viewer[open] img")), 1440);
  });

  test("the edit form's boxes and time picker stay inside the card", async t => {
    const { page } = await admin(t, "?report=12");
    await page.getByRole("button", { name: "Edit report #12" }).click();
    const form = page.getByRole("form", { name: "Edit report #12" });
    // With its own look, iPhone Safari makes a date box wider than the width set here.
    assert.equal(await form.getByLabel("Date").evaluate(e => getComputedStyle(e).appearance), "none");
    for (const [width, textSize] of [[1440, 17], [1000, 17], [600, 17], [390, 17], [320, 17], [320, 28], [320, 34], [320, 53], [1440, 53]]) {
      await page.setViewportSize({ width, height: 800 });
      await page.addStyleTag({ content: `:root { --type-unit: ${textSize / 17}px !important; }` });
      for (const name of ["Start time", "End time"]) {
        await form.getByRole("button", { name }).click();
        const at = `${name} at ${width}px with ${textSize}pt text`;
        const { outside, short, clipped } = await form.evaluate(form => {
          const card = form.getBoundingClientRect();
          const all = [...form.querySelectorAll("input:not([type=hidden]), button, .time-panel")];
          return {
            outside: all.filter(e => { const box = e.getBoundingClientRect(); return box.left < card.left - 1 || box.right > card.right + 1; }).length,
            short: all.filter(e => e.getBoundingClientRect().height < 44).length,
            clipped: [...form.querySelectorAll(".time-wheel .chosen, .time-edit .picker")]
              .filter(e => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight).length,
          };
        });
        assert.deepEqual({ outside, short, clipped }, { outside: 0, short: 0, clipped: 0 }, at);
        const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(extra <= 0, `${extra}px too wide: ${at}`);
        if (process.env.SHOTS && name === "Start time") await page.screenshot({ path: `${process.env.SHOTS}/times-${width}-${textSize}.png` });
        await form.getByRole("button", { name: "Done" }).click();
      }
    }
  });

  test("an organizer can erase contact details by keyboard", async t => {
    const { page, section, row } = await admin(t);
    await section("Reports");
    await page.getByRole("searchbox").fill("dana@example.org");
    const report = page.locator(".record-row", { hasText: "Dana Ortiz" });
    await report.locator(".record-line").focus();
    const id = await report.getAttribute("data-id");
    await page.keyboard.press("Enter");
    await row(id).getByRole("button", { name: "Erase contact details" }).focus();
    await page.keyboard.press("Enter");
    await row(id).getByText("that activity loses its exact times, city, browser and device model").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.change), "erase_contact");
    // A search for the erased address would hide the row, so open the report itself.
    await page.goto(`${origin}/admin?report=${id}`);
    await page.getByRole("button", { name: "Erase contact details" }).click();
    await page.getByLabel("Your name").fill("Pat");
    await page.getByLabel("Reason for change").fill("Visitor asked");
    await page.keyboard.press("Enter");
    await page.locator(".edit-status", { hasText: "Contact details erased" }).waitFor();
    await page.getByText("dana@example.org").waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Edit report");
    assert.equal(await page.getByRole("button", { name: "Erase contact details" }).count(), 0);
  });

  test("an organizer can erase a message's details by keyboard, at any text size", async t => {
    const q = await globalThis.__bayfrontDb;
    const [{ id }] = await q(`insert into feedback (category, message, email, ip_hash, site_visit_id)
      values ('Idea', 'I am Lee Park', 'lee@example.org', 'hash', gen_random_uuid()) returning id::text`);
    t.after(() => q("delete from feedback where id = $1", [id]));
    const { page, section, row } = await admin(t);
    const asked = [];
    page.on("dialog", dialog => { asked.push(dialog.message()); return dialog.dismiss(); });
    const message = row(id);
    const button = message.getByRole("button", { name: "Erase details" });
    const focused = () => page.evaluate(() => document.activeElement.name || document.activeElement.textContent);
    await section("Feedback");
    await message.locator(".record-line").focus();
    await page.keyboard.press("Enter");
    await button.focus();
    await page.keyboard.press("Enter");
    const form = page.getByRole("form", { name: `Erase details, feedback #${id}` });
    await form.getByText("doesn’t erase the email alert").waitFor();
    await form.getByText("the exact times, city, browser and device model of that activity").waitFor();
    assert.equal(await focused(), "email");
    assert.equal(await form.getByLabel("Email address").isChecked(), true);
    assert.equal(await form.getByLabel("Message", { exact: true }).isChecked(), false);
    await page.keyboard.press("Escape");
    assert.equal(await focused(), "Erase details");

    // A changed tick counts as unsaved work.
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await page.keyboard.press("Escape");
    assert.deepEqual(asked, ["Discard what you typed?"]);
    await page.keyboard.press("Space");

    for (const [width, textSize] of [[390, 17], [320, 17], [320, 28], [320, 34], [320, 53], [1440, 53], [1440, 17]]) {
      await page.setViewportSize({ width, height: 800 });
      await page.addStyleTag({ content: `:root { --type-unit: ${textSize / 17}px !important; }` });
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(extra <= 0, `the form is ${extra}px too wide at ${width}px with ${textSize}pt text`);
      const short = await form.locator("button, label").evaluateAll(all =>
        all.filter(element => element.getBoundingClientRect().height < 44).length);
      assert.equal(short, 0, `touch targets at ${width}px`);
      if (process.env.SHOTS) await message.screenshot({ path: `${process.env.SHOTS}/erase-${width}-${textSize}.png` });
    }

    await form.getByLabel("Your name").fill("Pat");
    await form.getByLabel("Reason for change").fill("Sender asked");
    await page.keyboard.press("Enter");
    await message.locator(".edit-status", { hasText: "Details erased" }).waitFor();
    assert.equal(await focused(), "Mark read");
    await message.getByText("lee@example.org").first().waitFor({ state: "detached" });
    await message.locator(".feedback-card").getByText("I am Lee Park").waitFor();
    await message.getByText("Edit history (1)").waitFor();

    // Only the message is left, so it is ticked already.
    await button.click();
    assert.equal(await form.getByLabel("Message", { exact: true }).isChecked(), true);
    await form.getByLabel("Reason for change").fill("Sender asked again");
    await page.keyboard.press("Enter");
    await message.locator(".feedback-card").getByText("Message erased", { exact: true }).first().waitFor();
    await button.waitFor({ state: "detached" });
    if (process.env.SHOTS) await message.screenshot({ path: `${process.env.SHOTS}/erased.png` });
    const [saved] = await q("select message, email, ip_hash, site_visit_id from feedback where id = $1", [id]);
    assert.deepEqual(saved, { message: "", email: null, ip_hash: null, site_visit_id: null });
  });
});

// Last, because the Admin tests above expect their own reports to be the first ones saved.
describe("saving to the real server", () => {
  test("the server's cookie works in a real browser, and another profile gets another ID", async t => {
    const { STORAGE_NOTICE } = await import("../lib/notice.ts");
    const profile = async () => {
      const context = await browser.newContext();
      t.after(() => context.close());
      const page = await context.newPage();
      await page.goto(origin);
      return (start, end) => page.evaluate(async ([start, end, storageNotice]) => {
        const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(Date.now() - 24 * 3600_000);
        const response = await fetch("/api/entries", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ date, start, end, people: 2, peopleWithDogs: 0, dogs: 0, notes: "##314## Profile check", storageNotice }) });
        return [response.status, document.cookie];
      }, [start, end, STORAGE_NOTICE]);
    };
    t.after(async () => (await globalThis.__bayfrontDb)("delete from entries where notes = '##314## Profile check'"));
    const one = await profile(), two = await profile();
    const [status, cookie] = await one("12:00", "12:30");
    assert.equal(status, 201);
    assert.match(cookie, /^bayfront-browser=[\da-f-]{36}$/);
    assert.deepEqual(await one("13:00", "13:30"), [201, cookie]);
    assert.notEqual((await two("12:00", "12:30"))[1], cookie);
  });
});
