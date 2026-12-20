import { Icon } from "./icons";

export default function ParkHeader() {
  return (
    <header className="park-header">
      <h1>Bayfront Park Count</h1>
      <p><Icon name="pin" size={16} /> Mill Valley, California</p>
    </header>
  );
}
