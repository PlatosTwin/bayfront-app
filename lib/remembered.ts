// Contact details and the location choice from the last visit. They stay in this
// browser. Coordinates are never stored: each visit asks for the current position.
const key = "bayfront-details";
const fields = { name: 120, email: 200, phone: 40 };

export type Contact = { name: string; email: string; phone: string };
export type Remembered = Contact & { location: boolean };

const saved = (r: Remembered) => !!(r.name || r.email || r.phone || r.location);

export function recall(): Remembered {
  const result = { name: "", email: "", phone: "", location: false };
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    for (const field of ["name", "email", "phone"] as const)
      if (typeof value?.[field] === "string") result[field] = value[field].slice(0, fields[field]);
    result.location = value?.location === true;
  } catch { /* Storage disabled or unreadable. */ }
  return result;
}

// Returns whether this browser now holds any details.
export function remember(change: Partial<Remembered>) {
  const next = { ...recall(), ...change };
  for (const field of ["name", "email", "phone"] as const) next[field] = next[field].trim();
  try {
    if (saved(next)) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
  } catch { /* Storage disabled. */ }
  return saved(recall());
}

export function forget() {
  try { localStorage.removeItem(key); } catch { /* Storage disabled. */ }
}
