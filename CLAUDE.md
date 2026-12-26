# Bayfront Park Count

For every UI change, run the relevant checks in [DESIGN.md](DESIGN.md#check-the-interface) before shipping. Include accessibility, Larger Text and page zoom in the release checks.

- Use the keyboard through the changed flow. Check visible focus, accessible names, selected states, announcements and focus after dismissing or saving. Check contrast and reduced motion.
- Try phone widths down to 320 CSS pixels. Test system text sizes of 17, 28, 34 and 53 points separately from 200% page zoom. Check wrapping, 44px touch targets, open controls and saved drafts. Keep focused content visible and allow horizontal scrolling only in charts and wide tables.
- Check overlays while open. In Past Days, try a two-line flag tooltip over the timeline and navigate a multi-photo visit. Check that zoomed dialogs keep their controls reachable and that Undo leaves receipt actions and footer links usable.
- Use local test data for submissions. Report which checks ran, what was simulated and any gaps in device or assistive technology testing.

Add a regression test in the same pull request for every bug you find and fix. Run it against the old code to check that it fails, then against the fix. Put server, data and shared-rule tests in [tests/photos.test.mjs](tests/photos.test.mjs) and anything that needs a page in [tests/browser.test.mjs](tests/browser.test.mjs). If a bug can't be tested automatically, say so in the pull request and add a manual check to DESIGN.md. Run both test commands before shipping.

After a substantial change, update [README.md](README.md) in the same pull request. Cover changes to what people see or do, stored data and privacy, limits, the public API, settings and deployment. Check the lines it already has against the code, including file links. If the public API changes, update [public/AGENTS.md](public/AGENTS.md) too. Skip internal cleanup that changes none of these.

Delete each branch from GitHub once its pull request is merged or closed. Before you finish, check that your work left no branch behind. If you can’t delete a branch, tell the repository’s owner its name and whether `main` has all of its work. Keep only `main` and branches with an open pull request or unfinished work.
