# Eat Local — coverage research queue

How an uncovered ZIP gets deals (the honest pipeline — the app does NOT scrape):

1. A customer searches a ZIP with fewer than 3 verified local deals within
   10 mi in that ZIP's own city area. The app shows the "Scanning <City, ST>"
   panel and POSTs to `/api/request-coverage`.
2. The server appends the ZIP to the queue: `$DATA_DIR/coverage-requests.jsonl`
   on the Render disk (locally: `data/coverage-requests.jsonl`). Each line:
   zip, city, state, lat, lng, first_seen, last_seen, hits.
3. Muse works the queue (this file's sibling `queue.json` in the workspace
   repo is the checked-in mirror — sync new ZIPs from the server file into it,
   or read them from the owner endpoint below):
   - Research independent/local restaurants in that city area: official
     restaurant sites/menus only for prices, hours, happy hours.
   - Verify: price, hours, nearest address only, source URL, checked date,
     and a real food/promo photo from the business's own site/listing
     (view it before using; no stock/fake photos; if no usable photo exists,
     ship the card with no image and say so in the note).
   - Add deals to `deals.json` with `kind:"local"`, correct `lat`/`lng`, and
     `city` set to the business's city. Add the ZIP to `zipCenters`.
   - Also add verified NEAREST CHAIN addresses for that ZIP: for each chain
     in `deals.json` with a `nearest` map (McDonald's, Wendy's, Domino's,
     Taco Bell, Burger King, Wienerschnitzel), find the single closest real
     location to the ZIP center (Places connector or the chain's official
     store locator — record the source) and add `nearest: {"<ZIP>": "<address>"}`
     to every deal of that chain. Until that is done, cards for the ZIP show
     a "Find the nearest <chain> near <ZIP>" Google Maps search link — never
     print an unverified address.
   - Every deal (local and chain) needs a `url`: the official deal / specials
     / happy-hour page for that deal (or the business's official homepage if
     no deal page exists). Verify the URL opens before adding it; if a
     business has no usable official page at all, leave `url` off and note it.
   - Mark the ZIP done in `queue.json` (status + deals added + date).
4. Push to GitHub -> Render redeploys -> re-test that ZIP live plus two
   unseeded ZIPs before telling Jono it is covered.

Owner view of the live queue: `GET /admin/coverage?password=<ADMIN_PASSWORD>`
returns the queue as JSON (same password as the member CSV export).

Turnaround honesty: a brand-new ZIP shows the scanning state immediately and
is logged instantly, but verified deals appear only after the research pass
above and a redeploy — typically same day when Muse works the queue, not
instantly and never auto-scraped.
