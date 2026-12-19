# OrthoDiary v8.1 — simplified interface

Replace the files in your existing GitHub Pages repository with this package. Keep the welcome directory. Point your QR code to your deployed site URL followed by `/welcome/` (or `?welcome=1`). No deployment URL was provided, so no QR code with a guessed destination is included. iPhone users must manually add to Home Screen; Android installation depends on browser support.

First launch: installation instructions → installed app → fictional consent acknowledgment → one-time baseline → normal home. Baseline can be deferred and resumed in Profile. If the app is closed mid-onboarding without deferring, the draft resumes on reopening. Mock comparator and milestone questionnaires are in Profile, not Home.

Home: routine check-in, flame directly below, consistency and recovery trend. Diary: full optional titled written reflections, separate recovery events. One-word entry removed. Previously saved v8 data remains local under the same storage key; previous words are not displayed and personal diary text is excluded from research JSON exports.

Demo only: no approved consent, live REDCap, real push notifications or official PROMIS forms. Use fictional information only. Reset demo data in Profile to test onboarding again.

## Local development

Run `python3 -m http.server 8000` from the repository root and open
`http://localhost:8000/?demo=1`. Use `/welcome/` to check the installation screen.
There is no build step.

- `app.js` handles onboarding, check-ins, diary entries, and exports.
- `questionnaires.js` contains the question catalog and recovery event labels.
- `styles.css` contains the shared layout and page styles.
- `sw.js` caches the files needed to open the app offline. Update its cache name
  and asset list as needed when changing the files required at startup.

## v8.2
Consent leads to a welcome screen and then the one-time baseline; navigation is hidden until submission, individual skips remain available. A draft resumes on relaunch. Streak counts distinct submitted check-in dates, including optional off-schedule check-ins; missed scheduled days break the streak, unscheduled days do not. The home card displays a cold fire when no streak exists.

## v8.3
Clearer flame instructions; recovery graphs use observed dots, straight connecting segments and green gradient fill, with breaks at missed scheduled assessments or missing submitted responses. Home shows the last 14 days; Progress displays only pain, physical function and sleep. Details opens Pain. Research storage and adaptive items are unchanged.

## v8.5
Pain axis corrected; five navigation tabs, separate milestones, highlighted diary, profile stats, saved acknowledgment, developer tools. Prototype only; consent is not approved. Existing saved acknowledgments are displayed unchanged.
