"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { blurPhoto } from "@/lib/photo-blur";
import type { ReviewPhoto } from "@/lib/photo-review-types";
import { fullDate, plural } from "@/lib/format";
import { Icon } from "../icons";
import { sendAdmin } from "./send";
import { confirmLeaving } from "./report-editor";
import "./photo-review.css";

type Circles = ReviewPhoto["circles"];
type Circle = Circles[number];
type Mode = "Draw" | "Before" | "After";
type Point = { x: number; y: number };
type Drag = Point & { pointer: number; kind: "move" | "resize" | "new" | "pan"; index: number; origin: Point };
const middle = { x: .5, y: .5 };
const clamp = (value: number, max: number, min = 0) => Math.max(min, Math.min(max, value));
const same = (a: Circles, b: Circles) => JSON.stringify(a) === JSON.stringify(b);
const keyOf = (row: ReviewPhoto) => row.entry + "/" + row.position;

// Mount a new canvas for each public ID. A slow load of the previous photo
// must never paint over the current one or enable its save button.
function Editor({ photo, marks, edit, undo, busy, save, next }: {
  photo: ReviewPhoto; marks: Circles; edit: (marks: Circles) => void; undo?: () => void;
  busy: boolean; save: () => void; next: (delta: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState<Mode>("Draw");
  const [active, setActive] = useState(marks.length - 1);
  const [preview, setPreview] = useState<Circles | null>(null);
  const [pan, setPan] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState(middle);
  const w = image?.naturalWidth ?? 1, h = image?.naturalHeight ?? 1;
  const size = Math.max(w, h);
  const selected = marks[active];
  const changed = !same(marks, photo.circles);
  const exposed = photo.blurred && marks.length === 0;
  const oversized = marks.reduce((total, c) => total + c[2] ** 2, 0) > 4_000_000;
  const drawing = mode === "Draw" && !pan;

  useEffect(() => {
    const original = new Image();
    original.onload = () => setImage(original);
    original.onerror = () => setFailed(true);
    original.src = "/api/admin/photos?id=" + encodeURIComponent(photo.publicId);
    return () => { original.onload = original.onerror = null; };
  }, [photo.publicId]);

  useEffect(() => {
    if (!image) return;
    const ctx = canvas.current!.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    if (mode === "After" && marks.length && !oversized) {
      const source = ctx.getImageData(0, 0, w, h);
      source.data.set(blurPhoto(source.data, w, h, marks));
      ctx.putImageData(source, 0, 0);
    }
  }, [image, mode, marks, w, h, oversized]);

  function changeMode(value: Mode) {
    setMode(value);
    setPan(false);
  }

  function view(x: number, y: number, scale = zoom) {
    const half = .5 / scale;
    setCenter({ x: clamp(x, 1 - half, half), y: clamp(y, 1 - half, half) });
    setZoom(scale);
    if (scale === 1) setPan(false);
  }

  function magnify() {
    const scale = Math.min(zoom * 2, 16);
    if (selected && drawing) view(selected[0] / w, selected[1] / h, scale);
    else view(center.x, center.y, scale);
  }

  // Leave normal page scrolling and browser zoom alone. Once the organizer
  // focuses the canvas, keep the point under the wheel stationary.
  const wheel = useEffectEvent((event: WheelEvent) => {
    if (document.activeElement !== canvas.current || drag.current || !event.deltaY || event.ctrlKey || event.metaKey) return;
    const scale = clamp(zoom * Math.exp(-clamp(event.deltaY, 160, -160) * .004), 16, 1);
    if (scale === zoom) return;
    event.preventDefault();
    const rect = canvas.current!.getBoundingClientRect();
    const dx = (event.clientX - rect.left) / rect.width - center.x;
    const dy = (event.clientY - rect.top) / rect.height - center.y;
    view(center.x + dx * (1 - zoom / scale), center.y + dy * (1 - zoom / scale), scale);
  });
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const listen = (event: WheelEvent) => wheel(event);
    element.addEventListener("wheel", listen, { passive: false });
    return () => element.removeEventListener("wheel", listen);
  }, [image]);

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * w / rect.width, y: (event.clientY - rect.top) * h / rect.height };
  }

  function begin(event: React.PointerEvent<HTMLCanvasElement>) {
    if (busy || drag.current || event.button !== 0) return;
    const { x, y } = point(event);
    let index = marks.length;
    let kind: Drag["kind"] = "new";
    if (!drawing) {
      if (zoom === 1) return;
      kind = "pan";
    } else if (!event.shiftKey) {
      for (let i = marks.length - 1; i >= 0; --i) {
        const [a, b, r] = marks[i], d = Math.hypot(a - x, b - y);
        if (d > 1.3 * r) continue;
        index = i;
        kind = d < .7 * r ? "move" : "resize";
        break;
      }
    }
    if (kind === "new" && marks.length >= 64) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (kind !== "pan") setActive(index);
    drag.current = { kind, index, pointer: event.pointerId, x, y, origin: center };
  }

  function move(event: React.PointerEvent<HTMLCanvasElement>, finish = false) {
    const g = drag.current;
    if (!g || g.pointer !== event.pointerId) return;
    if (finish) drag.current = null;
    const { x, y } = point(event);
    if (g.kind === "pan") {
      // The canvas itself moves underneath the pointer.
      view(center.x + (g.x - x) / w, center.y + (g.y - y) / h);
      return;
    }
    const [a, b, r] = marks[g.index] ?? [g.x, g.y, 0];
    const radius = Math.hypot(x - a, y - b) + r - Math.hypot(g.x - a, g.y - b);
    const value: Circle = g.kind === "move"
      ? [clamp(a + x - g.x, w), clamp(b + y - g.y, h), r]
      : [clamp(a, w), clamp(b, h), clamp(radius, size, 2)];
    const updated = marks.slice();
    updated[g.index] = value.map(n => Math.round(n * 100) / 100) as Circle;
    if (!finish) return setPreview(updated);
    setPreview(null);
    if (g.kind === "new" && radius < 2) return setActive(marks.length - 1);
    if (g.kind !== "new" && x === g.x && y === g.y) return;
    edit(updated);
  }

  function cancel() {
    if (!drag.current) return;
    setCenter(drag.current.origin);
    drag.current = null;
    setPreview(null);
    setActive(marks.length - 1);
  }

  function remove() {
    if (!selected) return;
    edit(marks.filter((_, i) => i !== active));
    setActive(marks.length - 2);
    changeMode("Draw");
  }

  function back() {
    undo?.();
    setActive(-1);
    changeMode("Draw");
  }

  const key = useEffectEvent((event: KeyboardEvent) => {
    if (busy || event.defaultPrevented || event.altKey || event.target instanceof HTMLSelectElement ||
      event.target instanceof HTMLInputElement || document.querySelector("dialog[open]")) return;
    const k = event.key;
    if (k === "Escape") { cancel(); changeMode("Draw"); return; }
    if (drag.current) return;
    if (event.metaKey || event.ctrlKey) {
      if (k === "z" && undo) { event.preventDefault(); back(); }
      return;
    }
    if (!event.shiftKey && (k === "ArrowLeft" || k === "ArrowRight")) {
      event.preventDefault();
      next(k === "ArrowLeft" ? -1 : 1);
      return;
    }
    if (!image || document.activeElement !== canvas.current) return;
    if (k === "p" && !oversized) changeMode(mode === "After" ? "Draw" : "After");
    else if (k === "o") changeMode(mode === "Before" ? "Draw" : "Before");
    else if (k === "Enter" && !event.repeat && marks.length < 64) {
      edit([...marks, [center.x * w, center.y * h, Math.max(2, Math.round(size / (24 * zoom)))]]);
      setActive(marks.length);
      changeMode("Draw");
    } else if (k === "Delete" || k === "Backspace") remove();
    else if (k === " " && marks.length) {
      changeMode("Draw");
      setActive((active + 1) % marks.length);
      const [x, y] = marks[(active + 1) % marks.length];
      view(x / w, y / h);
    } else if (selected && (["+", "=", "-"].includes(k) || (event.shiftKey && k.startsWith("Arrow")))) {
      const [x, y, r] = selected;
      const a = clamp(x + (k === "ArrowLeft" ? -1 : k === "ArrowRight" ? 1 : 0), w);
      const b = clamp(y + (k === "ArrowUp" ? -1 : k === "ArrowDown" ? 1 : 0), h);
      const radius = clamp(r + (k === "-" ? -1 : k === "+" || k === "=" ? 1 : 0), size, 2);
      edit(marks.map((c, i) => i === active ? [a, b, radius] : c));
      view(a / w, b / h);
      changeMode("Draw");
    } else return;
    event.preventDefault();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => key(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  if (failed) return <p className="error" role="alert">Couldn’t load this photo. Refresh the list and try again.</p>;
  if (!image) return <p className="photo-placeholder" role="status">Loading photo…</p>;

  return <>
    <div className="photo-stage">
      <div className="photo-window" style={{ width: `min(100%, ${58 * w / h}svh)`, aspectRatio: `${w}/${h}` }}>
        <div className="photo-plane" style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%`,
          left: `${50 - center.x * zoom * 100}%`, top: `${50 - center.y * zoom * 100}%` }}>
          <canvas ref={canvas} aria-label="Photo editor" tabIndex={0} width={w} height={h} aria-describedby="circle-help"
            style={{ cursor: drawing ? "crosshair" : zoom > 1 ? "grab" : "default" }}
            onPointerDown={begin} onPointerMove={e => move(e)} onPointerUp={e => move(e, true)}
            onPointerCancel={cancel} onLostPointerCapture={cancel} />
          {mode === "Draw" && <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`}>
            {(preview ?? marks).map(([x, y, r], i) =>
              <circle key={i} cx={x} cy={y} r={r} fill="none" vectorEffect="non-scaling-stroke"
                stroke={active === i ? "#ffde59" : "white"} strokeWidth={2} />)}
          </svg>}
        </div>
      </div>
    </div>
    <div className="photo-tools">
      <div className="photo-group" role="group" aria-label="Photo view">
        {(["Draw", "Before", "After"] as const).map(value =>
          <button key={value} disabled={value === "After" && oversized}
            aria-pressed={mode === value && !pan} onClick={() => changeMode(value)}>{value}</button>)}
      </div>
      <div className="photo-group">
        <button aria-label="Zoom out" disabled={zoom === 1} onClick={() => view(center.x, center.y, Math.max(1, zoom / 2))}><Icon name="minus" /></button>
        <button aria-label="Fit photo" title="Fit photo" onClick={() => view(.5, .5, 1)}>{Math.round(zoom * 10) / 10}×</button>
        <button aria-label="Zoom in" disabled={zoom === 16} onClick={magnify}><Icon name="plus" /></button>
        {zoom > 1 && <button aria-pressed={pan} onClick={() => { setMode("Draw"); setPan(!pan); }}>Pan</button>}
      </div>
      <div className="photo-group">
        <button disabled={busy || !undo} onClick={back}>Undo</button>
        <button disabled={busy || !selected} onClick={remove}>Remove</button>
      </div>
      <button className="btn primary" disabled={busy || !!preview || exposed || oversized || (photo.reviewed && !changed)} onClick={save}>
        <Icon name="check" size={17} />{busy ? "Saving…" : marks.length || photo.blurred ? "Save & next" : "Looks good"}
      </button>
    </div>
    <div className="photo-hints">
      <p role="status">{plural(marks.length, "circle")}{changed && " · Unsaved"}
        {selected && <span className="sr-only">. Circle {active + 1} at {Math.round(selected[0])}, {Math.round(selected[1])}. Radius {Math.round(selected[2])}.</span>}
      </p>
      <p>{oversized ? "Reduce the size or number of circles to continue." :
        exposed ? "Keep at least one circle on a blurred photo." :
        pan ? "Drag to move the photo. Choose Draw to mark faces." :
        mode === "After" ? "Saving replaces the public copy and keeps the original for organizers." :
        mode === "Before" ? "Original photo. Choose Draw to edit circles." :
        marks.length === 64 ? "You can add up to 64 circles." :
        "Drag from a face’s center to draw. Drag inside a circle to move it or drag its edge to resize."}</p>
      <details>
        <summary>Keyboard tips</summary>
        <p id="circle-help">Use Left and Right to change photos. Focus the photo and press Enter to add a circle, Space to select the next circle, Shift + arrows to move it, + or − to resize, and Delete to remove. Press O for the original or P for a preview.</p>
      </details>
    </div>
  </>;
}

// Drafts stay in this tab, keyed by the version of the public photo we saw.
// Never apply a draft to a replacement, even if it occupies the same slot.
export function PhotoReview({ rows, onSave, refresh }: {
  rows: ReviewPhoto[]; onSave: (updated: ReviewPhoto) => void; refresh: () => void;
}) {
  const [reviewed, setReviewed] = useState(false);
  const [current, setCurrent] = useState("");
  const [history, setHistory] = useState<Record<string, Circles[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const position = useRef<HTMLParagraphElement>(null);
  const list = rows.filter(row => row.reviewed === reviewed);
  const pending = rows.filter(row => !row.reviewed).length;
  const index = Math.max(0, list.findIndex(row => keyOf(row) === current));
  const photo = list[index];
  const stack = photo ? history[photo.publicId] ?? [] : [];
  const marks = photo && (stack.at(-1) ?? photo.circles);
  const dirty = (row: ReviewPhoto) => {
    const draft = history[row.publicId]?.at(-1);
    return draft && !same(draft, row.circles);
  };
  const unsaved = rows.some(dirty);

  function choose(row?: ReviewPhoto) {
    if (busy) return;
    setCurrent(row ? keyOf(row) : "");
    setError("");
    setNotice("");
  }

  function next(delta: number) {
    if (list.length < 2 || busy) return;
    choose(list[(index + delta + list.length) % list.length]);
    // The previous canvas disappears on keyboard navigation.
    if (document.activeElement instanceof HTMLCanvasElement) position.current?.focus({ preventScroll: true });
  }

  function edit(updated: Circles) {
    if (same(updated, marks)) return;
    setError("");
    setNotice("");
    setHistory({ ...history, [photo.publicId]: [...stack.slice(-99), updated] });
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await sendAdmin("PATCH", { action: "review_photo", publicId: photo.publicId, circles: marks });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Couldn’t save. Try again.");
        return;
      }
      setHistory({ ...history, [photo.publicId]: [] });
      setCurrent(list.length > 1 ? keyOf(list[(index + 1) % list.length]) : "");
      setNotice(marks.length ? "Blur saved." : "Marked as reviewed.");
      onSave(result.photo);
      requestAnimationFrame(() => {
        position.current?.focus({ preventScroll: true });
        position.current?.scrollIntoView({ block: "nearest" });
      });
    } catch {
      setError("Couldn’t confirm the save. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="photo-review card" aria-label="Photo review" data-photo-unsaved={unsaved || busy}>
    <header>
      <h2>Public photos</h2>
      <div className="photo-group">
        {[false, true].map(done =>
          <button key={String(done)} aria-pressed={reviewed === done} disabled={busy}
            onClick={() => { setReviewed(done); choose(); }}>
            <span>{done ? "Reviewed" : "Needs review"} <span className="unread">{done ? rows.length - pending : pending}</span></span>
          </button>)}
      </div>
      <button disabled={busy} onClick={() => { if (confirmLeaving()) refresh(); }}>Refresh</button>
    </header>
    <div className="photo-navigation">
      <p ref={position} tabIndex={-1} role="status">
        {notice && <strong>{notice} </strong>}
        {photo && <>{fullDate(photo.day)} · Report #{photo.entry} · Photo {photo.position}
          {photo.blurred && " · Blurred"}</>}
      </p>
      {photo && <div className="photo-group">
        <button aria-label="Previous photo" disabled={busy || list.length === 1} onClick={() => next(-1)}><Icon name="back" /></button>
        <select className="admin-select" aria-label="Jump to photo" value={index} disabled={busy} onChange={event => choose(list[Number(event.target.value)])}>
          {list.map((row, i) =>
            <option value={i} key={keyOf(row)}>{i + 1} of {list.length}{dirty(row) ? " •" : ""}</option>)}
        </select>
        <button aria-label="Next photo" disabled={busy || list.length === 1} onClick={() => next(1)}><Icon name="back" /></button>
      </div>}
    </div>
    {photo ?
      <Editor key={photo.publicId} photo={photo} marks={marks} edit={edit} busy={busy} save={save} next={next}
        undo={stack.length ? () => setHistory({ ...history, [photo.publicId]: stack.slice(0, -1) }) : undefined} />
      : <div className="record-empty">
        <Icon name={reviewed ? "image" : "covered"} size={32} />
        <h2>{reviewed ? "No reviewed photos yet" : "All caught up"}</h2>
        <p className="hint">{reviewed ? "Photos you review will appear here." :
          "New shared photos go live right away and appear here for review."}</p>
      </div>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>;
}
