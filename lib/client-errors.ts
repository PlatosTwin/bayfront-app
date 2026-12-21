import type { ClientCode } from "./diagnostics";

const lastSent = new Map<ClientCode, number>();
const offline = new Set<ClientCode>();

async function send(code: ClientCode) {
  try {
    // Keep only the category in memory if the phone is offline during a save.
    if (navigator.onLine === false) {
      if (!offline.size) {
        window.addEventListener("online", () => {
          for (const pending of offline) void send(pending);
          offline.clear();
        }, { once: true });
      }
      offline.add(code);
      return;
    }
    await fetch("/api/diagnostics", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }), keepalive: true, referrerPolicy: "no-referrer",
    });
  } catch { /* Monitoring failures must not trigger more reports. */ }
}

export function reportClientIssue(code: ClientCode) {
  const now = Date.now();
  const previous = lastSent.get(code);
  if (previous !== undefined && now - previous < 30_000) return;
  lastSent.set(code, now);
  void send(code);
}
