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
let app, server, dir, origin, browser;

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
  if (dir) await rm(dir, { recursive: true, force: true });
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

async function open(t, { size = phone, textSize = 17, location, shared = false, draft, iPhone = false, view = "", motion = false } = {}) {
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, reducedMotion: motion ? "no-preference" : "reduce" });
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
  await page.route("**/api/coverage", route => route.fulfill({ json: dailyCoverage(today, 14 * 60 + 3, []) }));
  await page.route("**/api/days?*", route => route.fulfill({ json: { today, from: "2026-05-17", days: [yesterday] } }));
  const saves = [];
  await page.route("**/api/entries", route => {
    saves.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { undoMs: 10_000 } });
  });
  await page.goto(`${origin}/${view}`);
  await page.locator(view ? "main .card:visible" : "#people").first().waitFor();
  // iOS sets this unit from the phone's text size.
  await page.addStyleTag({ content: `:root { --type-unit: ${textSize / 17}px !important; }` });
  return { page, saves, dialog: page.getByRole("dialog", { name: /^Check/ }), save: page.locator("button.save") };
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

  test("a remembered location waits for the save", async t => {
    const { page, saves, dialog, save } = await open(t, { location: "allow", shared: true });
    await page.locator(".contact:not([hidden])", { hasText: "We’ll add your location when you save." }).waitFor();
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
      const wheel = document.querySelector(".time-wheel:last-child");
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
    assert.ok(tops.some(top => top > 0 && top < end), "the wheel should roll, not jump");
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

  test("the flag filter finds the reports Data quality counts", async t => {
    const { page, section, matches } = await admin(t);
    await section("Data quality");
    assert.equal(await page.locator(".admin-metrics div", { hasText: "Automatic flags" }).locator("dd").evaluate(e => e.firstChild.data), "2");
    await section("Reports");
    await page.getByRole("combobox", { name: "Flags" }).selectOption("automatic");
    await matches("2 of 30");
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
});
