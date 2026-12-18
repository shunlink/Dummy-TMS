import { writeFile, mkdir, unlink } from "fs/promises";
import path from "path";

export async function putObjectLocal(key: string, bytes: Buffer): Promise<{ url: string }> {
  const fullPath = path.join(process.cwd(), "public", "uploads", key);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, bytes);
  return { url: `/files/${key}` };
}

export async function removeObjectLocal(url: string): Promise<void> {
  if (url.startsWith("http")) return;
  try {
    const rel = url.replace(/^\/(files|uploads)\//, "");
    const fullPath = path.join(process.cwd(), "public", "uploads", rel);
    await unlink(fullPath);
  } catch {
    // already gone
  }
}