/**
 * Email nightly backup report to BACKUP_NOTIFY_EMAILS (comma-separated).
 *
 * docker compose exec app npx tsx scripts/backup/send-backup-report.ts \
 *   --status=ok --run-dir=/path/to/backup_set
 */
import fs from "node:fs";
import path from "node:path";

import { sendResendEmail } from "@/lib/email/resend";

function parseArgs() {
  const out: Record<string, string> = {};
  for (const arg of process.argv.slice(2)) {
    const m = arg.match(/^--([^=]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

function parseNotifyList(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(/[,;\s]+/)
    .map((e) => e.trim())
    .filter(Boolean);
}

function humanBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MiB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GiB`;
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function main() {
  const args = parseArgs();
  const runDir = args["run-dir"];
  const status = args.status === "ok" ? "ok" : "fail";
  const extraMsg = args.message ?? "";

  const recipients = parseNotifyList(process.env.BACKUP_NOTIFY_EMAILS);
  if (recipients.length === 0) {
    console.error("BACKUP_NOTIFY_EMAILS is empty — no email sent");
    process.exit(status === "ok" ? 0 : 1);
  }

  let payload: {
    backup_set_id?: string;
    manifest?: Record<string, unknown>;
    deltas?: {
      table_counts?: Record<string, { current: number; previous: number; delta: number }>;
      artifacts?: Record<string, { current_bytes: number; previous_bytes: number; delta_bytes: number }>;
      warnings?: string[];
    };
    human?: { total_human?: string };
  } = {};

  if (runDir && fs.existsSync(path.join(runDir, "email-payload.json"))) {
    payload = JSON.parse(fs.readFileSync(path.join(runDir, "email-payload.json"), "utf8"));
  } else if (runDir && fs.existsSync(path.join(runDir, "manifest.json"))) {
    payload.manifest = JSON.parse(fs.readFileSync(path.join(runDir, "manifest.json"), "utf8"));
    const deltaPath = path.join(runDir, "delta.json");
    if (fs.existsSync(deltaPath)) {
      payload.deltas = JSON.parse(fs.readFileSync(deltaPath, "utf8"));
    }
  }

  const manifest = payload.manifest as Record<string, unknown> | undefined;
  const setId = payload.backup_set_id ?? (manifest?.backup_set_id as string) ?? "unknown";
  const manifestStatus = (manifest?.status as string) ?? "unknown";

  const ok =
    status === "ok" &&
    (manifestStatus === "uploaded_verified" || manifestStatus === "upload_skipped");

  const subject = ok
    ? `[TMS Backup] Success — ${setId}`
    : `[TMS Backup] FAILED — ${setId}`;

  const warnings = payload.deltas?.warnings ?? [];
  const tableRows = Object.entries(payload.deltas?.table_counts ?? {}).map(
    ([table, d]) =>
      `<tr><td>${escapeHtml(table)}</td><td>${d.current}</td><td>${d.previous}</td><td>${d.delta >= 0 ? "+" : ""}${d.delta}</td></tr>`,
  );

  const art = manifest?.artifacts as Record<string, { bytes: number }> | undefined;
  const fileLines = art
    ? Object.entries(art)
        .map(([name, info]) => `<li>${escapeHtml(name)}: ${humanBytes(info.bytes)}</li>`)
        .join("")
    : "";

  const html = ok
    ? `<h2>TMS nightly backup succeeded</h2>
<p><strong>Backup set:</strong> ${escapeHtml(setId)}</p>
<p><strong>Status:</strong> ${escapeHtml(manifestStatus)}</p>
<p><strong>Duration:</strong> ${manifest?.duration_seconds ?? "?"}s · <strong>Host:</strong> ${escapeHtml(String(manifest?.hostname ?? ""))}</p>
<p><strong>Drive path:</strong> ${escapeHtml(String(manifest?.gdrive_path ?? ""))}</p>
<p><strong>Quiesce:</strong> ${manifest?.quiesce ? "yes" : "no"}</p>
<h3>Files</h3><ul>${fileLines}</ul>
${tableRows.length ? `<h3>Table counts (delta vs last backup)</h3><table border="1" cellpadding="4"><tr><th>Table</th><th>Now</th><th>Prev</th><th>Δ</th></tr>${tableRows.join("")}</table>` : ""}
${warnings.length ? `<h3>Warnings</h3><ul>${warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join("")}</ul>` : ""}`
    : `<h2>TMS nightly backup failed</h2>
<p><strong>Backup set:</strong> ${escapeHtml(setId)}</p>
<p><strong>Manifest status:</strong> ${escapeHtml(manifestStatus)}</p>
<p>${escapeHtml(extraMsg || "See server log /var/log/tms-backup.log")}</p>
${warnings.length ? `<h3>Warnings</h3><ul>${warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join("")}</ul>` : ""}`;

  const text = ok
    ? `TMS backup success: ${setId}\nStatus: ${manifestStatus}\n${payload.human?.total_human ?? ""}\n`
    : `TMS backup FAILED: ${setId}\n${extraMsg}\n`;

  const result = await sendResendEmail({
    to: recipients,
    subject,
    html,
    text,
  });

  if (!result.ok) {
    console.error(result.detail);
    process.exit(1);
  }
  console.log(result.detail);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});