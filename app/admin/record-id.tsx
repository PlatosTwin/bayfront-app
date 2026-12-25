"use client";

import { useEffect, useState } from "react";
import { Icon } from "../icons";
import type { RecordKind } from "@/lib/record-ref";

export function RecordId({ kind, id }: { kind: RecordKind; id: string }) {
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${kind} #${id}`);
      setStatus("Copied");
    } catch {
      setStatus("Couldn’t copy. Select the ID instead.");
    }
  }

  return (
    <div className="record-id">
      <span>{kind} #{id}</span>
      <button type="button" onClick={copy} aria-label={`Copy ID for ${kind.toLowerCase()} #${id}`} title="Copy ID">
        <Icon name={status === "Copied" ? "check" : "copy"} size={17} />
      </button>
      <span role="status">{status}</span>
    </div>
  );
}
