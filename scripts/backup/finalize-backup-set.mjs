#!/usr/bin/env node
/**
 * Build manifest.json, checksums.sha256, delta vs last-manifest, and email-payload.json.
 * Usage: node scripts/backup/finalize-backup-set.mjs <run_dir> [status]
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const runDir = process.argv[2];
const statusArg = process.argv[3] ?? "pending_upload";
if (!runDir) {
  console.error("Usage: finalize-backup-set.mjs <run_dir> [status]");
  process.exit(1);
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function readJsonMaybe(p) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

function parseTableCounts(tsvPath) {
  if (!fs.existsSync(tsvPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(tsvPath, "utf8").split("\n")) {
    const t = line.trim();
    if (!t) continue;
    const [name, count] = t.split("|");
    if (name) out[name] = Number(count) || 0;
  }
  return out;
}

function humanBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MiB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GiB`;
}

const metaPath = path.join(runDir, "run-meta.json");
const meta = readJsonMaybe(metaPath) ?? {};
const backupSetId = meta.backup_set_id ?? path.basename(runDir);

const artifacts = {};
const checksumLines = [];
for (const name of ["postgres.dump", "postgres.dump.gpg", "tms_uploads.tar.gz", "tms_uploads.tar.gz.gpg"]) {
  const fp = path.join(runDir, name);
  if (!fs.existsSync(fp)) continue;
  const st = fs.statSync(fp);
  const sha = sha256File(fp);
  artifacts[name] = { bytes: st.size, sha256: sha };
  checksumLines.push(`${sha}  ${name}`);
}

fs.writeFileSync(path.join(runDir, "checksums.sha256"), `${checksumLines.join("\n")}\n`);

const tableCounts = parseTableCounts(path.join(runDir, "table-counts.tsv"));
const localRoot = meta.backup_local_dir ?? path.dirname(runDir);
const lastManifestPath = path.join(localRoot, "last-manifest.json");
const previous = readJsonMaybe(lastManifestPath);
const previousBackupSetId = previous?.backup_set_id ?? null;

const deltas = { table_counts: {}, artifacts: {}, warnings: [] };
if (previous?.table_counts) {
  for (const [table, count] of Object.entries(tableCounts)) {
    const prev = previous.table_counts[table];
    if (typeof prev === "number") {
      const diff = count - prev;
      deltas.table_counts[table] = { current: count, previous: prev, delta: diff };
      if (diff < 0) deltas.warnings.push(`Row count decreased for ${table}: ${prev} → ${count}`);
    }
  }
  for (const [file, info] of Object.entries(artifacts)) {
    const prev = previous.artifacts?.[file];
    if (prev?.bytes) {
      const diff = info.bytes - prev.bytes;
      deltas.artifacts[file] = {
        current_bytes: info.bytes,
        previous_bytes: prev.bytes,
        delta_bytes: diff,
      };
      if (diff < 0 && prev.bytes > 0) {
        const shrinkPct = ((prev.bytes - info.bytes) / prev.bytes) * 100;
        if (shrinkPct > 10) {
          deltas.warnings.push(`${file} shrank by ${shrinkPct.toFixed(1)}% vs last backup`);
        }
      }
    }
  }
} else {
  deltas.warnings.push("No previous manifest — deltas skipped (first backup).");
}

if (meta.quiesce === false) {
  deltas.warnings.push(
    "BACKUP_QUIESCE=false: uploads may not match DB rows for DocumentAttachment paths.",
  );
}

const manifest = {
  backup_set_id: backupSetId,
  status: statusArg,
  started_at: meta.started_at ?? null,
  finished_at: new Date().toISOString(),
  hostname: meta.hostname ?? null,
  quiesce: meta.quiesce !== false,
  encrypted: Boolean(meta.encrypted),
  previous_backup_set_id: previousBackupSetId,
  prisma_migration_head: meta.prisma_migration_head ?? null,
  database_size_bytes: meta.database_size_bytes ?? null,
  postgres_user: meta.postgres_user ?? "tms",
  postgres_db: meta.postgres_db ?? "tms",
  gdrive_path: meta.gdrive_path ?? null,
  duration_seconds: meta.duration_seconds ?? null,
  table_counts: tableCounts,
  artifacts,
};

fs.writeFileSync(path.join(runDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
fs.writeFileSync(path.join(runDir, "delta.json"), `${JSON.stringify(deltas, null, 2)}\n`);

const emailPayload = {
  backup_set_id: backupSetId,
  status: statusArg,
  manifest,
  deltas,
  human: {
    postgres: artifacts["postgres.dump"] || artifacts["postgres.dump.gpg"],
    uploads: artifacts["tms_uploads.tar.gz"] || artifacts["tms_uploads.tar.gz.gpg"],
    total_bytes: Object.values(artifacts).reduce((s, a) => s + a.bytes, 0),
    total_human: humanBytes(Object.values(artifacts).reduce((s, a) => s + a.bytes, 0)),
  },
};
fs.writeFileSync(path.join(runDir, "email-payload.json"), `${JSON.stringify(emailPayload, null, 2)}\n`);

console.log(JSON.stringify({ ok: true, backup_set_id: backupSetId, status: statusArg }));