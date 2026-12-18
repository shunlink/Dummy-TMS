import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const SYSTEM_BROWSER_PATHS = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
  "/usr/lib/chromium/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
];

function windowsBrowserCandidates() {
  if (process.platform !== "win32") return [];
  const paths = [];
  const local = process.env.LOCALAPPDATA;
  const programFiles = process.env.ProgramFiles;
  const programFilesX86 = process.env["ProgramFiles(x86)"];
  if (local) {
    paths.push(
      `${local}\\Google\\Chrome\\Application\\chrome.exe`,
      `${local}\\Microsoft\\Edge\\Application\\msedge.exe`
    );
  }
  if (programFiles) {
    paths.push(
      `${programFiles}\\Google\\Chrome\\Application\\chrome.exe`,
      `${programFiles}\\Microsoft\\Edge\\Application\\msedge.exe`
    );
  }
  if (programFilesX86) {
    paths.push(
      `${programFilesX86}\\Google\\Chrome\\Application\\chrome.exe`,
      `${programFilesX86}\\Microsoft\\Edge\\Application\\msedge.exe`
    );
  }
  return paths;
}

function findExecutableOnPath(candidates) {
  const isWin = process.platform === "win32";
  const cmd = isWin ? "where" : "which";
  for (const name of candidates) {
    try {
      const out = execFileSync(cmd, [name], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      const first = out.split(/\r?\n/).find(Boolean)?.trim();
      if (first && existsSync(first)) return first;
    } catch {
      /* not on PATH */
    }
  }
  return null;
}

function firstExistingPath(paths) {
  for (const p of paths) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

export function resolveSystemChromeExecutable() {
  const fromEnv = process.env.CHROME_PATH?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const staticHit = firstExistingPath([...SYSTEM_BROWSER_PATHS, ...windowsBrowserCandidates()]);
  if (staticHit) return staticHit;
  return findExecutableOnPath([
    "google-chrome-stable",
    "google-chrome",
    "chromium-browser",
    "chromium",
    "chrome",
    "msedge",
    "microsoft-edge",
  ]);
}

export async function resolveChromeExecutable() {
  const system = resolveSystemChromeExecutable();
  if (system) return system;
  try {
    const puppeteer = await import("puppeteer");
    const bundled = await puppeteer.default.executablePath();
    if (bundled && existsSync(bundled)) return bundled;
  } catch {
    /* optional */
  }
  return null;
}