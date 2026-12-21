# Coverage & the local-deal scanner

Eat Local's promise: any US ZIP gets either its own verified local deals or
an honest scanning state — never another city's deals passed off as local
coverage.

## Coverage rule (app.js, Dec 21, 2026)
A ZIP is **covered** only when at least **3 verified local deals** are within
**10 mi** AND their business `city` matches the searched ZIP's city area
(`AREA_ALIASES` in app.js covers twin-city/neighborhood areas: Chino/Chino
Hills, Mira Loma/Eastvale/Norco/Jurupa Valley, Los Angeles/Hollywood).
Deals from other cities within the radius still list, but never count.

## Scanner flow
Uncovered ZIP -> app shows "Scanning <City, ST> now" panel -> POST
`/api/request-coverage` -> server resolves the ZIP from `zips.json`
(client place names are never trusted) and appends/dedupes it in
`$DATA_DIR/coverage-requests.jsonl` (Render persistent disk; locally
`data/coverage-requests.jsonl`). Owner view: `/admin/coverage?password=...`

## Research queue
See `coverage-queue/README.md` for the full workflow and
`coverage-queue/queue.json` for the checked-in queue mirror. The server does
NOT scrape or invent deals: a human/AI research pass verifies each deal
against the restaurant's official site (price, hours, nearest address,
source, checked date, real photo viewed before use), adds it to
`deals.json`, pushes to GitHub, Render redeploys, and the ZIP is re-tested
live before it is called covered.
