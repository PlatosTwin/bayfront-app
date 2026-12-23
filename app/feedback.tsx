import { useEffect, useRef, useState } from "react";
import { FEEDBACK_TYPES, LIMITS } from "@/lib/park";
import { browserVisit, trackAction } from "@/lib/browser-visit";
import { reportClientIssue } from "@/lib/client-errors";
import { Icon } from "./icons";

export default function Feedback() {
  const dialog = useRef<HTMLDialogElement>(null);
  const confirmation = useRef<HTMLParagraphElement>(null);
  const messageField = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const sending = status === "sending";
  const missingMessage = "Add a message before sending.";

  useEffect(() => {
    if (status === "sent" && dialog.current?.open) confirmation.current?.focus();
  }, [status]);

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
          category: fields.get("category"), message, email: fields.get("email"), visit: browserVisit("touch"),
        }),
      });
      if (response.ok) {
        trackAction("feedback_sent");
        setStatus("sent");
        return;
      }
      trackAction("feedback_failed");
      const data = await response.json().catch(() => ({}));
      setError(data.error ?? "Couldn’t send your feedback. Please try again.");
    } catch {
      trackAction("feedback_failed");
      reportClientIssue("feedback_network");
      setError("Check your connection and try sending again.");
    }
    setStatus("idle");
  }

  return (
    <>
      <button type="button" className="feedback-open" aria-haspopup="dialog"
        onClick={() => { trackAction("feedback_open"); dialog.current?.showModal(); }}>
        <Icon name="message" size={16} /> Feedback
      </button>
      <dialog ref={dialog} className="card feedback" aria-labelledby="feedback-title"
        onClose={() => { if (status === "sent") setStatus("idle"); }}>
        <div className="feedback-heading">
          <h2 id="feedback-title">Share feedback</h2>
          <button type="button" aria-label="Close feedback" onClick={() => dialog.current?.close()}>
            <Icon name="close" size={23} />
          </button>
        </div>
        {status === "sent" ? (
          <div className="stack">
            <p tabIndex={-1} ref={confirmation}>Thanks! Your message went to the organizers.</p>
            <button type="button" className="btn primary" onClick={() => dialog.current?.close()}>Done</button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <span className="sr-only" role="status">{sending ? "Sending feedback…" : ""}</span>
            <fieldset className="stack" disabled={sending}>
              <p className="hint">Only the organizers can read your message.</p>
              <fieldset className="feedback-types" aria-label="Message type">
                {FEEDBACK_TYPES.map((type, i) => (
                  <label key={type}>
                    <input type="radio" name="category" value={type} defaultChecked={i === 0} />
                    {type}
                  </label>
                ))}
              </fieldset>
              <label className="field">
                Message
                <textarea name="message" rows={4} ref={messageField} placeholder="What would you like us to know?"
                  aria-invalid={error === missingMessage} aria-describedby={error === missingMessage ? "feedback-error" : undefined}
                  onChange={() => { if (error === missingMessage) setError(""); }}
                  required maxLength={LIMITS.feedback} />
              </label>
              <label className="field">
                Email for a reply (optional)
                <input type="email" name="email" autoComplete="email" maxLength={200} />
              </label>
              {error && <p className="error" role="alert" id="feedback-error">{error}</p>}
              <button className="btn primary" type="submit" aria-busy={sending}>
                {sending && <span className="spinner" aria-hidden="true" />}
                {sending ? "Sending…" : "Send feedback"}
              </button>
            </fieldset>
          </form>
        )}
      </dialog>
    </>
  );
}
