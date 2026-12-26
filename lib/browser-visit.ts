import type { Action } from "./actions";

// The undo deadline lets another tab refresh public reports once the save is final.
// It isn't needed after that, so nothing keeps the time of the last save.
const undoDeadlineKey = "bayfront-history-refresh";

export function keepUndoDeadline(deadline: number) {
  try {
    localStorage.setItem(undoDeadlineKey, String(deadline));
    clearWhenOver(deadline);
  } catch { /* Storage disabled. */ }
}

function clearWhenOver(deadline: number) {
  setTimeout(() => clearUndoDeadline(deadline), Math.max(0, deadline - Date.now()));
}

/** Clears this deadline, or any deadline if none is given. Another tab may have saved since. */
export function clearUndoDeadline(deadline?: number) {
  try {
    if (deadline === undefined || localStorage.getItem(undoDeadlineKey) === String(deadline))
      localStorage.removeItem(undoDeadlineKey);
  } catch { /* Storage disabled. */ }
}

/** Milliseconds until the latest save is final, or 0. The tab that saved may have closed, so this clears the deadline too. */
export function undoTimeLeft() {
  try {
    const saved = localStorage.getItem(undoDeadlineKey);
    const left = Number(saved) - Date.now();
    if (left > 0 && left <= 10_000) {
      clearWhenOver(Number(saved));
      return left;
    }
    if (saved !== null) localStorage.removeItem(undoDeadlineKey);
  } catch { /* Regular refresh still works without storage. */ }
  return 0;
}

// A random tab ID survives reloads. No cookies, full URLs, or form fields.
const key = "bayfront-visit";
const idle = 30 * 60_000;
type Session = { id: string; qr: boolean; last: number; started: boolean };
let current: Session | undefined;
let announced = "";
let persisted = 0;

type Hints = { model?: string; platformVersion?: string };
type BrowserNavigator = Navigator & {
  connection?: { effectiveType?: string };
  userAgentData?: { getHighEntropyValues?: (names: string[]) => Promise<Hints> };
};

// Each value can be missing or throw in some browser. Never lose the visit over one.
function details(hints: Hints = {}) {
  const read: Record<string, () => string | undefined> = {
    language: () => navigator.language,
    timezone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: () => screen.width + "x" + screen.height,
    viewport: () => innerWidth + "x" + innerHeight,
    pixelRatio: () => String(devicePixelRatio),
    // The site only. A full address can hold private search terms.
    referrer: () => document.referrer ? new URL(document.referrer).host : undefined,
    connection: () => (navigator as BrowserNavigator).connection?.effectiveType,
    colorScheme: () => matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    installed: () => String(matchMedia("(display-mode: standalone)").matches),
    touch: () => String(navigator.maxTouchPoints),
    model: () => hints.model,
    platformVersion: () => hints.platformVersion,
  };
  const found: Record<string, string> = {};
  for (const [name, get] of Object.entries(read)) {
    try {
      const value = get();
      if (value) found[name] = value.slice(0, 100);
    } catch { /* Skip this value. */ }
  }
  return found;
}

function send(event: object, hints?: Hints) {
  void fetch("/api/visits", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...event, details: details(hints) }), keepalive: true,
  }).catch(() => {});
}

let queue: { info: { id: string; qr: boolean }; action: Action; at: number }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let watching = false;

function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (!queue.length) return;
  // A request holds one visit and at most 20 actions.
  const { info } = queue[0];
  const end = queue.findIndex((tap, i) => i >= 20 || tap.info.id !== info.id);
  const batch = queue.splice(0, end < 0 ? queue.length : end);
  const now = Date.now();
  fetch("/api/visits", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...info, stage: "actions", actions: batch.map(({ action, at }) => ({ action, ago: now - at })),
    }), keepalive: true,
  }).catch(() => {
    // Offline: keep them for the next action or the next connection.
    queue = [...batch, ...queue].slice(0, 100);
  });
  if (queue.length) flush();
}

// Group quick taps into one request, and send early when the page is hidden.
export function trackAction(action: Action) {
  try {
    const info = browserVisit("touch");
    if (!info) return;
    queue.push({ info, action, at: Date.now() });
    if (!watching) {
      watching = true;
      document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
      window.addEventListener("pagehide", flush);
      window.addEventListener("online", flush);
    }
    if (queue.length >= 20) flush();
    else timer ??= setTimeout(flush, 2000);
  } catch { /* Tracking must never interrupt the page. */ }
}

function session(now: number) {
  if (!current) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (typeof saved?.id === "string" && typeof saved.qr === "boolean"
        && typeof saved.last === "number" && typeof saved.started === "boolean") current = saved;
    } catch { /* Private browsing can disable storage. Use memory instead. */ }
  }
  if (!current || now < current.last || now - current.last >= idle) {
    current = { id: crypto.randomUUID(), qr: location.hash === "#qr", last: now, started: false };
  }
  return current;
}

export function browserVisit(stage: "open" | "start" | "save" | "touch") {
  try {
    const now = Date.now();
    const visit = session(now);
    const info = { id: visit.id, qr: visit.qr };
    const firstEdit = stage === "start" && !visit.started;
    const newVisit = announced !== visit.id;
    if (stage === "start") visit.started = true;
    visit.last = now;
    if (newVisit || firstEdit || now - persisted >= 15000) {
      persisted = now;
      try { sessionStorage.setItem(key, JSON.stringify(visit)); } catch { /* Memory only. */ }
    }
    if (newVisit || firstEdit) {
      announced = visit.id;
      const event = { ...info, stage: firstEdit ? "start" : "open" };
      // Chromium shares the phone model and system version only on request.
      const data = typeof navigator === "undefined" ? undefined : (navigator as BrowserNavigator).userAgentData;
      if (data?.getHighEntropyValues) {
        data.getHighEntropyValues(["model", "platformVersion"])
          .then(hints => send(event, hints), () => send(event));
      } else send(event);
    }
    return info;
  } catch {
    // Missing browser capabilities must never prevent a report.
    return undefined;
  }
}
