import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { FEEDBACK_TYPES, LIMITS } from "@/lib/park";
import { browserVisit, trackAction } from "@/lib/browser-visit";
import { reportClientIssue } from "@/lib/client-errors";
import { Icon } from "./icons";

export function FeedbackButton({ dialog, receipt = false }: {
  dialog: RefObject<HTMLDialogElement | null>; receipt?: boolean;
}) {
  return (
    <button type="button" className={receipt ? "btn leave-feedback" : "feedback-open"} aria-haspopup="dialog"
      onClick={event => {
        trackAction("feedback_open");
        event.currentTarget.focus({ preventScroll: true });
        dialog.current?.showModal();
        dialog.current?.querySelector(".dialog-scroll")?.scrollTo(0, 0);
      }}>
      <Icon name="message" size={16} /> {receipt ? "Leave feedback" : "Feedback"}
    </button>
  );
}

export type ReviewTarget = { id: string; label: string };

// Unsent flag messages, by report, until the page closes. Share feedback keeps its own text.
const unsentFlags = new Map<string, string>();

export function FeedbackDialog({ dialog, report, onClose }: {
  dialog: RefObject<HTMLDialogElement | null>; report?: ReviewTarget; onClose?: () => void;
}) {
  const confirmation = useRef<HTMLParagraphElement>(null);
  const messageField = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const sending = status === "sending";
  const missingMessage = report ? "Tell the organizers what seems wrong with this report." : "Add a message before sending.";
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    if (status === "sent" && dialog.current?.open) confirmation.current?.focus();
  }, [dialog, status]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const fields = new FormData(event.currentTarget);
    const message = String(fields.get("message")).trim();
    if (!message) {
      setError(missingMessage);
      messageField.current?.focus();
      return;
    }
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          category: fields.get("category"), reportId: report?.id, message,
          email: fields.get("email"), visit: browserVisit("touch"),
        }),
      });
      if (response.ok) {
        trackAction("feedback_sent");
        if (report) unsentFlags.delete(report.id);
        setStatus("sent");
        return;
      }
      trackAction("feedback_failed");
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "Couldn’t send your message. Please try again.");
    } catch {
      trackAction("feedback_failed");
      reportClientIssue("feedback_network");
      setError("Check your connection and try sending again.");
    }
    setStatus("idle");
  }

  return (
    <dialog ref={dialog} className="card feedback" aria-labelledby={titleId}
      onClose={() => { if (status === "sent") setStatus("idle"); onClose?.(); }}>
      <div className="feedback-heading">
        <h2 id={titleId}>{report ? "Ask organizers to check a report" : "Share feedback"}</h2>
        <button type="button" aria-label={report ? "Close review request" : "Close feedback"}
          onClick={() => dialog.current?.close()}>
          <Icon name="close" size={23} />
        </button>
      </div>
      {status === "sent" ? (
        <div className="stack dialog-scroll">
          <p tabIndex={-1} ref={confirmation}>
            {report ? "Thanks! Your review request went to the organizers." : "Thanks! Your message went to the organizers."}
          </p>
          <button type="button" className="btn primary" onClick={() => dialog.current?.close()}>Done</button>
        </div>
      ) : (
        <form className="dialog-scroll" onSubmit={submit}>
          <span className="sr-only" role="status">{sending ? "Sending…" : ""}</span>
          <fieldset className="stack" disabled={sending}>
            {report && <p className="hint">{report.label}</p>}
            <p className="hint">{report ? "On this site, only organizers can read your request. Sending a request doesn’t change the report."
              : "On this site, only organizers can read your message."}</p>
            {!report && <fieldset className="feedback-types" aria-label="Message type">
              {FEEDBACK_TYPES.map((type, i) => (
                <label key={type}>
                  <input type="radio" name="category" value={type} defaultChecked={i === 0} />
                  {type}
                </label>
              ))}
            </fieldset>}
            <label className="field">
              {report ? "What do you think is wrong with this report?" : "Message"}
              <textarea name="message" rows={4} ref={messageField}
                placeholder={report ? undefined : "What would you like us to know?"}
                aria-invalid={error === missingMessage} aria-describedby={error === missingMessage ? errorId : undefined}
                defaultValue={report && unsentFlags.get(report.id)}
                onChange={event => {
                  if (report) unsentFlags.set(report.id, event.target.value);
                  if (error === missingMessage) setError("");
                }}
                required maxLength={LIMITS.feedback} />
            </label>
            <label className="field">
              Email for a reply (optional)
              <input type="email" name="email" autoComplete="email" maxLength={LIMITS.email} />
            </label>
            {error && <p className="error" role="alert" id={errorId}>{error}</p>}
            <button className="btn primary" type="submit" aria-busy={sending}>
              {sending && <span className="spinner" aria-hidden="true" />}
              {sending ? "Sending…" : report ? "Request review" : "Send feedback"}
            </button>
          </fieldset>
        </form>
      )}
    </dialog>
  );
}
