import "server-only";

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const SYSTEM_BROWSER_PATHS: string[] = [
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
  "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
];

function windowsBrowserCandidates(): string[] {
  if (process.platform !== "win32") return [];
  const paths: string[] = [];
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

function findExecutableOnPath(candidates: string[]): string | null {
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

function findMacChromeViaSpotlight(): string | null {
  if (process.platform !== "darwin") return null;
  try {
    const out = execFileSync(
      "mdfind",
      ["kMDItemCFBundleIdentifier == 'com.google.Chrome' || kMDItemCFBundleIdentifier == 'com.microsoft.edgemac'"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    );
    for (const line of out.split(/\r?\n/)) {
      const app = line.trim();
      if (!app.endsWith(".app")) continue;
      const name = app.split("/").pop()?.replace(/\.app$/, "") ?? "";
      const bin = `${app}/Contents/MacOS/${name}`;
      if (existsSync(bin)) return bin;
    }
  } catch {
    /* mdfind unavailable */
  }
  return null;
}

function firstExistingPath(paths: readonly string[]): string | null {
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    if (p && existsSync(p)) return p;
  }
  return null;
}

function resolveSystemBrowserExecutable(): string | null {
  const fromEnv = process.env.CHROME_PATH?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const staticHit = firstExistingPath([
    ...SYSTEM_BROWSER_PATHS,
    ...windowsBrowserCandidates(),
  ]);
  if (staticHit) return staticHit;

  const fromPath = findExecutableOnPath([
    "google-chrome-stable",
    "google-chrome",
    "chromium-browser",
    "chromium",
    "chrome",
    "msedge",
    "microsoft-edge",
  ]);
  if (fromPath) return fromPath;

  return findMacChromeViaSpotlight();
}

async function resolveBundledChromiumExecutable(): Promise<string | null> {
  try {
    const puppeteer = await import("puppeteer");
    const bundled = await puppeteer.default.executablePath();
    if (bundled && existsSync(bundled)) return bundled;
  } catch {
    /* puppeteer not installed or Chromium not downloaded */
  }
  return null;
}

/** Resolve Chrome/Chromium/Edge for puppeteer-core, preferring system installs. */
export function resolveBrowserExecutable(): string | null {
  return resolveSystemBrowserExecutable();
}

export function isPdfBrowserUnavailableError(message: string): boolean {
  return (
    message.includes("CHROME_PATH") ||
    message.includes("Chrome or Edge") ||
    message.includes("could not find a browser")
  );
}

async function resolveBrowserExecutableAsync(): Promise<string | null> {
  const system = resolveSystemBrowserExecutable();
  if (system) return system;
  return resolveBundledChromiumExecutable();
}

export type RenderPdfOptions = {
  format?: "A4";
  landscape?: boolean;
  marginMm?: { top?: number; right?: number; bottom?: number; left?: number };
};

/** Render HTML string to PDF bytes using puppeteer-core + Chrome/Edge/Chromium. */
export async function renderHtmlToPdf(html: string, opts: RenderPdfOptions = {}): Promise<Buffer> {
  const executablePath = await resolveBrowserExecutableAsync();
  if (!executablePath) {
    throw new Error(
      "PDF generation could not find a browser. Install Chrome or Edge, run `npm install` (bundled Chromium), or set CHROME_PATH to your browser executable."
    );
  }

  const puppeteer = await import("puppeteer-core");
  const browser = await puppeteer.default.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(async () => {
      const imgs = Array.from(document.images);
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((resolve) => {
                img.onload = () => resolve();
                img.onerror = () => resolve();
              })
        )
      );
    });
    const margin = opts.marginMm ?? { top: 4, right: 4, bottom: 4, left: 4 };
    const pdf = await page.pdf({
      format: opts.format ?? "A4",
      landscape: opts.landscape ?? false,
      printBackground: true,
      margin: {
        top: `${margin.top ?? 4}mm`,
        right: `${margin.right ?? 4}mm`,
        bottom: `${margin.bottom ?? 4}mm`,
        left: `${margin.left ?? 4}mm`,
      },
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}