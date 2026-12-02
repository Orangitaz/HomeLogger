# HomeLogger redesign: development assessment and plan

Status: Phase 1 (assessment). Written against HomeLogger 1.6.0 (`main` at f47a653). Nothing in the application has been changed yet.
Every statement under "What exists today" was checked in the code or by running the server. Findings marked **[verified]** were reproduced with real requests.

---

## 1. Summary

HomeLogger is small and clean: a zero-dependency Node server (435 lines) with JSON-file storage, a vanilla-JS single-page UI (about 1,700 lines across three files), and an Android WebView shell that runs the same UI against IndexedDB and optionally syncs with the server. About 70% of what the redesign asks for already exists in some form (areas, tasks, work records, documents, projects, appliances, inventory, home info, costs, reports, search, theme switch, Home Assistant status endpoint, sync, backups). The redesign is therefore mostly **re-organisation plus extension**, not a rebuild.

The three things that will decide whether the redesign goes smoothly:

1. **Two runtimes, one UI.** Every data rule (cascades, validation, sync) exists twice: in `server.js` and again in `localApi()` inside `index.html` for the Android standalone mode. Adding about ten new record types would mean writing every rule twice. The plan fixes this once, up front, with a shared data module (section 7).
2. **"Areas" mean two different things.** Today an Area is both a place (Kitchen, Garage) and a system (HVAC, Roof, Water heater). The redesign separates Rooms from Equipment. Existing tasks, work history and documents hang off Areas. This is the main migration risk and needs a guided, never automatic, migration (section 6).
3. **There is no test suite in the repository, and the backup does not include files.** My earlier browser tests lived outside the repo and are gone. The server backup and restore cover only `db.json`, not photos or documents. Both must be fixed before any schema change (section 5).

---

## 2. What exists today

### 2.1 Stack and structure

| Layer | What it is | Size |
|---|---|---|
| Server | Node 22, `http` module only, no dependencies, no build step | `server.js` 435 lines |
| Storage | One JSON file (`db.json`), written whole with a 100 ms debounce and atomic rename. Files are raw blobs in `files/<24-hex-id>`. Daily db copies in `backups/` (14 kept) | |
| Web UI | One HTML file with inline CSS and JS, plus `features.js` and `features2.js` loaded as plain scripts that share one global scope. State is a global `S`, navigation is a global `view` object, screens are template strings assigned to `innerHTML` and re-rendered wholesale | `index.html` 887, `features.js` 421, `features2.js` 397 lines |
| Android | WebView host (Java, no Kotlin code). Serves the same `public/` folder from assets at `https://appassets.androidplatform.net`. A `AndroidBridge` object provides saving files, native HTTP (needed for LAN sync), printing, ML Kit text recognition and the Google code scanner | `MainActivity.java` 584 lines |
| Deploy | `Dockerfile` (node:22-alpine, runs as root, no health check). GitHub Actions: `docker.yml` pushes `ghcr.io/orangitaz/homelogger:{latest,VERSION}`; `android.yml` builds a signed APK and publishes release `vX.Y.Z` with one versioned APK | |

Not present: a router (no URLs for screens, so no deep links or breadcrumbs), a service worker, any tests, any CI test step, any schema version in the data.

### 2.2 Data model (all collections, with relationships)

Every item has `id` (12 hex), `createdAt`, `updatedAt`, and on the server an internal change counter `_s` used by sync.

```
areas        name icon color notes coverId details{brand,serial,installed,warranty,location,installer,notes} order
 ├─< tasks        areaId title intervalMonths nextDue lastDone notes
 ├─< records      areaId projectId type date title vendor notes parts cost          (work history)
 ├─< documents    areaId recordId projectId factId applianceId belongingId
 │                category title notes expires fileId fileName mime size            (file in files/<fileId>)
 ├─< projects     areaId title status notes startDate endDate budget checklist[{t,done}]
 └─< appliances   areaId(optional) name brand model serial purchaseDate warrantyEnd price store notes
facts        category title value notes                    (home info: shutoffs, paint, sizes, contacts, codes)
belongings   room(text) name qty value purchaseDate serial notes
checks       key done                                       (seasonal ticks, e.g. "2026-fall:clean-gutters")
deleted      {col,id,at,_s}                                 (tombstones for sync, kept 365 days)
settings     {webhook}
```

Relationship rules enforced in code (twice: server and local mode):
- Deleting an **area** deletes its tasks, records, projects and documents (and their files). Appliances are kept and unlinked.
- Deleting a **record / fact / appliance / belonging / project** deletes its documents. Deleting a project keeps its work records and unlinks them.
- Orphans from sync merges are removed by `dropOrphans()`.

Completing a task (`POST /api/tasks/:id/done`) sets `lastDone`, rolls `nextDue` forward and, unless told not to, **appends a new work record**. So maintenance history is already append-only in practice; only the task's own `lastDone` is overwritten.

### 2.3 API (all behind the same auth)

`GET /api/all`, `GET /api/version`, `GET /api/status`, `PUT /api/settings`, `GET /api/backup`, `POST /api/restore`, `POST /api/sync`, `POST /api/files`, `GET /api/files/:id`, generic `POST/PUT/DELETE /api/{areas,tasks,records,documents,facts,projects,appliances,belongings,checks}[/:id]`, `POST /api/tasks/:id/done`.
Static files are served from `public/` for everything outside `/api/`.

### 2.4 Authentication and authorization

- One optional shared password (`HOMELOGGER_PASSWORD`), HTTP Basic, any username, constant-time comparison. If unset, **everything is open**, including all documents.
- No sessions, no login page, no users, no roles, no audit log. Browsers get the native Basic prompt; the Android app stores the password in `localStorage` (`hl-sync`).
- CORS allows only the Android app origin.

### 2.5 Files and photos

Raw upload to `POST /api/files` (50 MB cap), stored under a random 24-hex name, referenced by a `documents` row. Downloads stream with `Content-Type` taken from the document row. Phone mode stores blobs in IndexedDB. File ids are unguessable but not access-controlled beyond the global password.

### 2.6 Backup and restore

- Server: `backups/db-YYYY-MM-DD.json` daily (14 kept, database only). `GET /api/backup` downloads the same JSON. `POST /api/restore` replaces the database (it takes a safety copy first, and since 1.5.1 validates every collection).
- Phone: backup file includes the database and all files (base64). Restore checks everything before replacing.
- **The server backup and restore do not include files [verified].** A restored server keeps the records but the photos and documents are gone unless the `files/` folder is separately intact.

### 2.7 Synchronisation

Phone to server, server-stamped change counter, last-writer-wins by `updatedAt`, a delete beats an older edit, files transfer by id, runs on open, after saves, and every 5 minutes. Tested with two simulated devices in both fetch and native-HTTP modes.

### 2.8 Integrations

- `GET /api/status`: JSON summary for a Home Assistant REST sensor (README has a YAML example).
- Daily outbound webhook (tasks due, documents expiring, warranties ending).
- Phone only: product-name lookup at upcitemdb.com; update check against the GitHub releases API.
- No inbound Home Assistant connection exists.

---

## 3. What currently works

All of the following were exercised by automated browser tests during 1.3 to 1.6, in server mode and phone mode, plus a two-device sync test:
areas with icons and photos; recurring and one-time tasks with "done" creating history; work records with parts, vendor, cost and attachments; document library with expiry; projects with checklist, budget and before/progress/after photos; home info with photos; appliance register with warranties and nameplate reading (phone); belongings inventory with CSV and report; seasonal checklist; spending totals; printable report; global search; backups, restore and sync; dark and light theme with a saved preference; the Home Assistant status endpoint.

The Android-only features (camera, nameplate reading, barcode scanner, print, file saving) compile in CI but **have not been run on a real phone**.

---

## 4. What needs improvement (findings)

Severity: **High** = data loss or security exposure, **Med** = wrong or risky behaviour, **Low** = polish.

| # | Finding | Sev |
|---|---|---|
| F1 | Server backup and restore exclude uploaded files **[verified]**. | High |
| F2 | No tests in the repository; CI builds but never tests. | High |
| F3 | Deleting an Area silently deletes all its work history and documents. Conflicts with "never silently overwrite historical information" and with "move records without losing history". | High |
| F4 | Files are served inline with a Content-Type taken from the document row, or from a `?mime=` query parameter when no row exists **[verified]: an uploaded HTML or SVG file is served as `text/html` on the app's own origin**, so it can run script with the user's session. No `X-Content-Type-Options`, CSP, `X-Frame-Options` or HSTS headers on any response **[verified]**. | High (Med when a password is set and only you upload) |
| F5 | No throttling on password attempts **[verified: 12 wrong attempts in a row, then the correct password still worked instantly]**. With no password set, all data and files are open to anyone who can reach the port. | Med |
| F6 | Uploaded files are never validated (type, size per type) and uploads that never get a document row stay on disk forever **[verified]**. No cleanup of unreferenced files. | Med |
| F7 | Conflict resolution compares client-supplied `updatedAt` values, so a phone with a wrong clock can win or lose edits. The server counter protects against missed changes but not against this. | Med |
| F8 | Tombstones are dropped after 365 days; a device offline longer than that can resurrect deleted items. | Low |
| F9 | Recurrence is `intervalMonths` only: no daily or weekly, no "every N days", no priority, no estimated cost, no link to equipment or rooms. | Med (feature gap) |
| F10 | `GET /api/all` returns the entire database on every load. Fine at home scale today, but the new features (audit log, expenses, Home Assistant readings) must not be added to this payload. | Low now |
| F11 | The UI has no URLs, so no deep links, breadcrumbs, browser back button behaviour or QR links. State lives in globals. | Med (blocks QR and breadcrumbs) |
| F12 | Server data rules are duplicated in `localApi()`; they have already drifted once (the 1.5.1 restore hardening had to be done twice). | Med |
| F13 | Container runs as root, no health check, no HTTPS handling (relies on a reverse proxy), password stored in plain `localStorage` on the phone. | Low to Med |
| F14 | A stray file named `Readme` ("on my way") sits in the repo root next to `README.md`. | Low |

## 5. Mandatory groundwork before any redesign work (Phase 1B)

These are small, safe, and each is a prerequisite for something the redesign requires:

1. **Commit a real test suite** to `tests/` (API tests in plain Node, browser tests with Playwright, sync test) and run it in CI. Recreate the 1.6 coverage first, so every later phase can prove nothing regressed.
2. **Full server backup**: one downloadable archive with the database plus all files, a matching restore, and daily backups that include files (with a retention policy). Needed before F3 and every schema change, and it satisfies requirement 18.
3. **Schema version field** in `db.json` and the backup format, and a migration runner that always writes a verified pre-migration backup first.
4. **Migration dry-run tool** (`node tools/migrate-check.js <copy-of-db.json>`) that runs migrations on a copy in memory and reports counts before and after, so you can test against your real data without sharing it.
5. File-serving hardening (F4): safe content types only inline, everything else forced to download, `nosniff`, a restrictive CSP, a `sandbox` header on served files.

---

## 6. Database changes and migration strategy

### 6.1 Principles

- Additive only. No existing collection or field is removed or renamed. New fields default to empty.
- Old data keeps working untouched; new screens read old and new fields.
- A migration never runs on its own initiative against content it has to guess about. Anything ambiguous is a guided, reversible step in the UI.
- Every migration is idempotent and versioned (`schemaVersion`), and writes a full backup (db + files) before it touches anything.

### 6.2 New and extended collections

| Need | Change |
|---|---|
| Rooms and places (buildings, floors, rooms, outdoor areas) | **New** `locations`: `parentId`, `kind` (building / floor / room / outdoor / utility), `name`, `description`, `dimensions`, `notes`, `photoId`, `order`. One table with a parent link, rather than separate tables per level. |
| Equipment (extends `appliances`) | **Extend** `appliances` (shown as "Equipment"): `category`, `installDate`, `lifespanYears`, `warrantyStart`, `contactId` (service provider), `locationIds[]`, `qrNote`. Existing fields and the `applianceId` document link stay as they are. |
| Many-to-many locations | `locationIds[]` array on equipment, inventory, tasks, records, projects, documents. A single `locationId` is not enough because the brief asks for multiple locations. |
| Tasks | **Extend** `tasks`: `unit` + `every` (day / week / month / year, in addition to the current `intervalMonths`), `priority`, `estCost`, `equipmentId`, `locationIds[]`, `contactId`, `instructions`. `intervalMonths` is kept and mapped for old tasks. |
| Maintenance history | `records` already is the history. Add `equipmentId`, `taskId` (which scheduled task produced it), `contactId`, `locationIds[]`, `actualCost`. Records are never edited by migrations. |
| Projects | **Extend** `projects`: `priority`, `locationIds[]`, `contactId`, `targetDate`, `materials[]`, `estExpenses`. The checklist becomes the task list (converted on read, original kept). |
| Inventory (extends `belongings`) | Add `category`, `brand`, `model`, `replacementValue`, `locationIds[]`, `warrantyEnd`. Existing `value` is carried over as the replacement value by default; the free-text `room` is matched to a location during guided setup but never discarded. |
| Contacts | **New** `contacts`: name, business, trade, phone, email, website, address, license, notes. Existing free-text `vendor` stays; a linked `contactId` is added beside it. |
| Expenses | **New** `expenses`: date, amount, category, description, paymentMethod, receipt (document link), plus optional `locationId`, `equipmentId`, `projectId`, `contactId`. See the double-counting rule below. |
| Home info / paint / measurements | **New** `references` for typed records (`kind`: panel, breaker, shutoff, network, utility, paint, measurement) with a `critical` flag for emergency items. Existing `facts` stay and are shown in the same screens; a guided step offers to convert paint and size facts. |
| Dashboard layout | Stored in `settings.dashboard` (widget list and order), per device in phone mode. |
| Audit log | Server-side append-only file `audit.log` (JSON lines), not part of `db.json` and not synced to phones. Records who, what, when for creates, deletes, restores, setting changes and logins. |
| Home Assistant | `settings.ha` on the server only (URL, token encrypted at rest, poll interval, selected entities). Entity links are fields on locations and equipment (`haEntities[]`). Readings are cached in memory, not in `db.json`. |

**Double-counting rule for expenses.** Money lives in exactly one place. Costs already on work records and projects stay there; standalone expenses live in `expenses`. The Expenses section and all reports are a read-only union of the two, with each item counted once. A single expense linked to a room, a piece of equipment and a project is one row with three links, and reports by room, equipment and project each count it once in their own view. No migration of existing costs is needed.

### 6.3 Area migration (the risky part)

Existing Areas stay as they are and keep working. A guided "Sort your areas" screen proposes, for each one, **Room**, **System / equipment** or **Outdoor**, with a suggestion from the same name matching the app already uses for starter tasks (Kitchen is a room, HVAC and Water heater are systems). You confirm or change each one. Choosing Room creates a `locations` entry and links the Area's tasks, records and documents to it. Choosing System creates an equipment entry. The original Area is kept, flagged as migrated, and remains reachable; nothing is moved or deleted in the process. Until you run it, the app works exactly as today.

Deleting an Area changes (F3): it asks what to do with its history (reassign to another place, keep as unassigned history, or delete), and defaults to keeping.

### 6.4 Backup, test and recovery procedure (applies to every migration)

1. Pre-migration **full backup** (database + files) written to `backups/pre-migration-<from>-to-<to>-<timestamp>/`, then **verified**: re-read, every file hash checked, record counts compared.
2. Migration runs against an in-memory copy first; invariants are checked (no record lost, every `fileId` still resolves, every link target exists); only then is the result written, atomically.
3. Automated test: fixture databases for every released schema version (1.0 to 1.6 shapes) migrate to the latest and pass the invariants. `tools/migrate-check.js` runs the same on a copy of your real backup.
4. **Rollback**: restore the pre-migration backup (one command, also available in Settings). The older app version can still read the pre-migration backup because migrations are additive. A newer server refuses to start against data from a newer schema than it knows.
5. Phone app: the same runner and the same pre-migration backup (database and files in IndexedDB exported to a file) before it upgrades its local data.

---

## 7. Architecture proposal

Stay with the existing patterns: vanilla JavaScript, no build step, Node with no dependencies, JSON storage, one Docker image, one APK that bundles the same `public/` folder.

1. **Shared data module** (`public/core/`), plain JavaScript that runs unchanged in Node and in the browser: collection definitions, field validation, cascade and link rules, migrations, expense union, maintenance scheduling, report calculations. The server and the phone's local mode both call it. This removes the double implementation (F12) and means each rule is tested once.
2. **Split the UI into ES modules** by section (`dashboard`, `home`, `maintenance`, `equipment`, `projects`, `inventory`, `documents`, `expenses`, `contacts`, `reports`, `settings`) plus `ui/` for the design system, forms and the Add button. Still no bundler; modules load directly from the server and from the APK's assets.
3. **Hash router** (`#/equipment/ab12…`) with breadcrumbs and working browser and Android back. This is also what makes QR codes work: a QR encodes the equipment URL, the browser's normal login applies, and the app opens that record.
4. **Design system** in one CSS file of tokens (colour, spacing, type, radius) with dark and light themes, a sidebar layout on wide screens, a bottom bar plus "More" sheet on phones, and separate mobile forms (full-screen sheets, large touch targets) rather than shrunken desktop layouts.
5. **Small vendored libraries only where needed**: a QR code generator (about 10 KB, MIT). No framework.
6. **Home Assistant** is server-only. The server talks to Home Assistant (REST, with polling at a configurable interval; the WebSocket event API is a later option), keeps the token server-side, never returns it to the browser, never logs it, and caches readings in memory. If Home Assistant is down the integration shows "disconnected" and nothing else changes. Events never write to historical records; a leak alert can create a clearly labelled notification, not a record.
7. **Authentication**: keep HTTP Basic working (Home Assistant sensors, the phone sync and scripts depend on it) and add a proper login page with an HttpOnly, SameSite session cookie, login throttling, an audit entry for each login, and an optional "require a password" setup step on first run so a fresh install is never open by accident.

---

## 8. What could break existing functionality

| Risk | Why | Guard |
|---|---|---|
| Area migration mislabels something | Areas mix rooms and systems | Guided and reversible; originals kept; app unchanged until you run it |
| Phone and server drift apart | Two runtimes, sync | Shared core module; sync tested between old and new versions |
| Old phone app syncing to a newer server (or the reverse) | Schema mismatch | `schemaVersion` handshake; server rejects unknown-newer data; additive fields are ignored by old versions |
| Home Assistant sensor stops working | `/api/status` shape changes | Existing fields frozen; new ones only added |
| Existing QR-less bookmarks and the installed web app | UI becomes URL routed | `#/` routes added; old behaviour reachable |
| Backups taken before the redesign | Format changes | Old formats stay restorable (tested with fixtures from every version) |
| Large UI rewrite regressing small features | About 1,700 lines of working UI | Regression suite from Phase 1B runs on every phase |
| Android-only code | Cannot be run here | CI compile check plus your device testing at each phase that touches it |

---

## 9. Phase plan

Each phase ends with a working, deployable app on its own branch, the full test suite passing, a changelog entry and a summary to you. Each merges to `main` as a minor version (1.7.0, 1.8.0, and so on) so you can use it, with **2.0.0** after Phase 12.

| Phase | Version | Content | New or changed storage | Tests added |
|---|---|---|---|---|
| **1** Assessment | n/a | This document, branch `redesign` | none | none |
| **1B** Groundwork | 1.7.0 | Test suite in repo and CI; full-file backup/restore; schema version and migration runner; migration dry-run tool; file-serving hardening; login throttle | `schemaVersion`; backup format v2 | API, backup round-trip, migration fixtures |
| **2** Design foundation | 1.8.0 | Tokens, themes, sidebar and mobile navigation with the 11 sections, hash router, breadcrumbs, shared core module extracted. Existing screens move under their new sections unchanged | none | Navigation, theme, responsive layout |
| **3** Dashboard | 1.9.0 | Customisable widgets that link to records, recent activity, global search across rooms, equipment, maintenance, projects, documents and inventory | `settings.dashboard`; activity derived from `updatedAt`, no fake data | Widget counts against known data, search |
| **4** Home organisation | 1.10.0 | Locations and room profiles, guided "Sort your areas", move-between-rooms without losing history | `locations`; `locationIds[]` fields | Migration invariants, move test |
| **5** Universal Add | 1.11.0 | One Add button everywhere, contextual defaults, short forms with photos | none | Form defaults per context |
| **6** Equipment | 1.12.0 | Full profiles, timeline, lifespan, warranty window, service provider, printable QR labels, deep links | equipment fields | Timeline, QR round-trip |
| **7** Maintenance | 1.13.0 | Daily to custom recurrence, priority, costs, instructions, history that is never overwritten, reminders (webhook, Home Assistant notify, Android notifications) | task fields; records link to tasks | Scheduling maths, history preservation |
| **8** Projects and expenses | 1.14.0 | Project tasks, budget vs actual, expenses, reports by month, year, category, project, room | `expenses` | No-double-counting, report totals |
| **9** Inventory and documents | 1.15.0 | Replacement-value inventory, insurance export (CSV and PDF), document library previews, duplicate-file detection | inventory fields; content hash on files | Export content, dedupe |
| **10** Info centre and contacts | 1.16.0 | Electrical panel and breaker directory, shutoffs, network, utilities, paint, measurements, contractor directory and links | `references`, `contacts` | Linking, critical-info display |
| **11** Home Assistant | 1.17.0 | Settings, connection test, entity discovery, selected states on rooms and equipment, optional notifications, disconnected and reconnect behaviour | `settings.ha` (server only) | Against a simulated Home Assistant: up, down, token rejected, reconnect |
| **12** Final testing | 2.0.0 | Full regression, migrations from every old version, backup and restore, sync, authentication, desktop and phone layouts, documentation | none | Everything |

Documentation (README, API reference, configuration, schema, deployment) is updated in every phase, not at the end.

---

## 10. Decisions I need from you

I will proceed with the **bold defaults** if you just say "go".

1. **Home Assistant on the phone app**: **server-only** (the phone sees Home Assistant data only while synced with your server) or also direct from the phone? Direct needs the token stored on the phone.
2. **Accounts**: **keep one shared password, add a proper login page, sessions and audit log**, or build separate user accounts with roles now? Accounts are a bigger change and only worth it if someone else will use the app.
3. **Reminders**: **webhook / Home Assistant notify / ntfy now, plus native Android notifications in Phase 7.** Browser push is not possible over plain LAN HTTP.
4. **Area migration**: **guided, you confirm each one**, versus automatic.
5. **Front end**: **stay vanilla JavaScript without a build step**, versus adopting a framework and build pipeline. A framework is not needed for this feature set and would complicate the Android bundle.
6. **Version numbers**: **release each phase as 1.x on main, 2.0.0 at the end**, versus holding everything on the `redesign` branch until finished. The first lets you use each step on TrueNAS and the phone.

If you can, download a backup from your TrueNAS install (Settings, Download backup) before Phase 1B and keep it. I will also ask you to run the migration dry-run on a copy of it.


## Plan updates (after Phase 1)
- **Clean-slate data structure allowed.** The owner has only test data, so the guided "sort your areas" migration is dropped. Old data is still archived (full backup) and the migration runner exists, but the new structure need not map old areas one-to-one.
- Defaults confirmed: Home Assistant is server-side only; one shared password plus login page, sessions and audit log; reminders by webhook/HA/ntfy first, native Android notifications in Phase 7; vanilla JS with no build step; each phase ships as 1.x, 2.0.0 at the end.
- Phase 1B (1.7.0) delivered: full backups with files, verified restore, schema versioning and migration runner, security hardening, health endpoint, repo test suite and CI gate.

- **Versioning change:** the owner asked for the redesign to ship as 2.0. Phase 3 (places + dashboard) is therefore **2.0.0**, and later phases ship as 2.1, 2.2 … instead of 1.x. Phase 2 stays 1.8.0.
- Phase 3 kept existing "areas" (systems) and added a separate places tree rather than wiping data, because an additive schema change is reversible and loses nothing.
