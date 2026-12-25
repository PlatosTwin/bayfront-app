export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Calendar dates (YYYY-MM-DD) read the same in every time zone.
export const fmtDate = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
export const shortDate = (iso: string) => fmtDate(iso, { month: "short", day: "numeric" });
export const fullDate = (iso: string) => fmtDate(iso, { month: "short", day: "numeric", year: "numeric" });
