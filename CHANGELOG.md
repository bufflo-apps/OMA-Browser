# Changelog

## v37 (0.37.0) — 2026-12-31

- Menu reorganized per approved design option 1: the 28 menu items are grouped (Tabs·Sessions 9 / Page tools 9 / History·Bookmarks·Downloads 5 / Browser·Settings 5) in a right-anchored panel instead of 5 full-width button rows. All items, actions and shortcuts unchanged; tab right-click menu and shield panel unchanged; no settings toggle added.

## v36 (0.36.0) — 2026-12-31

- Shield engine replaced with the embedded Ghostery adblocker engine (@ghostery/adblocker-electron 2.20.7, MPL-2.0; see THIRD-PARTY-LICENSES.md). The v22-v35 home-grown domain/pattern matcher (filters.js, filters.json.gz, 99,498 domains) and the fixed cosmetic CSS list are removed.
- Filter lists (15): EasyList, EasyPrivacy, Peter Lowe's Ad and tracking server list, uBlock filters, uBlock filters 2020-2025, Badware risks, Quick fixes, Resource abuse, Unbreak, Privacy, plus uBlock scriptlet/redirect resources. Bundled offline snapshot in shield-lists/ (list texts + serialized engine); each list auto-updates when its own declared Expires (or HTTP Cache-Control) passes, no hard-coded period. Lists with no declared expiry (archived yearly lists) refresh with app snapshots. Failed updates keep the old list.
- Engine loads lazily on first shield use from the serialized snapshot/cache (v35 memory intent kept); shield-off launch never loads it. One merged webRequest handler per session (engine + built-in/custom domains + allow-list site pause + blocked counter), Ghostery frame preload for cosmetic/scriptlet injection, CSP filter headers, private-window sessions included. Main-frame navigation is never blocked.
- Packaging: Ghostery is a production dependency included by electron-builder (asarUnpack for the cosmetic preload); build-deb.sh/build-fast.sh no longer reuse a pre-v36 node_modules that lacks it. Snapshot regeneration: node tools/update-shield-snapshot.js.
- Screen/menu unchanged except shield panel/settings wording (Ghostery engine, list count/size/updated date).

## v35 (0.35.0) — 2026-12-31

- Memory minimization, no screen/menu/feature change: settings window is created on demand and destroyed on close (no hidden renderer at boot), bookmark sidebar renderer exists only while open, session/OneTab restore creates all but the last tab suspended (renderer on first click), filter list loads on first shield use and URL-pattern regexes compile on demand, BackForwardCache disabled (back reloads instead of holding frozen pages), shield count is event-driven (10s poll removed), blocked-count/private-session state freed on close, favicons lazy/async decode. 1.5GB staged guard, max-live/idle settings unchanged.
- Earlier history: see README.md.
