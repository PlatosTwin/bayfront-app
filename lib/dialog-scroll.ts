// While a pop-up is open, keep a finger from scrolling the page behind it. The styles hide the
// page's overflow and contain the scrolling part of the pop-up, but iPhones can still scroll the
// page when the finger is on something that can't scroll, such as the heading or the backdrop.
// This covers every dialog on the site, so new ones need nothing extra.
const root = document.documentElement;

// The on-screen keyboard can cover the end of a form. While it is open, let the browser move the
// form into view, even though the page can then move too. globals.css uses this mark.
function markKeyboard() {
  const view = window.visualViewport;
  root.toggleAttribute("data-keyboard", !!view && view.scale <= 1.01 && root.clientHeight - view.height > 150);
}

function hasRoom(element: Element) {
  return element.scrollHeight > element.clientHeight + 1
    && /auto|scroll/.test(getComputedStyle(element).overflowY);
}

// What is really under the finger. For a tap just outside a control, the event can name the control.
let touched: Element | null = null;

function noteTouch({ touches: [finger] }: TouchEvent) {
  touched = document.elementFromPoint(finger.clientX, finger.clientY);
}

function holdPage(event: TouchEvent) {
  // Leave pinching alone, and moving around while zoomed in.
  if (!event.cancelable || event.touches.length > 1 || (window.visualViewport?.scale ?? 1) > 1.01) return;
  if (root.hasAttribute("data-keyboard") && touched?.closest(".dialog-scroll")) return;
  for (let element = touched; element; element = element.parentElement) {
    if (hasRoom(element)) return;
    if (element.localName === "dialog") break;
  }
  event.preventDefault();
}

export function trackDialogScroll() {
  // This listener makes scrolling wait for the script, so keep it only while a pop-up is open.
  let holding = false;
  const update = () => {
    const open = !!document.querySelector("dialog[open]");
    if (open === holding) return;
    holding = open;
    if (open) {
      markKeyboard();
      window.visualViewport?.addEventListener("resize", markKeyboard);
      document.addEventListener("touchstart", noteTouch, { passive: true });
      document.addEventListener("touchmove", holdPage, { passive: false });
    } else {
      window.visualViewport?.removeEventListener("resize", markKeyboard);
      root.removeAttribute("data-keyboard");
      document.removeEventListener("touchstart", noteTouch);
      document.removeEventListener("touchmove", holdPage);
    }
  };
  new MutationObserver(update).observe(root,
    { subtree: true, childList: true, attributeFilter: ["open"] });
}
