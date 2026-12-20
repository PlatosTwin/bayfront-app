"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import ParkHeader from "../park-header";
import { Icon } from "../icons";
import "./poster.css";

export default function Poster() {
  const [url, setUrl] = useState("");
  const [svg, setSvg] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const override = new URLSearchParams(location.search).get("url");
    const target = override || `${location.origin}/#log`;
    QRCode.toString(target, {
      type: "svg", margin: 4, errorCorrectionLevel: "M",
      color: { dark: "#152922", light: "#ffffff" },
    }).then(out => {
      setUrl(target);
      setSvg(out);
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
              <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} aria-label={`QR code for ${url}`} role="img" />
              <p className="url">{shown}</p>
              <p className="fine">No account needed. Your contact information and location are optional and stay private.</p>
            </>
          )}
        </div>
      </article>
      <button type="button" className="btn primary print" disabled={!svg} onClick={() => window.print()}>
        <Icon name="printer" /> Print this sign
      </button>
    </main>
  );
}
