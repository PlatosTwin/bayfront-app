import { Icon } from "./icons";

export default function ParkHeader() {
  return (
    <header className="park-header">
      {/* The browser finds images named in CSS late. Match the 599px switch in globals.css. */}
      <link rel="preload" as="image" type="image/webp" href="/bayfront-park-small.webp" media="(max-width: 599px)" fetchPriority="high" />
      <link rel="preload" as="image" type="image/webp" href="/bayfront-park.webp" media="not all and (max-width: 599px)" fetchPriority="high" />
      <h1>Bayfront Park Count</h1>
      <p><Icon name="pin" size={16} /> Mill Valley, California</p>
    </header>
  );
}
