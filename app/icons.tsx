const icons = {
  keyboard: <><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15h8"/></>,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>,
  back: <path d="M20 12H4m7-7-7 7 7 7"/>,
  logout: <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m0-8h11m-5-5 5 5-5 5"/>,
  pin: <><path d="M20 10c0 5.5-8 12-8 12s-8-6.5-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/></>,
  log: <><rect x="4" y="4" width="16" height="18" rx="3"/><rect x="8" y="2" width="8" height="4" rx="1.5" fill="var(--tab-bg)"/><path d="M8.5 14l2.4 2.4 4.8-5.1"/></>,
  chart: <path d="M3 3v15a3 3 0 0 0 3 3h15M8 16v-5m5 5V4m5 12V8"/>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v4m9-4v4M3 10h18"/></>,
  clock: <><circle cx="12" cy="12" r="9.5"/><path d="M12 6v6l4 2.5"/></>,
  down: <path d="m6 9 6 6 6-6"/>,
  plus: <path d="M5 12h14M12 5v14"/>,
  minus: <path d="M5 12h14"/>,
  check: <path d="m4.5 12 5 5L20 6.5"/>,
  camera: <><path d="M3 7h4l1.8-3h6.4L17 7h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/></>,
  image: <><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m4 18 5-5 3 3 5-6 4 5"/></>,
  close: <path d="m6 6 12 12M6 18 18 6"/>,
  external: <path d="M6 18 18 6M7 6h11v11"/>,
  message: <><path d="M7 18H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-7l-5 4Z"/><path d="M7 9h10m-10 4h6"/></>,
  note: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M10 14l1-4 8-8 3 3-8 8Z"/></>,
  user: <><circle cx="12" cy="7.5" r="4"/><path d="M4.5 21v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1"/></>,
  lock: <><rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></>,
  people: <>
    <circle cx="9" cy="7.5" r="3.8" fill="var(--tint)"/>
    <path d="M2 20.5v-1A5.5 5.5 0 0 1 7.5 14h3a5.5 5.5 0 0 1 5.5 5.5v1Z" fill="var(--tint)"/>
    <path d="M15.8 4.2a3.8 3.8 0 0 1 0 7.1M18.5 14.4a5.5 5.5 0 0 1 3.5 5.1v1h-3"/>
  </>,
  walker: <>
    <circle cx="8" cy="6.5" r="3.5" fill="var(--tint)"/>
    <path d="M13 20.5H2v-2.8a5 5 0 0 1 5-5h1.8c1.2 0 2 .2 3 .9" fill="var(--tint)"/>
    <path d="M12 16.5c-2 1-3.3-.6-2.3-3.1l1.5-3q1-2 3.4-.8h4.2q2.4-1.2 3.4.8l1 3c.9 2.5-.6 4.1-2.4 3.1" fill="var(--tint)"/>
    <path d="M13 12.5l-1 4.2c0 6.4 9 6.4 9 0l-1-4.2" fill="var(--card)"/>
    <path d="M15 15h.1m2.9 0h.1m-2.2 2.7h1.2"/>
  </>,
  paw: <>
    <g fill="var(--tint)">
      <ellipse cx="8.2" cy="6" rx="2.15" ry="3" transform="rotate(-10 8 6)"/>
      <ellipse cx="15.8" cy="6" rx="2.15" ry="3" transform="rotate(10 16 6)"/>
      <ellipse cx="4" cy="11.8" rx="1.95" ry="2.65" transform="rotate(-24 4 12)"/>
      <ellipse cx="20" cy="11.8" rx="1.95" ry="2.65" transform="rotate(24 20 12)"/>
      <path d="M6 16.5C8.6 13.3 9.2 11 12 11s3.4 2.3 6 5.5c2 2.8-.3 5.8-3 4.8q-3-1.2-6 0c-2.7 1-5-2-3-4.8Z"/>
    </g>
  </>,
  printer: <path d="M6 8V3h12v5M6 18H3V8h18v10h-3m-1-6h1M6 15h12v6H6z"/>,
};

export type IconName = keyof typeof icons;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {icons[name]}
    </svg>
  );
}
