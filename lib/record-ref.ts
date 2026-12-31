// Organizers cite records as "Report #42" or "Feedback #17".
export type RecordKind = "Report" | "Feedback";

// Accepts a copied ID, with or without the "#". A bare number needs a known kind.
export function parseRef(text: string, fallback?: RecordKind) {
  const match = /^\s*(report|feedback)?\s*#?\s*([1-9]\d{0,17})\s*$/i.exec(text);
  if (!match) return null;
  const word = match[1]?.toLowerCase();
  const kind = word === "report" ? "Report" : word === "feedback" ? "Feedback" : fallback;
  return kind ? { kind, id: match[2] } : null;
}

// A report label is for Search. Numeric IDs in old links still mean the original row.
export function reportLabel(text: string) {
  const ref = parseRef(text, "Report");
  if (ref) return ref.kind === "Report" ? ref.id : null;
  const letters = /^(?:report\s+|(?:report\s*)?#\s*)([a-z]{1,14})$/i.exec(text.trim());
  if (letters) return letters[1].toUpperCase();
  return /^[A-Z]{1,2}$/.test(text.trim()) ? text.trim() : null;
}
