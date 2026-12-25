import { useEffect, useRef, useState } from "react";
import { countRange, startCountHold, type CountName, type Counts } from "@/lib/counter";
import { LIMITS } from "@/lib/park";
import { Icon, type IconName } from "./icons";

function CountButton({ label, direction, disabled, step, explain }: {
  label: string; direction: 1 | -1; disabled: boolean; step: () => void; explain?: () => void;
}) {
  const press = useRef<{ pointer: number; stop: () => boolean } | null>(null);
  const skipClick = useRef(false);

  function end(cancel = false) {
    if (!press.current) return;
    skipClick.current = press.current.stop() || cancel;
    press.current = null;
  }

  useEffect(() => {
    const cancel = () => end(true);
    if (disabled) return cancel();
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    window.addEventListener("hashchange", cancel);
    return () => {
      cancel();
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
      window.removeEventListener("hashchange", cancel);
    };
  }, [disabled]);

  function outside(e: React.PointerEvent<HTMLButtonElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
  }

  return (
    // Native disabled drops focus as soon as the count reaches a limit.
    <button type="button" aria-disabled={disabled} tabIndex={disabled && !explain ? -1 : undefined}
      aria-label={`${direction === 1 ? "One more" : "One fewer"}: ${label}`}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        if (disabled) return;
        end(true);
        skipClick.current = false;
        const button = e.currentTarget;
        button.setPointerCapture(e.pointerId);
        const stop = startCountHold(() => {
          if (button.matches(':disabled, [aria-disabled="true"]') || !button.getClientRects().length) end(true);
          else step();
        });
        press.current = { pointer: e.pointerId, stop };
      }}
      onPointerMove={e => { if (press.current?.pointer === e.pointerId && outside(e)) end(true); }}
      onPointerUp={e => { if (press.current?.pointer === e.pointerId) end(outside(e)); }}
      onPointerCancel={() => end(true)}
      onLostPointerCapture={() => end(true)}
      onContextMenu={e => e.preventDefault()}
      onClick={e => {
        if (disabled) explain?.();
        else if (!skipClick.current || e.detail === 0) step();
        skipClick.current = false;
      }}>
      <Icon name={direction === 1 ? "plus" : "minus"} size={22} />
    </button>
  );
}

export const counterFields = [
  { name: "people", icon: "people", label: "Total people" },
  { name: "peopleWithDogs", icon: "walker", label: "People with dogs" },
  { name: "dogs", icon: "paw", label: "Dogs" },
] as const;

export function Counter({ name, icon, label, counts, onChange, invalid, onHint }: {
  name: CountName; icon: IconName; label: string; counts: Counts;
  onChange: (name: CountName, next: React.SetStateAction<number>, hint?: string) => void;
  invalid: boolean; onHint: (text: string) => void;
}) {
  const value = counts[name];
  const { min, max } = countRange(name, counts, LIMITS.maxCount);
  const lowerHint = name === "people" ? `Total people must be at least ${min}.` : "Set Dogs to 0 first.";
  const upperHint = max === LIMITS.maxCount ? `The maximum is ${max}.`
    : name === "dogs" ? "Count people with dogs first." : "Increase Total people first.";
  // A partial number can be below the minimum while replacing, for example, 15 with 20.
  const [partial, setPartial] = useState<string | null>(null);
  function step(by: number) {
    setPartial(null);
    onChange(name, current => current + by);
  }
  return (
    <div className="counter" onPointerDownCapture={() => { if (!max) onHint(upperHint); }}>
      <label htmlFor={name}><Icon name={icon} size={26} /> {label}</label>
      <div className="stepper">
        <CountButton label={label} direction={-1} step={() => step(-1)} disabled={value <= min}
          explain={min > 0 ? () => onHint(lowerHint) : undefined} />
        <input
          name={name} id={name} inputMode="numeric" pattern="[0-9]*" autoComplete="off"
          value={partial ?? value} placeholder={String(min)} disabled={!max} title={!max ? upperHint : undefined}
          onFocus={e => {
            if (!value) setPartial("");
            const field = e.currentTarget;
            requestAnimationFrame(() => { if (field === document.activeElement) field.select(); });
          }}
          onBlur={() => setPartial(null)}
          onKeyDown={e => {
            if (e.key === "Enter" && min > 0 && partial !== null) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          onChange={e => {
            const digits = e.target.value.replace(/\D/g, "");
            const next = Number(digits);
            setPartial(!digits ? "" : next > 0 && next < min ? String(next) : null);
            onChange(name, next, next < min ? lowerHint : next > max ? upperHint : "");
          }}
          required={name === "people" || (name === "dogs" && counts.peopleWithDogs > 0)}
          aria-invalid={invalid} aria-describedby={invalid ? "error" : name === "people" ? "tally-hint count-help" : "count-help"}
        />
        <CountButton label={label} direction={1} step={() => step(1)} disabled={value >= max}
          explain={() => onHint(upperHint)} />
      </div>
    </div>
  );
}
