# my-collection

**My Collection** for the Museum With No Frontiers websites (inventory-app #2427). It replaces legacy's "Add to My Collection". A visitor keeps collections of the objects and monuments they like from every MWNF site, in their own browser. There is no account, and MWNF keeps nothing: to show and refresh the cards, the page sends the ids of the kept items to the MWNF search service (search.metanull.eu), with no account, cookie or name.

Address: `https://museumwithnofrontiers.github.io/my-collection/` (viewer-core's `mwnfLinks.myCollection`, its only place). At the cutover it moves to its final domain, and visitors get a one-time notice to export, then import.

## The add link

```
https://museumwithnofrontiers.github.io/my-collection/#/add?site=<site slug>&id=<inventory uuid>&lang=<code>
```

A site's item sheet opens it in a new tab: viewer-core's `myCollectionAddUrl`, shown by viewer-layout when the site sets `features.myCollection`. The link carries the reference only, never a title, a text or a picture.
- The page looks the id up first. An id the search index doesn't return, or a site `sites.json` doesn't list, is refused.
- The visitor picks or creates a collection and clicks **Save**. Nothing is saved without that click.
- If the item is already saved, the page says "Already in …".
- `lang` sets the interface language (viewer-core). It is also the language kept with the item.

## What it reads

- **Cards:** the public search route, `POST https://search.metanull.eu/indexes/items/search` (`SEARCH_ROUTE` in `src/lookup.js`, ADR 008 section 4). The items are asked for by full UUID, at most 100 a request:

  ```json
  { "filter": "id IN [\"<uuid>\", …]", "attributesToRetrieve": ["id", "picture", "sites", "languages", "texts.<lang>.name", "texts.<lang>.summary", …], "limit": <ids in the batch> }
  ```

  The texts are asked in the interface language and English; an item that has neither is asked again in its first language. The request carries item ids only.
  - A card is the picture, the name (its Markdown taken out, as the search exporter's `plainText()` does), the `summary` as its description (none when the answer has no summary), and the slug and route of each site that shows the item.
- **Sites:** `public/data/sites.json`, published under `data/`: the `sites.json` of the inventory's search export. It is not edited by hand.
  - **Where it comes from:** inventory-app's workflow "Deploy search to OVH" (`.github/workflows/deploy-search-ovh.yml`) exports the search on the inventory server and loads it into the index. After the load, its job `data-prs` opens a pull request here on the branch `chore/search-data-<export id>` with the export's `sites.json` as `public/data/sites.json`, and turns on auto-merge.
  - **How it is updated:** each run of that workflow that loads an export. The pull request merges when its checks pass, and the merge deploys the site. An export whose `sites.json` is the same as this one opens no pull request.
- A page's address is rebuilt from `sites.json` (`<origin>/#<path>`) and passed through viewer-core's `siteLink`, never taken from the answer's `url`, so a site that moves needs no change here.
- The site never reaches the inventory, and there is no data package.

## What it keeps

One entry in this site's `localStorage`, `mwnf.my-collection`:

```json
{
  "schema": "mwnf.my-collection/1",
  "collections": [
    { "id": "<uuid>", "name": "Favourites", "created": "2026-12-09T10:00:00.000Z",
      "items": [{ "id": "<inventory uuid>", "site": "ceramics", "lang": "en", "added": "2026-12-09",
                  "card": { "lang": "en", "title": "…", "description": "…", "picture": "https://…", "site": "ceramics", "path": "/item/<uuid>" } }] }
  ]
}
```

- **Unknown fields are kept** at every level, on read and on write.
- **Every change re-reads the entry first** (`src/store.js`, `update`), and the `storage` event refreshes the other open tabs (`src/useStore.js`).
- **An entry of another schema is never overwritten.** The page says it can't read it and changes nothing.
- **`navigator.storage.persist()`** is asked for. There is no hard limit, only a warning when the site uses most of its storage, and a notice when a write fails because the storage is full.
- **Cards** show at once from the copy (`card`), then are refreshed from the search route in the current interface language. When the item doesn't have that language, the card falls back to English, then to the first language the item has, for the whole record, as on the sites.
  - An id the index doesn't return shows as "No longer available", with its copy.
  - When the route doesn't answer (no network, an error, 429), the copies are shown.
  - Text is always rendered as plain text.

## Export and import

- **Export** writes the whole entry to `my-collection-YYYY-MM-DD.json`.
- **Import** treats the file as untrusted (`src/importFile.js`). It checks:
  - the schema version;
  - the size caps: 5 MB, 500 collections, 20,000 items;
  - each item's UUID, its site against `sites.json`, and its two-letter language.

  Anything else is left out and counted. A card keeps its text only: its picture and address come back from the search route. The page shows what the file holds and offers to export first. Then the visitor chooses **Replace mine** or **Add to mine**.
- **Delete everything** removes the entry.

The privacy note (`#/privacy`) says what is kept, that it stays in this browser, and how to delete it. It also says that browsers may erase it (Safari's seven-day rule, private windows), so visitors should export to keep it safe.

## Texts

`@museumwnf/viewer-i18n/mycollection` (`core` and `layout`) and this site's own `locales/<lang>.json` (`mycollection.*`). The languages are the 11 of the portal chrome: ar, cs, de, el, en, es, fr, it, pt, sv, tr. Arabic is right to left.

## Development

```bash
docker compose up
```

```bash
npm test
```

```bash
npm run build && npm run e2e
```

- `npm test` runs the unit tests: the store, import validation, the lookup client (full answer, partial answer, no answer, 429), the cards on the home page and a mount of the site.
- `npm run e2e` is the Playwright smoke test of add → collection → export → import, run against the build. Its cards come from the live search route, so it needs the route to answer. The edge sends CORS headers to the sites' origin only, so the test passes the page's requests through Playwright (`route.fetch()`). CI runs it in `.github/workflows/e2e.yml`.

## Out of v1

Reordering, personal notes, share links, the print layout, the legacy collections (a file produced on request near the cutover), accounts and sync. An "already in My Collection" mark on the item sheets can't be done, because the sites and this page are on different addresses.
