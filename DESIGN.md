# Bayfront Park Count design guide

Design for one-handed use outdoors. Keep the time, counters, and **Save count** easy to reach. The [README](README.md) covers reporting and privacy.

## Visual standards

- Use a single column up to 560px wide for the visit form and Past Days. Respect iPhone safe areas and allow pinch zoom.
- Use the [shared colors and spacing](app/globals.css). Place white cards on warm ivory, use dark green for actions and selection, and reserve red for errors. Keep focus outlines clear of dividers and rounded edges.
- Set the title and section headings in Georgia. Use system type for controls, tabular figures for counts and times, and at least 16px for text inputs.
- Keep Mount Tamalpais recognizable in the [shared header](app/park-header.tsx). Preserve the narrow summit, the step down to the right shoulder, and the steep descent. In both the [phone](public/bayfront-park-small.webp) and [wide](public/bayfront-park.webp) crops, keep the ridge below the title and both dogs above the tabs.
- The browser icon comes from [Save Bayfront Dog Park](https://www.savebayfrontdogpark.org/). Center the dog counter’s paw in a white circle with a fine sage outline on the [QR sign](app/poster/page.tsx). Keep the surrounding squares intact and the four-square outer margin clear. Omit the paw if it would hide an alignment pattern.

## Check the interface

### Log a visit

- Check desktop and narrow phone layouts. Rotate the phone with a picker open. Keep tap targets at least 44px tall. Leave **Save count** in the page flow so it cannot cover a field.
- Open each time picker. The highlighted row should match the displayed time after a tap, scroll, keyboard change, or rotation. Check that minutes wrap from 55 to 00 and back. **Now** belongs above the wheels for today only.
- Type a count and hold **+** or **−**. Releasing or sliding off should stop it. Explain limits beside the counters and preserve the other values.
- Try the camera and photo library. Make sure a tap to preview cannot remove a photo. Check that sharing starts off and resets after the last photo is removed.
- Switch tabs, open feedback, and return to an unfinished visit. Keep the draft intact. A new visit should start with empty private fields.

### Past Days and Admin

- Check loading, empty, and error states. Respect reduced motion. Distinguish a reported zero from a day with no reports.
- Keep the same scale across chart bars. Hover or focus to preview a peak. Select a day to see its reports. Keep the chosen measure when returning to **All days**.
- Align every timeline from midnight to midnight with ticks every six hours. Give the tracks a full row on phones. Keep the camera and shared photo count visible when a day is collapsed.
- In Admin, label photo visibility and test visits in words. Keep **Export CSV** on Reports and Feedback.
- In Activity, check all three periods on a narrow phone. Show the counts alongside the bars. Use the same scale for every stage and distinguish visits with a save from total reports.
- Keep the organizer dashboard wider on desktop. Check the 24-hour coverage view, report drill-down, inbox actions, and expandable health groups. Keep any horizontal scrolling inside the table or chart.
- Use the same park illustration for Admin. Keep the summit and dogs visible on desktop. Keep all private content behind organizer sign-in.
