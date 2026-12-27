# Bayfront Park Count design guide

Design for one-handed use outdoors. Keep the time, counters, and **Save count** easy to reach. The [README](README.md) covers reporting and privacy.

## Visual standards

- Use a single column up to 560px wide for the visit form and Past Days. Respect iPhone safe areas and allow pinch zoom.
- Use the [shared colors and spacing](app/globals.css). Place white cards on warm ivory, use dark green for actions and selection, and reserve red for errors. Keep focus outlines clear of dividers and rounded edges. Show them on controls only, not on headings or the page area that receive focus from a script. Show them only to someone using the keyboard. After a click or tap, only a text field shows one, because someone is typing there. [`lib/focus-ring.ts`](lib/focus-ring.ts) and one rule in the shared styles do this everywhere, so new controls need nothing extra. If a script or a style has to know whether the ring shows, use `hasFocusRing` or start the selector with `:root:not([data-pointer])`. System high contrast always shows the ring.
- Set the title and section headings in Georgia. Use system type for controls, tabular figures for counts and times, and at least 16px for text inputs.
- Keep Mount Tamalpais recognizable in the [shared header](app/park-header.tsx). Preserve the narrow summit, the step down to the right shoulder, and the steep descent. In both the [phone](public/bayfront-park-small.webp) and [wide](public/bayfront-park.webp) crops, keep the ridge below the title and both dogs above the tabs.
- The browser icon comes from [Save Bayfront Dog Park](https://www.savebayfrontdogpark.org/). Center the dog counter’s paw in a white circle with a fine sage outline on the [QR sign](app/poster/page.tsx). Keep the surrounding squares intact and the four-square outer margin clear. Omit the paw if it would hide an alignment pattern.
- The [link preview](app/opengraph-image.jpg) is 1200 × 630. Keep the title in the sky, the summit clear and both dogs in view. Its title is part of the image, so replace the file if the name changes. The home screen icons ([192](public/icon-192.png) and [512](public/icon-512.png) pixels) use the same paw as the browser icon. Keep the paw inside the central circle, 80% of the width, because Android crops the corners.

## Check the interface

### Accessibility

- Use the keyboard alone to skip to the main content, correct a rejected count, save a visit, and start another. Check that focus stays on the count button at a limit. Check the new value and confirmation with a screen reader.
- In the time picker, Up increases the value and Down decreases it. Enter accepts the time and Escape restores it. Check that closing a dialog returns focus to its trigger and removing the last photo returns focus to Add photos.
- Open and close each dialog, menu and time picker with a mouse, by touch and by keyboard, using its buttons and Escape. Focus should return to the control that opened it. Its ring should show only for the keyboard. Safari shows rings in more cases than Chrome, so check WebKit too.
- Check the headings and date labels in Past Days. Today’s numbers must stay private in accessible names, descriptions, and announcements too.
- Test at a width of 320 CSS pixels and with system high contrast. Use Tab to enter and leave an organizer chart, arrows to move within it, and Home and End to reach the edges of a row.
- Check Larger Text separately from page zoom. Try a 17, 28, 34, and 53 point system body size at phone widths. Read the full date, change text size with a time picker open, enter three digits, and check the report times and feedback form. The date and selected time should stay intact. Only the chart and wide tables should need horizontal scrolling.

### Log a visit

- Scroll slowly down and back up on a phone so the address bar shrinks and returns. Nothing on the page should resize, jump or flash. Don’t base phone layouts on the window’s height.
- Keep the counters still. Changing the date, losing the connection or passing 6 PM must not move them. Give anything that loads, fails or expires a fixed space, on the saved screen too. Scroll to a new screen before it is drawn, not after.
- Save a visit and watch the saved screen for 12 seconds, with and without the coverage box. **Undo** should stay until its ten seconds end, wherever you tap. The feedback question should then take its place, without a gap and without moving anything else. Repeat at the largest text size. If **Undo** had keyboard focus, focus should move to **Count saved**.
- Check desktop and narrow phone layouts. Rotate the phone with a picker open. Both time pickers should stay inside the page, without moving it sideways. Keep tap targets at least 44px tall. Leave **Save count** in the page flow so it cannot cover a field.
- Open the site on an iPhone and reload it a few times. Dates, “Mill Valley, California” and the build number should stay plain text, not links. **Error in the page’s code** in Admin’s System health shouldn’t go up.
- On an iPhone, tap **Now** while the picker shows another time. It should set the time and close. Tapping **From** or **To** again should also close the picker.
- Open each time picker. The highlighted row should match the displayed time after a tap, scroll, keyboard change, or rotation. Check that minutes wrap from 55 to 00 and back. Turn the hour past 12 in both directions, slowly and with a fast flick. AM and PM should roll over once between 11 and 12, without flickering or stopping the hour wheel. Setting AM or PM by hand should leave the hour alone. **Now** belongs above the wheels for today only.
- Type a count and hold **+** or **−**. Releasing or sliding off should stop it. Explain limits beside the counters and preserve the other values.
- Try the camera and photo library. Make sure a tap to preview cannot remove a photo. Check that sharing starts off and resets after the last photo is removed.
- Switch tabs, open feedback, and return to an unfinished visit. Keep the draft intact. A new visit should start with empty notes and photos. Name, email, and phone carry over from the last saved visit on that device.
- Reload an unfinished visit. The date, times, counts and notes should return with a notice, and lost photos should be mentioned. Check that **Start over** clears it, a saved visit never returns, and saving again after an interrupted save adds one report.
- Save a visit with one person. **Check your visit** should ask whether you were the only person there. **Keep editing** should keep the count and return focus to **Save count**. Two people should save without a prompt. At the largest text size, the screen should open at its heading, and Tab should bring each button into view.
- Save 12 dogs for one person with dogs, among several people. **Check your visit** should say **You counted 12 dogs for 1 person with dogs. Is that right?** One tap on **Confirm and save** should save it. Six dogs for one person should save without a prompt. Ask about dogs only once, even over 50. Never call the count wrong or mention other reports.
- Save a 90-minute visit with one person and 51 dogs. The screen should say **Check 3 things** and give each its own icon and box.
- Turn on location, save, and start another visit. Opening the page, changing the times and counting must not ask for access. **Save count** should ask, after any **Check your visit** screen, then save with the new location. Deny access or let it time out. The count should still save, and the receipt should say it has no location. **Forget** should clear the saved details, and turning location off should last into the next visit.
- Save a visit without contact details, then start another. **Contact & location** should offer **Forget**, because the browser now has an ID. Tap it. The note should confirm that the browser ID is cleared, and focus should stay in the form.

### Missing pages and errors

- Open a mistyped address and force a rendering error. Both pages should keep the park header and offer a way back to the form. Reloading after an error should bring back an unfinished visit.

### Past Days and Admin

- Delay `/api/coverage` between 7 AM and 6 PM Pacific. The placeholder should match the coverage card’s height, so the form doesn’t move when the card loads.
- Keep the last data on screen when a refresh fails, with a short **Couldn’t refresh** note. Use a full error card only when there is nothing to show. A background refresh must not clear a chosen day, a chosen group or an open form.
- Scroll down Past Days, then use Back, Forward and reload. Each should return to the same place. Tapping a tab starts at the top. On a slow connection, a Past Days link should mark Past Days from the first draw.
- Close the flag form without sending. Its tip should stay hidden, and the message should be there on return.
- Check loading, empty, and error states. Respect reduced motion. Distinguish a reported zero from a day with no reports.
- Show **Submitted** for today’s visits and a check mark in the chart until midnight Pacific time. Keep their counts out of public chart scaling, previews, labels, and collapsed headings. Use the visit date for late reports.
- Keep the same scale across past days’ bars. Hover or focus to preview a peak. Select a day to see its reports. Keep the chosen measure when returning to **All days**.
- Run each day’s timelines from 6 AM to 10 PM with ticks every four hours. If a visit falls outside those hours, run that whole day from midnight to midnight with ticks every six hours. Give the tracks a full row on phones. Mark reports with a location pin without revealing the location. Keep the photo and location indicators visible when a day is collapsed.
- In Past Days, close one day, then use **Collapse all** and **Expand all** by touch and by keyboard. While any day is open, the button should say **Collapse all**. The button should stay in the same place on the screen and keep focus, and a screen reader should hear the result. Check the row with and without the red flag line, at 320px and at the largest text size. The button should be hidden when only one day shows. A day chosen in the chart should start open, and **All days** should bring back the days you had closed.
- Read the weather under a report in Past Days and in Admin. A missing reading should say **not in yet** for three days after the visit and **not available** after that, never zero. Temperature, clouds and wind share the first line, rain has the second, and sunrise and sunset have the third. Open the planet’s tip by mouse, touch and keyboard, and close it with Escape. The tip should stay inside the card and clear of the planet, at the largest text size too.
- Give every Admin dropdown the shared `.admin-select` style. Keep the arrow 12px from the right edge, and leave phones their own picker.
- Keep Admin’s record lists to one line per record in wide windows, with full cards in narrow ones. Open a row, start an edit, then narrow the window. The edit should stay. Check that Escape, another tab and Back all ask before discarding it.
- Sort Admin’s reports by each column, in both directions. Sort by what a value means, never by its text: times by time of day, counts as numbers. Empty cells stay last. Check that sorting covers every page, returns to page 1 and stays after a reload and Back. The arrow must not move the headings. Below the width for one-line rows, Reports should show the sort menu instead.
- Check Admin in WebKit as well as Chromium, from 1000px up. Buttons should stay beside their fields. Keep amber labels for reports that need a look, and quiet ones for the rest.
- Edit a report on an iPhone. Starting to edit should open neither the calendar nor the keyboard. The date and time boxes should be as wide as the other fields, and the time picker should offer only five-minute steps. Other browsers don’t show the fault that made these boxes too wide. In Admin, keep `appearance: none` on date fields and use the visit form’s time picker instead of the phone’s own.
- In Data quality, mark a report checked. It should leave the queue, focus should move to the next one, and **Checked** should list it with a name and time.
- In Data quality, open a report marked **Older photo**. The photo’s line should give the date taken and say the date is before the visit. A photo without a date should say so and never add a flag. On a real iPhone and Android phone, try **Take photo** and **Add photos** in a test visit, because browsers differ in which dates they pass on.
- In Data quality, open a report marked **Possible typing mistake**. It should give the reason and say the count could be right. If it was compared with another report, the button should open that one. Never call the count wrong, and never show the flag to visitors.
- In Feedback, resolve a message with the **Unread** filter on. Focus should move to the next message. Open a report from a message, then go Back. The same row should be open at the same scroll position.
- For a past day whose only count awaits review, show a clock in the chart instead of a zero. Label the report **Awaiting review**.
- Below the form, the privacy note and **What we store** should share one line on phones from 375px wide at the standard text size. On narrower phones or with larger text, the button should move below the note, centered. Check all three tabs.
- Read each line of **What we store**, and any other new text on the site, with only its heading. It should say who does what, to what and for how long. Name things instead of writing “it” or “that”.
- Open **What we store** with a keyboard and at the largest text size. The arrow keys should scroll the note right away. The heading and close button should stay in place, and the scroll bar should stay clear of the rounded corners. Focus should return to the link.
- On a phone, scroll the page partway and open each pop-up. Drag up and down at once, flick, then flick again while the pop-up is still moving. Drag the heading and the dark area around the pop-up too. The page behind must not move. Pinch zoom should work. With the keyboard open in **Feedback**, you should be able to reach **Send feedback**, and the page may move. Close the keyboard, and the page should stay still again. At the largest text size with the phone sideways, the form should still have room to scroll. [`lib/dialog-scroll.ts`](lib/dialog-scroll.ts) and the shared styles do this for every pop-up. Put the part that scrolls in a `.dialog-scroll`. Test on an iPhone, because other browsers don’t show the fault.
- Call a browser ID match the **same browser profile**, never the same person or device. In Admin, say beside it that it proves neither.
- In Admin, label photo visibility, test visits, excluded reports and counts awaiting approval in words. Before an action changes what the public sees, state its effect beside the button and ask for a name and reason. Keep **Export CSV** on Reports and Feedback.
- Before erasing anything, say what goes, what stays and which copies it can’t reach. Tick only the email address at first when a message has one. Use the same form for reports and messages.
- In Activity, check all three periods on a narrow phone. Show the counts alongside the bars. Use the same scale for every stage and distinguish visits with a save from total reports.
- Keep the organizer dashboard wider on desktop. Check the 24-hour coverage view, report drill-down, inbox actions, and expandable health groups. Keep any horizontal scrolling inside the table or chart.
- Use the same park illustration for Admin. Keep the summit and dogs visible on desktop. Keep all private content behind organizer sign-in.
