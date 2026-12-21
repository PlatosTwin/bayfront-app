// A random tab ID survives reloads. No cookies, full URLs, or form fields.
const key = "bayfront-visit";
const idle = 30 * 60_000;
type Session = { id: string; qr: boolean; last: number; started: boolean };
let current: Session | undefined;
let announced = "";
let persisted = 0;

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
      void fetch("/api/visits", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...info, stage: firstEdit ? "start" : "open" }), keepalive: true,
      }).catch(() => {});
    }
    return info;
  } catch {
    // Missing browser capabilities must never prevent a report.
    return undefined;
  }
}
