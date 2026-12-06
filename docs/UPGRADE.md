# Upgrading and rolling back HomeLogger

The 2.10 – 3.0 releases changed only screens and navigation (3.0 also stores a place's line icon as `ic:<name>` in the existing `icon` field). The data format (schema version 4), the API, sync and backups are the same as 2.9.1, so upgrading needs no data migration and rolling back is safe.

## Before you upgrade (TrueNAS)
1. **More → Backups and appearance → Download full backup.** Keep that file somewhere off the NAS. (The server also keeps weekly full backups in `/data/backups`, and writes one before any data upgrade.)
2. Note the version you run now (More shows it at the bottom).

## Upgrade
- Pull the new image (`ghcr.io/orangitaz/homelogger:3.0.0`, or `:latest`) and restart the app. Your data folder is untouched.
- Open the app in the browser and hard-refresh once (Ctrl+Shift+R) so the new screens load.
- Android: install the new `homelogger-X_Y_Z.apk` over the old one. Your data stays on the phone. The More tab shows a banner when a newer version exists.

## Roll back
- **Server:** start the previous image tag (for example `:2.9.1`; a place that uses a 3.0 line icon would show `ic:name` as text until you update again) with the same data folder. Because the schema did not change, it reads the data as before. Redesign-only items (none are stored) just stop appearing.
- If you ever want to be extra safe: restore the full backup you downloaded (**Restore…**). A safety copy of what you had is kept first.
- **Android:** Android will not install an older APK over a newer one. To go back, take **Save backup** from the app, uninstall, install the old APK, then **Restore…** the backup.

## What is stored and what is not
Nothing the redesign added is saved in your data. Collapsed places, filters and the open tab are remembered only in the browser or app on that device.

## If something looks wrong
- **More → Security and activity → Check my data** reads your data and reports problems without changing anything.
- `node tools/migrate-check.js backup.tar.gz` dry-runs an upgrade on a copy of a backup.
