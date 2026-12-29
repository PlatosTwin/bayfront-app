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

/** For numbers the page loads by itself. Safari fails the request when someone reloads or leaves
 * the page, which is not a problem. The old page then stays until the next one answers, which can
 * take seconds on a slow connection. Report the failure only if the page is still open after five. */
export function reportFailedLoad(code: ClientCode) {
  const left = () => window.clearTimeout(timer);
  const timer = window.setTimeout(() => {
    window.removeEventListener("pagehide", left);
    reportClientIssue(code);
  }, 5000);
  window.addEventListener("pagehide", left, { once: true });
}

let started = false;
/** Call once the page has taken over from the server's HTML. */
export function markPageStarted() { started = true; }

/** Which fixed label an error gets. Reads where the error came from, and never sends that. */
export function codeErrorLabel(error: unknown, filename = ""): ClientCode {
  let source = filename;
  if (!/^[a-z][a-z-]*:/i.test(source) && error instanceof Error) {
    // Chrome repeats the message in the stack, and a message can contain a link.
    const stack = String(error.stack ?? "").replace(error.message, "");
    source = /[a-z][a-z-]*:\/\/[^\s)]+/i.exec(stack)?.[0] ?? "";
  }
  // All of this site's own code is in these files. Extensions and Vercel's bot check are not.
  if (!source.startsWith(location.origin + "/_next/")) return "javascript_outside";
  return started ? "javascript_later" : "javascript_start";
}
