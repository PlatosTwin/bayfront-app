import { useRef } from "react";
// When this changes what people are told, raise STORAGE_NOTICE in lib/notice.ts.
import { Icon } from "./icons";

export function WhatWeStore() {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button type="button" className="what-we-store" aria-haspopup="dialog" onClick={event => {
      event.currentTarget.focus({ preventScroll: true });
      dialog.current?.showModal();
    }}>What we store</button>
    <dialog ref={dialog} className="card feedback" aria-labelledby="store-title">
      <div className="feedback-heading">
        <h2 id="store-title">What we store</h2>
        <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close" size={23} /></button>
      </div>
      <div className="stack store-details">
        <h3>Everyone can see</h3>
        <p>Your visit time and counts, photos you make public, whether you shared a location, and whether it was inside the park. Today’s counts appear after midnight.</p>
        <h3>Only organizers can see</h3>
        <p>Your notes, contact details, location, private photos and feedback.</p>
        <h3>Saved with your report or feedback</h3>
        <p>We link it to your device model, browser, approximate city and the buttons you used on this site. We delete that activity after two years.</p>
        <p>We also keep a scrambled form of your internet (IP) address: two years with a report, about a month with feedback.
          It helps us limit abuse and spot repeat reports. A match shows only that two reports came from the same network,
          not the same device or person. Scrambled isn’t anonymous: with our secret key, someone could work out the address.</p>
        <p>If you sent a report before this notice changed, we still delete its scrambled address after about a month.</p>
        <h3>On this device</h3>
        <p>Your contact details and whether you share location, for next time. Tap <b>Forget</b> under <b>Contact &amp; location</b> to clear them.</p>
        <h3>Erase your details</h3>
        <p>Send <b>Feedback</b> with the date and time of your visit. An organizer can remove your contact details, location and the link to your device.</p>
        <a href="https://github.com/PlatosTwin/bayfront-app#privacy-and-sharing" target="_blank" rel="noopener noreferrer">
          Read the full details<span className="sr-only"> on GitHub (opens in a new tab)</span></a>
      </div>
    </dialog>
  </>;
}
