import { useEffect, useRef, useState } from "react";
import { plural } from "@/lib/format";
import { LIMITS } from "@/lib/park";
import { photoTakenAt, type PhotoOrigin } from "@/lib/photo-date";
import { trackAction } from "@/lib/browser-visit";
import { reportClientIssue } from "@/lib/client-errors";
import { Icon } from "./icons";
import { PhotoRemovalLink } from "./what-we-store";

export type VisitPhotos = { files: ({ jpeg: Blob } & PhotoOrigin)[]; shared: boolean; busy: boolean };

// Let the phone decode its native formats and apply the camera orientation.
// Draw one image at a time so a batch never needs ten full-size canvases.
async function preparePhoto(file: File) {
  if (!file.size || file.size > 32_000_000 || file.type === "image/svg+xml")
    throw new Error("Unsupported photo");

  const image = new Image();
  const canvas = document.createElement("canvas");
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    const edge = Math.max(image.naturalWidth, image.naturalHeight);
    const context = canvas.getContext("2d");
    if (!context || !edge) throw new Error("Could not read photo");

    for (const [size, quality] of [[LIMITS.photoEdge, 0.84], [1200, 0.74], [960, 0.7], [720, 0.62]]) {
      const scale = Math.min(1, size / edge);
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (jpeg && jpeg.size <= LIMITS.photoBytes) return jpeg;
    }
    throw new Error("Could not resize photo");
  } finally {
    canvas.width = canvas.height = 0;
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

export function PhotoPicker({ value, testVisit, onChange }: {
  value: VisitPhotos; testVisit: boolean; onChange: React.Dispatch<React.SetStateAction<VisitPhotos>>;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const previews = useRef<HTMLFieldSetElement>(null);
  const [message, setMessage] = useState("");
  const { files, busy, shared } = value;
  const full = files.length >= LIMITS.photos;
  const one = files.length === 1;

  // Notes or contact fields can put the new photos below the phone viewport.
  useEffect(() => {
    if (files.length || message) previews.current?.scrollIntoView({ block: "nearest" });
  }, [files.length, message]);

  async function add(event: React.ChangeEvent<HTMLInputElement>) {
    event.stopPropagation(); // To the form, a change means a different visit. New photos don't.
    const taken = event.currentTarget === camera.current;
    const selection = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = ""; // Let the user choose the same photo again.
    if (!selection.length || busy) return;
    const remaining = LIMITS.photos - files.length;
    if (selection.length > remaining) {
      trackAction("photo_limit");
      setMessage(`Choose up to ${plural(remaining, files.length ? "more photo" : "photo")}.`);
      return;
    }

    setMessage("");
    onChange({ ...value, busy: true });
    const added: VisitPhotos["files"] = [];
    for (const file of selection) {
      try {
        const jpeg = await preparePhoto(file);
        // The smaller copy has no date. Read it from the original, which never leaves the phone.
        const takenAt = await file.arrayBuffer().then(photoTakenAt).catch(() => null);
        added.push({ jpeg, source: taken ? "camera" : "library", takenAt });
      } catch {
        trackAction("photo_unreadable");
        reportClientIssue("photo_processing");
        setMessage("Some photos couldn’t be added. Try a smaller photo or a JPEG.");
      }
    }
    if (added.length) trackAction(taken ? "photo_taken" : "photos_chosen");
    // A test marker can switch sharing off while the phone prepares the files.
    onChange(current => ({ ...current, files: [...current.files, ...added], busy: false }));
  }

  function remove(index: number) {
    trackAction("photo_removed");
    setMessage("");
    const next = files.filter((_, i) => i !== index);
    onChange({ ...value, files: next, shared: next.length > 0 && shared });
    requestAnimationFrame(() => {
      const remaining = previews.current?.querySelectorAll<HTMLButtonElement>(".photo-tile > button:first-child");
      (remaining?.[Math.min(index, next.length - 1)] ?? addButton.current)?.focus();
    });
  }

  return (
    <>
      <fieldset className="photo-actions" aria-label="Optional visit photos" disabled={busy || full}>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={add} />
        <input ref={library} type="file" accept="image/*" multiple hidden onChange={add} />
        <button type="button" className="take-photo" aria-describedby="photo-guidance" onClick={() => { trackAction("camera_open"); camera.current?.click(); }}>
          <Icon name="camera" size={19} /> Take photo
        </button>
        <button ref={addButton} type="button" aria-describedby="photo-guidance" onClick={() => { trackAction("library_open"); library.current?.click(); }}>
          <Icon name="image" size={19} /> Add photos
        </button>
      </fieldset>
      <div className="photo-guide">
        <p id="photo-guidance">Only share photos you have permission to share. Avoid recognizable faces, especially children’s.</p>
        <details>
          <summary>How do I remove a public photo? <Icon name="down" size={15} /></summary>
          <p>Use <b>Feedback</b> to ask organizers to make the visit’s photos private. Include the visit date and time. Organizers will still see the photos.</p>
          <PhotoRemovalLink />
        </details>
      </div>
      <fieldset ref={previews} className="photos" disabled={busy}>
        <div role="status" className="photo-status">
          {busy ? "Preparing photos…" : files.length > 0 ? `${files.length} of ${LIMITS.photos} photos` : null}
        </div>
        {message && <p role="alert" className="error">{message}</p>}
        {files.length > 0 && (
          <div className="attachments">
            <PhotoGrid photos={files.map(file => file.jpeg)} onRemove={remove} onOpen={() => trackAction("draft_photo_open")} />
            <div className="switch-row">
              <span id="share-label">{one ? "Make photo public" : "Make photos public"}</span>
              <button type="button" role="switch" disabled={testVisit} aria-checked={shared && !testVisit}
                aria-labelledby="share-label" aria-describedby="share-hint"
                onClick={() => {
                  trackAction(shared ? "photos_private" : "photos_public");
                  onChange({ ...value, shared: !shared });
                }} />
            </div>
            <p className="hint" id="share-hint" role="status">
              {testVisit ? "Test photos are always private." : shared
                ? `Anyone can see ${one ? "this photo" : "these photos"} in Past Days and save a copy.`
                : `Only organizers can see ${one ? "this photo" : "these photos"}.`}
            </p>
          </div>
        )}
      </fieldset>
    </>
  );
}

// Drafts use local blobs. Past days receives only public IDs.
type Photo = string | Blob | { entry: string; position: number };

function PhotoImage({ photo, small = false, alt }: { photo: Photo; small?: boolean; alt: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    if (!(photo instanceof Blob) || !ref.current) return;
    const url = URL.createObjectURL(photo);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const src = typeof photo === "string" ? `/api/photos/${photo}${small ? "?thumb" : ""}`
    : "entry" in photo ? `/api/export?entry=${photo.entry}&photo=${photo.position}${small ? "&thumb" : ""}` : undefined;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- local object URLs or already sized JPEGs */}
      <img ref={ref} src={src} alt={alt} loading={small ? "lazy" : "eager"}
        onLoad={() => setState("ready")} onError={() => {
          setState("error");
          reportClientIssue("photo_load");
        }} />
      {state === "loading" && !small && (
        <span className="photo-wait photo-loading" role="status">
          <span className="spinner" aria-hidden="true" /> Loading photo…
        </span>
      )}
      {state === "error" && <span className="photo-wait" role="status">Photo unavailable</span>}
    </>
  );
}

// Admin uses this grid too, so only the public page passes onOpen to record a tap.
export function PhotoGrid({ photos, context = "Current visit", onRemove, onOpen }: {
  photos: Photo[]; context?: string; onRemove?: (i: number) => void; onOpen?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const count = photos.length;

  function step(direction: number) {
    setIndex(current => current === null ? null : (current + count + direction) % count);
  }

  return (
    <>
      <div className="photo-grid">
        {photos.map((photo, i) => (
          <div className="photo-tile" key={typeof photo === "string" ? photo : i}>
            <button type="button" aria-haspopup="dialog" aria-label={`View photo ${i + 1} of ${count}, ${context}`}
              onClick={event => {
                opener.current = event.currentTarget;
                onOpen?.();
                setIndex(i);
                dialog.current?.showModal();
              }}>
              <PhotoImage photo={photo} alt="" small />
            </button>
            {onRemove && (
              <button type="button" className="remove-photo" aria-label={`Remove photo ${i + 1}`}
                onClick={() => onRemove(i)}>
                <Icon name="close" size={22} />
              </button>
            )}
          </div>
        ))}
      </div>
      <dialog className="photo-viewer" ref={dialog} aria-label={`Visit photos, ${context}`}
        onClose={() => {
          setIndex(null);
          // Rotation can move the original thumbnail outside the viewport.
          opener.current?.focus({ preventScroll: true });
          opener.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
          opener.current = null;
        }}
        onClick={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}
        onTouchStart={e => {
          const finger = e.touches[0];
          swipe.current = e.touches.length === 1 ? { x: finger.clientX, y: finger.clientY } : null;
        }}
        onTouchEnd={e => {
          const start = swipe.current;
          swipe.current = null;
          if (!start || count < 2 || window.visualViewport?.scale !== 1) return;
          const finger = e.changedTouches[0];
          const dx = finger.clientX - start.x;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(finger.clientY - start.y))
            step(dx < 0 ? 1 : -1);
        }}
        onKeyDown={e => {
          if (e.key === "ArrowLeft") step(-1);
          if (e.key === "ArrowRight") step(1);
        }}>
        <button type="button" aria-label="Close photo" onClick={() => dialog.current?.close()}>
          <Icon name="close" size={26} />
        </button>
        {index !== null && (
          <>
            <PhotoImage key={index} photo={photos[index]} alt={`Photo ${index + 1} of ${count}, ${context}`} />
            {count > 1 && (
              <div className="photo-controls">
                <button type="button" aria-label="Previous photo" onClick={() => step(-1)}><Icon name="down" /></button>
                <span role="status">{index + 1} of {count}</span>
                <button type="button" aria-label="Next photo" onClick={() => step(1)}><Icon name="down" /></button>
              </div>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
