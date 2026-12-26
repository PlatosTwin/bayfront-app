import { isUuid } from "./validate.ts";

// A random ID for one browser profile, so organizers can spot repeat reports. It is not a person
// or a device: one device can hold several profiles, and several people can share one.
//
// The server sets the cookie, only when a report is saved. Safari deletes anything a page script
// stores after seven days without a visit, so the script only looks for it and clears it.
// The copy on each report has its own two-year limit. See BROWSER_ID_LASTS in lib/db.ts.
const COOKIE = "bayfront-browser";
// Chrome allows no more than this. Each save starts it again.
const COOKIE_DAYS = 400;

const read = (cookies: string) => {
  const value = cookies.split("; ").find(cookie => cookie.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  return isUuid(value) ? value : null;
};

export const requestBrowserId = (req: Request) => read(req.headers.get("cookie") ?? "");

export const browserIdCookie = (id: string) =>
  `${COOKIE}=${id}; Max-Age=${COOKIE_DAYS * 86_400}; Path=/; SameSite=Lax${process.env.VERCEL ? "; Secure" : ""}`;

export function hasBrowserId() {
  try { return !!read(document.cookie); } catch { return false; /* Cookies blocked, or no page. */ }
}

export function forgetBrowserId() {
  try { document.cookie = `${COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`; } catch { /* Cookies blocked. */ }
}
