export type Counts = { people: number; peopleWithDogs: number; dogs: number };
export type CountName = keyof Counts;

export function countRange(name: CountName, counts: Counts, limit: number) {
  const { people, peopleWithDogs, dogs } = counts;
  const min = name === "people" ? peopleWithDogs : name === "peopleWithDogs" && dogs > 0 ? 1 : 0;
  const max = name === "peopleWithDogs" ? people : name === "dogs" && !peopleWithDogs ? 0 : limit;
  return { min, max };
}

// A held button must use the latest counts, even if another field changes mid-press.
export function changeCount(counts: Counts, name: CountName, next: number | ((value: number) => number), limit: number) {
  const { min, max } = countRange(name, counts, limit);
  const value = typeof next === "function" ? next(counts[name]) : next;
  return { ...counts, [name]: Math.max(min, Math.min(max, value)) };
}

// A quick press uses the button's native click. A held press repeats one unit
// at a time, then consumes the click generated on release.
export function startCountHold(step: () => void) {
  let ticks = 0;
  let stopped = false;
  let timer = setTimeout(repeat, 400);

  function repeat() {
    if (stopped) return;
    ticks++;
    step();
    if (!stopped) timer = setTimeout(repeat, ticks < 6 ? 140 : ticks < 16 ? 90 : 60);
  }

  return () => {
    stopped = true;
    clearTimeout(timer);
    return ticks > 0;
  };
}
