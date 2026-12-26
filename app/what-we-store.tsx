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
        <p>We link it to your device model, browser, approximate city and the buttons you used on this site. We delete that activity after two years.
          We also keep a scrambled form of your internet (IP) address for about a month to limit abuse.</p>
        <p>When you save a report, we give this browser a random ID and keep it with that report for two years. It helps us spot repeat reports.
          The ID stands for a browser profile, not a person or device. It links every report saved from this browser, so a name on one can point to the others.
          Reports sent before this notice have no ID.</p>
        <h3>On this device</h3>
        <p>Your contact details and whether you share location, for next time, plus the random ID. Each save keeps the ID here for up to 400 more days.
          Tap <b>Forget</b> under <b>Contact &amp; location</b> to clear them all. Reports you already sent keep their ID, and your next report starts a new one.</p>
        <h3>Erase your details</h3>
        <p>Send <b>Feedback</b> with the date and time of your visit. An organizer can remove your contact details, location, browser ID and the link to your device.</p>
        <a href="https://github.com/PlatosTwin/bayfront-app#privacy-and-sharing" target="_blank" rel="noopener noreferrer">
          Read the full details<span className="sr-only"> on GitHub (opens in a new tab)</span></a>
      </div>
    </dialog>
  </>;
}
