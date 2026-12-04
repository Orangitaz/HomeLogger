# HomeLogger UX redesign: Phase 0 audit and plan

Baseline: **HomeLogger 2.9.1** (`main` at `ab82136`), schema version **4**. Branch: `redesign-phase0`. Source spec: *HomeLogger 2.9.1, Redesign & Implementation Specification*.
This document changes no application code. Nothing in it has been implemented yet.

Everything below was read from the repository, not assumed. Line counts and names are from the working tree.

---

## 1. Baseline test report

| Item | Result |
|---|---|
| Command | `cd tests && npm test` (node:test + Playwright/Chromium, real server processes on free ports) |
| Test files | 22 (`tests/*.test.js`) |
| Result | See section 1.1 (filled in from the actual run) |
| Not covered by any local test | Android native code (Kotlin/Java `android/`): only compiled by CI (GitHub Actions "Android APK"); notifications and the barcode/OCR bridges are tested only through a stand-in `AndroidBridge` object in the browser |
| Environment limits | No real Android device or emulator; no real Home Assistant (a fake HA server, `tests/fakeha.js`, is used); no real TrueNAS. Docker image build is verified by CI only |
| CI | Three workflows on every push to `main`: Tests, Android APK, Build image (all green at 2.9.1) |

### 1.1 Local run of the full suite

Command: `cd tests && npm test` on `main` at `ab82136` (version 2.9.1), before any change.

| Tests | Passed | Failed | Skipped | Cancelled |
|---|---|---|---|---|
| 149 | 149 | 0 | 0 | 0 |

No environment failures and no product failures. Every test ran; none was skipped. All failures seen earlier in the project's history were fixed before 2.9.1.

---

## 2. Current architecture (verified)

- **Server:** `server.js` (858 lines) + `lib/` (`archive.js` full-backup tar.gz with manifest and SHA-256, `startup.js` load + migrate with pre-migration backup, `housekeeping.js` orphan-file quarantine, `homeassistant.js`). Zero npm dependencies. JSON database in `DATA_DIR/db.json`, files in `files/`, `backups/`, `quarantine/`, `audit.log`.
- **Front end (no build step):** `public/index.html` (1131 lines: CSS, shell, router, forms, localApi for Android) plus classic scripts loaded in this order: `core/schema.js`, `core/schedule.js`, `vendor/qrcode.js`, `features.js`, `features2.js`, `locations.js`, `dashboard.js`, `equipment.js`, `add.js`, `maintenance.js`, `expenses.js`, `library.js`, `notify.js`, `contacts.js`, `ha.js`, `reports.js`. All share one global scope (`S` data, `view` current screen).
- **Two runtimes, one UI:** server mode calls `/api/*`; Android mode (`LOCAL`) uses `localApi()` over IndexedDB with the same rules duplicated. Any rule change must be made twice.
- **Android:** a WebView wrapper loading the same `public/` files plus a JS bridge (`AndroidBridge`: print, barcode, OCR, reminders/notifications, file save). Daily reminder alarm in `Reminders.java`.
- **Docs that exist:** `README.md`, `CHANGELOG.md`, `docs/API.md`, `docs/DESIGN.md`, `docs/HOME_ASSISTANT.md`, `docs/ASSESSMENT.md` (the earlier redesign assessment, kept for history).

### Breakpoints and theming (verified in CSS)
- `@media(min-width:760px)`: tablet, sidebar becomes a compact rail. `@media(min-width:1100px)`: desktop, labeled sidebar and top search. Below 760: bottom bar.
- Themes: `data-theme` = `dark` | `light` | `system` (follows `prefers-color-scheme`, live). `prefers-reduced-motion` is honored.
- Icons: **emoji everywhere** (sections, places, rows). There is no SVG icon set in the project (see question Q5).

---

## 3. Current screen and navigation inventory

### 3.1 Navigation shell today
| Surface | Items |
|---|---|
| Desktop/tablet sidebar (`SECTIONS`, 11 entries) | Dashboard, My Home, Maintenance, Appliances & Systems, Projects, Inventory, Documents, Expenses, Contacts, Reports, Settings |
| Phone bottom bar (4 entries) | Dashboard, Documents, Search, More (More opens a sheet listing all 11 sections) |
| Global search | Header search box `#gs` (desktop/tablet, `/` shortcut, dropdown, arrow keys + Enter); phone uses the Search tab and `#/search` page |
| Add | Header button `#hdrAdd` (tablet/desktop) and floating `#fabGlobal` (phone); hidden on Settings, Reports, Search, Labels (`body.noadd`); several screens also have their own per-view `.fab` (hidden when the global Add is shown) |
| Breadcrumbs | `#crumbs`, built from `SECTION_OF` + `TITLES`; location pages show the place path |

The spec asks for **five** destinations (Dashboard, My Home, Maintenance, Records, More). Today there are **eleven** sections on desktop and **four** on phone, so the shell changes materially.

### 3.2 Route inventory (hash router, `parseHash`) and proposed destinations
Valid names are the keys of `TITLES`; an id is 6 to 32 hex chars. Unknown names fall back to `#/home`. `#/area` and `#/area/<id>` already fall back to Home (areas were retired in 2.8.0).

| Current route | Screen | Today's section | Proposed visible home (new nav) | Compatibility decision |
|---|---|---|---|---|
| `#/home` | Dashboard | Dashboard | Dashboard | keep |
| `#/myhome` | Places tree | My Home | My Home | keep |
| `#/location/<id>` | Place detail | My Home | My Home | keep (id-based; QR/deep links unaffected) |
| `#/appliances` | Appliances & Systems list | its own section | My Home (sub-tab "Appliances & Systems") | **keep route**, highlight My Home |
| `#/equipment/<id>` | Equipment detail | Appliances | My Home | keep (QR labels point here; must not change) |
| `#/warranties` | Warranty list | Appliances | My Home > Appliances & Systems | keep route |
| `#/labels` | Printable QR labels | Appliances | My Home > Appliances & Systems | keep route |
| `#/maintenance` | Task list | Maintenance | Maintenance | keep |
| `#/task/<id>` | Task detail | Maintenance | Maintenance | keep |
| `#/season` | This season checklist | Dashboard | Dashboard (and Maintenance entry) | keep |
| `#/projects`, `#/project/<id>` | Projects | its own section | Records > Projects | keep routes |
| `#/belongings` | Inventory | its own section | Records > Inventory | keep route |
| `#/docs` | Document library | its own section | Records > Documents | keep route |
| `#/expenses` | Expenses | its own section | Records > Expenses | keep route |
| `#/contacts`, `#/contact/<id>` | Contacts | its own section | Records > Contacts | keep routes |
| `#/info` | Home info (shutoffs, breakers...) | My Home | Records > Home information (also linked from My Home) | keep route |
| `#/report` | Reports hub and reports | its own section | Records > Reports | keep route (see gap G3) |
| `#/settings` | Settings | its own section | More | keep route |
| `#/search` | Search page | Dashboard | persistent shell search | keep route as a full results page |
| **new** `#/records` | Records hub | n/a | Records | new route; must be added to `TITLES` |
| **new** `#/more` | More hub (settings and admin) | n/a | More | new route; `#/settings` stays valid |

Detail views that are **sheets, not routes** (no deep link today): record/history entry (`recordView`), document (`docView`), inventory item (`belongingView`), home-info item (`factView`), and all forms. QR labels (for equipment and for places) encode `<base>/#/equipment/<id>` or `<base>/#/location/<id>`, where base is `location.origin` in server mode or the configured sync server address on Android (`homelogger://<kind>/<id>` if none is set).

### 3.3 Dashboard widgets (`public/dashboard.js`)
`attention` (Needs attention), `coming` (Coming up), `season` (This season), `rooms` (Places), `projects` (Projects in progress), `recent` (Recent activity), `spending` (Spending), `glance` (At a glance). Layout is saved in `settings.dashboard` (order + hidden) and edited in a "Customize dashboard" sheet with up/down buttons (usable on phones). Widgets return empty content when there is no data. Quick-link buttons are rendered by the dashboard shell.

### 3.4 Global Add (`public/add.js`)
`addContext()` derives `locationIds`, `projectId`, `applianceId` (and legacy `areaId`) from the current view; `ctxBody()` fills them into created items only when the form did not set them (collections per field in `CTX_FIELDS`). Primary action per view: appliances -> appliance, belongings -> inventory, docs -> document, projects -> project, info -> fact, myhome -> place, contacts -> contact, location -> appliance, others -> work entry. Menu entries: work entry, recurring task, appliance/system, inventory item, document, project, home info, place, contact.

### 3.5 Search
- Dropdown (`searchAll`): places, areas (dead branch, `S.areas` is always empty), appliances, tasks, history, projects, inventory, documents, home info.
- Search page (`runSearch` + `searchExtra`/`searchExtra2`): a second, different implementation with section headings.

---

## 4. Server API inventory (must stay compatible)
`GET /api/health` (no auth) | `/api/version` | `/api/all` | `/api/status` (Home Assistant sensor summary) | `/api/audit` | `/api/backups` | `/api/check` | `PUT /api/settings` | `/api/ha/{test,states,entities}` | `/api/reminders/{preview,test,run}` | `GET /api/backup`, `/api/backup/full` | `POST /api/restore` | `POST /api/sync` | `/api/files/<id>` (upload/download) | generic CRUD `/api/<collection>[/<id>]` for `locations, areas, tasks, records, documents, facts, projects, appliances, belongings, checks, contacts` | `POST /api/tasks/<id>/done`, `/skip`. See `docs/API.md`. Auth is optional HTTP Basic (`HOMELOGGER_PASSWORD`) with a login throttle.

---

## 5. Data collections and relationships

Collections (schema 4): `locations, areas (hidden archive), tasks, records, documents, facts, projects, appliances, belongings, checks, contacts`, plus `deleted` (sync tombstones), `settings`, `reminderLog`, `schemaVersion`.

| Collection | Key relationship fields (from `LKEYS`) |
|---|---|
| locations | `parentId`, `kind` (building/floor/room/outdoor/other), `haEntities` |
| tasks | `locationIds[]`, `applianceId`, `contactId`, `areaId` (legacy) |
| records (work history; also the cost ledger: cost > 0, not skipped) | `locationIds[]`, `applianceId`, `taskId`, `projectId`, `contactId`, `skipped`, `areaId` (legacy) |
| documents (file bytes in `files/<fileId>`) | `locationIds[]`, `recordId`, `projectId`, `factId`, `applianceId`, `belongingId`, `fileId`, `areaId` (legacy) |
| facts (home info) | `locationIds[]`, `contactId`, `category` |
| projects | `locationIds[]`, `contactId`, `budgetLines[]`, `checklist[]`, `areaId` (legacy) |
| appliances | `locationIds[]`, `contactId`, `haEntities`, `areaId` (legacy) |
| belongings | `locationIds[]` |
| contacts | referenced by `contactId` elsewhere; deleting a contact clears links only |
| checks | seasonal checklist ticks (`key`, `done`) |
| areas | hidden archive since 2.8.0 (kept for rollback and audit; never displayed) |

Rules that any redesign must respect (all enforced server-side **and duplicated in phone mode**): cascades on delete (record -> its documents; project -> its documents; etc.), orphan-link cleanup, `CLEAN` per-collection field cleaners, done/skip logic with history rows, tombstones (`deleted`) with 365-day retention, per-item `updatedAt` and server `_s` counter for sync, `core.checkInvariants(before, after)` used by migrations and `/api/check`.

Files: bytes live in `files/` keyed by `fileId`; documents reference them; unreferenced files are quarantined for 30 days. Full backups are tar.gz with manifest and hashes; older JSON-only backups are still accepted.

---

## 6. Feature-parity matrix (every 2.9.1 feature -> where it lives after the redesign)

"Where" is the proposed visible location. The **route stays valid in every case**. Nothing is removed.

| # | Feature | Current location | New location | Notes / what must not change |
|---|---|---|---|---|
| 1 | Customizable dashboard (8 widgets, order, hide) | Dashboard | Dashboard | `settings.dashboard` format unchanged; widgets stay empty without data |
| 2 | Needs attention (overdue tasks, warranties, expiring docs) | Dashboard widget | Dashboard | same `attention()` source; fix duplicate counting if any |
| 3 | This season checklist (`checks`) | Dashboard + `#/season` | Dashboard + Maintenance entry | `checks` collection untouched |
| 4 | Places tree: building/floor/room/outdoor/other, add several rooms, move everything | My Home | My Home | `locations` model, `locWithin/itemsAt/locStats` helpers |
| 5 | Place detail: linked appliances, tasks, history, documents, inventory, projects, info, HA values | `#/location/<id>` | My Home | multi-location links shown in every place without duplicating records |
| 6 | Appliances & Systems list, categories, filters | `#/appliances` | My Home (sub-tab) | keep the name "Appliances & Systems" |
| 7 | Equipment profile (details, timeline, tasks, photos, warranty, contractor, HA) | `#/equipment/<id>` | My Home | QR deep link target |
| 8 | Warranties view | `#/warranties` | My Home > Appliances & Systems | |
| 9 | Printable QR labels | `#/labels` | My Home > Appliances & Systems | labels exist for **equipment and places**; URL format `<origin>/#/equipment/<id>` or `<origin>/#/location/<id>` unchanged (Android with no server address configured encodes `homelogger://<kind>/<id>`) |
| 10 | Suggested tasks for an appliance | equipment profile | same | |
| 11 | Maintenance list (priority, intervals daily..custom, estimated cost, vendor/contact) | `#/maintenance` | Maintenance | `HLSchedule` math untouched |
| 12 | Task detail, complete (done) with cost/notes/contact/photos, skip, snooze | `#/task/<id>` | Maintenance | `/api/tasks/<id>/done|skip` + phone twin unchanged |
| 13 | Suggested starter tasks | Maintenance/forms | Maintenance | |
| 14 | Reminders: ntfy, webhook, HA notify, preview/test/run, Android notifications | Settings | More (settings) | server engine + `Reminders.java` untouched in UI phases |
| 15 | Work history (records) incl. skipped rows | task/equipment/place/report | same, plus unified timeline | presentation layer only |
| 16 | Projects: status, checklist, budget lines vs actual, photos | `#/projects`, `#/project/<id>` | Records > Projects | `budgetLines`, `projBudget` unchanged |
| 17 | Inventory: values, photos, barcode (Android), CSV | `#/belongings` | Records > Inventory | AndroidBridge.scanBarcode |
| 18 | Documents: categories, expiry, previews, duplicates filter, filing | `#/docs` | Records > Documents | file bytes/ids untouched |
| 19 | Receipt reading from a photo (Android OCR) | document/record forms | same | |
| 20 | Expenses: by year/category/place/project/contractor, CSV | `#/expenses` | Records > Expenses | ledger = records with cost |
| 21 | Contacts + contact detail, favorites, linked work | `#/contacts` | Records > Contacts | |
| 22 | Home info: shutoffs, electrical panel, utilities/network, paint, sizes, codes (phone-only handling), photos | `#/info` | Records > Home information | `facts` + category keys unchanged |
| 23 | Reports hub: binder, maintenance, costs, register, insurance, projects, directory (print/PDF/CSV) | `#/report` | Records > Reports | outputs unchanged; see gap G3 |
| 24 | Global search | header box + `#/search` | persistent in shell | add contacts/expenses types; unify two implementations |
| 25 | Universal Add with context | header/fab | one Add entry | `addContext/ctxBody` preserved and extended |
| 26 | Settings: backup download, restore, sync, appearance, About, update banner | `#/settings` | More | semantics unchanged |
| 27 | Security & activity card, data check | Settings | More | `/api/audit`, `/api/check` |
| 28 | Home Assistant: settings, test, entity links, live values, notify | Settings + place/equipment cards | More + contextual cards (unchanged) | server-only; token never exposed |
| 29 | Android sync with TrueNAS (merge, files both ways) | Settings (Android) | More | `/api/sync` contract unchanged |
| 30 | Themes dark/light/system | Settings | More + shell | |
| 31 | Backups: manual full, weekly verified, pre-restore, pre-migration, audit, quarantine | server | server | no change allowed in UI phases |
| 32 | Print/PDF via Android bridge | reports | reports | `AndroidBridge.printPage` |
| 33 | Legacy `areas` archive | data only | data only | never displayed, never deleted |

---

## 7. Gaps and defects found during the audit (to address in the redesign phases)

| ID | Finding | Plan |
|---|---|---|
| G1 | Global search does not search **Contacts** or **Expenses/ledger**, and carries a dead "Area" branch. Two different search implementations (dropdown vs page). | Phase 1: one shared `searchAll`, add contacts, show place/parent context, remove dead branch. |
| G2 | Phone has **no persistent search**: it is a bottom-bar tab. The spec wants search available in the shell on all sizes; five bottom items leave no room for a Search tab. | Phase 1: search entry in the phone header; decision in Q3. |
| G3 | Report kinds (`view.rep`) are **not in the URL**, so a report cannot be bookmarked or reached with Back. Record/document/inventory/info detail are sheets without deep links. | Phase 1/4: add report sub-routes as backward-compatible aliases (`#/report` stays the hub); sheets stay sheets unless approved (Q4). |
| G4 | Two Add controls (`#hdrAdd` on tablet/desktop, `#fabGlobal` on phone) plus per-screen FABs hidden by CSS. | Phase 1: single Add entry per breakpoint, no competing floating buttons. |
| G5 | Legacy `areaId` fields are still passed around (`addContext`, `ctxBody`, `taskForm(areaId)`, `recordForm(areaId)`), always empty. | Keep fields in data; remove dead UI plumbing only where tests prove no effect. |
| G6 | Phone/server rule duplication (`localApi` vs `server.js`). | Redesign phases are UI-only; no rule changes. Any unavoidable change is made in both and tested in both. |
| G7 | Container runs as root (documented earlier). | Out of scope for UI phases; left unchanged. |
| G8 | Many labels in forms are siblings of inputs without `for`/`id` linkage (screen readers may not associate them). The sweep test only checks control names, not label association. | Phase 5: associate labels systematically. |
| G9 | Emoji used as the only icon system (spec asks for one consistent icon system). | Q5. |

---

## 8. Files and modules likely to change

| Phase | Files |
|---|---|
| 1 Shell and nav | `public/index.html` (SECTIONS, ROOTS, SECTION_OF, TITLES, nav markup, CSS, parseHash, crumbs, search), `public/add.js`, new `public/records.js` (Records and More hubs), `docs/DESIGN.md`, tests `shell`, `ui`, `sweep`, `places` |
| 2 My Home / equipment | `public/locations.js`, `public/equipment.js`, `public/features2.js` (appliance list, warranties, labels), `public/ha.js` (placement only) |
| 3 Maintenance | `public/maintenance.js`, `public/index.html` (task views), `public/features2.js` (season) |
| 4 Records | new `public/records.js`, `public/library.js`, `public/expenses.js`, `public/contacts.js`, `public/reports.js`, `public/features.js` (info, projects) |
| 5 Visual polish | `public/index.html` (CSS), all screen modules (markup only) |
| 6 Release | docs, CHANGELOG, VERSION |
| **Not expected to change** | `server.js`, `lib/*`, `public/core/*`, `android/*`, `Dockerfile` (touch only if a proven need arises, with both-runtime tests) |

---

## 9. Risks and compatibility considerations

1. **Navigation reshuffle must not strand a feature.** Mitigation: a test that visits every route in section 3.2 and every matrix row at phone, tablet and desktop width, and a rule that `SECTION_OF` maps every route.
2. **QR labels and printed paper labels already in the wild** point at `#/equipment/<id>` and `#/location/<id>`; those routes and the id format must not change.
3. **Android WebView:** the same files run in the app. Layout changes must be exercised in local mode; native behavior (back button, print, barcode) is only CI-compiled, not run.
4. **Global scope collisions:** all scripts share globals; new files need unique names; external scripts cannot override inline functions in `index.html` (this has bitten before).
5. **Sync:** UI changes must not alter write paths or `updatedAt` handling. Any form change is checked against `/api/sync` round-trip tests.
6. **Cached old front end** on phones/PWAs after upgrade: hashes unchanged, but a stale `index.html` against a new script could break; changes ship as one set (existing behavior, noted).
7. **Test churn:** the shell/ui/sweep tests assert today's navigation; they will be rewritten in Phase 1 intentionally. Each such change is listed in that phase's report so it is never mistaken for a regression.
8. **Data:** no migration is planned. If a new field is ever needed it is added compatibly, with a pre-migration backup, per the existing schema rules.

---

## 10. Phase-by-phase plan (matches spec section 8)

Before each phase I will state files, affected features, tests and risks; after each I will report results and wait for approval where required. Each phase is a branch, merged only after review. Proposed versions are in Q1.

**Phase 1: App shell and navigation.** Five destinations (Dashboard, My Home, Maintenance, Records, More); phone bottom bar (5), tablet rail, desktop sidebar; persistent search in the shell on all sizes; single Add; breadcrumbs/back; new `#/records` and `#/more`; all old routes kept. *Tests:* every route in 3.2 opens at 3 widths; Back/Forward/refresh/bookmark; shell highlights the right destination for each route; Add context after navigation; search from every size; dark and light. *Risk:* highest regression surface (navigation); no data impact.

**Phase 2: My Home and equipment.** Place hierarchy browsing, place overview, Appliances & Systems under My Home (all-equipment view and filters), consistent equipment layout (Overview, Maintenance, History, Documents, Expenses, Details; only with content or an Add action), cross-links. *Tests:* multi-location records appear in each place once; move keeps history/files; QR route opens the right record; HA cards still render and fail soft.

**Phase 3: Maintenance and activity.** Filters Overdue / Due soon / Upcoming / Completed / All; clearer task detail and completion; context-aware service logging; unified timeline built from existing records (deduplicated, linked to sources, no invented dates). *Tests:* existing `maintenance`/`local` tests unchanged and passing (recurrence, skip, snooze, history); timeline de-duplication; reminder preview unchanged.

**Phase 4: Records hub.** Landing with Documents, Inventory, Projects, Expenses, Contacts, Home information, Reports; consistent list/filter/empty patterns; contextual document attach from place/equipment/project; two-way cross-links; report sub-routes. *Tests:* every records module reachable; report outputs byte-for-byte comparable to today's for fixture data; barcode path via bridge stub.

**Phase 5: Visual polish and accessibility.** Shared component styles, one icon system (per Q5), label/control association, focus, reduced motion, contrast. *Tests:* existing WCAG contrast test; new automated label-association check; keyboard-only walk of key flows; no horizontal overflow at 360/820/1280.

**Phase 6: Stabilization and release.** Regression fixes, docs, upgrade and rollback instructions, final backup/restore with attachments, sync round-trip, release candidate for review.

**Test discipline for every phase:** full `npm test` before starting (baseline) and after; reports state command, counts, skips, environment failures versus product defects, and whether a failure is pre-existing. Android compile and notification behavior are reported as "CI-compiled, not run on a device".

---

## 11. Questions the repository cannot answer

- **Q1 Versioning:** ship each phase as 2.10, 2.11... and the final as **3.0.0**, or keep 2.x throughout? (Recommended: 2.10 to 2.14, then 3.0.0 as the release candidate.)
- **Q2 Appliances & Systems placement:** spec puts it under My Home. Should the Maintenance screen also keep a shortcut to it? (Recommended: My Home sub-tab plus a link from Maintenance.)
- **Q3 Phone search:** with five bottom items there is no Search tab. Recommended: a search icon in the phone header that expands to the full search field, plus the existing `/search` page. Acceptable?
- **Q4 Deep links for detail sheets:** records, documents, inventory items and home-info items are sheets with no URL. Make them routable (`#/record/<id>` etc.)? Not required by the spec; adds routes and tests. Recommended: only for documents and inventory, later.
- **Q5 Icon system:** the project has no icon set; spec asks for one consistent system. Options: (a) keep emoji everywhere (consistent, zero dependency, but look varies by phone), (b) a small inline SVG icon set for navigation and actions, keeping emoji only for user-chosen place icons. Recommended (b); no external dependency.
- **Q6 Warranties / Labels / This season:** confirm they stay as sub-views (routes kept) rather than top-level items.
- **Q7 Real-device verification:** I cannot run Android or your TrueNAS. Will you verify each release candidate on your phone and server before the next phase? (Backup first, as always.)

---

## 12. Phase 0 exit criteria check

- Every existing feature has a proposed destination: yes, section 6 (33 rows).
- Every current route has a compatibility decision: yes, section 3.2.
- Data collections and file relationships understood: yes, section 5.
- No implementation starts with unresolved data-loss risk: no data migration is planned; Phase 1 is UI only.
- Baseline test report: section 1.
- Screenshots: not produced in Phase 0 (no UI changes yet; the existing sweep test already opens every screen at 360/820/1280). Offered for Phase 1 before/after comparison if wanted.
