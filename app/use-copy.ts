import { useEffect, useState } from "react";

/** Copies text and reports the result for a moment. */
export function useCopy(text: string, failure: string) {
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied");
    } catch {
      setStatus(failure);
    }
  }
  return { status, copy };
}
