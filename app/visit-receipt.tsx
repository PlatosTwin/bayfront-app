import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { COVERAGE_GOAL, coverageImpact, hourLabel } from "@/lib/coverage";
import { minutes } from "@/lib/visit-time";
import { Icon } from "./icons";
import type { DaysResponse } from "./past-days";

export type UndoWindow = { deadline: number; duration: number };

const thanks = "Your report helps us understand how people use the park.";

export function ReceiptImpact({ date, start, end }: { date: string; start: string; end: string }) {
  const [slots, setSlots] = useState<ReturnType<typeof coverageImpact>>([]);
  useEffect(() => {
    // Fetch public intervals separately so a failed or slow lookup never delays Undo.
    const controller = new AbortController();
    fetch("/api/days?days=1", { cache: "no-store", signal: controller.signal })
      .then(res => res.ok ? res.json() : Promise.reject())
      .then((data: DaysResponse) => {
        if (controller.signal.aborted || data.today !== date) return;
        const entries = data.days.find(day => day.date === date)?.entries ?? [];
        const published = entries.map(entry => ({ start: minutes(entry.start), end: minutes(entry.end) }));
        setSlots(coverageImpact(date, published, { start: minutes(start), end: minutes(end) }));
      })
      .catch(() => { /* Keep the general thank-you when coverage is unavailable. */ });
    return () => controller.abort();
  }, [date, start, end]);

  const expected = coverageImpact(date, [], { start: minutes(start), end: minutes(end) });
  const reached = slots.some(slot => slot.reached);
  const partial = slots.length === 1 && slots[0].minutes < COVERAGE_GOAL;
  return (
    <div className="receipt-impact">
      {/* Hold the height of the tallest result, so Undo doesn't move when coverage arrives. */}
      <div className="impact-space" aria-hidden="true">
        {expected.map(slot => <strong key={slot.hour}>{hourLabel(slot.hour)} · {COVERAGE_GOAL} of {COVERAGE_GOAL} minutes covered</strong>)}
        <span>Thanks! Your visit helped reach {COVERAGE_GOAL} minutes of counting in an hour.</span>
      </div>
      <div className="impact-space" aria-hidden="true">
        <strong>Thanks for counting!</strong><span>{thanks}</span>
      </div>
      <div role="status">
        {slots.length === 0 && <strong>Thanks for counting!</strong>}
        {slots.map(slot => (
          <strong key={slot.hour}>
            {slot.minutes >= COVERAGE_GOAL
              ? `${hourLabel(slot.hour)} is ${slot.reached ? "now " : ""}covered`
              : `${partial ? "" : hourLabel(slot.hour) + " · "}${slot.minutes} of ${COVERAGE_GOAL} minutes covered`}
          </strong>
        ))}
        <span>{!slots.length ? thanks
          : reached ? `Thanks! Your visit helped reach ${COVERAGE_GOAL} minutes of counting in an hour.`
          : partial ? `Thanks for helping cover ${hourLabel(slots[0].hour)}.`
          : "Thanks for helping us count today."}</span>
      </div>
    </div>
  );
}

// Undo keeps its space after it is dismissed or ends, so the buttons below stay put.
export function SaveToast({ windowInfo, onUndo, busy, error, ended }: {
  windowInfo: UndoWindow; onUndo: () => void; busy: boolean; error: string; ended: boolean;
}) {
  const toast = useRef<HTMLDivElement>(null);
  const [dismissed, setDismissed] = useState(false);
  const inlineUndo = useRef<HTMLButtonElement>(null);
  const { duration, deadline } = windowInfo;
  const [seconds, setSeconds] = useState(Math.ceil(duration / 1000));

  useEffect(() => {
    if (busy || error || ended) return;
    const timer = window.setInterval(() => {
      setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 250);
    return () => window.clearInterval(timer);
  }, [deadline, busy, error, ended]);

  function close() {
    flushSync(() => setDismissed(true));
    inlineUndo.current?.focus();
  }

  useEffect(() => {
    if (dismissed || ended) return;
    function outside(event: MouseEvent) {
      // Let the same click reach the chosen receipt action.
      if (!toast.current?.contains(event.target as Node)) setDismissed(true);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && toast.current?.getClientRects().length) close();
    }
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [dismissed, ended]);

  const away = dismissed || ended;
  return (
    <div className="undo-space">
      {ended ? <p className="undo-ended">Undo has ended.</p> : dismissed && <div>
        {error && <p role="alert">{error}</p>}
        <button ref={inlineUndo} className="btn" type="button" disabled={busy} onClick={onUndo}>
          {busy ? "Undoing…" : error ? "Retry Undo" : <>Undo<span aria-hidden="true"> · {seconds}s</span></>}
        </button>
      </div>}
      <div className={away ? "save-toast away" : "save-toast"} ref={toast}>
        <div className="save-toast-content">
          <div id="save-toast-message">
            {error && !away ? <p role="alert">{error}</p> : busy ? <p role="status">Undoing…</p> : (
              <>
                <p>Need to change something?</p>
                <p aria-hidden="true">Undo to edit · {seconds}s</p>
                <span className="sr-only">Undo within {Math.ceil(duration / 1000)} seconds to edit.</span>
              </>
            )}
          </div>
          <button type="button" className="btn" onClick={onUndo} disabled={busy} aria-describedby="save-toast-message">
            {busy ? <span className="spinner" aria-label="Undoing" /> : error ? "Retry" : "Undo"}
          </button>
          <button type="button" className="toast-close" onClick={close} aria-label="Dismiss save notification">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="save-toast-track" aria-hidden="true" hidden={busy || !!error}>
          <div className="save-toast-line" style={{ animationDuration: `${duration}ms` }} />
        </div>
      </div>
    </div>
  );
}
