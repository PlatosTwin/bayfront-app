import { useEffect, useState } from "react";

const steps = 14;
const strideMs = 120;
const fadeMs = 880;

export function usePawTrail() {
  const [screen, setScreen] = useState<{ width: number; height: number } | null>(null);

  function maybeWalk() {
    if (screen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (Math.random() < 0.1) setScreen({ width: window.innerWidth, height: window.innerHeight });
  }

  useEffect(() => {
    if (!screen) return;
    const timer = window.setTimeout(() => setScreen(null), steps * strideMs + fadeMs);
    return () => window.clearTimeout(timer);
  }, [screen]);

  return { maybeWalk, trail: screen && <PawTrail {...screen} /> };
}

function PawTrail({ width, height }: { width: number; height: number }) {
  return (
    <div className="paw-trail" aria-hidden="true">
      {Array.from({ length: steps }, (_, i) => {
        const t = i / (steps - 1);
        const side = i % 2 ? 1 : -1;
        const phase = t * Math.PI * 3;
        // Follow the tangent of the curve and alternate feet across it.
        const angle = Math.atan2(width * (.8 + .45 * Math.PI * Math.cos(phase)), .88 * height);
        const x = width * (.1 + .8 * t + .15 * Math.sin(phase)) + side * 15 * Math.cos(angle);
        const y = height * (.94 - .88 * t) + side * 15 * Math.sin(angle);
        return (
          <svg key={i} viewBox="0 0 32 34" width="35" height="37" style={{
            left: Math.max(24, Math.min(width - 24, x)), top: y,
            transform: `translate(-50%, -50%) rotate(${angle * 180 / Math.PI + side * 7}deg)`,
            animationDelay: `${i * strideMs + (i % 2 ? 15 : 0)}ms`, animationDuration: `${fadeMs}ms`,
          }}>
            <ellipse cx="5" cy="13" rx="3.45" ry="5" transform="rotate(-25 5 13)" />
            <ellipse cx="11.6" cy="6.6" rx="3.55" ry="5.65" transform="rotate(-8 11.6 6.6)" />
            <ellipse cx="20.4" cy="6.6" rx="3.55" ry="5.65" transform="rotate(8 20.4 6.6)" />
            <ellipse cx="27" cy="13" rx="3.45" ry="5" transform="rotate(25 27 13)" />
            <path d="M16 14c4 0 5.1 3.4 7.1 5.8 2.4 2.7 5 4.8 4.6 8.2-.5 4-4.5 5-8.1 3.6a10.5 10.5 0 0 0-7.2 0c-3.6 1.4-7.6.4-8.1-3.6-.4-3.4 2.2-5.5 4.6-8.2C10.9 17.4 12 14 16 14Z" />
          </svg>
        );
      })}
    </div>
  );
}
