import { plural } from "./format";
import { manyDogsEach } from "./park";

// The report fields an organizer can correct, shared by the editor and the server.
export const EDIT_FIELDS = [
  "visit_date", "start_time", "end_time", "people", "people_with_dogs", "dogs", "notes", "name", "email", "phone",
] as const;
export type EditField = typeof EDIT_FIELDS[number];

export const FIELD_LABELS: Record<EditField, string> = {
  visit_date: "Date", start_time: "Start time", end_time: "End time", people: "Total people",
  people_with_dogs: "People with dogs", dogs: "Dogs", notes: "Visit notes", name: "Name", email: "Email", phone: "Phone",
};

// Changes to what the public sees. The report itself stays as it was sent.
export type StatusChanges = { excluded?: [boolean, boolean]; count_approved?: [boolean, boolean]; public_photos?: [number, number];
  // Set on the edit that erased contact details, and on earlier edits that lost their old values.
  contact_erased?: true; erased?: true };

// One photo as Admin describes it. Photos sent before "What we store" mentioned this have no source.
export type PhotoDetails = { source: "camera" | "library" | null; taken_at: string | null };

export type ReportEdit = {
  at: string; editor: string; reason: string; feedback: string | null;
  changes: Partial<Record<EditField, [string | number | null, string | number | null]>> & StatusChanges;
};

// One time an organizer erased details from a feedback message.
export type FeedbackErasure = { at: string; editor: string; reason: string; erased: ("email" | "message" | "device")[] };

// The automatic review flags, in the organizers' words.
export const FLAG_LABELS: Record<string, string> = {
  outside_park: "Outside park", odd_hour: "Unusual time", large_count: "Large count",
  possible_typo: "Possible typing mistake", older_photo: "Older photo",
};

// Why a report has the possible typing mistake flag, for Admin and the alert email.
export function typoReason(withDogs: number, dogs: number, sameTime: { id: string; dogs: number } | null, labels: Record<string, string>) {
  if (manyDogsEach(withDogs, dogs)) return `${plural(dogs, "dog")} for ${plural(withDogs, "person", "people")} with dogs`;
  return sameTime && `no dogs here, but report #${labels[sameTime.id]} counted ${sameTime.dogs} at the same time`;
}
