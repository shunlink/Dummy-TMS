# TMS nightly backup and restore

Production backups are **atomic backup sets**: each night creates one folder with PostgreSQL dump, uploads archive, checksums, and `manifest.json`. Restore **one folder only** — never mix DB from Day N with uploads from Day M.

## Components

| Script | Purpose |
|--------|---------|
| [`scripts/backup/nightly-backup.sh`](../scripts/backup/nightly-backup.sh) | Cron job: dump, tar uploads, manifest, rclone upload + check, email |
| [`scripts/backup/restore-backup-set.sh`](../scripts/backup/restore-backup-set.sh) | Restore a single verified set |
| [`scripts/backup/install-rclone.md`](../scripts/backup/install-rclone.md) | One-time Google Drive setup |

## Environment variables

Set in `.env.production` (see [`.env.production.example`](../.env.production.example)):

- `BACKUP_NOTIFY_EMAILS` — comma-separated; all receive the same Resend email
- `BACKUP_RCLONE_REMOTE` — e.g. `gdrive`
- `BACKUP_GDRIVE_PATH` — e.g. `TMS-Backups`
- `BACKUP_QUIESCE` — `true` (default): brief stop of `app` + `worker-email` during dump/tar
- `BACKUP_SKIP_UPLOAD=1` — local test without Drive
- `BACKUP_ENCRYPT=1` — GPG encrypt before upload (requires passphrase file)

## Backup set layout

`TMS-Backups/<backup_set_id>/`

- `postgres.dump` (or `.gpg`)
- `tms_uploads.tar.gz` (or `.gpg`)
- `manifest.json` — `status` must be `uploaded_verified` for production restore
- `checksums.sha256`
- `delta.json`, `email-payload.json` (ops metadata)

Local state: `backups/nightly/last-manifest.json`, `manifest-chain.jsonl`.

## Manual backup

```bash
cd /opt/tms
./scripts/backup/nightly-backup.sh
```

Dry run (no Google Drive):

```bash
BACKUP_SKIP_UPLOAD=1 ./scripts/backup/nightly-backup.sh
```

## Restore (staging first)

1. Download one set:

   ```bash
   rclone copy gdrive:TMS-Backups/2026-01-15T02-15-00Z /opt/tms/restore-incoming/
   ```

2. Verify manifest status and checksums:

   ```bash
   jq .status /opt/tms/restore-incoming/manifest.json
   (cd /opt/tms/restore-incoming && sha256sum -c checksums.sha256)
   ```

3. Restore:

   ```bash
   ./scripts/backup/restore-backup-set.sh \
     --set-dir /opt/tms/restore-incoming \
     --i-understand-production-data-loss
   ```

4. `curl -sS http://127.0.0.1:3000/api/health` and spot-check a document/POD URL.

Use [`docker-compose.staging.yml`](../docker-compose.staging.yml) for drills before touching production.

## Email report

After each run, `send-backup-report.ts` emails:

- File sizes and Drive path
- Table row count **deltas** vs previous successful manifest
- Warnings (row drops, shrink >10%, quiesce off, first-run)

Failures include the failed step (from cron log).

## Security

- No backup HTTP APIs in the Next.js app; cron runs on the host only.
- Dumps contain full production data — private Drive folder, 2FA on Google account.
- Do not share Drive links in email (folder name only).
- `.env.production` mode `600`; backup logs must not contain secrets.
- Optional `BACKUP_ENCRYPT=1` for ciphertext on Drive.

## Troubleshooting

| Issue | Action |
|-------|--------|
| `rclone_missing` | Install rclone — [install-rclone.md](../scripts/backup/install-rclone.md) |
| `rclone_check` failed | Incomplete upload; do **not** restore that folder; re-run backup |
| No email | Set `BACKUP_NOTIFY_EMAILS`, `RESEND_API_KEY`, `MAIL_FROM`; app container must be running for notify |
| Another backup running | Check `/var/run/tms-backup.lock` and `/var/log/tms-backup.log` |

## VPS rollout checklist

1. Install rclone + OAuth ([install-rclone.md](../scripts/backup/install-rclone.md))
2. Add backup env vars to `.env.production`
3. `BACKUP_SKIP_UPLOAD=1` test → then full upload to `TMS-Backups-TEST`
4. Force failure (bad remote) and confirm notify emails to all recipients
5. Restore test set to **staging**
6. Enable cron: `15 2 * * * cd /opt/tms && ./scripts/backup/nightly-backup.sh >> /var/log/tms-backup.log 2>&1`
7. Second night: confirm delta section in email