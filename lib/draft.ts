import type { Counts } from "./counter";

// An unfinished visit survives a reload in this browser tab. Photos, contact
// details and coordinates are never stored here.
const key = "bayfront-draft";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export type Draft = {
  date: string; start: string; end: string; counts: Counts; notes: string;
  photos: number; // How many to ask for again.
  saveKey: string | null; // Set after a save attempt, so a retry can't add the visit twice.
};

const count = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

export function readDraft(): Draft | null {
  try {
    const { date, start, end, counts, notes, photos, saveKey } = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const { people, peopleWithDogs, dogs } = counts;
    if (!DATE.test(date) || !TIME.test(start) || !TIME.test(end) || typeof notes !== "string") return null;
    if (![people, peopleWithDogs, dogs, photos].every(count)) return null;
    if (peopleWithDogs > people || (dogs && !peopleWithDogs)) return null;
    return {
      date, start, end, counts: { people, peopleWithDogs, dogs }, notes, photos,
      saveKey: typeof saveKey === "string" ? saveKey : null,
    };
  } catch {
    return null; // Nothing saved, or storage is disabled.
  }
}

export function keepDraft(draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch { /* The form still works without storage. */ }
}
