# Football Now · IST

A mobile-first progressive web app for football fixtures, live scores, league tables, team crests, and India-specific streaming information.

## Included competitions

- Premier League
- La Liga
- Bundesliga
- Serie A
- Ligue 1
- UEFA Champions League
- UEFA Europa League
- Germany international fixtures

All kickoff times are converted to `Asia/Kolkata` (IST). Live match and table data is loaded from ESPN's public football feeds and cached locally for resilience. Streaming destinations reflect India rights for the 2026/27 season.

## Run locally

Serve the `dist` folder from any static HTTPS-capable host. The PWA manifest and service worker are included.
