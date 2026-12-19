# OrthoDiary

OrthoDiary is an installable, offline-capable prototype for following recovery
after an orthopaedic injury. It demonstrates how participants could track their
own recovery and how researchers could evaluate an adaptive check-in schedule
over the first year after injury. Use fictional data only: the acknowledgment
is a demo, the comparator questions are mock items, and there is no clinical
monitoring, approved research enrollment, live REDCap integration, or push
notification delivery.

## Repository map

| Path | Role |
| --- | --- |
| `index.html` | App shell. Loads the stylesheet and two deferred classic scripts in order: `questionnaires.js`, then `app.js`. |
| `app.js` | App entry point: local state, scheduling, adaptive item selection, survey lifecycle, screen templates, event handlers, and downloads. `render()` replaces the contents of `#app`; root handlers dispatch actions via `data-*` attributes. |
| `questionnaires.js` | Item IDs, wording, response options, adaptive-selection metadata, and recovery event labels. Exposes `questionnaireCatalog` to `app.js`. |
| `styles.css` | Shared styles, mobile layout, and styles for the app screens. |
| `welcome/index.html` | Installation and QR-code entry point; redirects `/welcome/` to `../?welcome=1`. |
| `manifest.json`, `icon.png` | Home-screen install metadata and app icon. |
| `sw.js` | Precaches the app shell and serves cached files when same-origin network requests fail. Keep its asset list current and bump the cache name when changing startup assets. |
| `README.md` | Local setup, deployment notes, and historical release notes. |

## Core behavior and data

- First run: installation screen → fictional acknowledgment → one-time
  baseline → Home. The baseline draft resumes after a reload; questions can be
  skipped individually. The five tabs are Home, Milestones, Diary, Recovery,
  and Profile. Milestones records past recovery events; mock research surveys
  are under **Profile → Developer Tools**.
- Check-ins taper from daily to every 2, 4, then 7 days based on time since
  injury. Voluntary check-ins are allowed on off days. Each routine starts
  with pain, physical function, and sleep, then selects supplemental items
  using eligibility and urgency. The saved draft records the selection and
  probabilities so reopening it does not reroll the questions.
- `localStorage` key `od-v8` holds the profile, acknowledgment, schedule,
  drafts, responses, reflections, events, and preferences. Preserve
  compatibility with existing saved data and stable item IDs. Research JSON
  includes the fictional profile and assessment records but omits personal
  reflections and legacy one-word entries; CSV exports opportunity and
  item-level assessment records.

## Run and verify

There is no build step, dependency install, or checked-in test suite. Serve
the root with `python3 -m http.server 8000` and open
`http://localhost:8000/?demo=1` to test without installing. Check `/welcome/`
for installation and use Developer Tools to advance recovery time or reset
fictional data. For changes to startup or storage, verify draft resumption
after reload and offline reopening after the service worker takes control.
