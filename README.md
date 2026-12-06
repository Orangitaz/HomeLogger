# HomeLogger

Self-hosted home maintenance, upgrades and document storage. Runs on TrueNAS (custom app) as a single container with no dependencies.

## Features
- **Dashboard** you can customize: what needs attention, coming up, this season, rooms, projects, recent work, spending.
- **My Home**: buildings, floors, rooms and outdoor places. Everything (appliances, tasks, history, documents, inventory, projects, home info) can be filed to a place, and moved without losing history.
- **Maintenance**: recurring tasks (daily to yearly or custom), priorities, estimated cost, skip/snooze, history that is never overwritten, suggested starter tasks. Reminders by ntfy, webhook or Home Assistant; native notifications on Android.
- **Appliances & Systems**: profiles with model, serial, warranty, nameplate photo, service history, linked contractor, and printable QR labels that open the item.
- **Projects**: status, checklist, budget lines vs actual spending, before/after photos.
- **Inventory** for insurance: values, photos, barcode scanning (Android), CSV export and a printable report.
- **Documents**: library with categories, expiry reminders, previews, filters (expiring, not filed, possible duplicates).
- **Expenses**: every cost from your history, totals by year, category, place, project and contractor.
- **Contacts**: plumbers, electricians, insurance and more, linked to the work they did.
- **Home info**: shutoffs, electrical panel/breakers, utilities and network, paint, sizes, with photos.
- **Reports**: printable / PDF / CSV: home binder, maintenance, costs, appliance register, insurance inventory, projects, contact directory.
- **Settings**: backups, sync, reminders, Home Assistant, security and activity (password status, recent activity, data check).
- Optional **Home Assistant** (live sensor values on places and appliances). Works fully without it.
- Search across everything; light and dark themes; phone, tablet and desktop layouts; Android app that keeps data on the phone and can sync with the server.

## Run
```
docker run -d -p 3000:3000 -v /mnt/pool/homelogger:/data ghcr.io/orangitaz/homelogger:latest
```
Environment: `PORT` (3000), `DATA_DIR` (/data), `HOMELOGGER_PASSWORD` (optional; browser login with any username — set one if the port is reachable by anyone else), `HOMELOGGER_FULL_BACKUP_DAYS` (7; 0 = off).

### Backups and safety
- **More → Backups and appearance → Download full backup** saves `homelogger-backup-DATE.tar.gz` (database + all files + manifest). Keep a copy off the NAS. **Restore…** accepts it, and also old `.json` backups.
- The server also writes a verified full backup weekly to `/data/backups`, and a pre-restore / pre-upgrade backup before anything risky.
- Orphaned files go to `/data/quarantine` first. `/data/audit.log` records deletions, restores and settings changes.
- `GET /api/health` answers without a password (used by the Docker health check).
- Before upgrading a big install: `node tools/migrate-check.js backup.tar.gz` dry-runs the data upgrade on a copy.
- Tests: `cd tests && npm install && npx playwright install chromium && npm test`. API reference: `docs/API.md`. Upgrade and rollback: `docs/UPGRADE.md`; release checklist: `docs/RELEASE_CANDIDATE.md`.

### Home Assistant / dashboards
Optional Home Assistant integration (live sensors on places and appliances, reminders through HA): see [docs/HOME_ASSISTANT.md](docs/HOME_ASSISTANT.md).

`GET /api/status` returns a small JSON summary: `overdue_tasks`, `due_soon_tasks` (next 14 days), `warranties_ending` and `documents_expiring` (next 45 days), `needs_attention` (the total), `next_task`, plus the lists behind each count. Set the container's `TZ` (for example `Pacific/Honolulu`) so "today" matches yours. If you set a password, send it with basic auth (any username).

```yaml
# configuration.yaml
rest:
  - resource: http://TRUENAS_IP:PORT/api/status
    authentication: basic        # only if you set HOMELOGGER_PASSWORD
    username: home
    password: YOUR_PASSWORD
    scan_interval: 1800
    sensor:
      - name: HomeLogger needs attention
        value_template: "{{ value_json.needs_attention }}"
        json_attributes: [overdue_tasks, due_soon_tasks, warranties_ending, documents_expiring, next_task, overdue, due_soon, warranties]
```

On TrueNAS, use a version tag (e.g. `1.0.0`) rather than `latest` so updates are picked up.

Install on a phone: open the site in Chrome and choose "Install app" / "Add to Home screen".

## Android app
Each release on the Releases page has one APK with the version in its name, such as `homelogger-1_3_1.apk` (no unversioned copy, so downloads never turn into `homelogger(1).apk`). The app is standalone: its data is stored on the phone, no server needed. Use Settings → Save backup regularly (backups include your documents and photos). The app shows a dot on Settings when a newer release is available; its Download update button fetches the new file, and you install it over the old app.

The APK is built by `.github/workflows/android.yml` from `android/` plus the `public/` web app, using the fixed signing key in `android/homelogger.keystore` so updates install over earlier versions. Changes to `public/` ship in both the server image and the APK.

### Sync with TrueNAS (optional)
In the app: More → Sync with TrueNAS. Enter the server address (for example `http://192.168.1.50:30101`, the host port you gave the app in TrueNAS) and the password if you set `HOMELOGGER_PASSWORD`. The phone then syncs when the app opens and a few seconds after each change, whenever the server is reachable (home Wi-Fi, or a VPN such as Tailscale/WireGuard when away).

- Both sides are merged: the newest edit to each item wins, and a delete wins over an older edit. Photos and documents sync in both directions.
- Two devices that each created a place with the same name will end up with both; delete the extra one.
- Restoring a backup on the phone does not erase server data; the two are merged on the next sync.
- Sync needs the server on version 1.2.0 or newer. Use a version tag (`1.2.0`) for the TrueNAS image.
