// While a pop-up is open, keep a finger from scrolling the page behind it. The styles hide the
// page's overflow and contain the scrolling part of the pop-up, but iPhones can still scroll the
// page when the finger is on something that can't scroll, such as the heading or the backdrop.
// This covers every dialog on the site, so new ones need nothing extra.
const textField = "textarea, input:not([type=radio], [type=checkbox])";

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
  // The keyboard can cover part of a form. Let the browser move the form into view.
  if (document.activeElement?.matches(textField)) return;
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
      document.addEventListener("touchstart", noteTouch, { passive: true });
      document.addEventListener("touchmove", holdPage, { passive: false });
    } else {
      document.removeEventListener("touchstart", noteTouch);
      document.removeEventListener("touchmove", holdPage);
    }
  };
  new MutationObserver(update).observe(document.documentElement,
    { subtree: true, childList: true, attributeFilter: ["open"] });
}
