# HomeLogger API

All endpoints are under `/api`, JSON in and out. If `HOMELOGGER_PASSWORD` is set, send HTTP Basic auth (any username). Repeated wrong passwords return `429`. Errors are `{ "error": "..." }`.

## Open
- `GET /api/health` → `{ ok, version }` (no auth).

## Info
- `GET /api/version` → `{ version, schemaVersion, auth }`
- `GET /api/status` → counts for Home Assistant (`overdue_tasks`, `due_soon_tasks`, `warranties_ending`, `documents_expiring`, `needs_attention`, `next_task`).
- `GET /api/audit?limit=` → recent audit entries (newest last).
- `GET /api/all` → every collection.

## Collections
`locations, areas, tasks, records, documents, facts, projects, appliances, belongings, checks`
- `POST /api/<col>` create (unknown fields dropped), `PUT /api/<col>/<id>` update, `DELETE /api/<col>/<id>`.
- (Legacy) areas were retired in 2.8: they are kept in the data as a hidden archive and their items are linked to places. - Deleting an area removes its tasks, records, projects and documents; appliances are kept and unlinked. Deleting a record, appliance, belonging or fact removes its documents; deleting a project unlinks its work entries.
- `POST /api/tasks/<id>/done` body `{ date?, cost?, notes?, log? }` → `{ task, record }`; rolls `nextDue` forward and writes a history record unless `log:false`.
- `PUT /api/settings` → settings (`webhook`, `reminders`, `dashboard`). Secrets are write-only: `GET /api/all` returns `webhookSet` and `reminders.ntfy.tokenSet` instead. Blank webhook/token keeps the saved value; `clearWebhook: true` / `ntfy.clearToken: true` remove them.

## Files
- `POST /api/files` raw body → `{ fileId }` (empty body is 400).
- `GET /api/files/<id>` → bytes. Only images, PDF and plain text are shown inline; everything else downloads. Content type comes from the document row, never the query string.

## Backup and restore
- `GET /api/backups` → list of backups on the server.
- `GET /api/check` → `{ok, issues[], counts}`; read-only check for links pointing at missing records or files.
- `GET /api/backup/full` → verified `.tar.gz` (db.json, files/<id>, manifest.json with sha256 per entry).
- `GET /api/backup` → database only JSON (older format).
- `POST /api/restore` raw body: a full `.tar.gz` or legacy JSON. Validates everything first, makes a pre-restore backup, swaps files with rollback.

## Sync (Android app)
- `POST /api/sync` `{ since, items:{col:[...]}, deleted:[{col,id,at}] }` → `{ items, deleted, needFiles, now }`. Last writer wins by `updatedAt`; deletions are tombstones.

## Places (schema 2)
- `locations`: `{ name, kind: building|floor|room|outdoor|other, parentId, icon, notes, details, order }`. A place cannot be moved inside itself (400). Deleting a place re-parents its children and re-links everything that pointed at it to its parent.
- `tasks, records, documents, facts, projects, appliances, belongings` accept `locationIds: [placeId…]` (unknown ids are dropped). Completing a task copies its `locationIds` to the history record.
- `PUT /api/settings` also accepts `dashboard: { order: [widgetId…], hidden: [widgetId…] }`.

## Equipment links (2.1)
- `tasks` and `records` accept `applianceId` (invalid ids become `""`). Completing a task copies its `applianceId` to the history record.
- `appliances` accept `state` (`active` | `retired`, anything else becomes `active`) and `retiredDate`.
- Deleting an appliance removes its documents; its tasks and records are kept with `applianceId: ""`.

## Equipment types (2.1.1)
- `appliances.category`: one of `kitchen, laundry, hvac, water, electrical, structure, outdoor, safety, garage, other`; anything else is stored as `""` (the app then guesses from the name).

## Maintenance (2.2)
- `tasks` add `priority` (`low|normal|high|critical`), `intervalDays` (1–3650; used before `intervalMonths`), `estCost`, `remindDays` (0–90 or ""), `snoozedUntil` (date), `vendor`. `records` add `taskId` and `skipped`.
- `POST /api/tasks/<id>/done` also sets `taskId` on the new record, clears `snoozedUntil`, accepts `cost`.
- `POST /api/tasks/<id>/skip` body `{ notes? }` → `{ task, record }`; advances `nextDue` and logs a `skipped` record.
- Snooze: `PUT /api/tasks/<id>` with `snoozedUntil`.
- `GET /api/reminders/preview` → `{ lines }` what would be sent now. `POST /api/reminders/test` sends a test message. `POST /api/reminders/run` sends the digest now (deduplicated; `date` only honoured when `HOMELOGGER_TEST=1`).
- Messages go to ntfy (`<server>/<topic>`, optional bearer token) and/or the webhook (JSON `{app,title,count,items,text}`).

## Expenses and budgets (2.3)
- There is no expenses collection: an expense is a `records` entry with a positive `cost` (skipped entries have none). `records.type` is one of `maintenance, repair, upgrade, supplies, service, other`.
- `projects.budgetLines`: `[{ type, amount }]` (type a lowercase word, amount ≥ 0 with 2 decimals, at most 12; zero or invalid lines are dropped). When present, the project budget is their sum; otherwise `budget` is used.
- The Expenses screen exports CSV in the browser (`Date, Type, What, Vendor, Cost, Place, Appliance / system, Project, Notes`).

## Inventory and library (2.4)
- `belongings` add `itemType` (`Electronics, Furniture, Appliances, Kitchenware, Jewelry & valuables, Tools, Clothing, Art & decor, Sports & outdoor, Other`, else `""`) and `condition` (`new|good|fair|poor`, else `""`).
- The document library filters (search, expiring, not filed) are computed in the app from existing `documents` fields; no new API.
- Android only: the page calls `AndroidBridge.setReminders(json)` with `{ on, hour, lead, items: [{ id, k: 't'|'d'|'w', t, d, q?, l? }] }` whenever data loads; `Reminders.java` shows the daily notification.

## Contacts (2.5)
- New collection `contacts`: `name, company, trade, phone, phone2, email, website (http/https only), address, accountNo, favorite, notes`. Synced like everything else.
- `contactId` on `tasks, records, projects, appliances, facts`. Deleting a contact clears the link and keeps the item. Completing a task copies its `contactId` to the history entry and fills `vendor` with the contact name when no vendor was given.
- Schema 3 migration copies facts filed under "Contacts" into `contacts` (same id) and sets `fact.contactId`; the original facts are untouched.
- Field cleaners are now looked up per collection (`appliances.category`), so `category` means different things on appliances, documents and facts.

## Home Assistant (2.6)
`settings.ha` is `{ url, notify, tokenSet, configured }` (the token is never returned). `PUT /api/settings { ha: { url, token?, notify, clearToken? } }` (blank `token` keeps the saved one). `POST /api/ha/test { url?, token? }` → `{ version, name, timeZone }`. `GET /api/ha/entities` → `{ entities: [{ id, name, state, unit, deviceClass, domain }] }`. `GET /api/ha/states?ids=a,b` → live states (unknown ids come back `unavailable`). `haEntities` (up to 20 entity ids) on `locations` and `appliances`. See docs/HOME_ASSISTANT.md.
