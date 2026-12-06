# Futsal Subs

An offline sideline app for fair youth futsal substitutions. It's a static web app (PWA) with no build step and no dependencies. Data stays on the phone.

- **Live**: the clock, the score, and the next change with what comes after it (a queue that re-plans after every real sub). The court and bench are tap-to-swap. The Activity strips show each kid's game at a glance.
- **Timeline**: the goalie plan, the whole game projected, and all coming changes (tap one to lock your own choice).
- **Report**: the minutes table, fair share, goals, heat strips and an editable log. Share a summary with the coach.
- **Games**: game list and season table. **Team**: players, positions, goalie willingness, settings, backup.

## Fairness rules
- Credit = field minutes + 60% of goalie minutes (adjustable). Kids who play goal end up with a few more minutes overall.
- The fair share is prorated to the time each kid was available (late arrival, injury).
- Half of the last games' shortfalls carry into the next game, capped at ±3 min.
- The rotation dots (Team tab) are a small, private tie-breaker. They never show in reports or shared text.

## Develop
```bash
npm test                          # engine tests (node:test)
python3 tools/dev-server.py 8765  # no-cache local server → http://127.0.0.1:8765/?speed=30&nosw
```
`?speed=30` runs the clock 30× faster. `?nosw` skips the service worker.

## Deploy (GitHub Pages)
1. Bump `VERSION` in both `sw.js` and `src/app.js`.
2. Push to `main`. Pages serves the repo root.
3. Phones show "Update ready ↻" the next time the app opens, but only when no clock is running.

## Phone setup (iPhone)
1. Open the Pages URL in Safari, then Share → **Add to Home Screen**.
2. **Always open it from the icon.** Safari tabs and the Home Screen app keep separate data.
3. Open it once while online. After that it works in airplane mode.
4. Team → **Import backup** to load a backup or a converted old-board export.
5. After each game: **Save backup** (to Files).

## Old board import
`node tools/import-old.js private/old-artifact-dump.json private/import.json 2026-12-05`
`private/` is git-ignored, so kids' names never get committed.
