import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { VISIT_STEP_MINUTES, visitTimes } from "@/lib/park";
import { changeTimePart, clockParts, fmtTime, type TimePart } from "@/lib/visit-time";
import { trackAction } from "@/lib/browser-visit";
import { Icon } from "./icons";

const wheels = {
  hour: { label: "Hour", first: 1, step: 1, count: 12, copies: 7 },
  minute: { label: "Minute", first: 0, step: VISIT_STEP_MINUTES, count: 60 / VISIT_STEP_MINUTES, copies: 7 },
  period: { label: "AM or PM", first: 0, step: 1, count: 2, copies: 1 },
};

function text(part: TimePart, value: number) {
  if (part === "period") return value ? "PM" : "AM";
  return part === "minute" ? String(value).padStart(2, "0") : String(value);
}

function Wheel({ part, value, change }: {
  part: TimePart; value: number; change: (value: number) => void;
}) {
  const { label, first, step, count, copies } = wheels[part];
  const middle = Math.floor(copies / 2) * count;
  const current = middle + (value - first) / step;
  const selectedRow = useRef(current);
  const rowHeight = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drag = useRef<{ y: number; top: number } | null>(null);
  const clamp = (index: number) => Math.max(0, Math.min(count * copies - 1, index));
  const numberAt = (index: number) => first + (index % count) * step;

  // Position the initial selection once. Repositioning on every render interrupts iOS momentum.
  useLayoutEffect(() => {
    const el = list.current!;
    const row = el.firstElementChild!;
    // Scroll snap may already have moved scrollTop after a resize. Restore
    // the selected row by index rather than interpreting it as a new time.
    function position() {
      const next = row.getBoundingClientRect().height;
      if (next && next !== rowHeight.current) {
        if (settle.current) clearTimeout(settle.current);
        rowHeight.current = next;
        el.scrollTop = selectedRow.current * next;
      }
    }
    position();
    const observer = new ResizeObserver(position);
    observer.observe(row);
    return () => {
      observer.disconnect();
      if (settle.current) clearTimeout(settle.current);
    };
  }, []);

  function select(index: number) {
    const el = list.current!;
    const row = clamp(index);
    selectedRow.current = row;
    el.scrollTop = row * rowHeight.current;
    if (numberAt(row) !== value) change(numberAt(row));
  }

  return (
    <div className="time-wheel" ref={list} role="spinbutton" tabIndex={0}
      aria-label={label} aria-valuenow={value} aria-valuetext={text(part, value)}
      aria-valuemin={first} aria-valuemax={numberAt(count - 1)}
      onScroll={e => {
        const el = e.currentTarget;
        const height = el.firstElementChild!.getBoundingClientRect().height;
        if (!height || height !== rowHeight.current) return;
        const index = clamp(Math.round(el.scrollTop / height));
        selectedRow.current = index;
        if (numberAt(index) !== value) change(numberAt(index));
        // Recenter only after the wheel settles, so 55 → 00 and 12 → 1 keep rolling.
        if (settle.current) clearTimeout(settle.current);
        if (copies > 1 && (index < count || index >= (copies - 1) * count)) {
          settle.current = setTimeout(() => {
            if (!drag.current) el.scrollTop = (middle + index % count) * height;
          }, 180);
        }
      }}
      onKeyDown={e => {
        const page = part === "minute" ? 3 : 1;
        switch (e.key) {
          case "ArrowUp": select(current + 1); break;
          case "ArrowDown": select(current - 1); break;
          case "PageUp": select(current + page); break;
          case "PageDown": select(current - page); break;
          case "Home": select(middle); break;
          case "End": select(middle + count - 1); break;
          default: return;
        }
        e.preventDefault();
      }}
      onPointerDown={e => {
        if (e.pointerType !== "mouse" || e.button !== 0) return;
        drag.current = { y: e.clientY, top: e.currentTarget.scrollTop };
      }}
      onPointerMove={e => {
        if (!drag.current || e.pointerType !== "mouse" || !(e.buttons & 1)) return;
        const el = e.currentTarget;
        const delta = drag.current.y - e.clientY;
        if (Math.abs(delta) < 4 && !el.hasPointerCapture(e.pointerId)) return;
        el.setPointerCapture(e.pointerId);
        el.style.scrollSnapType = "none";
        el.scrollTop = drag.current.top + delta;
      }}
      onPointerUp={() => { drag.current = null; }}
      onLostPointerCapture={e => {
        const el = e.currentTarget;
        drag.current = null;
        if (e.pointerType === "mouse") {
          select(Math.round(el.scrollTop / rowHeight.current));
          el.style.scrollSnapType = "";
        }
      }}>
      {Array.from({ length: count * copies }, (_, index) => (
        <span key={index} aria-hidden="true" className={numberAt(index) === value ? "chosen" : undefined}
          onClick={() => select(index)}>{text(part, numberAt(index))}</span>
      ))}
    </div>
  );
}

export default function TimePicker({ name, label, date, value, invalid, onChange }: {
  name: "start" | "end"; label: string; date: string; value: string; invalid: boolean;
  onChange: React.Dispatch<React.SetStateAction<string>>;
}) {
  const field = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const original = useRef(value);
  const [clock, setClock] = useState<ReturnType<typeof visitTimes> | null>(null);
  const open = clock !== null;
  const parts = clockParts(value);

  useLayoutEffect(() => {
    if (!open) return;
    const reveal = () => panel.current?.scrollIntoView({ block: "nearest" });
    reveal();
    panel.current?.querySelector<HTMLElement>('[role="spinbutton"]')?.focus({ preventScroll: true });
    // Follow a rotation. A phone's address bar changes only the height, often mid-scroll.
    let width = window.innerWidth;
    const resized = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      reveal();
    };
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setClock(null);
    function outside(event: Event) {
      const target = event.target as Node;
      if (field.current?.contains(target)) return;
      // iPhone browsers don't focus a tapped button. Focus goes to the page area around it,
      // and closing then would remove Now before its click arrives.
      if (event.type === "focusin" && target.contains(field.current)) return;
      close();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("visibilitychange", close);
    window.addEventListener("hashchange", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("visibilitychange", close);
      window.removeEventListener("hashchange", close);
    };
  }, [open]);

  useEffect(() => {
    if (!clock) return;
    // Keep the last completed five-minute mark and the date current across midnight.
    const timer = window.setTimeout(() => setClock(visitTimes()), 60_000 - Date.now() % 60_000);
    return () => window.clearTimeout(timer);
  }, [clock]);

  function finish() {
    setClock(null);
    trigger.current?.focus();
  }

  return (
    <div className="time-field" ref={field} onKeyDown={e => {
      if (!open) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (value !== original.current) onChange(original.current);
        finish();
      } else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        finish();
      }
    }}>
      <button type="button" className="picker" name={name} ref={trigger}
        aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? `${name}-picker` : undefined}
        aria-describedby={invalid ? "error" : undefined}
        onClick={() => {
          original.current = value;
          if (!open) trackAction(name === "start" ? "start_open" : "end_open");
          setClock(open ? null : visitTimes());
        }}>
        <span><Icon name="clock" size={15} /> {label} <Icon name="down" size={13} /></span>
        {fmtTime(value)}
      </button>
      {clock && (
        <div className="time-panel" id={`${name}-picker`} ref={panel} role="dialog" aria-label={`${label} time`}
          aria-describedby={`${name}-instructions`}>
          <p className="sr-only" id={`${name}-instructions`}>
            Use Up and Down to change a value. Press Enter to accept or Escape to cancel.
          </p>
          <div className="wheel-actions">
            {date === clock.date ? (
              <button type="button" className="wheel-now" onClick={() => {
                const now = visitTimes();
                trackAction("time_now");
                if (date === now.date) onChange(now.end);
                finish();
              }}>
                <Icon name="clock" size={17} /> Now <span>{fmtTime(clock.end)}</span>
              </button>
            ) : <span>{label}</span>}
            <button type="button" onClick={finish}>Done</button>
          </div>
          <div className="wheels">
            {(["hour", "minute", "period"] as const).map(part => (
              <Wheel key={part} part={part} value={parts[part]}
                change={next => onChange(current => changeTimePart(current, part, next))} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
