/**
 * POST /api/studio/save-graphic
 *
 * Uploads a branded 1080×1350 PNG/JPEG to Supabase Storage (`insidetheiom-media`)
 * as the primary storage provider, then records the URL in SOCIAL_POSTS and MEDIA
 * via Apps Script.
 *
 * Does NOT attempt automatic Google Drive uploads (Drive is preserved as an optional
 * secondary provider when configured manually).
 */

import { NextRequest, NextResponse } from "next/server";
import { uploadToSupabaseStorage } from "@/lib/supabaseStorage";
import { isBackendConfigured, postToAppsScript } from "@/lib/appsScriptClient";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: {
    postId?: string;
    articleId?: string;
    headline?: string;
    fileName?: string;
    pngDataUrl?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const postId = String(body.postId || "").trim();
  const articleId = String(body.articleId || "").trim();
  const headline = String(body.headline || postId || "InsideTheIOM Graphic").trim();
  const dataUrl = String(body.pngDataUrl || "").trim();

  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
  if (!postId || !match) {
    return NextResponse.json(
      {
        ok: false,
        error: "postId and a valid base64 PNG or JPEG data URL are required.",
      },
      { status: 400 }
    );
  }

  const mimeType = match[1];
  const buffer = Buffer.from(match[2], "base64");

  // ── Step 1: Upload to Supabase Storage (Primary Provider) ────────────────
  const uploadResult = await uploadToSupabaseStorage({
    buffer,
    mimeType,
    folder: "graphics",
    headline,
    uniqueId: postId,
  });

  if (!uploadResult.ok) {
    return NextResponse.json(
      { ok: false, error: uploadResult.error },
      { status: 502 }
    );
  }

  const { storagePath, fileName, publicUrl, fileSizeBytes } = uploadResult;
  const mediaId = `MED_${postId}`;

  // ── Step 2: Record graphic_url in SOCIAL_POSTS & MEDIA tab via Apps Script ─
  let sheetsSaved = false;
  if (isBackendConfigured()) {
    try {
      await postToAppsScript("update_post_graphic", {
        post_id: postId,
        graphic_url: publicUrl,
        public_url: publicUrl,
      });
      const mediaRes = await postToAppsScript("save_media_record", {
        media_id: mediaId,
        article_id: articleId,
        file_name: fileName,
        storage_path: storagePath,
        image_url: publicUrl,
        headline,
        dimensions: "1080×1350",
        storage_provider: "SUPABASE",
        upload_status: "UPLOADED",
        image_source: "InsideTheIOM Studio",
        permission_status: "OWNED",
        credit: "InsideTheIOM",
        file_size: `${Math.max(1, Math.round(fileSizeBytes / 1024))} KB`,
        mime_type: mimeType,
      });
      sheetsSaved = mediaRes.ok;
    } catch (err) {
      console.warn("[save-graphic] Sheets update failed (non-fatal):", err);
    }
  }

  return NextResponse.json({
    ok: true,
    postId,
    mediaId,
    storagePath,
    fileName,
    graphicUrl: publicUrl,
    publicUrl,
    storageProvider: "SUPABASE",
    sheetsSaved,
  });
}
