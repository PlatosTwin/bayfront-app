export const COVERAGE_GOAL = 15;
export const COVERAGE_START = 8;
export const COVERAGE_END = 17;

export function hourLabel(hour: number) {
  if (hour === 11) return "11 AM–noon";
  if (hour === 12) return "Noon–1 PM";
  return `${hour % 12}–${(hour + 1) % 12} ${hour < 12 ? "AM" : "PM"}`;
}

export type DailyCoverage = {
  today: string;
  minute: number;
  hours: { hour: number; reports: number; minutes: number }[];
};

export function coveragePrompt(observed: number, minute: number) {
  const needed = COVERAGE_GOAL - observed;
  if (needed <= 0) return "Another count is always welcome.";
  // The clock reports whole minutes, so the current minute is already in progress.
  if (needed >= 60 - minute % 60) {
    return observed ? `${observed} min covered. Short counts help, too.` : "Even a short count helps.";
  }
  if (!observed) return "At the park now? Your count would help.";
  return `${observed} min covered. Another ${needed} min would help.`;
}

// All times are Pacific minutes since midnight. Count each report in every
// hour it touches, but mark each observed minute only once.
type Interval = { start: number; end: number };

export function dailyCoverage(today: string, minute: number, visits: Interval[]): DailyCoverage {
  const hours = Array.from({ length: COVERAGE_END - COVERAGE_START }, (_, i) => ({
    hour: COVERAGE_START + i, reports: 0, minutes: 0,
  }));
  const observed = new Uint8Array(COVERAGE_END * 60);
  for (const visit of visits) {
    const start = Math.max(visit.start, COVERAGE_START * 60);
    const end = Math.min(visit.end, minute, COVERAGE_END * 60);
    if (start >= end) continue;
    observed.fill(1, start, end);
    // An observation ending exactly on the hour belongs only to earlier slots.
    for (let hour = Math.floor(start / 60); hour * 60 < end; hour++) {
      hours[hour - COVERAGE_START].reports++;
    }
  }
  for (const slot of hours) {
    for (let i = slot.hour * 60; i < (slot.hour + 1) * 60; i++) slot.minutes += observed[i];
  }
  return { today, minute, hours };
}

// The saved interval may still be private during Undo. Adding it to the
// union is safe even when a slow request already includes it.
export function coverageImpact(date: string, published: Interval[], visit: Interval) {
  const before = dailyCoverage(date, COVERAGE_END * 60, published);
  const after = dailyCoverage(date, COVERAGE_END * 60, [...published, visit]);
  return after.hours.flatMap(({ hour, minutes }, index) => {
    if (visit.start >= (hour + 1) * 60 || visit.end <= hour * 60) return [];
    const reached = minutes >= COVERAGE_GOAL && before.hours[index].minutes < COVERAGE_GOAL;
    return [{ hour, minutes, reached }];
  });
}
