import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "../icons";

// On a wide screen, each record is one line that opens in place. On a narrow one,
// the line is hidden and the whole card shows. Both stay mounted, so resizing the
// window never throws away an unfinished edit.
export function RecordList({ label, kind, columns, headings, select, children }: {
  label: string; kind: "reports" | "feedback"; columns?: string[]; headings?: ReactNode; select?: ReactNode; children: ReactNode;
}) {
  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const lines = [...event.currentTarget.querySelectorAll<HTMLElement>(".record-line")];
    const index = lines.indexOf(event.target as HTMLElement);
    if (index < 0) return;
    const next = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1
      : event.key === "Home" ? 0 : event.key === "End" ? lines.length - 1 : -2;
    if (next === -2) return;
    event.preventDefault();
    lines[next]?.focus();
  }
  return (
    <section className="record-list" data-kind={kind} aria-label={label} onKeyDown={navigate}>
      <div className="record-headings">
        {select}
        {headings ?? <div className="record-cells" aria-hidden="true"><span />{columns?.map(name => <span key={name}>{name}</span>)}</div>}
      </div>
      {children}
    </section>
  );
}

export function RecordRow({ id, displayId = id, name, startOpen, unread, select, cells, children }: {
  id: string; displayId?: string; name: string; startOpen: boolean; unread?: boolean; select?: ReactNode; cells: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="record-row" data-id={id} data-open={open} data-unread={unread}>
      <div className="record-top">
        {select}
        <button type="button" className="record-line record-cells" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="down" size={16} />
          <span><span className="sr-only">{name} </span>#{displayId}</span>
          {cells}
        </button>
      </div>
      <div className="record-body">{children}</div>
    </div>
  );
}
