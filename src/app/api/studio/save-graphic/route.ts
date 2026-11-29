/**
 * POST /api/studio/save-graphic
 *
 * Uploads a branded 1080×1350 PNG/JPEG directly to Google Drive
 * using a Service Account (no Apps Script DriveApp needed).
 * Also records the graphic_url in SOCIAL_POSTS via Apps Script.
 */

import { NextRequest, NextResponse } from "next/server";
import { uploadGraphicToDrive } from "@/lib/driveUploader";
import { isBackendConfigured, postToAppsScript } from "@/lib/appsScriptClient";

export const dynamic = "force-dynamic";

function getPublicOrigin(req: NextRequest): string {
  const fwdHost = req.headers.get("x-forwarded-host");
  const fwdProto = req.headers.get("x-forwarded-proto") || "https";
  if (fwdHost) return `${fwdProto}://${fwdHost}`;
  return req.nextUrl.origin;
}

export async function POST(req: NextRequest) {
  let body: { postId?: string; fileName?: string; pngDataUrl?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const postId = String(body.postId || "").trim();
  const fileName = String(body.fileName || "").trim();
  const dataUrl = String(body.pngDataUrl || "").trim();

  const isPng = dataUrl.startsWith("data:image/png;base64,");
  const isJpeg = dataUrl.startsWith("data:image/jpeg;base64,");

  if (!postId || (!isPng && !isJpeg)) {
    return NextResponse.json(
      {
        ok: false,
        error: "postId and a valid base64 PNG or JPEG data URL are required.",
      },
      { status: 400 }
    );
  }

  const mimeType: "image/png" | "image/jpeg" = isJpeg
    ? "image/jpeg"
    : "image/png";
  const ext = isJpeg ? "jpg" : "png";
  const base64Data = dataUrl.replace(/^data:image\/(?:png|jpeg);base64,/, "");
  const origin = getPublicOrigin(req);
  const resolvedFileName =
    fileName || `insidetheiom-${postId}.${ext}`;

  // ── Step 1: Upload to Google Drive via Service Account ───────────────────
  const uploadResult = await uploadGraphicToDrive({
    base64Data,
    mimeType,
    fileName: resolvedFileName,
    postId,
    origin,
  });

  if (!uploadResult.ok) {
    return NextResponse.json(
      { ok: false, error: uploadResult.error },
      { status: 502 }
    );
  }

  const { fileId, driveUrl, publicUrl } = uploadResult;

  // ── Step 2: Record graphic_url in SOCIAL_POSTS via Apps Script ───────────
  // This is best-effort — the Drive upload already succeeded.
  if (isBackendConfigured()) {
    try {
      await postToAppsScript("update_post_graphic", {
        post_id: postId,
        graphic_url: driveUrl,
        public_url: publicUrl,
      });
    } catch (err) {
      // Non-fatal: Drive upload succeeded; Sheets update can be retried.
      console.warn("[save-graphic] Sheets update failed (non-fatal):", err);
    }
  }

  return NextResponse.json({
    ok: true,
    postId,
    fileId,
    graphicUrl: publicUrl,
    driveUrl,
  });
}
