"use client";

import { Icon } from "../icons";
import { useCopy } from "../use-copy";
import type { RecordKind } from "@/lib/record-ref";

export function RecordId({ kind, id }: { kind: RecordKind; id: string }) {
  const { status, copy } = useCopy(`${kind} #${id}`, "Couldn’t copy. Select the ID instead.");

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
