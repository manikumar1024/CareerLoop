import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getEnv } from "@/lib/env";

export type StorageCategory = "credentials" | "resumes";

const ALLOWED_EXTENSIONS: Record<string, string[]> = {
  credentials: [".pdf", ".png", ".jpg", ".jpeg", ".webp"],
  resumes: [".pdf", ".txt"],
};

const ALLOWED_MIME_TYPES: Record<string, string[]> = {
  credentials: [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
  ],
  resumes: ["application/pdf", "text/plain"],
};

export function validateMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 4) return false;
  switch (ext) {
    case ".pdf":
      return buffer.subarray(0, 4).toString("ascii") === "%PDF";
    case ".png":
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case ".jpg":
    case ".jpeg":
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case ".webp":
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
        buffer.subarray(8, 12).toString("ascii") === "WEBP"
      );
    case ".txt":
      // Reject binary null bytes in plain text resumes
      return !buffer.includes(0x00);
    default:
      return false;
  }
}

export function sanitizeFileName(name: string): string {
  const base = path.basename(name || "document");
  return base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "document";
}

export function resolveSafeStoragePath(storageKey: string): string {
  const env = getEnv();
  const baseDir = env.RESOLVED_FILE_STORAGE_DIR;
  const normalizedKey = storageKey.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalizedKey.includes("..")) {
    throw new Error("Invalid storage key: path traversal detected.");
  }
  const resolved = path.resolve(baseDir, normalizedKey);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid storage key: escapes storage root.");
  }
  return resolved;
}

export async function savePrivateFile(
  file: File,
  category: StorageCategory,
  maxBytes = 10 * 1024 * 1024
): Promise<{
  storageKey: string;
  fileName: string;
  mimeType: string;
  size: number;
}> {
  if (!file || file.size === 0) {
    throw new Error("File is empty.");
  }
  if (file.size > maxBytes) {
    throw new Error(`File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))}MB.`);
  }

  const safeName = sanitizeFileName(file.name);
  const ext = path.extname(safeName).toLowerCase();
  const allowedExts = ALLOWED_EXTENSIONS[category];
  if (!allowedExts.includes(ext)) {
    throw new Error(`Unsupported file extension '${ext}'. Allowed: ${allowedExts.join(", ")}`);
  }

  const allowedMimes = ALLOWED_MIME_TYPES[category];
  if (file.type && !allowedMimes.includes(file.type)) {
    throw new Error(`Unsupported MIME type '${file.type}'.`);
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (!validateMagicBytes(buffer, ext)) {
    throw new Error("File content does not match its declared format.");
  }

  const storageKey = `${category}/${crypto.randomUUID()}${ext}`;
  const fullPath = resolveSafeStoragePath(storageKey);

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);

  return {
    storageKey,
    fileName: safeName,
    mimeType: file.type || (ext === ".pdf" ? "application/pdf" : "application/octet-stream"),
    size: buffer.length,
  };
}

export async function readPrivateFile(storageKey: string): Promise<Buffer> {
  const fullPath = resolveSafeStoragePath(storageKey);
  return fs.readFile(fullPath);
}

export async function deletePrivateFile(storageKey: string): Promise<void> {
  try {
    const fullPath = resolveSafeStoragePath(storageKey);
    await fs.unlink(fullPath);
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw err;
    }
  }
}

export async function cleanupOrphanFiles(
  category: StorageCategory,
  activeStorageKeys: Set<string>
): Promise<{ deletedCount: number }> {
  const env = getEnv();
  const dir = path.join(env.RESOLVED_FILE_STORAGE_DIR, category);
  let deletedCount = 0;
  try {
    const entries = await fs.readdir(dir);
    for (const entry of entries) {
      const key = `${category}/${entry}`;
      if (!activeStorageKeys.has(key)) {
        await deletePrivateFile(key);
        deletedCount++;
      }
    }
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      throw err;
    }
  }
  return { deletedCount };
}
