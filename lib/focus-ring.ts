// Browsers can show the focus ring when a script or a closing dialog moves focus, even for
// someone using a mouse or touch. Mark the page while that is so, and globals.css hides the ring.
// Escape and typing don't count as keyboard use, because people press them after a click or tap.
const keys = new Set(["Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End",
  "PageUp", "PageDown"]);
const textField = "textarea, input:not([type=radio], [type=checkbox])";

export function trackFocusRing() {
  const root = document.documentElement;
  const showRing = () => root.removeAttribute("data-pointer");
  window.addEventListener("pointerdown", () => root.setAttribute("data-pointer", ""), { capture: true, passive: true });
  window.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey) return;
    // Safari can use Option+Tab to reach links and buttons.
    if (event.key === "Tab") showRing();
    else if (!event.altKey && keys.has(event.key) && !(event.target as Element).matches?.(textField)) showRing();
  }, true);
  // Tabbing in from the browser's own controls sends the page only the key's release.
  window.addEventListener("keyup", event => {
    if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) showRing();
  }, true);
}

// Whether the ring shows on a focused element. Use this instead of :focus-visible.
export const hasFocusRing = (element: Element) => element.matches(":root:not([data-pointer]) :focus-visible");
