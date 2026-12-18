# SHUN LINK Platform — Production Deployment Guide

**Document version:** 2.0  
**Date:** 13 November 2025  
**Audience:** SHUN LINK engineering and operations  
**Applications:** Corporate website, TMS, Bidding marketplace  

---

## 1. Executive summary

This guide defines how to run **SHUN LINK** in production on **three VPS servers** with a **dedicated test server** for pre-live validation and **external (off-server) backups** as the primary disaster-recovery store.

### 1.1 Your server inventory

| Server | Storage | Role in this design |
|--------|---------|---------------------|
| **SERVER-TEST** | **99 GB** | Pre-production / QA only (current test server) |
| **SERVER-PROD-APP** | **400 GB** | Live **application & edge** (website, bidding, TMS app, Redis, workers, TLS) |
| **SERVER-PROD-DATA** | **400 GB** | Live **PostgreSQL** for TMS and Bidding; short-lived backup **cache** before upload to external storage |

Total live footprint: **800 GB** application + data capacity; **99 GB** isolated test environment.

### 1.2 Three applications (one platform)

| Application | Code location | Production URL | Runtime |
|-------------|---------------|----------------|---------|
| **Website** | `shunlink/app` | `https://shunlink.in`, `mail.shunlink.in`, `ops.shunlink.in` | Docker: `app` + `caddy` (`compose.yml`) |
| **TMS** | `TMS` | `https://tms.shunlink.in` | Docker: `docker-compose.production.yml` |
| **Bidding** | `shunlink/app/bidding` | `https://shunlink.in/bidding` | Docker: `docker-compose.prod.yml` |

**Integration rule:** TMS and Bidding talk over **HTTPS APIs** and shared secrets (`BIDDING_TMS_INTEGRATION_SECRET`). Bidding **must never** use the TMS database connection.

### 1.3 Design goals

1. **Test first** — every release lands on SERVER-TEST; production only after QA sign-off.  
2. **Backups live off-server** — Backblaze B2 / S3 (Mumbai) via **restic**; local disks keep at most **48 hours** of cache.  
3. **Simple deploy path** — same deploy zip / compose commands on TEST and PROD; only env URLs differ.  
4. **Readable scale path** — S3 for TMS uploads; PgBouncer profile when connections grow.

### 1.4 Recovery targets

| Metric | Target |
|--------|--------|
| **RPO** (data loss window) | **12–24 h** with daily encrypted off-site backups (improve with 6-hour dumps if needed) |
| **RTO** (full platform restore) | **4–6 h** with documented restore runbooks |

---

## 2. Architecture overview

### 2.1 Traffic and components

```text
                    Internet (HTTPS)
                           |
          +----------------+----------------+
          |                                 |
   SERVER-PROD-APP (400 GB)          SERVER-PROD-DATA (400 GB)
   shunlink.in                      Private network only
   + Caddy :443                     + PostgreSQL 16 (TMS)
   + Website :3000                  + PostgreSQL 16 (Bidding)
   + Bidding :3003                  + 48h restic cache -> external B2/S3
   + TMS app :3000
   + Redis, worker-email
   + bidding-outbox-worker
          |
          |  DATABASE_URL over VPC / private IP
          +------------------------------>

   SERVER-TEST (99 GB)  —  test.shunlink.in, staging.tms.shunlink.in
   Full stack copy, isolated volumes, no production data required
```

### 2.2 DNS map (recommended)

| Hostname | Points to | Purpose |
|----------|-----------|---------|
| `shunlink.in` | SERVER-PROD-APP | Public website |
| `mail.shunlink.in` | SERVER-PROD-APP | Employee webmail |
| `tms.shunlink.in` | SERVER-PROD-APP | TMS (proxy to `127.0.0.1:3000`) |
| `shunlink.in/bidding` | SERVER-PROD-APP | Bidding (proxy to `127.0.0.1:3003`) |
| `test.shunlink.in` | SERVER-TEST | Integrated test site + bidding |
| `staging.tms.shunlink.in` | SERVER-TEST | TMS staging stack (`:3001`) |

### 2.3 Port reference

| Service | Bind address | Container / notes |
|---------|--------------|-------------------|
| Website | Caddy `443` | `app:3000` internal |
| TMS production | `127.0.0.1:3000` | Health: `/api/health` |
| TMS staging (TEST) | `127.0.0.1:3001` | `docker-compose.staging.yml` |
| Bidding production | `127.0.0.1:3003` | Maps to container port `3002` |
| TMS PostgreSQL (DATA) | Private IP `:5432` | Not exposed to internet |
| Bidding PostgreSQL (DATA) | Private IP `:5433` | Separate DB user |
| TMS Redis | `127.0.0.1:6379` | On PROD-APP |

---

## 3. Server responsibilities in detail

### 3.1 SERVER-TEST (99 GB) — pre-production

**Purpose:** Mirror production topology with **separate data**. This is your current test server — keep it **off the critical path** for live users.

**Suggested layout:**

| Path | Stack |
|------|-------|
| `/opt/shunlink-test` | Website + Caddy (or Nginx) for `test.shunlink.in` |
| `/opt/tms-staging` | `docker-compose.staging.yml` + `.env.staging` |
| `/opt/shunlink-bidding-test` | `docker-compose.prod.yml` with test env vars |

**Storage discipline (99 GB):**

- Run `docker system prune -af` weekly on TEST.  
- Do **not** store long-term backups here — test DB can be re-seeded.  
- Use **staging/test API keys** (Resend, Perione, Pusher test app).  
- Optional: refresh TEST DB from anonymized production dump **monthly** (restore to staging DB only).

**URLs in `.env.staging` (TMS):** use `staging.tms.shunlink.in` and `BIDDING_SERVICE_URL=https://test.shunlink.in` so TMS on TEST talks to Bidding on TEST.

### 3.2 SERVER-PROD-APP (400 GB) — live edge and compute

**Runs all stateless or app-tier containers:**

1. **Website** — `/opt/shunlink`  
   - `docker compose up -d --build` (`compose.yml`)  
   - Volumes: `shunlink_state`, `caddy_data`  
   - First boot: `scripts/deploy-vps.sh` creates ops credentials  

2. **TMS** — `/opt/tms`  
   - `docker-compose.production.yml` but **omit local `db` service** when using remote Postgres (override file below).  
   - Services: `app`, `worker-email`, `redis`, optional `pgbouncer` (`--profile scaled`).  
   - `DATABASE_URL` → SERVER-PROD-DATA private IP.  
   - Deploy updates: `scripts/vps-apply-deploy.sh tms-deploy-*.zip`  

3. **Bidding** — `/opt/shunlink-bidding`  
   - `docker-compose.prod.yml`  
   - `bidding-web` + `bidding-outbox-worker`  
   - Postgres on DATA server (override `DATABASE_URL` in `.env`)  

**TLS:** Caddy on website stack handles `shunlink.in`; add site blocks or Nginx server blocks for `tms.shunlink.in` → `127.0.0.1:3000`.

**Critical Nginx/Caddy rule for Bidding:** use **exact** path match so TMS routes like `/bidding-management` are not hijacked:

```nginx
location = /bidding {
  proxy_pass http://127.0.0.1:3003;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
location /bidding/ {
  proxy_pass http://127.0.0.1:3003;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

### 3.3 SERVER-PROD-DATA (400 GB) — live databases

**Purpose:** PostgreSQL only (+ minimal backup staging). **No public HTTP.**

| Database | Name | User |
|----------|------|------|
| TMS | `tms` | `tms` |
| Bidding | `shunlink_bidding` | `bidding` |

Run as two containers or one Postgres instance with two databases — two containers simplifies backup schedules.

**Firewall (`ufw`):**

- Allow `5432` / `5433` **only** from SERVER-PROD-APP private IP.  
- SSH from admin IPs only.  
- Deny all other inbound.

**Disk budget (400 GB):**

| Consumer | Typical size | Note |
|----------|--------------|------|
| TMS PostgreSQL | 30–120 GB | grows with trips, audit, documents metadata |
| Bidding PostgreSQL | 10–40 GB | auctions, KYC metadata |
| restic local cache | 10–30 GB | **48 hours** then prune after successful off-site sync |
| WAL / logs | 5–15 GB | rotate aggressively |

**TMS file uploads:** set `STORAGE_DRIVER=s3` on PROD-APP so PODs and KYC files **do not** fill DATA disk (`S3` bucket `ap-south-1` recommended).

---

## 4. External backup strategy (primary)

Local disks are **not** the backup of record. All critical data is encrypted and replicated to external object storage.

### 4.1 What to back up

| Asset | Tool | Schedule | Off-site retention |
|-------|------|----------|-------------------|
| TMS PostgreSQL | `pg_dump -Fc` + restic | Daily 02:30 IST | **90 days** (daily), **12 months** monthly |
| Bidding PostgreSQL | `pg_dump -Fc` + restic | Daily 02:45 IST | Same |
| Website `shunlink_state` | Volume tar + restic | Daily 03:00 IST | 30 days |
| TMS S3 uploads | S3 versioning + lifecycle | Continuous | Bucket policy; replicate to second region optional |
| Env secrets | `age`-encrypted files in restic | On change | 1 year |
| Redis | Optional RDB | Daily | 7 days (rebuildable) |

### 4.2 Recommended providers (India-friendly)

| Provider | Use case | Notes |
|----------|----------|-------|
| **Backblaze B2** | Primary restic repository | Low cost; S3-compatible API |
| **AWS S3** (`ap-south-1`) | Compliance / existing AWS | Enable versioning on document bucket |
| **Wasabi** | Alternative S3-compatible | Simple `rclone` |

### 4.3 restic setup (on SERVER-PROD-DATA)

One-time initialization (example Backblaze B2):

```bash
export RESTIC_REPOSITORY="s3:https://s3.us-west-000.backblazeb2.com/shunlink-prod-backups"
export RESTIC_PASSWORD_FILE=/root/.restic-password
export AWS_ACCESS_KEY_ID="<B2_KEY_ID>"
export AWS_SECRET_ACCESS_KEY="<B2_APP_KEY>"
restic init
```

Daily backup script (`/opt/backup/shunlink-backup.sh`):

```bash
#!/bin/sh
set -eu
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
CACHE=/var/backups/restic-staging
mkdir -p "$CACHE/tms" "$CACHE/bidding" "$CACHE/website"

docker exec tms-postgres pg_dump -U tms -Fc tms > "$CACHE/tms/tms-$STAMP.dump"
docker exec bidding-postgres pg_dump -U bidding -Fc shunlink_bidding > "$CACHE/bidding/bidding-$STAMP.dump"

# Website backup is triggered via SSH from PROD-APP or pulled with restic SFTP
restic backup "$CACHE"
restic forget --keep-daily 30 --keep-weekly 12 --keep-monthly 12 --prune

find "$CACHE" -name '*.dump' -mtime +2 -delete
```

Install cron: `30 2 * * * root /opt/backup/shunlink-backup.sh >> /var/log/restic-backup.log 2>&1`

**Monitor:** alert if log does not contain `snapshot` success within 26 hours.

### 4.4 Restore (from external)

```bash
restic restore latest --target /tmp/restore
pg_restore -U tms -d tms --clean --if-exists /tmp/restore/var/backups/.../tms-XXXX.dump
```

Practice restore on **SERVER-TEST** quarterly.

---

## 5. Easy deployment workflow (step-by-step)

This is the **standard release train** for all three apps.

### 5.1 One-time production bootstrap

Execute once per server role.

**SERVER-PROD-DATA**

1. Install Docker, `ufw`, `restic`.  
2. Start `tms-postgres` and `bidding-postgres` containers with volumes under `/opt/postgres/`.  
3. Initialize restic repository to B2/S3.  
4. Create DB users and empty databases; note private IP and passwords in password manager.

**SERVER-PROD-APP**

1. Install Docker; clone or create directories ` /opt/shunlink`, `/opt/tms`, `/opt/shunlink-bidding`.  
2. Copy `docker-compose.production.yml` → `docker-compose.yml` for TMS; **use override** to disable local `db` and point `DATABASE_URL` at DATA server.  
3. Website: `.env.production` from example; `docker compose up -d --build`.  
4. TMS: `.env.production` (production URLs, S3, integration secrets).  
5. Bidding: `.env` with `DATABASE_URL` to DATA server; run `npx prisma migrate deploy` once.  
6. Configure Caddy/Nginx for `tms.shunlink.in` and `/bidding` routes.  
7. Verify: `curl https://tms.shunlink.in/api/health`, open `https://shunlink.in/bidding`.

**SERVER-TEST**

1. Repeat stacks with **staging** compose/env files.  
2. Symlink `ln -sf .env.staging .env` for TMS staging.  
3. Point DNS for `test.shunlink.in` and `staging.tms.shunlink.in`.

### 5.2 Every release (TMS)

| Step | Machine | Action |
|------|---------|--------|
| 1 | Developer PC | `cd TMS` → `npm run package:deploy` → creates `dist/tms-deploy-*.zip` |
| 2 | Upload | `scp dist/tms-deploy-*.zip shunlink@SERVER-TEST:/tmp/` |
| 3 | TEST | `cd /opt/tms-staging` → `./scripts/vps-apply-deploy-staging.sh /tmp/tms-deploy-*.zip` |
| 4 | QA | Regression on `staging.tms.shunlink.in`; test TMS↔Bidding on test hosts |
| 5 | PROD | `scp` same zip to SERVER-PROD-APP → `cd /opt/tms` → `./scripts/vps-apply-deploy.sh /tmp/tms-deploy-*.zip` |
| 6 | Verify | Health check, smoke login, one indent read/write |

**Never** run `docker compose down -v` on production (destroys volumes).

### 5.3 Every release (Website)

| Step | Action |
|------|--------|
| 1 | Build on CI or VPS: `docker compose build` in `/opt/shunlink` |
| 2 | TEST first on `/opt/shunlink-test` |
| 3 | `docker compose up -d` on PROD-APP after QA |
| 4 | `scripts/backup.sh` before major migrations (website state volume) |

### 5.4 Every release (Bidding)

| Step | Action |
|------|--------|
| 1 | TEST: `docker compose -f docker-compose.prod.yml --env-file .env.test up -d --build` |
| 2 | `docker compose ... run --rm bidding-web npx prisma migrate deploy` |
| 3 | Confirm outbox worker running; test auction → TMS handoff on TEST |
| 4 | PROD: same compose file with production `.env` |

### 5.5 TMS docker override (remote database)

Save as `/opt/tms/docker-compose.override.yml` on PROD-APP:

```yaml
services:
  db:
    profiles: ["disabled"]
  app:
    environment:
      DATABASE_URL: ${DATABASE_URL}
      DIRECT_URL: ${DIRECT_URL}
```

In `.env.production`:

```env
DATABASE_URL=postgresql://tms:SECRET@10.0.0.2:5432/tms?schema=public
DIRECT_URL=postgresql://tms:SECRET@10.0.0.2:5432/tms?schema=public
```

(Replace `10.0.0.2` with SERVER-PROD-DATA private IP.)

---

## 6. Environment and integration checklist

### 6.1 TMS production (`.env.production`)

| Variable | Example |
|----------|---------|
| `NEXTAUTH_URL` | `https://tms.shunlink.in` |
| `PUBLIC_BASE_URL` | `https://tms.shunlink.in` |
| `REDIS_URL` | `redis://redis:6379` |
| `STORAGE_DRIVER` | `s3` |
| `BIDDING_SERVICE_URL` | `https://shunlink.in` |
| `BIDDING_TMS_INTEGRATION_SECRET` | shared secret |
| `NEXT_PUBLIC_BIDDING_SERVICE_URL` | `https://shunlink.in/bidding` |

### 6.2 Bidding production (`.env`)

| Variable | Example |
|----------|---------|
| `NEXT_PUBLIC_BASE_PATH` | `/bidding` |
| `AUTH_URL` | `https://shunlink.in/bidding/api/auth` |
| `TMS_INTEGRATION_BASE_URL` | `https://tms.shunlink.in` |
| `BIDDING_TMS_INTEGRATION_SECRET` | same as TMS |
| `DATABASE_URL` | `postgresql://bidding:SECRET@10.0.0.2:5433/shunlink_bidding` |

### 6.3 Test vs production

| Setting | TEST | PRODUCTION |
|---------|------|------------|
| TMS URL | `staging.tms.shunlink.in` | `tms.shunlink.in` |
| Public site | `test.shunlink.in` | `shunlink.in` |
| Bidding public origin | `https://test.shunlink.in/bidding` | `https://shunlink.in/bidding` |
| Resend / WhatsApp | test keys | live keys |
| Postgres | volumes on TEST server | DATA server only |

---

## 7. Scaling and capacity notes

### 7.1 TMS

- **Vertical scale first:** 4–8 vCPU, 8–16 GB RAM on PROD-APP for PDF generation (Chromium) and concurrent ops users.  
- **PgBouncer:** enable when DB connections exceed ~40 concurrent (`docker compose --profile scaled up -d`).  
- **Horizontal:** second `app` replica possible behind load balancer; JWT sessions help; shared Redis and single DATA DB.  
- **Documents:** S3 required at scale; enable lifecycle rules (IA after 90 days).

### 7.2 Bidding

- **Outbox worker** must always run (`bidding-outbox-worker`).  
- Watch outbox queue depth; scale worker only if lag is sustained.  
- **Pusher** for live auctions (external SaaS).

### 7.3 Website

- Single `app` container sufficient until very high traffic; scale by doubling `app` behind Caddy load balancing later.

---

## 8. Security

- TLS on all public hostnames; HSTS (Caddyfile already configures headers).  
- Postgres never on public internet.  
- Rotate `NEXTAUTH_SECRET` / `AUTH_SECRET` annually.  
- Remove demo users (`admin123`) before live traffic.  
- WAF optional: Cloudflare in front of PROD-APP.  
- Backup repo credentials only on DATA server; restic password in vault.  
- Encrypt backups in transit (HTTPS to B2/S3) and at rest (restic).

---

## 9. Monitoring

| Check | Target |
|-------|--------|
| TMS health | `GET https://tms.shunlink.in/api/health` → `{ status: "ok", db: "up" }` |
| Website | `GET https://shunlink.in/` |
| Bidding | `GET https://shunlink.in/bidding/` |
| Backup job | `/var/log/restic-backup.log` daily success |
| Disk DATA | alert > 80% on `/opt/postgres` |
| Docker | `docker compose ps` all `healthy` |

---

## 10. Production go-live checklist

- [ ] SERVER-TEST stacks working; QA sign-off documented  
- [ ] DNS A/AAAA records for production hostnames  
- [ ] DATA server firewall restricts Postgres to PROD-APP IP  
- [ ] restic initial backup and test restore on TEST  
- [ ] TMS S3 bucket configured and `STORAGE_DRIVER=s3`  
- [ ] Integration secrets match between TMS and Bidding  
- [ ] `/bidding` proxy uses exact + `/bidding/` prefix locations  
- [ ] Staging demo passwords removed on production  
- [ ] Off-site backup alerting configured  
- [ ] Runbooks stored in password manager / internal wiki  

---

## 11. Appendix — repository reference

| File | Purpose |
|------|---------|
| `TMS/docker-compose.production.yml` | TMS services |
| `TMS/docker-compose.staging.yml` | TEST TMS stack |
| `TMS/scripts/vps-apply-deploy.sh` | Safe production TMS deploy |
| `TMS/scripts/vps-apply-deploy-staging.sh` | Safe staging TMS deploy |
| `TMS/DEPLOYMENT.md` | Full env variable list |
| `shunlink/app/compose.yml` | Website + Caddy |
| `shunlink/app/scripts/backup.sh` | Website volume backup |
| `shunlink/app/bidding/docker-compose.prod.yml` | Bidding production |
| `shunlink/app/bidding/docs/architecture.md` | Bidding / TMS boundary |

---

## 12. Document history

| Version | Date | Summary |
|---------|------|---------|
| 1.0 | 2025-11-13 | Initial draft (superseded) |
| 2.0 | 2025-11-13 | 400/400/99 GB layout, TEST server, external backup primary, deploy train |

---

*End of document*
