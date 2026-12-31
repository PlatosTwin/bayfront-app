import { useRef } from "react";
// When this changes what people are told, raise STORAGE_NOTICE in lib/notice.ts.
import { Icon } from "./icons";

export function PhotoRemovalLink() {
  return <a href="#erase-details" aria-haspopup="dialog" onClick={event => {
    event.preventDefault();
    const heading = document.getElementById("erase-details");
    // Give the dialog a return target even in browsers that don't focus a tapped link.
    event.currentTarget.focus({ preventScroll: true });
    heading?.closest("dialog")?.showModal();
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "start" });
  }}>See instructions in What we store <Icon name="arrow" size={15} /></a>;
}

export function WhatWeStore() {
  const dialog = useRef<HTMLDialogElement>(null);
  const details = useRef<HTMLDivElement>(null);
  return <>
    <button type="button" className="what-we-store" aria-haspopup="dialog" onClick={event => {
      event.currentTarget.focus({ preventScroll: true });
      dialog.current?.showModal();
      // Start at the top each time. The arrow keys scroll the note right away.
      details.current?.scrollTo(0, 0);
      details.current?.focus({ preventScroll: true });
    }}>What we store</button>
    <dialog ref={dialog} className="card feedback" aria-labelledby="store-title">
      <div className="feedback-heading">
        <h2 id="store-title">What we store</h2>
        <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}><Icon name="close" size={23} /></button>
      </div>
      {/* Each line must make sense to someone who reads only that line and its heading. */}
      <div className="stack store-details dialog-scroll" ref={details} role="region" aria-labelledby="store-title" tabIndex={0}>
        <h3>Reports you send</h3>
        <ul>
          <li>Everyone can see the date, times and counts of your visit. Counts for today stay hidden from the public until midnight.</li>
          <li>Only organizers, the people who run this count, can see your name, email address, phone number and notes.</li>
          <li>Only organizers can see your photos, unless you make your photos public.</li>
          <li>Shared photos go public when Undo ends. Organizers can blur faces later and keep the original photo private.</li>
          <li>For each photo, we save the date and time when the photo was taken, if the photo file includes them. We also save whether you used <b>Take photo</b> or <b>Add photos</b>.</li>
          <li>Only organizers can see a photo’s date and which button you used, even if you make the photo public. Photo dates help organizers notice old photos.</li>
          <li>We don’t read or save the location stored inside a photo file.</li>
          <li>We have no dates for photos sent before December 26, 2026, when we started saving photo dates.</li>
          <li>If you share your location, everyone can see that you shared a location and whether that location was inside the park. Only organizers can see the exact location.</li>
          <li>We email the date, times and counts of each new report to an organizer. A company called Resend delivers the email. The email says whether you added contact details, notes, photos or a location, but leaves the details out.</li>
          <li>We haven’t set a date for deleting your report, contact details, notes, photos, photo dates or location.</li>
        </ul>
        <h3>Feedback you send</h3>
        <ul>
          <li>On this site, only organizers can see your message and email address.</li>
          <li>We email a copy of your message to an organizer. The email says whether you left an email address, but leaves the address out. A company called Resend delivers the email.</li>
          <li>We haven’t set a date for deleting your message or email address.</li>
        </ul>
        <h3>Your activity on this site</h3>
        <ul>
          <li>We save an activity record each time you use this site, even if you never send anything. The record shows when you came, which buttons you used and when, and which website sent you here.</li>
          <li>The activity record also shows your approximate city, based on your internet connection, and details about your device and browser, such as the model, language, time zone and screen size.</li>
          <li>When you send a report or feedback, we link your report or message to your activity record. Organizers can use the link to look up everything in the activity record, such as your city and device.</li>
          <li>We also save a description of your browser and device with each report. We delete the description from the report after two years.</li>
          <li>We delete the activity record, and the link to your report or message, two years after you used this site.</li>
        </ul>
        <h3>Problems with the site</h3>
        <ul>
          <li>When something goes wrong on a page, such as an error or a photo that won’t load, we add one to a daily count of that kind of problem. We keep separate counts for each type of browser and operating system.</li>
          <li>With each daily count, we save the first and last times the problem happened that day.</li>
          <li>For an error in a page’s code, we also save one of three labels: the error happened while the page was starting, happened later, or came from code outside this site, such as a browser extension.</li>
          <li>We don’t save the text of an error message or anything you typed with these counts.</li>
          <li>The counts have no link to your activity record. On a quiet day, organizers could still guess whose visit had a problem by comparing times.</li>
          <li>We delete each daily count after about a month.</li>
        </ul>
        <h3>Your internet (IP) address</h3>
        <ul>
          <li>We save a scrambled code made from your IP address, not the address itself. The code helps us stop spam and abuse.</li>
          <li>We keep the code for about a day after you use this site.</li>
          <li>If you send a report or feedback, we also keep the code with your report or message for about a month.</li>
        </ul>
        <h3>Browser ID</h3>
        <ul>
          <li>When you send a report, we give your browser a random ID and save the ID with your report. The ID helps organizers notice when one browser sends several reports.</li>
          <li>Organizers can see which reports came from the same browser. If your name is on one of those reports, organizers could guess that you sent the other reports too.</li>
          <li>The ID stands for a browser profile, not a person or device. People who share a browser can have the same ID.</li>
          <li>We delete the ID from each report two years after you send that report.</li>
          <li>Reports sent before we added browser IDs on December 25, 2026 have no ID.</li>
        </ul>
        <h3>Saved in your browser</h3>
        <ul>
          <li>Your browser remembers your name, email address, phone number and whether you share your location, to fill in the form next time.</li>
          <li>Your browser keeps its own copy of the browser ID for up to 400 days after your last report.</li>
          <li>To clear your contact details, location choice and browser ID from your browser, open <b>Contact &amp; location</b> in the form and tap <b>Forget</b>.</li>
          <li><b>Forget</b> doesn’t change reports you already sent. Your next report gets a new browser ID.</li>
          <li>Your browser also keeps an unfinished report with its notes, your place on the page and an ID for your activity record. Closing the tab usually clears all three.</li>
        </ul>
        <h3 id="erase-details" tabIndex={-1}>Ask us to erase your details</h3>
        <ul>
          <li>Tap <b>Feedback</b> at the bottom of the page and say what you want erased. For a report, include the date and time of your visit.</li>
          <li className="photo-removal">To take photos off the public site, ask us to make all photos from that visit private. Organizers will still see them. Anyone who already saved a copy may still have it.</li>
          <li>An organizer can erase your name, contact details, location, browser ID, browser description and scrambled IP code from a report, and disconnect the report from your activity record. The activity record then loses its exact times, city, browser and device model. The report keeps its counts, notes, photos and photo dates.</li>
          <li>An organizer can erase your feedback message and email address from this site. Erasing them also removes the scrambled IP code and disconnects your message from your activity record. The copy of your message that we already emailed to an organizer stays.</li>
        </ul>
        <a href="https://github.com/PlatosTwin/bayfront-app#privacy-and-sharing" target="_blank" rel="noopener noreferrer">
          Read more about privacy<span className="sr-only"> on GitHub (opens in a new tab)</span></a>
      </div>
    </dialog>
  </>;
}
