# Changelog

## 3.0.1
- **Colorful emoji icons are back** in the bottom bar, the sidebar, the header search button and the place icon picker (30 emoji to choose from, or type any). The plain one-colour line icons from 2.10 are gone from the screens. A place that already uses a 3.0 line icon still draws it.
- My Home: place rows no longer leave a blank gap on the left when none of them has places inside.

## 3.0.0
**The redesign release.** HomeLogger 3.0 brings together the UX redesign shipped step by step as 2.10 – 2.15, plus the review fixes below. The data format (schema 4), the API, sync and backups are unchanged from 2.9.1, so upgrading needs no migration and rolling back is safe (see `docs/UPGRADE.md`).

What 3.0 is: five destinations (Dashboard, My Home, Maintenance, Records, More) that are the same on phone and desktop; appliance profiles with tabs; Maintenance filters with counts and a Completed feed; deep links for documents and inventory; a Records hub with Needs attention; accessibility (labels, keyboard, dialogs); and an end-to-end backup/restore check.

Added since 2.15.0:
- **Place icon picker:** Edit place now offers 21 line icons (or any emoji you type, or the default for the type). A chosen line icon is saved on the place as `ic:<name>`. Existing emoji icons are untouched. Update the server and the phone together: an older phone app would show `ic:bed` as text until it is updated.
- **Unsaved-form warning:** Escape, tapping outside a sheet, or the phone's Back button asks "Discard what you entered?" when you have typed something. Save and Cancel never ask.
- **Fixed: "today" used UTC.** In the US evening (after about 4 pm Pacific) the app thought it was already tomorrow: a task due tomorrow showed "Due today", and Mark done and new entries defaulted to tomorrow's date. It now uses the date on your device's clock.
- **Fixed:** the "Skip to content" link changed the address to `#app`, which the app treats as an unknown page. It now only moves focus.
- Removed dead code (an old Home screen, an old appliance sheet, unused constants).
- Docs use the current menu names. Tests: the Add-form tests now wait for the sheet to close instead of a fixed delay; new tests for the time zone, the icon picker, the unsaved-form warning and the skip link.

## 2.15.0
**Phase 6 of the UX redesign: stabilization and release candidate.** No data, sync, server or Android native changes.
- New end-to-end check: a realistic home is backed up, restored into a fresh server, and 27 screens (including both deep links) are opened on the copy at phone and desktop width, comparing every id, link, cost total and file byte.
- Fixed two narrow-screen overflows found by the new check: the binder report tables (now scroll inside themselves) and a row of buttons on the task page (now wraps).
- `docs/UPGRADE.md`: upgrading, rolling back and the data check, for TrueNAS and Android.
- `docs/RELEASE_CANDIDATE.md`: what shipped, the hard rules, the 33-row parity matrix with what is automatically verified and what needs your phone.

## 2.14.0
**Phase 5 of the UX redesign: visual polish and accessibility.** Screens only; no data, sync, server or Android native changes.
- **Form labels** are now tied to their fields everywhere (tapping a label focuses the field; screen readers read it). Fields and icon-only buttons that had no name get one.
- **Keyboard:** every clickable row and chip can be reached with Tab and used with Enter or Space. A "Skip to content" link appears when you Tab from the top.
- **Sheets behave as dialogs:** announced as dialogs, focus moves in, Tab stays inside, Escape closes, and focus returns to where you were. Notices ("Saved", "Logged") are announced.
- Larger touch targets for chips and small buttons on touch screens.
- Emoji stay as the icons for your own content (places, appliances, documents); the five navigation destinations keep the line-icon set.

## 2.13.2
- The More tab's update banner now appears **only when a newer version exists** (as before), with no "up to date" card. The app checks for updates automatically when it opens and again when you open More (at most once an hour).

## 2.13.1
- **App updates are now on the More tab itself** (Android app): a Download banner when a newer version exists, otherwise your installed version with a "Check now" button. The More tab's badge still shows when an update is waiting. The old spot under Backups and appearance still shows the banner too.

## 2.13.0
**Phase 4 of the UX redesign: Records hub.** Screens only; no data, sync, server or Android native changes.
- **Deep links:** a document or an inventory item now has its own address (`#/document/<id>`, `#/belonging/<id>`). Opening one from the Documents or Inventory list, search or the Dashboard uses it; Back or closing the sheet returns to the list; a link to something that no longer exists opens the list.
- **Report sub-routes:** each report has an address (`#/report/costs`, `#/report/binder`, ...), so it can be bookmarked.
- **Records hub:** a Needs attention block (expiring documents, documents not filed to anything, possible duplicates, projects over budget), each opening the list already filtered.
- **Cross-links:** a document's sheet has "Go to" chips for its place, appliance, work entry, project and inventory item.
- **Add photo or file** on a place page attaches it to that place.

## 2.12.0
**Phase 3 of the UX redesign: Maintenance and activity.** Screens only; no data, sync, server or Android native changes.
- **Maintenance filters** with counts: Needs attention, Overdue, Due soon (next 14 days), Upcoming (later), Completed, All and Snoozed. A task is in exactly one of Overdue / Due soon / Upcoming unless it is snoozed or has no date.
- **Completed** is a dated activity feed grouped by month, built from your existing history entries (tasks marked done, skipped occurrences, repairs, upgrades). Each row opens its entry and shows appliance, place and vendor. Nothing is invented.
- **Task page** shows a plain-language Reminder status (when it starts, who it goes to, or why none will be sent); the old empty Area row is gone.
- **Mark done** shows the next due date as you change the date, and can attach a receipt or photo to the history entry.

## 2.11.1
- **More** shortcuts now each open only their own section (Backups and appearance, Sync, Reminders, Home Assistant, Security and activity); "Show all settings" still opens the full page. Before, they all opened the same long page.
- Bottom bar labels stay on one line ("My Home" no longer wraps).
- Fixed a script error on Settings when the backup section is not on screen.

## 2.11.0
**Phase 2 of the UX redesign: My Home and Appliances & Systems.** Screens only; no data, sync, server or Android native changes.
- **Appliance / system profile** now has tabs: Overview, Maintenance, History, Documents, Expenses (only when there are costs) and Details. Overview shows next maintenance, warranty, upkeep spend, and tappable links to its place(s) and contractor, plus recent history and photos.
- **Places** show a summary (overdue, due soon, appliances & systems, items, money spent) and a photo when one is filed there; appliances & systems are listed first.
- **My Home**: branches can be collapsed (remembered on this device), and an Appliances & Systems card shows warranty and unplaced counts.
- **Appliances & Systems list** can be searched and filtered by place (including places inside it) and by in use / retired.
- Removed the leftover "System / area" row from equipment.

## 2.10.0
**Phase 1 of the UX redesign: app shell and navigation.** Screens only; no data, sync, server or Android native changes.
- Five destinations everywhere: **Dashboard, My Home, Maintenance, Records, More**. Phone bottom bar, tablet icon rail, desktop labeled sidebar.
- New **Records** hub (Documents, Inventory, Projects, Expenses, Contacts, Home information, Reports, with real counts) and **More** hub (Settings and backups, Sync, Reminders, Home Assistant, Security and activity; shortcuts open Settings at the right card).
- **My Home** has a Places / Appliances & Systems strip; **Records** has a strip across its modules. Warranties and QR labels sit under Appliances & Systems.
- Search on the phone: a search button in the header (the Search tab is gone to make room for the five destinations).
- Breadcrumbs now follow the new structure (for example Dashboard › My Home › Appliances & Systems › Dishwasher).
- New small inline SVG icon set for the navigation.
- Every existing route still works (`#/appliances`, `#/docs`, `#/settings`, `#/equipment/<id>` for QR labels, and so on); new routes `#/records` and `#/more`.

## 2.9.1
**Audit fixes** (checked every phase against the original plan).
- Documents: new **Possible duplicates** filter (same file name and size).
- Home info: new **Electrical panel** (breaker directory) and **Utilities & network** categories with quick-add suggestions.
- README rewritten for the current sections; leftover "area" wording removed from the search box and seasonal checklist.
- New tests: every screen in phone (local) mode, duplicates filter, new categories.

## 2.9.0
**Final polish.**
- My Home no longer shows a leftover "Systems & areas" section or an "Add area" button; the unused area code is removed.
- Reminder settings fields now have proper labels for screen readers.
- New sweep test opens every screen at phone, tablet and desktop width and checks for errors, sideways scrolling and unlabeled controls.

## 2.8.0
**Areas are now places.** Data upgrade (schema 4); a verified backup named `pre-migration-v3-to-v4` is made first.
- Each old "area" (roof, HVAC, garage…) becomes a place. If you already had a place with the same name, it is reused. Everything that was filed under the area (tasks, history, documents, projects, appliances) is now linked to that place.
- The area's info (brand, serial…) and notes are kept as text in the place's notes; its cover photo becomes a photo in the place.
- The old area records stay in your data as a hidden archive, so nothing is lost and a restore of the pre-upgrade backup always works.
- Removed: the Systems & areas dashboard section, area pages, the area pickers in forms, and "System / area" in the Add menu. The home report now works by place. Suggested maintenance for an appliance is filed under that appliance.

## 2.7.0
**Reports hub + Settings security pass.**
- Reports is now a hub of printable reports, each with Print and CSV: Home binder, Maintenance, Costs by year, Appliance & systems register, Insurance inventory, Projects (budget vs actual), Contact directory.
- Settings → **Security & activity** (server): password status, latest backup, recent activity in plain words, and **Check my data** (read-only; finds links to things that no longer exist).

## 2.6.0
**Home Assistant (optional).** See `docs/HOME_ASSISTANT.md`.
- Settings → Home Assistant: address, long-lived token, **Test connection** (shows the HA version, and gives plain messages for a wrong token or an unreachable address).
- **Link entities** to places and appliances & systems and see their live values (temperature, door open/closed, pump on/off…). Read-only.
- **Reminders through Home Assistant:** optional notify service, alongside ntfy and webhooks.
- The token stays on the server: never returned by the API, never in logs or the audit trail, kept when the form field is left blank. It is only ever sent to the saved address.
- Nothing about Home Assistant can change your maintenance history. With HA not configured nothing changes anywhere.

## 2.5.0
**Contacts and a better Home info page.**
- **Contacts section:** people and companies you call (name, company, what they do, phones, email, address, website, account number, notes, favorite). Search, filter by trade, tap to call, text, email, map or open the website. A contact page shows every job they did for you, total spent and last used, plus the equipment and projects they handle. Delete is in the Edit screen.
- **Link work to a contact:** recurring tasks, work entries, projects and appliances & systems have a Contact picker. Choosing one fills the vendor name. Finishing a recurring task logs the work under its contact. Deleting a contact never deletes history; it only removes the link.
- **Existing "Contacts" notes in Home info** are copied into Contacts automatically (the originals are kept, and hidden from Home info). A verified backup is taken before the upgrade, as always.
- **Home info:** "Who to call" (favorites, plus emergency, utility and insurance contacts) shows on the page; codes and access items are masked in the list; **Print info sheet** makes a one-page sheet with shutoffs, specs and who to call, and leaves codes off it.
- **Fixed:** since 2.1.1, saving a document or a Home info item could blank its category (appliance type checking was applied to every `category` field). Appliances were not affected. Items saved in that period show as uncategorized; open them and pick the category again. Nothing else was lost.
- Data layout is now schema 3 (adds `contacts`).

## 2.4.1
- **Delete an area from its Edit screen** (like everything else in the app). The confirmation now says exactly what goes with it (tasks, history entries, projects, documents). The old Delete button on the area's Info tab is gone.

## 2.4.0
**Inventory, Documents and phone notifications.**
- **Inventory:** every item can have a category (Electronics, Furniture, Jewelry & valuables, Tools…) and a condition. The screen shows insurance readiness (how many items have a photo, a value, a receipt), groups by room or by category, and filters to items that still need a photo or a value. The CSV export gains Category, Condition, Photos and Receipt columns, and the printed report shows category and condition.
- **Document library:** search box, category chips, and filters for *Expiring* (within 60 days) and *Not filed to anything*. Each document says where it is filed (appliance, item, project, work entry, place or area).
- **Phone reminders (Android):** Settings → Reminders on this phone. One notification a day at the hour you choose, even with the app closed, for tasks coming up, due or overdue (overdue repeats weekly), and documents and warranties ending within 30 days. Respects snooze and each task's own lead time. Nothing leaves the phone. Android asks for notification permission the first time you turn it on. Reminders are re-armed after a restart or an app update.

## 2.3.0
**Expenses** and **project budgets**.
- **Expenses section:** every cost you have recorded in one place, with year and type filters, monthly bars, "where it went" by type, place, appliance/system, project or vendor, the entries themselves, **Add expense**, and CSV export. No separate database: an expense is a history entry with a cost, so totals always match equipment pages, project budgets and reports. Skipped tasks never count.
- **Project budget vs. actual:** plan costs by type (maintenance, repair, upgrade, supplies, service, other) when creating or editing a project; the project page shows planned, actual and left per type, plus "left of budget" or "over budget" overall. The old single budget number still works.
- New entry types: Supplies, Service / inspection, Other.
- Phone app: same, offline.

## 2.2.0
**Maintenance** becomes its own section.
- **Maintenance screen:** overdue / due in 14 days / estimated cost (next 90 days) / maintenance spend this year; filters (Needs attention, Upcoming, All, Snoozed), priority filter, and grouping by date (months), place, or appliance/system.
- **Task page** (tap any task): schedule, priority, estimated cost, vendor, links to its appliance/place, and the full completion history with count, total and average cost. Actions: Done, Skip this time, Snooze, Edit.
- **Richer tasks:** priority (low/normal/high/critical), custom repeat in days or weeks, estimated cost, per-task reminder lead time, usual vendor. Marking done can record the actual cost. Completions always add a new history entry linked to the task; nothing is overwritten. "Skip this time" moves the date forward and notes "Skipped" in the history without counting as done. Snoozing quiets a task without changing its due date.
- **Reminders (server):** one digest a day via **ntfy** and/or a **webhook** with coming-up, due-today and overdue tasks (overdue repeats weekly), plus documents and warranties ending in 30 and 7 days. Settings → Reminders has lead time, send hour, Send test and Preview. Secrets (ntfy token, webhook URL) are stored on the server, never sent back to the browser and never written to logs. The old webhook setting keeps working.
- The Dashboard and attention list respect snooze and put higher priorities first.
- Phone app: all of the above works offline; notifications on the phone itself arrive in a later release.
## 2.1.2
- "Equipment" is now **Appliances & Systems** everywhere (menu, page titles, breadcrumbs, Add sheet, search, dashboard, places). Links, QR labels and data are unchanged.

## 2.1.1
- **Equipment types.** Every piece of equipment now has a type: Kitchen, Laundry, Heating & Cooling, Water & Plumbing, Electrical & Network, Structure & Exterior (roof, siding, windows, gutters, deck…), Outdoor, Safety, Garage & Doors, Other. The Equipment list is grouped by type with filter chips; the Add form shows each type's usual examples as quick picks; leaving the type empty makes the app guess it from the name (existing items are placed the same way, nothing to migrate).
- New suggested maintenance tasks for roof, gutters, windows, siding, deck, chimney, water filters and fire extinguishers.

## 2.1.0
- **One + button everywhere** (bottom-right on phones, "＋ Add" in the top bar on desktop). It knows where you are: on a place, equipment, project or system page, whatever you add there is filed to it automatically (the sheet says "Adding to …"), and the most useful action comes first.
- **Equipment profiles.** Tapping equipment opens a full page: details, warranty, where it is, its maintenance tasks, photos and manuals, total spent on upkeep, and a **timeline** (purchase, warranty, every repair and task you finished, files added, what is coming up). From there you can log work, add tasks (or the suggested ones), add photos/manuals, **Retire** it (keeps all history) or delete it (its tasks and history are kept, just unlinked).
- Maintenance tasks and history entries can now belong to a piece of equipment; finishing a task carries that over to the history entry.
- **Printable QR labels** for equipment and places: Equipment → 🏷️ Labels. Sheet of labels (Letter), 2.25 × 1.25 in roll labels, or 4 × 2 in. A phone camera scan opens the item in HomeLogger (it uses your server's address). In the Android app, ⌖ Scan label on the Equipment screen opens an item from its label.
- Bundled the open-source QR generator (MIT) in `public/vendor/`; tests decode the printed codes with a real QR reader.

## 2.0.0
The big one: HomeLogger now understands the layout of your home, and the Dashboard is yours to arrange.
- **My Home, room by room.** Add buildings, floors, rooms and outdoor areas (or tap "Set up my home" for a quick start, and add many rooms at once). Each place has a profile: size, ceiling height, flooring, wall and trim paint, windows, notes.
- **Link anything to a place, or several.** Equipment, inventory, maintenance tasks, history, documents, projects and home info each have a 📍 Place row; a place lists everything in it and in the rooms inside it. Completing a task keeps its places on the history entry.
- **Moving never loses history.** Deleting a place moves its rooms up a level and everything linked to it to the parent. "Move everything here to another place…" re-links in one step. Nothing is deleted.
- **Systems & areas** (HVAC, roof, plumbing…) stay as they were, now shown in My Home and on the Dashboard.
- **Dashboard widgets**, all from your real data: Needs attention, Coming up, This season, Places, Projects in progress, Recent activity, Spending (last 6 months), At a glance, Systems & areas. ⚙️ Customize chooses which show and in what order. A widget with no data stays hidden. The + button adds a place, system, equipment, inventory item, project or document.
- **Safe upgrade.** On first start the data upgrades to schema 2 (adds places; changes nothing else). The server writes a verified backup first (`pre-migration-v1-to-v2…tar.gz` in the backups folder); the phone app keeps the old copy on the device. If anything looked wrong the upgrade would stop and leave your data untouched. Data from a newer version is never touched.
- Sync and backups include places and links. Android app: same features, same upgrade.
- Fixed: places and links are repaired automatically if two devices make conflicting changes.

## 1.8.0
New app shell (the first step of the 2.0 redesign). Your data and features are unchanged.
- **Desktop and tablet layout:** a sidebar (Dashboard, My Home, Equipment, Projects, Inventory, Documents, Reports, Settings) with breadcrumbs and a search box at the top; press `/` to search from anywhere. Phones keep the bottom bar, plus a Menu with every section.
- **My Home** is now its own screen for your areas, with Home info and This season one tap away. "Appliances" is now called Equipment and "Belongings" Inventory.
- Every screen has a link: Back/Forward, reload and bookmarks work, and the phone Back button steps through screens.
- Global search now also finds projects, inventory and home info, and opens the item directly.
- Themes: Dark, Light, or Match my device. Colours were adjusted so text is readable in both (checked by tests); focus outlines are visible and animations respect "reduce motion".
- Design notes for developers in `docs/DESIGN.md`.

## 1.7.0
Foundation for the 2.0 redesign. No screens changed; this release makes your data safer.
- **Full backups include your files.** Settings → "Download full backup" gives one `.tar.gz` with the database and every uploaded document/photo, plus a checksum manifest. Ordinary `tar` can open it. Restoring checks every checksum first, keeps a "pre-restore" backup, and rolls back if anything fails. Old database-only `.json` backups still restore.
- The server makes a verified full backup weekly (keeps 4); set `HOMELOGGER_FULL_BACKUP_DAYS` to change it (0 turns it off).
- Data now carries a schema version. Future upgrades run only after a verified backup, on a copy, and are refused if they would lose anything. Data from a newer version is never touched.
- Files nothing refers to are moved to a quarantine folder after 24 h and purged after 30 days, never deleted at once.
- Security: 5 wrong passwords lock that address for a minute (growing to 15), uploaded files can't run scripts in your browser (only images, PDF and plain text show inline), security headers and a content-security policy, an audit log (`audit.log`, `GET /api/audit`), the password is never logged, and a startup warning if none is set.
- `GET /api/health` (no password) and a Docker health check.
- Fixed: a crafted sync message could crash the server.
- Real test suite in `tests/` (API, security, backup, migrations, browser) now runs on every push and gates the Docker build.

## 1.6.0
- Barcode scanning for belongings (Android app): in Add item, tap 📷 Scan barcode. The scanner screen comes from Google Play services, so the app needs no camera permission. The product name and model are looked up and filled in (only into empty fields), and the barcode number is saved in the notes. If the lookup fails or the product isn't listed, you just type the name and the code is still kept.
- Privacy: only the barcode number is sent, to upcitemdb.com (free lookups, about 100 a day). Nothing else leaves the phone.

## 1.5.1
- Restoring a damaged or partial backup can no longer corrupt the data: the server and the app now check every section first (the app also checks the files before replacing anything).
- If the server's db.json can't be read at startup, a copy is kept as db.json.unreadable-… instead of being overwritten by an empty database.
- The server answers invalid JSON with a clear 400 error, and the daily alert uses the server's local date (set TZ), like /api/status.
- Very long model numbers, serials and titles no longer push appliance, warranty and report screens wider than the phone.
- Adding an appliance whose name matches an existing area (for example "Water heater") suggests that area instead of creating a duplicate.

## 1.5.0
- Appliances now suggest their usual maintenance. After adding a water heater, furnace, AC, dishwasher, fridge, washer, dryer, sump pump and similar, a sheet offers the common jobs (flush the tank, replace the filter, clean the coils…). Tick the ones you want, pick an area or create one named after the appliance, and they start counting from today. Also available any time from the appliance's 🛠️ Maintenance tasks button.
- Server: `GET /api/status` gives a summary for Home Assistant or any dashboard (overdue and upcoming tasks, warranties ending, expiring documents). See the README for a ready-made Home Assistant sensor. Update the TrueNAS image to use it.

## 1.4.1
- Belongings CSV export: text that starts with =, + or @ is saved as plain text so a spreadsheet never runs it as a formula.

## 1.4.0
- Appliances: a register of your appliances and systems with brand, model, serial number, purchase date, warranty end, price, where you bought it, and photos (nameplate, manual, receipt). In the Android app, "Read model & serial from the photo" fills them in from a nameplate photo on the phone itself (nothing is uploaded).
- Warranties: one screen listing what is covered, what ends within 90 days, and what has expired, including any documents you gave an expiry date. Warranties ending within 45 days show on the Home screen, and the server's daily webhook alert includes them.
- This season: a card on the Home screen with jobs that suit the time of year (gutters and winterizing irrigation in fall, AC service in spring, and so on). Tick them off right there; ticks reset each year and sync between devices. Tap the card for all four seasons.
- Belongings: a room-by-room inventory of what you own, with photos, quantity and optional value, with totals per room and overall. Export it as a spreadsheet (CSV) or add it to the history report for insurance.
- The history report now lists appliances and can include the belongings inventory. Search, backup, restore and sync all cover the new data. Update the TrueNAS image and the app together so sync keeps the new items.

## 1.3.2
- Removed the search button at the top of every screen; search is the 🔍 tab in the bottom bar.

## 1.3.1
- The in-app Download update button now downloads the versioned file (for example homelogger-1_3_1.apk) so you can see which version you have. The unversioned homelogger.apk stays on each release so apps older than 1.3.1 can still update.

## 1.3.0
- Home info: a page for the things you need in a hurry. Where the water, gas and power shut off (with photos), paint colors, filter sizes and other specs, who to call, and codes. Reached from the Home screen.
- Suggested tasks: in an area's Tasks tab, tick the common jobs for that kind of area (filters, gutters, water heater flush, smoke alarms…). Nothing is added until you tick it.
- Projects: bigger jobs with a status, step checklist, budget, before / progress / after photos, receipts, and the work and costs logged against them.
- Costs: optional cost on every work entry; spending shown per area and for the whole home (this year / all time) and per project against its budget.
- Receipt reading (Android app): after choosing a receipt photo, tap "Read receipt from the photo" to fill in the vendor, date and total on the phone itself (nothing is uploaded).
- History report: a printable report of the whole home or one area (areas, maintenance schedule, work history, projects, documents, optional photos and costs). Print or save as PDF. Codes are left out.
- Sync, backup, search and the server all understand the new data. Update the TrueNAS image and the app together so sync keeps new items.

## 1.2.0
- Sync with TrueNAS: the Android app can sync with your HomeLogger server (Settings → Sync with TrueNAS). Changes on either side are merged, the newest edit to an item wins, deletes carry over, and documents/photos transfer both ways. Syncs on open and shortly after each change. The server keeps a change log so phone clock differences don't matter.
- Server: new sync endpoint, deletion tracking, uploads with a chosen file id. Update the TrueNAS image to 1.2.0 before turning on sync.

## 1.1.0
- Android app (APK): the same app running standalone on the phone with data stored on the device, camera/photo/file attachments, open and save files, backup/restore including documents, and an in-app update notice. Built automatically by GitHub Actions and published as a GitHub Release.

## 1.0.0
- First release: areas/systems, recurring maintenance tasks with reminders, work history (maintenance, repair, upgrade) with attachments, document library with categories and expiry dates, search across everything, backup/restore, daily automatic backups, optional password and webhook alerts.
