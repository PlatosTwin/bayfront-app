"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import "./poster.css";

// Printable sign with a QR code. Uses this site's own address, or ?url=... to override.

export default function Poster() {
  const [url, setUrl] = useState("");
  const [svg, setSvg] = useState("");

  useEffect(() => {
    const override = new URLSearchParams(location.search).get("url");
    const target = override || `${location.origin}/#log`;
    QRCode.toString(target, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#13201b", light: "#ffffff" } })
      .then((out) => {
        setUrl(target);
        setSvg(out);
      })
      .catch(() => setUrl(target));
  }, []);

  const shown = url.replace(/^https?:\/\//, "").replace(/\/#log$/, "");

  return (
    <div className="poster-page">
      <div className="poster">
        <p className="kicker">Bayfront Park · Mill Valley</p>
        <h1>Count the park</h1>
        <p className="lede">Who&rsquo;s here right now? Log how many people and dogs you see. It takes 20 seconds.</p>
        <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} aria-label={`QR code for ${url}`} role="img" />
        <p className="url">{shown}</p>
        <p className="fine">No sign-up. Your name and contact are optional and never shown publicly.</p>
      </div>
      <button className="print" onClick={() => window.print()}>Print this sign</button>
    </div>
  );
}
