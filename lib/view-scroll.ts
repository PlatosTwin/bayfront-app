import { useEffect, useLayoutEffect, useRef } from "react";
import { currentView, type View } from "./view";

// The browser restores a position before Past Days has loaded, or not at all.
// Remember one per tab instead, and wait until the page is tall enough.
const key = "bayfront-scroll";
type Places = Partial<Record<View, number>>;

function savedPlaces(): Places {
  try {
    // Opening a link or typing the address starts at the top.
    const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (entry?.type === "navigate") return {};
    return JSON.parse(sessionStorage.getItem(key) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export function useViewScroll(view: View | null) {
  const places = useRef<Places | null>(null);
  // The tab just tapped. Back, Forward and a reload leave this empty.
  const tapped = useRef<View | null>(null);

  useEffect(() => {
    const before = history.scrollRestoration;
    history.scrollRestoration = "manual";
    const tap = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href^="#"]');
      if (!link || link.classList.contains("skip-link")) return;
      const next = currentView(link.hash);
      tapped.current = next === currentView() ? null : next;
    };
    const keep = () => {
      try { sessionStorage.setItem(key, JSON.stringify(places.current)); } catch { /* Storage disabled. */ }
    };
    document.addEventListener("click", tap, true);
    document.addEventListener("visibilitychange", keep);
    window.addEventListener("pagehide", keep);
    return () => {
      history.scrollRestoration = before;
      document.removeEventListener("click", tap, true);
      document.removeEventListener("visibilitychange", keep);
      window.removeEventListener("pagehide", keep);
    };
  }, []);

  // Before the first draw, so the new tab never shows at the old position.
  useLayoutEffect(() => {
    if (!view) return;
    const saved = places.current ??= savedPlaces();
    const target = tapped.current === view ? 0 : saved[view] ?? 0;
    tapped.current = null;
    window.scrollTo(0, 0);
    let waiting = target > 0;

    const main = document.getElementById("main")!;
    const settle = () => {
      if (!waiting) return;
      const room = document.documentElement.scrollHeight - window.innerHeight;
      if (room < target && main.querySelector(".loading-card")) return;
      waiting = false;
      window.scrollTo(0, target);
    };
    settle();
    const observer = new ResizeObserver(settle);
    observer.observe(main);
    // Anyone who starts using the page stays where they are.
    const stop = () => { waiting = false; };
    const record = () => { if (!waiting) saved[view] = window.scrollY; };
    const inputs = ["pointerdown", "touchstart", "wheel", "keydown"];
    for (const name of inputs) window.addEventListener(name, stop, { passive: true });
    window.addEventListener("scroll", record, { passive: true });
    return () => {
      observer.disconnect();
      for (const name of inputs) window.removeEventListener(name, stop);
      window.removeEventListener("scroll", record);
    };
  }, [view]);
}
