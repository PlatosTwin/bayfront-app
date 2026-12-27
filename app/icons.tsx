/* GitHub mark from https://github.com/primer/octicons/blob/main/icons/mark-github-16.svg
MIT License

Copyright (c) 2026 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
const icons = {
  github: <path transform="scale(1.5)" stroke="none" fill="currentColor" d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656"/>,
  keyboard: <><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15h8"/></>,
  copy: <><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5V5a2 2 0 0 1 2-2h8.5A1.5 1.5 0 0 1 15 4.5V5"/></>,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>,
  back: <path d="M20 12H4m7-7-7 7 7 7"/>,
  logout: <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5m0-8h11m-5-5 5 5-5 5"/>,
  pin: <><path d="M20 10c0 5.5-8 12-8 12s-8-6.5-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/></>,
  log: <><rect x="4" y="4" width="16" height="18" rx="3"/><rect x="8" y="2" width="8" height="4" rx="1.5" fill="var(--tab-bg)"/><path d="M8.5 14l2.4 2.4 4.8-5.1"/></>,
  chart: <path d="M3 3v15a3 3 0 0 0 3 3h15M8 16v-5m5 5V4m5 12V8"/>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v4m9-4v4M3 10h18"/></>,
  clock: <><circle cx="12" cy="12" r="9.5"/><path d="M12 6v6l4 2.5"/></>,
  covered: <><circle cx="12" cy="12" r="9.5"/><path d="m7.5 12 3 3 6-6"/></>,
  unreported: <circle cx="12" cy="12" r="9.5" strokeDasharray="3 4.46"/>,
  arrow: <path d="M12 4.5v15m-6-6 6 6 6-6"/>,
  down: <path d="m6 9 6 6 6-6"/>,
  collapse: <path d="m7 4 5 5 5-5M7 20l5-5 5 5"/>,
  expand: <path d="m7 9 5-5 5 5M7 15l5 5 5-5"/>,
  plus: <path d="M5 12h14M12 5v14"/>,
  minus: <path d="M5 12h14"/>,
  check: <path d="m4.5 12 5 5L20 6.5"/>,
  flag: <path d="M5 21V4h14l-4 5 4 5H5"/>,
  flagFilled: <path fill="currentColor" d="M5 21V4h14l-4 5 4 5H5"/>,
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
  planet: <><circle cx="12" cy="12" r="5.8" fill="var(--tint)"/><path d="M17.2 9.4c3-.5 5-.3 5.3.6.5 1.4-3.8 4-9.5 6s-10.7 2.5-11.2 1.1c-.3-.9 1.3-2.3 4.3-3.9"/></>,
  weather: <><path d="M8 3.2v1.6M3.3 5.2l1.1 1.1M1.8 10h1.6M12.7 5.2l-1.1 1.1M4.9 12A3.8 3.8 0 1 1 11.5 8.6"/><path d="M9 20.5a4.2 4.2 0 0 1-.4-8.4 5.3 5.3 0 0 1 10.2 1.1 3.7 3.7 0 0 1-.6 7.3Z" fill="var(--tint)"/></>,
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
