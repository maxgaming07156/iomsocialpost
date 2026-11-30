/**
 * DELETE /api/studio/media/delete
 * Deletes a file from Supabase Storage (`insidetheiom-media`) and marks/deletes its MEDIA record in Google Sheets.
 * Protected by dashboard session middleware.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  deleteFromSupabaseStorage,
  validateStoragePath,
} from "@/lib/supabaseStorage";
import { isBackendConfigured, postToAppsScript } from "@/lib/appsScriptClient";

export const dynamic = "force-dynamic";

async function handleDelete(req: NextRequest) {
  let body: { storagePath?: string; mediaId?: string };
  try {
    body = (await req.json()) as { storagePath?: string; mediaId?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const storagePath = String(body.storagePath || "").trim();
  const mediaId = String(body.mediaId || "").trim();

  if (!storagePath) {
    return NextResponse.json(
      { ok: false, error: "storagePath is required to delete from Supabase Storage." },
      { status: 400 }
    );
  }

  const check = validateStoragePath(storagePath);
  if (!check.valid) {
    return NextResponse.json(
      { ok: false, error: check.error },
      { status: 400 }
    );
  }

  const delRes = await deleteFromSupabaseStorage(check.cleanPath);
  if (!delRes.ok) {
    return NextResponse.json(
      { ok: false, error: delRes.error || "Failed to delete from Supabase." },
      { status: 502 }
    );
  }

  let sheetsUpdated = false;
  if (isBackendConfigured() && (mediaId || check.cleanPath)) {
    const sheetRes = await postToAppsScript("delete_media_record", {
      media_id: mediaId,
      storage_path: check.cleanPath,
    });
    sheetsUpdated = sheetRes.ok;
  }

  return NextResponse.json({
    ok: true,
    deletedPath: check.cleanPath,
    sheetsUpdated,
  });
}

export async function DELETE(req: NextRequest) {
  return handleDelete(req);
}

export async function POST(req: NextRequest) {
  return handleDelete(req);
}
