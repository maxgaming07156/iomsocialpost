import { NextRequest, NextResponse } from "next/server";
import { deleteBufferPost, isBufferConfigured } from "@/lib/bufferClient";
import { isBackendConfigured, postToAppsScript } from "@/lib/appsScriptClient";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      bufferPostId?: string;
      queueId?: string;
      postId?: string;
      platform?: string;
    };

    const bufferPostId = body.bufferPostId?.trim();
    if (!bufferPostId) {
      return NextResponse.json(
        { ok: false, error: "bufferPostId is required to cancel a Buffer post." },
        { status: 400 }
      );
    }

    if (!isBufferConfigured()) {
      return NextResponse.json(
        { ok: false, error: "BUFFER_API_KEY is not configured on the server." },
        { status: 500 }
      );
    }

    const result = await deleteBufferPost(bufferPostId);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error ?? "Failed to delete post in Buffer." },
        { status: 502 }
      );
    }

    if (isBackendConfigured() && body.queueId) {
      await postToAppsScript("record_publish_result", {
        queue_id: body.queueId,
        post_id: body.postId ?? "",
        platform: body.platform ?? "",
        status: "CANCELLED",
        platform_post_id: bufferPostId,
        buffer_post_id: bufferPostId,
        error_message: "Cancelled in Buffer from InsideTheIOM Studio",
      });
    }

    return NextResponse.json({
      ok: true,
      deletedPostId: bufferPostId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to cancel Buffer post";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
