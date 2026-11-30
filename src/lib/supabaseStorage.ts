/**
 * supabaseStorage.ts
 * Server-only Supabase Storage integration for InsideTheIOM Studio.
 *
 * - Uses SUPABASE_SERVICE_ROLE_KEY exclusively on the server (never exposed to client).
 * - Dedicated bucket: `insidetheiom-media`
 * - Folder hierarchy:
 *     graphics/YYYY/MM/<slug>-<YYYY-MM-DD>-<uid>.<ext>
 *     uploads/YYYY/MM/<slug>-<YYYY-MM-DD>-<uid>.<ext>
 *     news-images/YYYY/MM/<slug>-<YYYY-MM-DD>-<uid>.<ext>
 */

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "crypto";

export const SUPABASE_MEDIA_BUCKET = "insidetheiom-media";
export const MAX_MEDIA_BYTES = 15 * 1024 * 1024; // 15 MB

export type MediaFolderType = "graphics" | "uploads" | "news-images";

const ALLOWED_FOLDERS = new Set<MediaFolderType>([
  "graphics",
  "uploads",
  "news-images",
]);

const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

export interface SupabaseStorageStatus {
  configured: boolean;
  bucket: string;
  urlConfigured: boolean;
  serviceRoleConfigured: boolean;
  anonKeyConfigured: boolean;
  statusText: string;
}

export interface SupabaseUploadResult {
  ok: true;
  storagePath: string;
  fileName: string;
  publicUrl: string;
  mimeType: string;
  fileSizeBytes: number;
  contentHash: string;
  createdAt: string;
  deduplicated?: boolean;
}

export interface SupabaseUploadError {
  ok: false;
  error: string;
}

export interface SupabaseStoredFile {
  storagePath: string;
  fileName: string;
  folder: MediaFolderType;
  publicUrl: string;
  mimeType: string;
  fileSizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return Boolean(url && serviceKey);
}

export function getSupabaseStorageStatus(): SupabaseStorageStatus {
  const urlConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim());
  const serviceRoleConfigured = Boolean(
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
  const anonKeyConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
  const configured = urlConfigured && serviceRoleConfigured;

  return {
    configured,
    bucket: SUPABASE_MEDIA_BUCKET,
    urlConfigured,
    serviceRoleConfigured,
    anonKeyConfigured,
    statusText: configured
      ? `Connected (${SUPABASE_MEDIA_BUCKET})`
      : "Not configured — Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY",
  };
}

function getAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) {
    throw new Error(
      "Supabase Storage is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
    );
  }
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function validateStoragePath(storagePath: string): {
  valid: boolean;
  cleanPath: string;
  folder?: MediaFolderType;
  error?: string;
} {
  const clean = String(storagePath || "").trim().replace(/^\/+/, "");
  if (!clean || clean.includes("..") || clean.includes("\\")) {
    return { valid: false, cleanPath: clean, error: "Invalid storage path." };
  }
  const topFolder = clean.split("/")[0] as MediaFolderType;
  if (!ALLOWED_FOLDERS.has(topFolder)) {
    return {
      valid: false,
      cleanPath: clean,
      error: "Storage path must start with graphics/, uploads/, or news-images/.",
    };
  }
  if (!/^[a-zA-Z0-9/_\-.]+$/.test(clean)) {
    return {
      valid: false,
      cleanPath: clean,
      error: "Storage path contains unsupported characters.",
    };
  }
  return { valid: true, cleanPath: clean, folder: topFolder };
}

function slugifyHeadline(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "insidetheiom-media";
}

export function buildStoragePath(params: {
  folder: MediaFolderType;
  headline?: string;
  mimeType: string;
  uniqueId?: string;
  date?: Date;
}): { storagePath: string; fileName: string } {
  const folder = ALLOWED_FOLDERS.has(params.folder) ? params.folder : "graphics";
  const now = params.date ?? new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const ext =
    params.mimeType === "image/jpeg"
      ? "jpg"
      : params.mimeType === "image/webp"
        ? "webp"
        : "png";

  const slug = slugifyHeadline(params.headline || "graphic");
  const uid = (params.uniqueId || randomBytes(4).toString("hex"))
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, 16);

  const fileName = `${slug}-${yyyy}-${mm}-${dd}-${uid}.${ext}`;
  const storagePath = `${folder}/${yyyy}/${mm}/${fileName}`;
  return { storagePath, fileName };
}

export function validateImagePayload(
  buffer: Buffer,
  mimeType: string
): { valid: boolean; error?: string } {
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return {
      valid: false,
      error: `Unsupported MIME type "${mimeType}". Allowed: image/png, image/jpeg, image/webp.`,
    };
  }
  if (!buffer || buffer.byteLength === 0) {
    return { valid: false, error: "Image payload is empty." };
  }
  if (buffer.byteLength > MAX_MEDIA_BYTES) {
    return {
      valid: false,
      error: `File exceeds maximum allowed size (${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB).`,
    };
  }
  // Verify magic bytes for PNG / JPEG / WebP
  if (mimeType === "image/png") {
    const isPng =
      buffer.byteLength >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;
    if (!isPng) {
      return { valid: false, error: "Payload does not match PNG file signature." };
    }
  } else if (mimeType === "image/jpeg") {
    const isJpeg =
      buffer.byteLength >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff;
    if (!isJpeg) {
      return { valid: false, error: "Payload does not match JPEG file signature." };
    }
  }
  return { valid: true };
}

export async function uploadToSupabaseStorage(params: {
  buffer: Buffer;
  mimeType: string;
  folder: MediaFolderType;
  headline: string;
  uniqueId?: string;
}): Promise<SupabaseUploadResult | SupabaseUploadError> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      error:
        "Supabase Storage is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    };
  }

  const validation = validateImagePayload(params.buffer, params.mimeType);
  if (!validation.valid) {
    return { ok: false, error: validation.error || "Invalid image." };
  }

  const contentHash = createHash("sha256")
    .update(params.buffer)
    .digest("hex")
    .slice(0, 12);

  const { storagePath, fileName } = buildStoragePath({
    folder: params.folder,
    headline: params.headline,
    mimeType: params.mimeType,
    uniqueId: params.uniqueId || contentHash.slice(0, 8),
  });

  const pathCheck = validateStoragePath(storagePath);
  if (!pathCheck.valid) {
    return { ok: false, error: pathCheck.error || "Invalid storage path." };
  }

  try {
    const supabase = getAdminClient();

    const { data, error } = await supabase.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .upload(storagePath, params.buffer, {
        contentType: params.mimeType,
        cacheControl: "31536000",
        upsert: false,
      });

    if (error) {
      // If file with same hash-based path already exists, treat as deduplicated if readable
      if (
        error.message?.toLowerCase().includes("already exists") ||
        (error as { statusCode?: string }).statusCode === "409"
      ) {
        const { data: pubData } = supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .getPublicUrl(storagePath);
        return {
          ok: true,
          storagePath,
          fileName,
          publicUrl: pubData.publicUrl,
          mimeType: params.mimeType,
          fileSizeBytes: params.buffer.byteLength,
          contentHash,
          createdAt: new Date().toISOString(),
          deduplicated: true,
        };
      }
      return {
        ok: false,
        error: `Supabase Storage upload failed: ${error.message}`,
      };
    }

    const uploadedPath = data?.path || storagePath;
    const { data: pubData } = supabase.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .getPublicUrl(uploadedPath);

    const publicUrl = pubData.publicUrl;

    // Verify that the uploaded file actually exists in Supabase Storage
    const dir = uploadedPath.split("/").slice(0, -1).join("/");
    const { data: listed, error: listErr } = await supabase.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .list(dir, { search: fileName, limit: 5 });

    if (listErr || !listed || !listed.some((item) => item.name === fileName)) {
      return {
        ok: false,
        error:
          "Upload verification failed: file could not be confirmed in Supabase Storage.",
      };
    }

    return {
      ok: true,
      storagePath: uploadedPath,
      fileName,
      publicUrl,
      mimeType: params.mimeType,
      fileSizeBytes: params.buffer.byteLength,
      contentHash,
      createdAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Unexpected error uploading to Supabase Storage.",
    };
  }
}

async function listFolderRecursive(
  supabase: SupabaseClient,
  prefix: string,
  rootFolder: MediaFolderType,
  out: SupabaseStoredFile[]
): Promise<void> {
  const { data, error } = await supabase.storage
    .from(SUPABASE_MEDIA_BUCKET)
    .list(prefix, {
      limit: 100,
      sortBy: { column: "created_at", order: "desc" },
    });

  if (error || !data) return;

  for (const entry of data) {
    if (!entry.name || entry.name === ".emptyFolderPlaceholder") continue;
    const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    // In Supabase Storage, folders have id === null or metadata === null
    if (entry.id === null || entry.metadata === null) {
      await listFolderRecursive(supabase, fullPath, rootFolder, out);
    } else {
      const { data: pubData } = supabase.storage
        .from(SUPABASE_MEDIA_BUCKET)
        .getPublicUrl(fullPath);

      const meta = (entry.metadata || {}) as {
        size?: number;
        mimetype?: string;
      };

      out.push({
        storagePath: fullPath,
        fileName: entry.name,
        folder: rootFolder,
        publicUrl: pubData.publicUrl,
        mimeType: meta.mimetype || "image/png",
        fileSizeBytes: Number(meta.size || 0),
        createdAt: entry.created_at || new Date().toISOString(),
        updatedAt: entry.updated_at || entry.created_at || new Date().toISOString(),
      });
    }
  }
}

export async function listSupabaseMediaFiles(): Promise<{
  ok: boolean;
  configured: boolean;
  files: SupabaseStoredFile[];
  error?: string;
}> {
  if (!isSupabaseConfigured()) {
    return { ok: true, configured: false, files: [] };
  }

  try {
    const supabase = getAdminClient();
    const files: SupabaseStoredFile[] = [];

    for (const folder of ["graphics", "uploads", "news-images"] as const) {
      await listFolderRecursive(supabase, folder, folder, files);
    }

    files.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    return { ok: true, configured: true, files };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      files: [],
      error:
        err instanceof Error
          ? err.message
          : "Failed to list Supabase Storage files.",
    };
  }
}

export async function deleteFromSupabaseStorage(
  storagePath: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: "Supabase Storage is not configured." };
  }

  const check = validateStoragePath(storagePath);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  try {
    const supabase = getAdminClient();
    const { error } = await supabase.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .remove([check.cleanPath]);

    if (error) {
      return { ok: false, error: `Supabase delete failed: ${error.message}` };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "Failed to delete file from Supabase Storage.",
    };
  }
}
