# HomeLogger 3.0.0: release checklist (the UX redesign)

This is the state of the redesign at 3.0.0, which was cut at the owner's request after Phase 6 and a review pass (2.15.1 changes are folded into 3.0.0).

## Shipped in the redesign
| Release | Phase | Summary |
|---|---|---|
| 2.10.0 | 1 | Five destinations (Dashboard, My Home, Maintenance, Records, More), same on phone and desktop; icon set; header search on phones |
| 2.11.0 / 2.11.1 | 2 | Appliance profile tabs, place summary, collapsible My Home, appliance filters; More shortcuts each open their own section |
| 2.12.0 | 3 | Maintenance filters with counts, Completed feed, reminder status, done form with next-due preview and receipt |
| 2.13.0 | 4 | Deep links for documents and inventory, report sub-routes, Records "Needs attention", cross-links, attach from a place |
| 2.13.1 / 2.13.2 | – | App update banner on More, only when an update exists |
| 2.14.0 | 5 | Accessibility layer: labels, keyboard use, dialogs, skip link, touch targets |
| 2.15.0 | 6 | Stabilization: end-to-end backup/restore check, upgrade and rollback guide, this checklist |
| 3.0.0 | – | Review fixes (local-date "today"), place icon picker, unsaved-form warning, steadier tests |

## Hard rules, checked
| Rule | Result |
|---|---|
| Data format unchanged (schema 4), no migration | Yes. No change to `server.js` data code, `lib/`, or the Android native code in Phases 1–6 |
| Nothing lost: IDs, links, files | `tests/release.test.js` restores a full backup into a fresh server and compares every id, link, cost total and file bytes |
| Every feature and route kept | The 33-row matrix below; every route in `TITLES` opens in `tests/sweep.test.js` and `tests/release.test.js` |
| Android offline and sync | Same code paths; `tests/local.test.js` runs the app in phone mode with a stand-in Android bridge |
| TrueNAS single container, no framework or build step | Unchanged (`Dockerfile`, no dependencies) |
| Security not weakened | No server change. Password, audit and quarantine tests unchanged and passing |

## Feature-parity matrix (from docs/REDESIGN_PLAN.md §6)
"Auto" = covered by the automated suite in this environment. "Phone" = depends on the Android bridge or a real device, which this environment cannot run; it needs your check.

| # | Feature | Now lives in | Verified |
|---|---|---|---|
| 1 | Customizable dashboard | Dashboard | Auto |
| 2 | Needs attention | Dashboard; Records hub | Auto |
| 3 | This season checklist | Dashboard, `#/season` | Auto |
| 4 | Places tree and moving things | My Home | Auto |
| 5 | Place detail with linked items and HA values | My Home › place | Auto (HA via fake HA server) |
| 6 | Appliances & Systems list and filters | My Home › Appliances & Systems | Auto |
| 7 | Appliance profile | My Home | Auto |
| 8 | Warranties | Appliances & Systems | Auto |
| 9 | QR labels | Appliances & Systems | Auto (code format); printing: Phone |
| 10 | Suggested tasks | Appliance profile | Auto |
| 11 | Maintenance list | Maintenance | Auto |
| 12 | Task detail, done, skip, snooze | Maintenance | Auto, server and phone mode |
| 13 | Starter tasks | Maintenance | Auto |
| 14 | Reminders (ntfy, webhook, HA, Android) | More › Reminders | Server: Auto. Android notifications: Phone |
| 15 | Work history and timeline | Task, appliance, place, Completed | Auto |
| 16 | Projects and budgets | Records › Projects | Auto |
| 17 | Inventory | Records › Inventory | Auto. Barcode scan: Phone |
| 18 | Documents | Records › Documents | Auto |
| 19 | Receipt reading (OCR) | Forms | Phone |
| 20 | Expenses and CSV | Records › Expenses | Auto |
| 21 | Contacts | Records › Contacts | Auto |
| 22 | Home information | Records › Home information | Auto |
| 23 | Reports (binder, etc.) | Records › Reports | Auto. Print/PDF on Android: Phone |
| 24 | Global search | Header, `#/search` | Auto |
| 25 | Universal Add | Header and + button | Auto |
| 26 | Backup, restore, appearance, update banner | More | Auto. Update banner on a device: Phone |
| 27 | Security and activity, data check | More | Auto |
| 28 | Home Assistant | More; place and appliance cards | Auto (fake HA) |
| 29 | Android sync with TrueNAS | More (Android) | Auto (phone mode against a real server); a real phone: Phone |
| 30 | Themes | More | Auto (contrast check) |
| 31 | Backups, pre-restore and pre-migration copies, audit, quarantine | Server | Auto |
| 32 | Print/PDF through the Android bridge | Reports | Phone |
| 33 | Legacy `areas` archive | Data only | Auto (kept, never shown) |

## What only you can verify
- Install the APK over the current app on your phone; confirm your data is intact.
- Reminder notifications on the phone, barcode scan, receipt reading, printing a report.
- Sync between the phone and your TrueNAS, then Back-button behaviour when closing a document sheet.
- Upgrade the TrueNAS container (see `docs/UPGRADE.md`), including a rollback if you want to rehearse it.
- Screen-reader check with TalkBack (the automated checks cover labels and keyboard use only).

## Known limits
- The Docker container runs as root (left deliberately).
- Android native code is compile-checked in CI only; it is unchanged since 2.9.1.
- Old `homelogger.apk` assets on releases v1.1.0–v1.3.1 may need deleting by hand on GitHub.
