"use client";

import { useEffect, useState } from "react";
import type { BitMatrix } from "qrcode";
import ParkHeader from "../park-header";
import { Icon } from "../icons";
import "./poster.css";

function VisitCode({ grid, url }: { grid: BitMatrix; url: string }) {
  const { size } = grid;
  // Leave an odd number of whole squares clear, centered on the middle square.
  const gap = 2 * Math.floor(size / 8) + 1;
  const start = (size - gap) / 2;
  const inside = (n: number) => n >= start && n < start + gap;
  // Some long custom links put a scanner alignment pattern in the center.
  const showPaw = !grid.reservedBit.some((reserved, i) =>
    reserved && inside(i % size) && inside(Math.floor(i / size)));

  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!grid.get(y, x) || (showPaw && inside(x) && inside(y))) continue;
      path += `M${x} ${y}h1v1h-1z`;
    }
  }

  return (
    <svg viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={`QR code for ${url}`}>
      <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="white" />
      <path d={path} fill="#152922" shapeRendering="crispEdges" />
      {showPaw && (
        <g className="qr-paw" transform={`translate(${size / 2} ${size / 2}) scale(${gap / 32}) rotate(-10) translate(-12 -12)`}>
          <Icon name="paw" size={24} />
        </g>
      )}
    </svg>
  );
}

export default function Poster() {
  const [url, setUrl] = useState("");
  const [grid, setGrid] = useState<BitMatrix | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const override = new URLSearchParams(location.search).get("url");
    const target = override || `${location.origin}/#log`;
    import("qrcode").then(({ default: QRCode }) => {
      setGrid(QRCode.create(target, { errorCorrectionLevel: "Q" }).modules);
      setUrl(target);
    }).catch(() => setFailed(true));
  }, []);

  const shown = url.replace(/^https?:\/\//, "").replace(/\/#log$/, "");

  return (
    <main className="poster-page">
      <article className="poster">
        <ParkHeader />
        <div className="poster-content">
          <h2>Who’s at the park?</h2>
          <p>Scan to log how many people and dogs you see. Include yourself, too.</p>
          {failed ? (
            <p className="error" role="alert">We couldn’t create the code. Try a shorter link.</p>
          ) : (
            <>
              <div className="qr">{grid && <VisitCode grid={grid} url={url} />}</div>
              <p className="url">{shown}</p>
              <p className="fine">No account needed. Your contact information and location are optional and stay private.</p>
            </>
          )}
        </div>
      </article>
      <button type="button" className="btn primary print" disabled={!grid} onClick={() => window.print()}>
        <Icon name="printer" /> Print this sign
      </button>
    </main>
  );
}
