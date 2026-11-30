/**
 * GET /api/studio/media/library
 * Lists media assets from Supabase Storage (primary) merged with Google Sheets MEDIA tab records.
 * Preserves all existing Google Drive records without migrating or deleting them.
 */

import { NextResponse } from "next/server";
import { listSupabaseMediaFiles, getSupabaseStorageStatus } from "@/lib/supabaseStorage";
import { getGoogleDriveStatus } from "@/lib/driveUploader";
import { callAppsScript, isBackendConfigured } from "@/lib/appsScriptClient";
import { mapMediaRows, mapNewsRows } from "@/lib/sheetMappers";
import type { MediaAsset, NewsStory } from "@/types/studio";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabaseStatus = getSupabaseStorageStatus();
  const googleDriveStatus = getGoogleDriveStatus();

  const [supabaseList, sheetsAll] = await Promise.all([
    listSupabaseMediaFiles(),
    isBackendConfigured()
      ? callAppsScript<{
          media?: Record<string, unknown>[];
          news?: Record<string, unknown>[];
        }>("all", 15000)
      : Promise.resolve({ ok: false, configured: false, data: undefined }),
  ]);

  const storiesById = new Map<string, NewsStory>();
  let sheetAssets: MediaAsset[] = [];

  if (sheetsAll.ok && sheetsAll.data) {
    const stories = mapNewsRows(sheetsAll.data.news || []);
    stories.forEach((s) => {
      if (s.id) storiesById.set(s.id, s);
    });
    sheetAssets = mapMediaRows(sheetsAll.data.media || [], storiesById);
  }

  // Index Sheet records by storagePath and imageUrl for merging
  const byPath = new Map<string, MediaAsset>();
  const byUrl = new Map<string, MediaAsset>();
  for (const item of sheetAssets) {
    if (item.storagePath) byPath.set(item.storagePath, item);
    if (item.imageUrl) byUrl.set(item.imageUrl, item);
  }

  const merged: MediaAsset[] = [];
  const seenKeys = new Set<string>();

  // 1. Add all real files from Supabase Storage, enriched with Sheet metadata if available
  for (const file of supabaseList.files) {
    const matched = byPath.get(file.storagePath) || byUrl.get(file.publicUrl);
    const sizeKb = file.fileSizeBytes
      ? `${Math.max(1, Math.round(file.fileSizeBytes / 1024))} KB`
      : matched?.fileSize || "PNG";

    const asset: MediaAsset = {
      id: matched?.id || `SB_${file.fileName}`,
      fileName: file.fileName,
      title: matched?.title || file.fileName.replace(/\.[^.]+$/, "").replace(/-/g, " "),
      category: matched?.category || file.folder.toUpperCase(),
      templateType: matched?.templateType || "editorial",
      platformFormat: matched?.platformFormat || "1080×1350 (4:5)",
      storyId: matched?.storyId || "",
      storyHeadline: matched?.storyHeadline || matched?.title || file.fileName,
      createdAt: matched?.createdAt || file.createdAt,
      fileSize: sizeKb,
      accentTone: "obsidian",
      imageUrl: file.publicUrl,
      imageSource: matched?.imageSource || "InsideTheIOM Studio",
      permissionStatus: matched?.permissionStatus || "OWNED",
      credit: matched?.credit || "InsideTheIOM",
      storagePath: file.storagePath,
      storageProvider: "SUPABASE",
      dimensions: matched?.dimensions || "1080×1350",
      uploadStatus: matched?.uploadStatus || "UPLOADED",
      mimeType: file.mimeType,
      mediaFolder: file.folder,
    };

    merged.push(asset);
    seenKeys.add(file.storagePath);
    seenKeys.add(file.publicUrl);
  }

  // 2. Append remaining Google Sheets MEDIA records (e.g. legacy Google Drive or unlinked records)
  for (const item of sheetAssets) {
    if (item.uploadStatus === "DELETED") continue;
    if (item.storagePath && seenKeys.has(item.storagePath)) continue;
    if (item.imageUrl && seenKeys.has(item.imageUrl)) continue;
    merged.push(item);
  }

  return NextResponse.json({
    ok: true,
    supabase: supabaseStatus,
    googleDrive: googleDriveStatus,
    supabaseFileCount: supabaseList.files.length,
    sheetRecordCount: sheetAssets.length,
    assets: merged,
    supabaseError: supabaseList.error || null,
  });
}
