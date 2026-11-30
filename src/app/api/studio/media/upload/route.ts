/**
 * POST /api/studio/media/upload
 *
 * Primary media upload endpoint using Supabase Storage (`insidetheiom-media`).
 * - Supports `metadataOnlyRetry: true` when Supabase upload succeeded but Sheets MEDIA write failed.
 * - Saves metadata to Google Sheets MEDIA tab (and updates SOCIAL_POSTS.graphic_url if postId provided).
 * - Never attempts automatic Google Drive uploads.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  uploadToSupabaseStorage,
  validateStoragePath,
  type MediaFolderType,
} from "@/lib/supabaseStorage";
import { isBackendConfigured, postToAppsScript } from "@/lib/appsScriptClient";

export const dynamic = "force-dynamic";

interface UploadBody {
  postId?: string;
  articleId?: string;
  headline?: string;
  folder?: MediaFolderType;
  dimensions?: string;
  imageSource?: string;
  credit?: string;
  pngDataUrl?: string;
  // Metadata retry fields (when Supabase upload already succeeded)
  metadataOnlyRetry?: boolean;
  storagePath?: string;
  fileName?: string;
  publicUrl?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  mediaId?: string;
}

export async function POST(req: NextRequest) {
  let body: UploadBody;
  try {
    body = (await req.json()) as UploadBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const postId = String(body.postId || "").trim();
  const articleId = String(body.articleId || "").trim();
  const headline = String(body.headline || "InsideTheIOM Graphic").trim();
  const dimensions = String(body.dimensions || "1080×1350").trim();
  const imageSource = String(body.imageSource || "InsideTheIOM Studio").trim();
  const credit = String(body.credit || "InsideTheIOM").trim();
  const folder: MediaFolderType =
    body.folder === "uploads" || body.folder === "news-images"
      ? body.folder
      : "graphics";

  let storagePath = String(body.storagePath || "").trim();
  let fileName = String(body.fileName || "").trim();
  let publicUrl = String(body.publicUrl || "").trim();
  let mimeType = String(body.mimeType || "image/png").trim();
  let fileSizeBytes = Number(body.fileSizeBytes || 0);
  const mediaId =
    String(body.mediaId || "").trim() ||
    `MED_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (body.metadataOnlyRetry) {
    const pathCheck = validateStoragePath(storagePath);
    if (!pathCheck.valid || !publicUrl || !fileName) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "metadataOnlyRetry requires valid storagePath, fileName, and publicUrl.",
        },
        { status: 400 }
      );
    }
    storagePath = pathCheck.cleanPath;
  } else {
    const dataUrl = String(body.pngDataUrl || "").trim();
    const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
    if (!match) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "A valid base64 image data URL (PNG, JPEG, or WebP) is required.",
        },
        { status: 400 }
      );
    }

    mimeType = match[1];
    const buffer = Buffer.from(match[2], "base64");

    const uploadRes = await uploadToSupabaseStorage({
      buffer,
      mimeType,
      folder,
      headline,
      uniqueId: postId || articleId || undefined,
    });

    if (!uploadRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          supabaseUploaded: false,
          sheetsSaved: false,
          error: uploadRes.error,
        },
        { status: 502 }
      );
    }

    storagePath = uploadRes.storagePath;
    fileName = uploadRes.fileName;
    publicUrl = uploadRes.publicUrl;
    fileSizeBytes = uploadRes.fileSizeBytes;
  }

  // Save metadata to Google Sheets MEDIA tab (and SOCIAL_POSTS if postId is provided)
  let sheetsSaved = false;
  let sheetsError: string | undefined;

  if (isBackendConfigured()) {
    const mediaRes = await postToAppsScript("save_media_record", {
      media_id: mediaId,
      article_id: articleId,
      file_name: fileName,
      storage_path: storagePath,
      image_url: publicUrl,
      headline,
      dimensions,
      storage_provider: "SUPABASE",
      upload_status: "UPLOADED",
      image_source: imageSource,
      permission_status: "OWNED",
      credit,
      file_size: `${Math.max(1, Math.round(fileSizeBytes / 1024))} KB`,
      mime_type: mimeType,
    });

    if (mediaRes.ok) {
      sheetsSaved = true;
    } else {
      sheetsError = mediaRes.error || "Failed to save metadata to MEDIA tab.";
    }

    if (postId) {
      await postToAppsScript("update_post_graphic", {
        post_id: postId,
        graphic_url: publicUrl,
        public_url: publicUrl,
      }).catch(() => undefined);
    }
  } else {
    sheetsError = "Apps Script backend is not configured.";
  }

  return NextResponse.json({
    ok: sheetsSaved,
    supabaseUploaded: true,
    sheetsSaved,
    mediaId,
    storagePath,
    fileName,
    graphicUrl: publicUrl,
    publicUrl,
    mimeType,
    fileSizeBytes,
    dimensions,
    storageProvider: "SUPABASE",
    error: sheetsSaved ? undefined : sheetsError,
  });
}
