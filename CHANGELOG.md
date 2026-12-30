# Changelog

What changed on [Bayfront Park Count](https://bayfront-app.vercel.app), newest first. This list covers what visitors, organizers and people using the data would notice. It leaves out small internal changes, and describes security fixes only in general terms.

**Changes to the data** lists anything that affects how visits are counted, limited, flagged, located or exported. Check that section before you compare reports from different dates. Each entry links to the code change.

All dates and times are Pacific. Times are within about a minute of when the change went live. A form already open in a browser could keep the old version until it was reloaded.

## December 29, 2026

### Changes to the data

- **6:27 PM: Every report shows the rain in the last hour, and always shows wind gusts.** Rain in the last hour is new in Past Days, Admin, the public API (`rain1hIn`) and both report downloads. In the CSV files, the new last column is `rain_1h_in`. The page now shows gusts even when there was no steady wind. Before, the page left those gusts out, but the downloads had them. Older reports have both. Long weather lines now break between readings on narrow phones and with large text, and screen readers hear the weather in words instead of short forms. The counts don’t change. ([87942a8](https://github.com/PlatosTwin/bayfront-app/commit/87942a805b01bad76e14193c9f44e847a616c875))

### Other changes

- Admin now shows where an error in a page’s code came from: while the page was starting, after it started, or from code outside this site, such as a browser extension. **What we store** now explains the problem counts and these labels. Errors recorded earlier have no label. The error message is still never saved.
- When a browser blocks a visitor’s location, the help under **Contact & location** now covers Safari’s setting for this site as well as the iPhone’s own setting. The help also says to reload the page if **Try again** doesn’t work.
- Admin no longer records **Coverage failed to load** or **Past Days failed to load** when someone reloads or leaves the page in Safari before the numbers arrive. Real failures still appear.

## December 26, 2026

### Changes to the data

- **6:09 PM: New photos keep the date and time they were taken.** Organizers also see whether the visitor used **Take photo** or **Add photos**. Admin marks a report **Older photo** if a photo is dated before the day of the visit. In the organizers’ private download, `flags` shows `older_photo`. Many photos have no date, and a missing date never adds the mark. Photos sent before this change, or from a page opened before it, have no date. The counts, public pages and public downloads don’t change. **What we store** explains what the site keeps. ([54bfbe2](https://github.com/PlatosTwin/bayfront-app/commit/54bfbe282d460f520b55eab69a26d76b74b74519))
- **6:03 PM: Coverage runs from 7 AM to 6 PM.** Before, coverage ran from 8 AM to 5 PM. Coverage, the hint above the form and the **Count saved** screen now include 7–8 AM and 5–6 PM. The day’s total of completed hours goes up to 11 instead of 9. `/api/coverage` returns 11 hours, starting with 7 AM. Visit reports, their counts and the report downloads don’t change. ([5c5503b](https://github.com/PlatosTwin/bayfront-app/commit/5c5503be47bfc52677d1c5bf35d8f4e5187ee3f4))
- **5:54 PM: Organizers can change a report’s times only in five-minute steps.** Admin’s edit form now has the same time picker as the visit form. Before, organizers could enter any minute. No report had a time between steps when this changed. ([00b022c](https://github.com/PlatosTwin/bayfront-app/commit/00b022cca85622af2d87914c85809db7c8f3b99e))
- **9:53 AM: Every report shows the weather, sunrise, sunset and distance to Mars.** Past Days, Admin, the public API and both report downloads now give the temperature, clouds, wind, and rain in the last 12 and 24 hours, for the middle of each visit. Older reports have them too. The weather is the National Weather Service’s hourly estimate for points within half a mile of the park. In the CSV files, 11 new columns follow the old ones, starting with `temperature_f`. The counts don’t change. [How the weather is matched](README.md#weather-sun-and-mars). ([c7d80fa](https://github.com/PlatosTwin/bayfront-app/commit/c7d80fa57ed3b88909f8751d0513624a2a72468a))

### Other changes

- On an iPhone, the calendar no longer opens by itself when an organizer starts to edit a report. The calendar opens when the organizer taps the date.
- Admin’s lists load a small copy of each photo, so they use less data and memory. Before, they loaded every photo at full size. Selecting a photo still opens the full size.
- **Collapse all** in Past Days closes every day at once, and **Expand all** opens them again. Days you close also stay closed when you choose a day in the chart and then return to **All days**.
- In Admin, the column headings in Reports and Data quality sort the list. Select a heading again to reverse the order. **Time** sorts by time of day, and **Status** puts reports that need a look first. [How each column sorts](README.md#how-each-column-sorts). In a wide window, the headings replace the old sort menu.
- In Admin’s Overview, selecting a day while the chart shows **People with dogs** opens that day’s reports. Before, an error message appeared.
- The site now asks iPhones not to turn dates, place names and phone numbers into links. Adding a link while the page is still starting can cause **Error in the page’s code** in Admin.
- On an iPhone, the date and time boxes in Admin’s edit form no longer run past the edge of the card.
- A new report says **Weather not in yet** until the National Weather Service publishes the weather, usually within an hour or two. Before, the report said **Weather not available**.
- Under each report, the temperature, clouds and wind share one line, the rain has the next line, and sunrise and sunset have the last. Before, the rain could appear on either of the first two lines.
- After you save a count, the screen no longer has an empty space where **Undo** was. When the ten seconds for **Undo** end, the question about how you like the site takes its place, and nothing else moves. **Undo** now stays for the full ten seconds. Before, a tap elsewhere on the page shrank **Undo** to a small button. The **×** is gone.

## December 25, 2026

### Changes to the data

- **6:15 PM: Adding photos again after an interrupted save no longer adds the visit twice.** If the first save had worked, the photos chosen the second time replace any photos already on that report. Before, choosing photos again created a second report. The receipt now shows the photos the report really has. ([6118a58](https://github.com/PlatosTwin/bayfront-app/commit/6118a58604fd22e29ee9ba2195220a776d92606f))
- **5:59 PM: Two early reports show the public that they had a location again.** At 5:53 PM, a change had removed the location pin, `has_location=true` and the `within_park` value from both reports. If you downloaded the CSV between 5:53 and 5:59 PM, download it again. The counts never changed. ([f6011bb](https://github.com/PlatosTwin/bayfront-app/commit/f6011bb199bc49da5468a4db60f7a31ec19708f3))
- **5:43 PM: A save interrupted by a reload no longer adds the visit twice.** The second copy could appear when the page reloaded while saving a visit with a remembered location, and the person then saved the visit again. For visits with photos, a second copy was still possible until 6:15 PM. A search of earlier reports found no two with the same date, times and counts. ([dd035d1](https://github.com/PlatosTwin/bayfront-app/commit/dd035d19e7e3426fd731866ba11ba82a5b20e541))
- **5:31 PM: Organizers can erase the email address or text of a feedback message.** In the organizers’ private feedback download, erased values are blank and the row stays. Counts and public data don’t change. ([86cf08d](https://github.com/PlatosTwin/bayfront-app/commit/86cf08d0f8b0f40c6d5cd33b42b3535e1b86809f))
- **5:05 PM: New reports carry a random browser ID for two years.** The ID helps organizers spot repeat reports. Admin shows which reports came from the same browser profile. A match doesn’t prove the same person or device. Reports sent before this change, or from a page opened before it, have no ID. The counts, public data and downloads don’t change. **What we store** explains the browser ID, and **Forget** clears the ID from a browser. ([4fe063e](https://github.com/PlatosTwin/bayfront-app/commit/4fe063e4fd0aee6035063d0b99752603aa6513e8))
- **5:03 PM: Reports and feedback lose their device details after two years, as “What we store” says.** The site now clears the browser description on a report, and the link between a report or message and the visitor’s activity on this site. Before, the site deleted the activity after two years but kept the browser description and the link with no end date. No report is that old yet. In the organizers’ private download, `user_agent` will go blank for older reports. The counts and public data don’t change. ([6d3d2e5](https://github.com/PlatosTwin/bayfront-app/commit/6d3d2e57528dec30543b3f314109f14f0d90fe48))
- **4:51 PM: AM or PM picked by hand stays picked.** Before, if the page paused while the AM/PM wheel was turning by itself, the wheel could undo a tap on AM or PM. An earlier report could show AM instead of PM, or the reverse, but such mistakes should be very rare. ([6784ba5](https://github.com/PlatosTwin/bayfront-app/commit/6784ba54356421382b84ea1d80aea3e9bdd8a6ea))
- **4:25 PM: The form asks about more than six dogs for each person with dogs.** For example, “You counted 12 dogs for 1 person with dogs. Is that right?” You can confirm and save the count as it is, or keep editing. Before, the form asked only about more than 50 dogs. Reports already saved don’t change, and Admin still marks confirmed counts as possible typing mistakes. ([9b8f993](https://github.com/PlatosTwin/bayfront-app/commit/9b8f993584c800105c968648072bcfb2d24ca0c3))
- **4:16 PM: Admin marks possible typing mistakes.** Organizers see the mark on a report with more than six dogs for each person with dogs. Organizers also see the mark on a report with no dogs if another report counted at least 10 dogs and the two visits overlap by at least 10 minutes. The mark appears on older reports too. The counts, public pages and public CSV don’t change. The organizers’ private download shows `possible_typo` under `flags`, and the usual email about a new report mentions the possible mistake. ([87ca0cf](https://github.com/PlatosTwin/bayfront-app/commit/87ca0cf82721d36a22e90ef1eba324d887f23591))
- **3:41 PM: The dog park now counts as inside the park.** Marin County maps the park as two areas, “Bayfront Park” and “Dog Park”. Before, only “Bayfront Park” counted, so locations in the dog park showed `within_park=false`. New downloads correct older reports too, so download again if you have a CSV from between December 23 at 11:26 AM and this change. Admin’s inside and outside labels changed the same way. Hauke Park and the Mill Valley–Sausalito Path beside the park still count as outside. ([2240989](https://github.com/PlatosTwin/bayfront-app/commit/224098999238b6273d7fa99b815ab5f0c85bcb73))
- **3:38 PM: Organizers can erase a visitor’s contact details and location.** The counts stay. Later downloads show an erased report with `has_location=false` and a blank `within_park`, as if no location had been shared. ([0602fc9](https://github.com/PlatosTwin/bayfront-app/commit/0602fc9bca0dfa485c8136ec0b7c1eab994fc7d8))
- **3:05 PM: Organizers’ “outside park” flag now uses the park’s mapped boundary.** Before, the flag marked locations more than 500 meters from a central point. The flag on older reports changed too. Until 3:41 PM, that boundary left out the dog park. The public `within_park` column did not change. ([65edd2f](https://github.com/PlatosTwin/bayfront-app/commit/65edd2f9a29e92968b9549f63f1d74471dcbf5dd))
- **2:48 PM: Counts over 150 wait for approval.** A report of more than 150 people or 150 dogs stays out of the highest counts until an organizer approves it. Before, a large count was included right away. The report and its numbers are still public, marked **Awaiting review** and `awaiting_review=true` in the new CSV column. Large counts sent before this change also wait for approval. ([ef89c3b](https://github.com/PlatosTwin/bayfront-app/commit/ef89c3b573d587afb380bbdcfd9bf2b4feb65608))
- **2:48 PM: Organizers can exclude a false report.** An excluded report disappears from Past Days, coverage, the highest counts and new downloads, whatever its date. Organizers can restore an excluded report. Before, a flagged report always stayed in the public data. Flagging alone still removes nothing. ([ef89c3b](https://github.com/PlatosTwin/bayfront-app/commit/ef89c3b573d587afb380bbdcfd9bf2b4feb65608))
- **2:48 PM: The limit on repeat submissions is stricter.** One internet connection can still send 20 visits an hour, but visits that were undone now count toward the 20. ([ef89c3b](https://github.com/PlatosTwin/bayfront-app/commit/ef89c3b573d587afb380bbdcfd9bf2b4feb65608))
- **1:13 PM: For people who shared their location last time, the form now gets their current location when they save.** Before, the form got the location at the first tap or edit. If no location arrives within 15 seconds, the count saves without one. ([cd3bd48](https://github.com/PlatosTwin/bayfront-app/commit/cd3bd48b1098b3bd61289e6203b7da74f57408f0))
- **1:13 PM: The Now button works on iPhone.** Before, tapping **Now** could close the time picker without setting the time, so some earlier iPhone reports may have a less exact start or end time. ([cd3bd48](https://github.com/PlatosTwin/bayfront-app/commit/cd3bd48b1098b3bd61289e6203b7da74f57408f0))
- **11:37 AM: A count of one person needs confirmation.** The form asks whether you were the only person there and reminds you to include everyone who passed through. Before, a count of one saved without a question. ([d862a1f](https://github.com/PlatosTwin/bayfront-app/commit/d862a1f4c43722cd5d03d5e641d0964a8326d472))

### Other changes

- On a phone, scrolling in a pop-up such as **What we store** no longer moves the page behind the pop-up. The heading and close button of **What we store** and the feedback forms stay in place while the text scrolls, and the scroll bar no longer runs into the rounded corners. While the phone’s keyboard is open in a form, the page can still move, so that you can reach the whole form.
- Buttons no longer keep a green outline after you click or tap them and close what they opened, such as **What we store** or a time picker. The outline still shows when you use a keyboard.
- On a phone, opening the **To** time picker no longer pushes the page sideways.
- The browser no longer keeps the time of your last save after the ten seconds for **Undo** end. If you close the page sooner, the browser clears the time the next time you open the site. **Forget** also clears the time.
- The scrambled IP address from a failed organizer sign-in is cleared after a day. Before, the address could stay until the next sign-in attempt.
- The feedback forms now say “On this site, only organizers can read your message.” The site also emails each message to an organizer, and a company called Resend delivers the email. Before, the forms didn’t limit the promise to this site.
- **What we store** is now a list of short, plain lines. It also says that an organizer gets an email with the date, times and counts of each new report, and that erasing your details from a report leaves the counts, notes and photos. The site already sent these emails and already kept those parts of a report.
- The QR sign no longer says that a shared location stays private. Everyone can see that a report has a location, and whether that location was inside the park. Only organizers can see the exact location.
- The README, this changelog, the API guide and the guide in the data download are easier to understand. The CSV columns and their values don’t change.
- **How to interpret these counts** no longer runs two words together.
- Messages, hints and labels across the site and Admin are easier to understand.
- When an organizer erases the details of a report or message, the sender’s activity on the site also loses its times and device details. The activity totals stay the same.
- **What we store** says that organizers can also erase feedback messages.
- **Keep editing** matches the other buttons.
- The guide in the public download gives the right time for the dog park fix, and the README says where `distance_m` is measured from.
- **What we store**, below the form, explains what the site keeps and how to ask for your details to be erased.
- The privacy note below the form is shorter and shares a line with **What we store**. What stays private hasn’t changed.
- **What we store** now says that the site records activity from people who only look around, that feedback is emailed to an organizer, and what an open tab keeps. The site already did all of this before the note said so.
- Organizers can erase device details from a report that has no contact details or location. Before, Admin offered no way to erase those.
- Erasing details from a feedback message also removes the link to the sender’s device. Admin still shows that a message arrived and who erased it.
- Organizers can make a report’s photos private. Shared photos have daily limits on storage and views.
- Admin is faster to work in on a desktop, with search, date ranges, filtered downloads and updates to several messages at once. Organizers can mark a report as checked.
- AM and PM change as you scroll the hour past 11 or 12.
- **Check your visit** lists each thing to check separately and opens at the top.
- The page no longer jumps while a phone’s address bar shrinks. Past Days keeps your choices and scroll position after a refresh.
- Security and privacy protections were strengthened.

## December 24, 2026

### Changes to the data

- **6:15 PM: Organizers can correct a report.** They can change its date, times, counts, notes and contact details. Public pages and new downloads show the corrected values but don’t say that anything changed, so an older download can differ from a newer one. Admin keeps the old and new values, the editor’s name, the reason and the time. Before, the site offered no way to change a saved report. ([9658863](https://github.com/PlatosTwin/bayfront-app/commit/965886398420549ba89f90fe3f0c52aa7db8ff4f))

### Other changes

- An unfinished visit comes back if the page reloads. Photos need to be added again.
- **Report** beside each visit in Past Days is now called **Flag**. It still asks the organizers to take a look.
- Past Days timelines run from 6 AM to 10 PM, or the whole day if a visit falls outside those hours.
- Each report and message has an ID in Admin, and organizers can archive feedback.
- Shared links show a preview image, and the site can be added to a phone’s home screen.
- Coverage loads sooner.

## December 23, 2026

### Changes to the data

- **10:16 PM: The new Coverage tab shows which of today’s hours have reports.** Coverage runs from 8 AM to 5 PM. An hour is covered once reports include at least 15 different minutes of that hour. Minutes covered by two reports count once. Coverage shows no people or dog counts. ([1e84458](https://github.com/PlatosTwin/bayfront-app/commit/1e84458387111112a5c0d416b0421822564144ac))
- **8:27 PM: The form asks for everyone seen during the whole visit.** The form now says to count everyone already there and everyone who passes through. Before, the form said only “Include yourself. Estimates are fine.” Earlier counts may leave out people who came and went, so take care when comparing them with later ones. ([d05ce60](https://github.com/PlatosTwin/bayfront-app/commit/d05ce60b061edc281a8998d6531d297891707878))
- **8:27 PM: Visits can last at most two hours, and those over one hour need confirmation.** Before, a visit could be any length within one day. ([d05ce60](https://github.com/PlatosTwin/bayfront-app/commit/d05ce60b061edc281a8998d6531d297891707878))
- **8:27 PM: Start and end times can’t be in the future.** Before, only the date was checked. ([d05ce60](https://github.com/PlatosTwin/bayfront-app/commit/d05ce60b061edc281a8998d6531d297891707878))
- **8:27 PM: Counts over 50 people or 50 dogs need confirmation.** Before, the form saved them without a question. ([d05ce60](https://github.com/PlatosTwin/bayfront-app/commit/d05ce60b061edc281a8998d6531d297891707878))
- **8:27 PM: Suggested times and Now round down to the last five minutes.** They had rounded to the nearest five minutes since December 21. ([d05ce60](https://github.com/PlatosTwin/bayfront-app/commit/d05ce60b061edc281a8998d6531d297891707878))
- **8:27 PM: Daily peaks became Highest counts, and People with dogs was added.** The method stayed the same: each day shows the largest single report, not a total. ([d05ce60](https://github.com/PlatosTwin/bayfront-app/commit/d05ce60b061edc281a8998d6531d297891707878))
- **6:14 PM: A visit must have started within the past 48 hours.** Before, people could log visits from today or the previous seven days. ([7814d10](https://github.com/PlatosTwin/bayfront-app/commit/7814d10b0f1eb647354a0a3e5b3053b92c3de721))
- **5:56 PM: Organizers can flag a report for questionable data quality.** The flag shows in Past Days and in the new `quality_flagged` CSV column. Flagged reports still count. ([87b8dd9](https://github.com/PlatosTwin/bayfront-app/commit/87b8dd94cda2202597740e82e53f8218d21169be))
- **5:10 PM: A saved report can be undone for ten seconds.** The report becomes public when the ten seconds end. Undoing a report deletes the report. Sending the same visit again after a lost connection also no longer creates a second copy. From 4:46 to 5:10 PM, the browser waited ten seconds before sending a report. Before 4:46 PM, there was no undo. ([1dc1fc2](https://github.com/PlatosTwin/bayfront-app/commit/1dc1fc2e6dfeddf46a3b70d2267e6b0ebb1afe7e))
- **11:47 AM: The check that blocks automated submissions became stricter.** ([dc670d6](https://github.com/PlatosTwin/bayfront-app/commit/dc670d671a95663b658ec21429b246f91fdf3f9b))
- **11:26 AM: The CSV shows whether a shared location was inside the park.** The new `within_park` column uses Marin County’s “Bayfront Park” outline. The county maps the off-leash dog park as a separate area, so locations in the dog park showed `false` until December 25 at 3:41 PM. The column covers older reports too. ([1c86010](https://github.com/PlatosTwin/bayfront-app/commit/1c860104624c01fa12005c9f7d8e9ac30b9768e9))
- **11:14 AM: Anyone can download all public reports as a CSV.** The download includes a guide to the columns. The CSV leaves out test visits, names, contact details, notes and exact locations. ([7f4ba1c](https://github.com/PlatosTwin/bayfront-app/commit/7f4ba1cd376dfc376cde6ae4a1f78b4fed60fa91))
- **10:40 AM: Today’s counts stay hidden until midnight.** Before, everyone could see a count as soon as it was saved, which could have influenced other people counting that day. Visit times still show right away. ([1a04b53](https://github.com/PlatosTwin/bayfront-app/commit/1a04b5328dbfd2152d9c6eebde170df1179b3fe0))

### Other changes

- Past Days marks reports that include a location with a pin. The location itself stays private.
- **15 min**, **30 min** and **60 min** buttons set both visit times at once.
- After you save, the confirmation shows how your visit helped today’s coverage.
- Anyone can ask the organizers to review a report in Past Days.
- The site works better with larger text and a keyboard.
- Charts start at the first day with a report.

## December 22, 2026

### Changes to the data

- **9:21 AM: The form remembers whether you share your location.** If you shared it last time, your first tap or edit attached your current location. Before, people had to turn it on for every visit, so later reports may include a location more often. ([7128123](https://github.com/PlatosTwin/bayfront-app/commit/7128123f4b18a90214b1c872e99c5b04ca8f7565))

### Other changes

- The form remembers your name, email and phone number on your device. **Forget** clears them.
- Organizers get an email about each new report and feedback message.
- Reports and feedback are linked privately to the site activity of the browser that sent them.

## December 21, 2026

### Changes to the data

- **2:23 PM: A visit with people with dogs needs at least one dog.** Before, a report could have people with dogs and zero dogs. ([68aa35b](https://github.com/PlatosTwin/bayfront-app/commit/68aa35b10651c02536b1151ee42c8a2034fad881))
- **2:23 PM: Suggested times and Now round to the nearest five minutes.** Before, they rounded down. ([49e4ec2](https://github.com/PlatosTwin/bayfront-app/commit/49e4ec20d4e9af6e07e692292b0e754ae3bd87fb))

### Other changes

- To help organizers improve the site, the site privately records more about how people use its pages, such as the type of phone and which buttons were used.

## December 20, 2026

The site went online at 1:15 PM. Its database was connected at about 2:22 PM, so no reports could be saved before then.

### Changes to the data

- **5:34 PM: Admin lists reports that may need a look.** The list shows reports with automatic flags, and possible duplicates, meaning reports with the same date, times and counts. Being on the list doesn’t remove a report. ([f3d1492](https://github.com/PlatosTwin/bayfront-app/commit/f3d14920595d62a4fbb12fd983069bf50355659a))
- **5:16 PM: Automated submissions are blocked.** ([ad3136f](https://github.com/PlatosTwin/bayfront-app/commit/ad3136fe138a530edd4b879ffe53586365706d00))
- **4:30 PM: Visit times use five-minute steps.** Suggested times and **Now** round down. From 3:55 PM, the form had used the exact minute. Before that, suggested times rounded down to the quarter hour, and people could enter any minute. ([f6a1a6a](https://github.com/PlatosTwin/bayfront-app/commit/f6a1a6a758426a599f1a599097a86cd02a105180))

**Rules when the first reports could be saved, at 2:22 PM.** ([539aa3b](https://github.com/PlatosTwin/bayfront-app/commit/539aa3b68a4608e4a2efbc41ca3557915dbf79ea))

- Each report has a date, a start and end time, and three counts: total people, people with dogs, and dogs.
- Each count can be up to 500. Total people must be at least one and includes the person counting. People with dogs can’t be more than total people, and a report with dogs needs at least one person with a dog.
- A visit must fit on one day, today or one of the previous seven.
- Counts are public as soon as they are saved.
- The **Daily peaks** chart shows the largest single report for each day.
- One internet connection can send up to 20 visits an hour.
- Organizers see automatic flags for a location more than 500 meters from a central point in the park, a visit that starts before 5 AM or ends after 10 PM, and a count over 150 people or dogs. Flags never block a report.
- Test visits are marked as tests and left out of public results.

### Other changes

- The first public version includes the visit form, Past Days, optional photos, private notes, feedback and a printable QR sign.
- Organizers can sign in to Admin to see reports and feedback, and download them.
