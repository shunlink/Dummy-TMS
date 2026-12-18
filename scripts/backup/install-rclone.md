# Google Drive (personal account) for TMS backups

Use **rclone** with **OAuth** on the production VPS. Do not commit `rclone.conf` or backup dumps to git.

## 1. Install rclone (Ubuntu/Debian VPS)

```bash
sudo -v && curl https://rclone.org/install.sh | sudo bash
rclone version
```

## 2. Configure remote (headless VPS)

On the VPS:

```bash
rclone config
# n) New remote
# name: gdrive
# Storage: drive (Google Drive)
# client_id / client_secret: press Enter for rclone defaults (recommended first)
#   If you use your own Google Cloud OAuth client, you MUST use the same IDs
#   on the laptop in: rclone authorize "drive" CLIENT_ID CLIENT_SECRET
# scope: 1 (full access) or drive.file if you only use one folder
# root_folder_id: empty
# service_account_file: empty
# Edit advanced: n
# Auto config: n   ← VPS has no browser
```



On your **laptop** (with a browser) — see [Windows laptop](#windows-laptop-authorize) and [redirect_uri_mismatch](#error-400-redirect_uri_mismatch):

```bash
rclone authorize "drive"
```

If the VPS remote used a **custom** `client_id` / `client_secret`, run the same IDs on the laptop:

```bash
rclone authorize "drive" "YOUR_CLIENT_ID" "YOUR_CLIENT_SECRET"
```

Copy the token blob and paste it into the VPS when `rclone config` asks for `config_token`.

### Windows laptop (authorize)

Install rclone (PowerShell):

```powershell
winget install Rclone.Rclone
```

Close and reopen the terminal, then:

```powershell
rclone version
rclone authorize "drive"
```

Do **not** run the Linux `curl | sudo bash` install line on Windows — that is for the VPS only.

### Error 400: redirect_uri_mismatch

1. **Upgrade rclone** to **v1.69.1+** (fixes a known Drive redirect bug):
   - Windows: `winget upgrade Rclone.Rclone`
   - Linux: `curl https://rclone.org/install.sh | sudo bash`
2. Run `rclone authorize "drive"` again and note the line:
   `Make sure your Redirect URL is set to "http://127.0.0.1:53682/"` (or `http://localhost:53682/`).
3. If you use a **custom OAuth client** in [Google Cloud Console](https://console.cloud.google.com/apis/credentials):
   - Enable **Google Drive API** for the project.
   - OAuth consent screen: add `aditya.shunlink@gmail.com` as a **test user** while in Testing mode.
   - Credentials → your OAuth client → **Authorized redirect URIs** → add **both**:
     - `http://127.0.0.1:53682/`
     - `http://localhost:53682/`
   - Save, wait 1–2 minutes, retry authorize with the **same** client id/secret on laptop and VPS.
4. **Easier path:** on the laptop only, run full `rclone config`, create remote `gdrive`, choose **Y** for browser auth (no token paste). When it works, copy the `[gdrive]` block from `%APPDATA%\rclone\rclone.conf` to the VPS `~/.config/rclone/rclone.conf`.

```bash
chmod 600 ~/.config/rclone/rclone.conf
```

### Error: didn't find section in config file ("gdrive")

rclone is looking for a remote **named exactly** `gdrive` in **the same user’s** config file (you are `root` → `/root/.config/rclone/rclone.conf`).

On the VPS:

```bash
whoami
rclone config file
rclone listremotes
```

- If `listremotes` is empty or shows `othername:` instead of `gdrive:` — either re-run `rclone config` as **root** and name the remote `gdrive`, or use that name in commands (`rclone lsd othername:`) and set `BACKUP_RCLONE_REMOTE=othername` in `.env.production`.
- If you configured only on your **Windows laptop**, copy the `[gdrive]` block into the VPS file shown by `rclone config file` (create the directory if needed: `mkdir -p ~/.config/rclone`).

```bash
nano ~/.config/rclone/rclone.conf   # paste [gdrive] section from laptop
chmod 600 ~/.config/rclone/rclone.conf
rclone listremotes                  # should print: gdrive:
```

## 3. Test

```bash
rclone lsd gdrive:
mkdir -p /tmp/tms-backup-test
echo ok > /tmp/tms-backup-test/readme.txt
rclone copy /tmp/tms-backup-test gdrive:TMS-Backups-TEST/smoke/
rclone lsd gdrive:TMS-Backups-TEST/smoke/
```

## 4. TMS env

In `.env.production` on the VPS:

```bash
BACKUP_NOTIFY_EMAILS="you@example.com,teammate@example.com"
BACKUP_RCLONE_REMOTE=gdrive
BACKUP_GDRIVE_PATH=TMS-Backups
BACKUP_LOCAL_DIR=/opt/tms/backups/nightly
BACKUP_QUIESCE=true
```

## 5. First manual backup

```bash
cd /opt/tms
chmod +x scripts/backup/*.sh
./scripts/backup/nightly-backup.sh
```

Check Google Drive for `TMS-Backups/<backup_set_id>/` containing `manifest.json`, `postgres.dump`, `tms_uploads.tar.gz`.

## 6. Cron (2:15 AM server local time — adjust for IST)

```bash
sudo crontab -e
```

```cron
15 2 * * * cd /opt/tms && ./scripts/backup/nightly-backup.sh >> /var/log/tms-backup.log 2>&1
```

Ensure `RESEND_API_KEY` and `MAIL_FROM` are set so failure/success emails work.

## Optional encryption

```bash
openssl rand -base64 32 | sudo tee /root/.tms-backup-gpg.pass | sudo chmod 600 /root/.tms-backup-gpg.pass
```

Set `BACKUP_ENCRYPT=1` and `BACKUP_GPG_PASSPHRASE_FILE=/root/.tms-backup-gpg.pass`.