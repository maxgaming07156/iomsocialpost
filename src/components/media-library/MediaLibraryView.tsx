"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  FolderOpen,
  Eye,
  Download,
  Copy,
  Trash2,
  ExternalLink,
  RefreshCw,
  HardDrive,
  Database,
  AlertTriangle,
  CheckCircle2,
  Newspaper,
} from "lucide-react";
import { useStudio } from "@/context/StudioContext";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { GraphicCanvas } from "@/components/graphics-studio/GraphicCanvas";
import { MediaAsset } from "@/types/studio";

interface StorageStatusState {
  supabase: {
    configured: boolean;
    bucket: string;
    statusText: string;
  };
  googleDrive: {
    configured: boolean;
    statusText: string;
  };
}

export function MediaLibraryView() {
  const { mode, mediaAssets, stories, notify, refreshData } = useStudio();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("all");
  const [providerFilter, setProviderFilter] = useState<string>("all");

  const [libraryAssets, setLibraryAssets] = useState<MediaAsset[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(true);
  const [storageStatus, setStorageStatus] = useState<StorageStatusState | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaAsset | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadLibrary = useCallback(async () => {
    setIsLoadingLibrary(true);
    setLibraryError(null);
    try {
      const res = await fetch("/api/studio/media/library", {
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        ok?: boolean;
        assets?: MediaAsset[];
        supabase?: StorageStatusState["supabase"];
        googleDrive?: StorageStatusState["googleDrive"];
        supabaseError?: string | null;
      };
      if (json.supabase && json.googleDrive) {
        setStorageStatus({
          supabase: json.supabase,
          googleDrive: json.googleDrive,
        });
      }
      if (Array.isArray(json.assets)) {
        setLibraryAssets(json.assets);
      }
      if (json.supabaseError) {
        setLibraryError(json.supabaseError);
      }
    } catch (err) {
      setLibraryError(
        err instanceof Error ? err.message : "Failed to load Media Library."
      );
    } finally {
      setIsLoadingLibrary(false);
    }
  }, []);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  // Combine live library assets with context fallback if library hasn't returned anything in demo mode
  const allAssets = useMemo(() => {
    if (libraryAssets.length > 0) return libraryAssets;
    if (mode === "demo") return mediaAssets;
    return libraryAssets;
  }, [libraryAssets, mediaAssets, mode]);

  const filteredAssets = useMemo(() => {
    const now = Date.now();
    return allAssets.filter((asset) => {
      const q = search.trim().toLowerCase();
      const matchesSearch =
        q === "" ||
        asset.fileName.toLowerCase().includes(q) ||
        asset.title.toLowerCase().includes(q) ||
        asset.storyHeadline.toLowerCase().includes(q) ||
        (asset.storagePath || "").toLowerCase().includes(q);

      const folder = asset.mediaFolder || "graphics";
      const matchesType = typeFilter === "all" || folder === typeFilter;

      const provider = asset.storageProvider || "SHEET";
      const matchesProvider =
        providerFilter === "all" || provider === providerFilter;

      let matchesDate = true;
      if (dateFilter !== "all" && asset.createdAt) {
        const createdMs = new Date(asset.createdAt).getTime();
        if (!Number.isNaN(createdMs)) {
          const ageDays = (now - createdMs) / (1000 * 60 * 60 * 24);
          if (dateFilter === "today") matchesDate = ageDays <= 1;
          else if (dateFilter === "7d") matchesDate = ageDays <= 7;
          else if (dateFilter === "30d") matchesDate = ageDays <= 30;
        }
      }

      return matchesSearch && matchesType && matchesProvider && matchesDate;
    });
  }, [allAssets, search, typeFilter, providerFilter, dateFilter]);

  const linkedStory = previewAsset
    ? stories.find((s) => s.id === previewAsset.storyId)
    : undefined;

  const handleCopyUrl = async (url?: string) => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      notify("Image URL copied", "Ready to paste into Buffer or social drafts.");
    } catch {
      notify("Copy failed", "Please copy the URL manually from the preview modal.");
    }
  };

  const handleDownload = async (asset: MediaAsset) => {
    if (!asset.imageUrl) return;
    try {
      const res = await fetch(asset.imageUrl);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = asset.fileName || "insidetheiom-graphic.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
    } catch {
      window.open(asset.imageUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?.storagePath) return;
    setIsDeleting(true);
    try {
      const res = await fetch("/api/studio/media/delete", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storagePath: deleteTarget.storagePath,
          mediaId: deleteTarget.id,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Delete failed.");
      }
      notify("Media file deleted", `Removed ${deleteTarget.fileName} from Supabase Storage.`);
      setDeleteTarget(null);
      if (previewAsset?.id === deleteTarget.id) setPreviewAsset(null);
      await Promise.all([loadLibrary(), refreshData()]);
    } catch (err) {
      notify(
        "Delete failed",
        err instanceof Error ? err.message : "Could not delete file."
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Media Library"
        breadcrumb="Media Library"
        description="Browse, preview, download, and manage generated 1080 × 1350 graphics stored in Supabase Storage (insidetheiom-media) alongside Google Sheets MEDIA records."
        action={
          <button
            type="button"
            onClick={loadLibrary}
            disabled={isLoadingLibrary}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoadingLibrary ? "animate-spin" : ""}`} />
            Refresh Media
          </button>
        }
      />

      {/* Storage Providers Status Banner */}
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Database className="h-4 w-4 text-zinc-900" />
            <div>
              <p className="text-xs font-semibold text-zinc-950">
                Supabase Storage (Primary)
              </p>
              <p className="text-[11px] text-zinc-500">
                Bucket: <code className="font-mono">insidetheiom-media</code>
              </p>
            </div>
          </div>
          {storageStatus?.supabase.configured ? (
            <Badge variant="success">
              <CheckCircle2 className="h-3 w-3" />
              Connected
            </Badge>
          ) : (
            <Badge variant="warning">
              <AlertTriangle className="h-3 w-3" />
              Not Configured
            </Badge>
          )}
        </div>

        <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-3">
          <div className="flex items-center gap-2.5">
            <HardDrive className="h-4 w-4 text-zinc-400" />
            <div>
              <p className="text-xs font-semibold text-zinc-950">Google Drive</p>
              <p className="text-[11px] text-zinc-500">
                Optional secondary storage (preserved)
              </p>
            </div>
          </div>
          <Badge variant={storageStatus?.googleDrive.configured ? "success" : "muted"}>
            {storageStatus?.googleDrive.statusText || "Unavailable — Not configured"}
          </Badge>
        </div>
      </div>

      {libraryError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {libraryError}
        </div>
      )}

      {/* Search & Filters */}
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-3.5 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by headline, filename, or storage path..."
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2 pl-9 pr-3 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by media type"
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-800 focus:border-zinc-950 focus:outline-none"
          >
            <option value="all">All Media Types</option>
            <option value="graphics">Generated Graphics</option>
            <option value="uploads">Manual Uploads</option>
            <option value="news-images">News Images</option>
          </select>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by date"
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-800 focus:border-zinc-950 focus:outline-none"
          >
            <option value="all">All Dates</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>

          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            aria-label="Filter by storage provider"
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-800 focus:border-zinc-950 focus:outline-none"
          >
            <option value="all">All Providers</option>
            <option value="SUPABASE">Supabase Storage</option>
            <option value="GOOGLE_DRIVE">Google Drive (Legacy)</option>
          </select>
        </div>
      </div>

      {filteredAssets.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title={
            isLoadingLibrary
              ? "Loading Media Library..."
              : allAssets.length === 0
                ? "No saved media yet"
                : "No media assets match your filters"
          }
          description={
            isLoadingLibrary
              ? "Fetching stored files from Supabase Storage and Google Sheets MEDIA."
              : allAssets.length === 0
                ? "Generate a 1080 × 1350 graphic in Graphics Studio and click Save to Media Library."
                : "Try clearing your search query or date/type filters."
          }
          action={
            allAssets.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setTypeFilter("all");
                  setDateFilter("all");
                  setProviderFilter("all");
                }}
                className="rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
              >
                Reset Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredAssets.map((asset) => {
            const isSupabase = asset.storageProvider === "SUPABASE";
            return (
              <div
                key={`${asset.id}-${asset.storagePath || asset.fileName}`}
                className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xs transition hover:border-zinc-300"
              >
                {asset.imageUrl ? (
                  <div className="relative aspect-[4/5] max-h-72 overflow-hidden bg-zinc-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={asset.imageUrl}
                      alt={asset.title}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute left-3 top-3 flex gap-1.5">
                      <Badge variant={isSupabase ? "dark" : "outline"}>
                        {asset.storageProvider || "SHEET"}
                      </Badge>
                      {asset.dimensions && (
                        <Badge variant="outline" className="bg-white/90">
                          {asset.dimensions}
                        </Badge>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewAsset(asset)}
                      className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-zinc-900 opacity-0 shadow-xs transition group-hover:opacity-100"
                    >
                      <Eye className="h-3 w-3" />
                      Preview
                    </button>
                  </div>
                ) : (
                  <div className="relative flex aspect-[4/3] flex-col justify-between bg-zinc-950 p-5 text-white">
                    <div className="flex items-center justify-between">
                      <span className="border-l-2 border-[#C81E1E] pl-2 text-[10px] font-semibold uppercase tracking-widest opacity-80">
                        InsideTheIOM · {asset.category}
                      </span>
                      <Badge variant="dark" className="text-[10px]">
                        {asset.platformFormat}
                      </Badge>
                    </div>
                    <div>
                      <p className="text-base font-bold leading-snug tracking-tight">
                        {asset.title}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <p className="truncate font-mono text-[11px] font-semibold text-zinc-900">
                      {asset.fileName}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-zinc-600">
                      {asset.storyHeadline}
                    </p>
                    {asset.storagePath && (
                      <p className="mt-1 truncate font-mono text-[10px] text-zinc-400">
                        {asset.storagePath}
                      </p>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-2.5 text-[11px] text-zinc-400">
                    <span>{asset.fileSize || "PNG"}</span>
                    <span>
                      {new Date(asset.createdAt).toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewAsset(asset)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                    >
                      <Eye className="h-3 w-3" />
                      View
                    </button>
                    {asset.imageUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDownload(asset)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                        >
                          <Download className="h-3 w-3" />
                          PNG
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyUrl(asset.imageUrl)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                        >
                          <Copy className="h-3 w-3" />
                          URL
                        </button>
                      </>
                    )}
                    {isSupabase && asset.storagePath && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(asset)}
                        className="ml-auto inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview Modal */}
      {previewAsset && (
        <Modal
          open={Boolean(previewAsset)}
          onClose={() => setPreviewAsset(null)}
          title={previewAsset.fileName}
          subtitle={`${previewAsset.storageProvider || "SHEET"} · ${previewAsset.dimensions || previewAsset.platformFormat}`}
          maxWidthClass="max-w-xl"
        >
          {previewAsset.imageUrl ? (
            <div className="space-y-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewAsset.imageUrl}
                alt={previewAsset.title}
                className="w-full rounded-lg border border-zinc-200"
              />

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-[11px]">
                <div>
                  <span className="font-semibold text-zinc-700">Provider:</span>{" "}
                  <span className="text-zinc-900">{previewAsset.storageProvider || "SHEET"}</span>
                </div>
                <div>
                  <span className="font-semibold text-zinc-700">Dimensions:</span>{" "}
                  <span className="text-zinc-900">{previewAsset.dimensions || "1080×1350"}</span>
                </div>
                <div>
                  <span className="font-semibold text-zinc-700">Size:</span>{" "}
                  <span className="text-zinc-900">{previewAsset.fileSize}</span>
                </div>
                <div>
                  <span className="font-semibold text-zinc-700">Status:</span>{" "}
                  <span className="text-zinc-900">{previewAsset.uploadStatus || "UPLOADED"}</span>
                </div>
                {previewAsset.storagePath && (
                  <div className="col-span-2 truncate font-mono text-[10px] text-zinc-500">
                    Path: {previewAsset.storagePath}
                  </div>
                )}
              </div>

              {(linkedStory || previewAsset.storyId) && (
                <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white p-3 text-xs">
                  <div className="min-w-0 pr-3">
                    <p className="flex items-center gap-1.5 font-semibold text-zinc-950">
                      <Newspaper className="h-3.5 w-3.5 text-[#C81E1E]" />
                      Associated News Story
                    </p>
                    <p className="mt-0.5 truncate text-zinc-600">
                      {linkedStory?.headline || previewAsset.storyHeadline}
                    </p>
                  </div>
                  <Link
                    href="/newsroom"
                    className="shrink-0 rounded-md border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-800 hover:bg-zinc-50"
                  >
                    Open Newsroom
                  </Link>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <a
                  href={previewAsset.imageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open Full Size
                </a>
                <button
                  type="button"
                  onClick={() => handleDownload(previewAsset)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PNG
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyUrl(previewAsset.imageUrl)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-800 hover:bg-zinc-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy URL
                </button>
              </div>
            </div>
          ) : (
            <GraphicCanvas
              template="general"
              categoryLabel={previewAsset.category}
              headline={previewAsset.title}
              supportingText={linkedStory?.summary ?? previewAsset.storyHeadline}
              dateLabel="Isle of Man"
            />
          )}
        </Modal>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <Modal
          open={Boolean(deleteTarget)}
          onClose={() => !isDeleting && setDeleteTarget(null)}
          title="Delete Media File?"
          subtitle="This permanently deletes the file from Supabase Storage and removes its MEDIA sheet record."
          maxWidthClass="max-w-md"
        >
          <div className="space-y-4">
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
              <p className="font-semibold">{deleteTarget.fileName}</p>
              <p className="mt-1 font-mono text-[11px] text-red-700">
                {deleteTarget.storagePath}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="rounded-lg bg-[#C81E1E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {isDeleting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
