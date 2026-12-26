import { useEffect, useRef, useState } from "react";

// A small button on a report. Its tip opens on hover, focus or tap, unless a tap does something else.
export function ReportHint({ className, label, tip, tipId, review, children }: {
  className: string; label?: string; tip: string; tipId: string; review?: () => void; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const returning = useRef(false);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [open]);

  return (
    <span className={review ? "report-hint review-hint" : "report-hint icon-hint"}
      onPointerEnter={event => { if (event.pointerType !== "touch") setOpen(true); }}
      onPointerLeave={event => { if (event.pointerType !== "touch") setOpen(false); }}>
      <button type="button" className={className} aria-label={label}
        aria-haspopup={review ? "dialog" : undefined} aria-describedby={tipId}
        onFocus={() => {
          // Closing the form returns focus here. That isn't a request for the tip.
          if (returning.current) returning.current = false;
          else setOpen(true);
        }} onBlur={() => setOpen(false)}
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(!review);
          returning.current = !!review;
          review?.();
        }}>
        {children}
      </button>
      <span role="tooltip" id={tipId} hidden={!open}>{tip}</span>
    </span>
  );
}
