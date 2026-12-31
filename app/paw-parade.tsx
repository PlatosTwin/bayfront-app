import { useEffect, useRef, type RefObject } from "react";
import { Icon } from "./icons";

const colors = ["#2e987c", "#edb335", "#df7250", "#519bc0", "#82b052", "#f7cc65"];

function confetti(host: HTMLElement) {
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.matches || !host.clientWidth) return;
  const canvas = document.createElement("canvas");
  canvas.className = "paw-confetti";
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const width = host.clientWidth, height = 290;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.scale(ratio, ratio);
  const paw = new Path2D("M6 16.5C8.6 13.3 9.2 11 12 11s3.4 2.3 6 5.5c2 2.8-.3 5.8-3 4.8q-3-1.2-6 0c-2.7 1-5-2-3-4.8Z");
  const pieces = Array.from({ length: 76 }, (_, i) => ({
    side: i % 2 ? 1 : -1, reach: .12 + Math.random() * .61,
    lift: 215 + Math.random() * 208, fall: 207 + Math.random() * 58,
    color: colors[Math.floor(Math.random() * colors.length)], delay: Math.random() * .18,
    size: 3 + Math.random() * 3, angle: Math.random() * 6, spin: Math.random() * 11 - 5,
  }));
  const start = performance.now();
  let frame: number;
  function stop() {
    cancelAnimationFrame(frame);
    motion.removeEventListener("change", stop);
    canvas.remove();
  }
  const draw = (now: number) => {
    const elapsed = (now - start) / 1000;
    if (elapsed > 2.3 || !host.clientWidth) return stop();
    ctx.clearRect(0, 0, width, height);
    pieces.forEach((p, i) => {
      const t = elapsed - p.delay;
      if (t < 0) return;
      const x = width / 2 + p.side * width * (.48 - p.reach * (1 - Math.exp(-2.9 * t))) + Math.sin(7 * t + p.angle) * 10 * t;
      const y = 150 - p.lift * t + p.fall * t * t;
      if (y > height || y < -32) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = Math.max(0, Math.min(1, (height - y) / 85, (2.15 - t) * 3))
        * (y > 50 && Math.abs(x - width / 2) < width * .37 ? .28 : .95);
      ctx.fillStyle = p.color;
      ctx.rotate(p.angle + p.spin * t);
      if (i % 7 === 0) {
        ctx.scale(.76, .76);
        ctx.translate(-12, -12);
        ctx.fill(paw);
        for (const [a, b] of [[8, 6], [16, 6], [4, 11], [20, 11]]) {
          ctx.beginPath();
          ctx.ellipse(a, b, 2.1, 3, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (i % 5 === 0) {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * .64, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.scale(1, .22 + .78 * Math.abs(Math.sin(p.angle + t * 8)));
        ctx.fillRect(-p.size / 2, -p.size, p.size, p.size * 2);
      }
      ctx.restore();
    });
    frame = requestAnimationFrame(draw);
  };
  host.append(canvas);
  motion.addEventListener("change", stop);
  frame = requestAnimationFrame(draw);
  return stop;
}

export function PawParade({ milestone, heading }: { milestone: number; heading: RefObject<HTMLHeadingElement | null> }) {
  const banner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (banner.current) return confetti(banner.current);
  }, []);
  return (
    <div className="paw-parade" ref={banner}>
      <h2 ref={heading} tabIndex={-1} aria-describedby="report-milestone">
        <span aria-hidden="true"><Icon name="check" size={15} /></span>Count saved
      </h2>
      <p id="report-milestone">That was our <b>{milestone.toLocaleString("en-US")}th</b> report! <em>Keep it up.</em></p>
      {["left", "right"].map(side => <span key={side} className={"parade-paw " + side} aria-hidden="true">
        <Icon name="paw" size={24} />
      </span>)}
    </div>
  );
}
