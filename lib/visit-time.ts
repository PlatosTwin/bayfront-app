export type TimePart = "hour" | "minute" | "period";

export function minutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

// The form and API use 24-hour HH:mm. changeTimePart sets one part and keeps the others.
export function clockParts(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return { hour: hour % 12 || 12, minute, period: hour >= 12 ? 1 : 0 };
}

export function changeTimePart(value: string, part: TimePart, next: number) {
  const parts = clockParts(value);
  parts[part] = next;
  const hour = parts.hour % 12 + parts.period * 12;
  return [hour, parts.minute].map(n => String(n).padStart(2, "0")).join(":");
}

// Turning the hour wheel moves through the day, so AM and PM change between 11 and 12.
export function turnHours(value: string, hours: number) {
  const [hour, minute] = value.split(":");
  return `${String((((Number(hour) + hours) % 24) + 24) % 24).padStart(2, "0")}:${minute}`;
}

// Rounds down to a mark the minute wheel offers.
export function toStep(value: string, step: number) {
  const { minute } = clockParts(value);
  return changeTimePart(value, "minute", minute - minute % step);
}

export function fmtTime(value: string) {
  const { hour, minute, period } = clockParts(value);
  return `${hour}:${String(minute).padStart(2, "0")} ${period ? "PM" : "AM"}`;
}

export const fmtRange = (start: string, end: string) => `${fmtTime(start)} – ${fmtTime(end)}`;
