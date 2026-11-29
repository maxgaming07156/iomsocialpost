"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  Loader2,
  Send,
  ShieldAlert,
  Zap,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";
import { QueueItem, SocialPost } from "@/types/studio";
import type { BufferConnectionStatus } from "@/lib/bufferClient";
import {
  DEFAULT_PUBLISHING_CONTROLS,
  PublishingControls,
} from "@/types/publishing";
import { useStudio } from "@/context/StudioContext";

interface PublishConfirmationModalProps {
  open: boolean;
  onClose: () => void;
  queueItem: QueueItem | null;
  post: SocialPost | null;
}

type BufferShareMode = "addToQueue" | "customScheduled" | "shareNow";

export function PublishConfirmationModal({
  open,
  onClose,
  queueItem,
  post,
}: PublishConfirmationModalProps) {
  const { refreshData, notify } = useStudio();
  const [bufferStatus, setBufferStatus] =
    useState<BufferConnectionStatus | null>(null);
  const [controls, setControls] = useState<PublishingControls>(
    DEFAULT_PUBLISHING_CONTROLS
  );
  const [loadingMeta, setLoadingMeta] = useState(false);

  const [shareMode, setShareMode] = useState<BufferShareMode>("addToQueue");
  const [dueAt, setDueAt] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirmed(false);
    setResultError(null);
    setLoadingMeta(true);

    if (queueItem?.scheduledAt) {
      const parsed = Date.parse(queueItem.scheduledAt);
      if (!Number.isNaN(parsed) && parsed > Date.now()) {
        setShareMode("customScheduled");
        setDueAt(queueItem.scheduledAt.slice(0, 16));
      } else {
        setShareMode("addToQueue");
        setDueAt("");
      }
    } else {
      setShareMode("addToQueue");
      setDueAt("");
    }

    Promise.all([
      fetch("/api/buffer/status", { cache: "no-store" }).then((r) => r.json()),
      fetch("/api/publishing/controls", { cache: "no-store" }).then((r) =>
        r.json()
      ),
    ])
      .then(([bufJson, ctrlJson]) => {
        setBufferStatus(bufJson as BufferConnectionStatus);
        if (ctrlJson?.controls) {
          setControls(ctrlJson.controls as PublishingControls);
        }
      })
      .finally(() => setLoadingMeta(false));
  }, [open, queueItem?.scheduledAt]);

  if (!queueItem || !post) return null;

  const platform = queueItem.platform;
  const channel =
    bufferStatus &&
    (platform === "instagram"
      ? bufferStatus.instagramChannel
      : bufferStatus.tiktokChannel);

  const isNotificationMode = channel?.supportedSchedulingType === "notification";

  const handlePublish = async () => {
    setSubmitting(true);
    setResultError(null);
    try {
      const isoDueAt =
        shareMode === "customScheduled" && dueAt
          ? new Date(dueAt).toISOString()
          : undefined;

      const res = await fetch("/api/buffer/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: post.id,
          queueId: queueItem.queueId,
          platform,
          postStatus: post.status,
          queueStatus: queueItem.status,
          caption: `${post.caption}\n\n${post.hashtags.join(" ")}`.trim(),
          imageUrl: post.graphicUrl || "",
          mode: shareMode,
          dueAt: isoDueAt,
          confirmed,
          existingPlatformPostId: queueItem.platformPostId,
        }),
      });

      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        bufferPostId?: string;
        studioStatus?: string;
        message?: string;
      };

      if (!res.ok || !json.ok) {
        setResultError(json.error || "Buffer submission was blocked or failed.");
        return;
      }

      notify(
        `Buffer (${platform.toUpperCase()}) · ${json.studioStatus ?? "SENT"}`,
        json.message || `Buffer Post ID: ${json.bufferPostId}`
      );
      await refreshData();
      onClose();
    } catch {
      setResultError("Network error while submitting post to Buffer.");
    } finally {
      setSubmitting(false);
    }
  };

  const buttonLabel = submitting
    ? "Submitting to Buffer..."
    : controls.testMode
    ? `Save Draft in Buffer (${platform})`
    : shareMode === "shareNow"
    ? `Publish Now via Buffer`
    : shareMode === "customScheduled"
    ? `Schedule in Buffer`
    : `Add to Buffer Queue`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Publish or Schedule via Buffer"
      subtitle="Review media, caption, and Buffer channel capabilities before submitting."
      maxWidthClass="max-w-xl"
    >
      {loadingMeta ? (
        <div className="flex items-center justify-center py-10 text-xs text-zinc-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Checking Buffer channels & publishing controls...
        </div>
      ) : (
        <div className="space-y-4 text-xs">
          {/* Channel + Mode Summary */}
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Buffer Channel
              </span>
              <p className="mt-1 font-semibold text-zinc-950">
                {channel
                  ? `@${channel.name} (${platform.toUpperCase()})`
                  : `No ${platform} channel`}
              </p>
            </div>
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Delivery Capability
              </span>
              <div className="mt-1">
                {channel ? (
                  <Badge
                    variant={isNotificationMode ? "warning" : "success"}
                  >
                    {isNotificationMode ? (
                      <>
                        <BellRing className="h-3 w-3" />
                        Mobile Notification
                      </>
                    ) : (
                      <>
                        <Zap className="h-3 w-3" />
                        Automatic API
                      </>
                    )}
                  </Badge>
                ) : (
                  <Badge variant="red">Missing</Badge>
                )}
              </div>
            </div>
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Safety Mode
              </span>
              <div className="mt-1">
                <Badge variant={controls.testMode ? "warning" : "dark"}>
                  {controls.testMode ? "Test Mode (Draft Only)" : "Live Mode"}
                </Badge>
              </div>
            </div>
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Post Approval
              </span>
              <div className="mt-1">
                <Badge
                  variant={
                    post.status === "APPROVED" || post.status === "SCHEDULED"
                      ? "success"
                      : "red"
                  }
                >
                  {post.status}
                </Badge>
              </div>
            </div>
          </div>

          {isNotificationMode && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
              <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <p className="text-[11px] leading-relaxed">
                This Buffer channel uses <strong>notification-based</strong>{" "}
                publishing. Buffer will send a reminder to your mobile app — it
                will <strong>not</strong> be marked as PUBLISHED automatically.
              </p>
            </div>
          )}

          {/* Graphic + Caption Preview */}
          <div className="flex gap-4 rounded-lg border border-zinc-200 p-3">
            <div className="w-24 shrink-0">
              {post.graphicUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={post.graphicUrl}
                  alt={post.headline}
                  className="aspect-[4/5] w-full rounded border border-zinc-200 object-cover"
                />
              ) : (
                <div className="flex aspect-[4/5] items-center justify-center rounded border border-dashed border-zinc-300 bg-zinc-50 p-2 text-center text-[10px] text-zinc-400">
                  No graphic URL
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-zinc-950">{post.headline}</p>
              <p className="mt-1 line-clamp-4 whitespace-pre-line text-[11px] text-zinc-600">
                {post.caption}
              </p>
              <p className="mt-1.5 text-[10px] font-medium text-[#C81E1E]">
                {post.hashtags.join(" ")}
              </p>
            </div>
          </div>

          {/* Scheduling Mode */}
          <div className="space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3">
            <label className="block font-semibold text-zinc-800">
              Buffer Scheduling Mode
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setShareMode("addToQueue")}
                className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                  shareMode === "addToQueue"
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                Add to Queue
              </button>
              <button
                type="button"
                onClick={() => setShareMode("customScheduled")}
                className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                  shareMode === "customScheduled"
                    ? "border-zinc-950 bg-zinc-950 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                Custom Time
              </button>
              <button
                type="button"
                onClick={() => setShareMode("shareNow")}
                className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition ${
                  shareMode === "shareNow"
                    ? "border-[#C81E1E] bg-[#C81E1E] text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                Publish Now
              </button>
            </div>

            {shareMode === "customScheduled" && (
              <div className="flex items-center gap-2 pt-1">
                <CalendarClock className="h-3.5 w-3.5 text-zinc-500" />
                <input
                  type="datetime-local"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                  className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900"
                />
                <span className="text-[10px] text-zinc-500">
                  Local time (converted to ISO UTC)
                </span>
              </div>
            )}

            {shareMode === "shareNow" && !controls.testMode && (
              <p className="flex items-start gap-1.5 pt-1 text-[11px] text-[#C81E1E]">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Immediate publishing will send this post to @{channel?.name}{" "}
                  as soon as you confirm.
                </span>
              </p>
            )}
          </div>

          {resultError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-[#C81E1E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{resultError}</span>
            </div>
          )}

          {/* Explicit Confirmation Checkbox */}
          <label className="flex items-start gap-2.5 rounded-lg border border-zinc-200 bg-white p-3 text-xs">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 accent-zinc-950"
            />
            <span className="font-medium text-zinc-800">
              I confirm the graphic, caption, and Buffer schedule are accurate
              and authorise submission to{" "}
              {controls.testMode ? "Buffer Drafts (Test Mode)" : `@${channel?.name || platform}`}.
            </span>
          </label>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-zinc-200 px-3.5 py-2 text-xs font-medium text-zinc-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                submitting ||
                !confirmed ||
                !channel ||
                (shareMode === "customScheduled" && !dueAt)
              }
              onClick={handlePublish}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {buttonLabel}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
