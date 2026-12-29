"use client";

import { useEffect, useState } from "react";
import type { BitMatrix } from "qrcode";
import { markPageStarted } from "@/lib/client-errors";
import { SITE_URL } from "@/lib/park";
import ParkHeader from "../park-header";
import { Icon } from "../icons";
import "./poster.css";

function VisitCode({ grid, url }: { grid: BitMatrix; url: string }) {
  const { size } = grid;
  const center = size / 2;
  const pawSize = 2 * Math.floor(size / 8) + 1;
  const radius = pawSize / 2 + 0.35;
  // Skip whole squares whose centers fall within one grid unit of the circle.
  const inside = (x: number, y: number) =>
    Math.hypot(x + 0.5 - center, y + 0.5 - center) < radius + 1;
  // Some long custom links put a scanner alignment pattern in the center.
  const showPaw = !grid.reservedBit.some((reserved, i) =>
    reserved && inside(i % size, Math.floor(i / size)));

  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!grid.get(y, x) || (showPaw && inside(x, y))) continue;
      path += `M${x} ${y}h1v1h-1z`;
    }
  }

  return (
    <svg viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label={`QR code for ${url}`}>
      <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="white" />
      <path d={path} fill="#152922" shapeRendering="crispEdges" />
      {showPaw && (
        <g className="qr-paw" transform={`translate(${center} ${center})`}>
          <circle r={radius} fill="white" stroke="#8eada0" strokeWidth=".14" />
          <g transform={`scale(${pawSize / 32}) rotate(-10) translate(-12 -12)`}>
            <Icon name="paw" size={24} />
          </g>
        </g>
      )}
    </svg>
  );
}

export default function Poster() {
  const [url, setUrl] = useState("");
  const [grid, setGrid] = useState<BitMatrix | null>(null);
  const [failed, setFailed] = useState("");

  useEffect(markPageStarted, []);

  useEffect(() => {
    const override = new URLSearchParams(location.search).get("url");
    // Anyone can share a link to this sign, so its code opens only this site.
    import("qrcode").then(({ default: QRCode }) => {
      const link = URL.canParse(override || "/#qr", location.origin) ? new URL(override || "/#qr", location.origin) : null;
      if (!link || ![location.origin, SITE_URL].includes(link.origin))
        return setFailed("This sign can only link to Bayfront Park Count.");
      const target = link.href;
      setGrid(QRCode.create(target, { errorCorrectionLevel: "Q" }).modules);
      setUrl(target);
    }).catch(() => setFailed("We couldn’t create the code. Try a shorter link."));
  }, []);

  const shown = url.replace(/^https?:\/\//, "").replace(/\/#(?:log|qr)$/, "");

  return (
    <main className="poster-page">
      <article className="poster">
        <ParkHeader />
        <div className="poster-content">
          <h2>Who’s at the park?</h2>
          <p>Scan to log how many people and dogs you see. Include yourself, too.</p>
          {failed ? (
            <p className="error" role="alert">{failed}</p>
          ) : (
            <>
              <div className="qr">{grid && <VisitCode grid={grid} url={url} />}</div>
              <p className="url">
                {url && <a href={url}>{shown}<span className="sr-only"> (open visit form)</span></a>}
              </p>
              <p className="fine">You don’t need an account. Sharing your contact details or location is optional.</p>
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
