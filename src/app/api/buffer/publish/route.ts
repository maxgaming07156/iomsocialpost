import { NextRequest, NextResponse } from "next/server";
import {
  createBufferPost,
  getBufferConnectionStatus,
  isBufferConfigured,
  prepareAndVerifyMediaUrl,
} from "@/lib/bufferClient";
import { isBackendConfigured, postToAppsScript } from "@/lib/appsScriptClient";
import { readPublishingControls } from "@/lib/publishingControls";
import { runPrePublishQualityGate } from "@/lib/qualityControlService";
import { Platform } from "@/types/studio";

interface BufferPublishRequestBody {
  postId?: string;
  queueId?: string;
  platform?: Platform;
  postStatus?: string;
  queueStatus?: string;
  headline?: string;
  caption?: string;
  imageUrl?: string;
  mode?: "addToQueue" | "customScheduled" | "shareNow";
  dueAt?: string;
  confirmed?: boolean;
  existingPlatformPostId?: string;
}

const ALLOWED_POST_STATUSES = new Set(["APPROVED", "SCHEDULED"]);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as BufferPublishRequestBody;
    const postId = body.postId?.trim() ?? "";
    const queueId = body.queueId?.trim() ?? "";
    const platform = body.platform;
    const postStatus = (body.postStatus ?? "").trim().toUpperCase();
    const queueStatus = (body.queueStatus ?? "").trim().toUpperCase();
    const caption = (body.caption ?? "").trim();
    const mode = body.mode ?? "addToQueue";
    const dueAt = body.dueAt?.trim() || undefined;
    const existingPlatformPostId = body.existingPlatformPostId?.trim() || "";

    if (!postId || !platform || (platform !== "instagram" && platform !== "tiktok")) {
      return NextResponse.json(
        { ok: false, error: "Valid postId and platform (instagram | tiktok) are required." },
        { status: 400 }
      );
    }

    if (!ALLOWED_POST_STATUSES.has(postStatus)) {
      return NextResponse.json(
        {
          ok: false,
          error: `Only APPROVED or SCHEDULED posts can be sent to Buffer. Current status: ${postStatus || "UNKNOWN"}.`,
        },
        { status: 400 }
      );
    }

    // Duplicate submission protection
    if (
      existingPlatformPostId &&
      queueStatus !== "FAILED" &&
      queueStatus !== "CANCELLED"
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: `This queue item was already submitted to Buffer (Post ID: ${existingPlatformPostId}). Cancel or remove it before re-submitting.`,
        },
        { status: 409 }
      );
    }

    if (!caption) {
      return NextResponse.json(
        { ok: false, error: "Caption cannot be empty." },
        { status: 400 }
      );
    }

    const gate = await runPrePublishQualityGate({
      postId,
      platform,
      postStatus,
      caption,
      headline: body.headline,
      imageUrl: body.imageUrl,
      existingPlatformPostId,
      queueStatus,
    });
    if (gate.result === "BLOCKED") {
      return NextResponse.json(
        {
          ok: false,
          error: `Pre-Publishing Quality Gate BLOCKED: ${gate.blockingReasons.join(" ")}`,
          qualityGate: gate,
        },
        { status: 422 }
      );
    }

    if (mode === "customScheduled") {
      if (!dueAt || Number.isNaN(Date.parse(dueAt))) {
        return NextResponse.json(
          { ok: false, error: "A valid ISO date/time (dueAt) is required for custom scheduling." },
          { status: 400 }
        );
      }
      if (Date.parse(dueAt) <= Date.now()) {
        return NextResponse.json(
          { ok: false, error: "Scheduled date/time must be in the future." },
          { status: 400 }
        );
      }
    }

    const controls = await readPublishingControls();
    if (!controls.publishingEnabled) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Global publishing is currently disabled in Settings → Publishing Engine Controls.",
        },
        { status: 403 }
      );
    }

    if (platform === "instagram" && !controls.instagramPublishingEnabled) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Instagram publishing is disabled in Settings → Publishing Engine Controls.",
        },
        { status: 403 }
      );
    }

    if (platform === "tiktok" && !controls.tiktokPublishingEnabled) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "TikTok publishing is disabled in Settings → Publishing Engine Controls.",
        },
        { status: 403 }
      );
    }

    if (controls.manualConfirmationRequired && !body.confirmed) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Manual confirmation is required before sending this post to Buffer.",
        },
        { status: 400 }
      );
    }

    if (!isBufferConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          error: "BUFFER_API_KEY is not configured in server environment.",
        },
        { status: 500 }
      );
    }

    const bufferStatus = await getBufferConnectionStatus();
    if (!bufferStatus.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: bufferStatus.error ?? "Unable to connect to Buffer API.",
        },
        { status: 502 }
      );
    }

    const channel =
      platform === "instagram"
        ? bufferStatus.instagramChannel
        : bufferStatus.tiktokChannel;

    if (!channel) {
      return NextResponse.json(
        {
          ok: false,
          error: `No ${platform === "instagram" ? "Instagram" : "TikTok"} channel is connected in your Buffer organization.`,
        },
        { status: 400 }
      );
    }

    if (channel.isDisconnected || channel.isLocked) {
      return NextResponse.json(
        {
          ok: false,
          error: `Buffer channel @${channel.name} is ${channel.isDisconnected ? "disconnected" : "locked"}. Please reconnect it in Buffer.`,
        },
        { status: 400 }
      );
    }

    const rawImageUrl = body.imageUrl?.trim() ?? "";
    if (!rawImageUrl) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "A saved graphic or media URL is required before publishing to Buffer. Save a graphic in Graphics Studio first.",
        },
        { status: 400 }
      );
    }

    const reqOrigin = req.nextUrl.origin;
    const publicOrigin =
      process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
      (reqOrigin.includes("localhost") || reqOrigin.includes("127.0.0.1")
        ? "https://iomsocialpost.vercel.app"
        : reqOrigin);

    const mediaCheck = await prepareAndVerifyMediaUrl(
      rawImageUrl,
      publicOrigin,
      platform
    );
    if (!mediaCheck.ok || !mediaCheck.url) {
      return NextResponse.json(
        {
          ok: false,
          error:
            mediaCheck.error ??
            "Media URL could not be verified as publicly accessible for Buffer.",
        },
        { status: 400 }
      );
    }

    const created = await createBufferPost({
      channelId: channel.id,
      platform,
      text: caption,
      schedulingType: channel.supportedSchedulingType,
      mode,
      dueAt: mode === "customScheduled" ? dueAt : undefined,
      saveToDraft: controls.testMode,
      imageUrl: mediaCheck.url,
    });

    if (!created.ok || !created.post) {
      if (isBackendConfigured() && queueId) {
        await postToAppsScript("record_publish_result", {
          queue_id: queueId,
          post_id: postId,
          platform,
          status: "FAILED",
          error_message: created.error ?? "Buffer createPost failed",
        });
      }
      return NextResponse.json(
        {
          ok: false,
          error: created.error ?? "Buffer failed to create the post.",
        },
        { status: 502 }
      );
    }

    const bPost = created.post;
    const requiresMobileNotification =
      bPost.schedulingType === "notification" ||
      channel.supportedSchedulingType === "notification";

    let studioStatus:
      | "PUBLISHED"
      | "SCHEDULED"
      | "NOTIFICATION_REQUIRED"
      | "DRAFT"
      | "FAILED" = "SCHEDULED";

    if (controls.testMode || bPost.status === "draft") {
      studioStatus = "DRAFT";
    } else if (bPost.status === "error") {
      studioStatus = "FAILED";
    } else if (requiresMobileNotification) {
      // Never mark notification-based posts as PUBLISHED.
      studioStatus = "NOTIFICATION_REQUIRED";
    } else if (bPost.status === "sent") {
      studioStatus = "PUBLISHED";
    } else {
      studioStatus = "SCHEDULED";
    }

    if (isBackendConfigured() && queueId) {
      await postToAppsScript("record_publish_result", {
        queue_id: queueId,
        post_id: postId,
        platform,
        status: studioStatus,
        job_id: `buffer_${bPost.id}`,
        platform_post_id: bPost.id,
        buffer_post_id: bPost.id,
        published_at: studioStatus === "PUBLISHED" ? new Date().toISOString() : "",
        scheduled_at: bPost.dueAt ?? dueAt ?? "",
        error_message:
          bPost.error ||
          (requiresMobileNotification
            ? "Buffer notification scheduled — finish publishing in the Buffer mobile app."
            : ""),
      });
    }

    let message = "Post scheduled in Buffer.";
    if (controls.testMode) {
      message = `Test Mode active: saved as a safe Draft in Buffer (ID: ${bPost.id}). Nothing was published publicly.`;
    } else if (requiresMobileNotification) {
      message = `Queued in Buffer with mobile notification (ID: ${bPost.id}). You must finish publishing manually in the Buffer mobile app.`;
    } else if (studioStatus === "PUBLISHED") {
      message = `Published via Buffer to @${channel.name} (ID: ${bPost.id}).`;
    } else if (mode === "addToQueue") {
      message = `Added to Buffer queue for @${channel.name} (ID: ${bPost.id}).`;
    } else {
      message = `Scheduled in Buffer for @${channel.name} (ID: ${bPost.id}).`;
    }

    return NextResponse.json({
      ok: true,
      bufferPostId: bPost.id,
      bufferStatus: bPost.status,
      studioStatus,
      schedulingType: bPost.schedulingType,
      dueAt: bPost.dueAt ?? dueAt ?? null,
      requiresMobileNotification,
      testModeDraft: controls.testMode,
      mediaUrl: mediaCheck.url,
      channelName: channel.name,
      message,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Buffer publish request failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
