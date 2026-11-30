/**
 * GET /api/studio/storage/status
 * Reports status of Supabase Storage (primary) and Google Drive (optional secondary).
 * Protected by dashboard session middleware.
 */

import { NextResponse } from "next/server";
import { getSupabaseStorageStatus } from "@/lib/supabaseStorage";
import { getGoogleDriveStatus } from "@/lib/driveUploader";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    primaryProvider: "SUPABASE",
    supabase: getSupabaseStorageStatus(),
    googleDrive: getGoogleDriveStatus(),
  });
}
