import { NextRequest, NextResponse } from "next/server";
import { isBackendConfigured } from "@/lib/appsScriptClient";

export const dynamic = "force-dynamic";

function getPublicOrigin(req: NextRequest): string {
  const fwdHost = req.headers.get("x-forwarded-host");
  const fwdProto = req.headers.get("x-forwarded-proto") || "https";
  if (fwdHost) return `${fwdProto}://${fwdHost}`;
  return req.nextUrl.origin;
}

export async function POST(req: NextRequest) {
  if (!isBackendConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error: "Backend credentials are not configured.",
      },
      { status: 400 }
    );
  }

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

  const mimeType = isJpeg ? "image/jpeg" : "image/png";
  const ext = isJpeg ? "jpg" : "png";
  const base64Data = dataUrl.replace(/^data:image\/(?:png|jpeg);base64,/, "");
  const baseUrl = process.env.APPS_SCRIPT_URL!.trim();
  const secret = process.env.APPS_SCRIPT_SECRET!.trim();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(baseUrl, {
      method: "POST",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        secret,
        action: "save_graphic",
        post_id: postId,
        file_name: fileName || `insidetheiom-${postId}.${ext}`,
        mime_type: mimeType,
        base64_data: base64Data,
      }),
    });

    const rawText = await response.text();
    let json: {
      ok?: boolean;
      graphic_url?: string;
      file_id?: string;
      error?: string;
    };
    try {
      json = JSON.parse(rawText);
    } catch {
      const looksLikeHtml = rawText.trimStart().startsWith("<");
      return NextResponse.json(
        {
          ok: false,
          error: looksLikeHtml
            ? "Apps Script doPost is not deployed yet or returned HTML. Add StudioGraphicsApi.gs and deploy a New version."
            : "Apps Script returned invalid JSON.",
        },
        { status: 502 }
      );
    }

    if (!json.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: json.error || "Apps Script failed to save graphic.",
        },
        { status: 502 }
      );
    }

    const origin = getPublicOrigin(req);
    const publicMediaUrl = json.file_id
      ? `${origin}/api/studio/media/${json.file_id}.${ext}`
      : json.graphic_url;

    return NextResponse.json({
      ok: true,
      postId,
      fileId: json.file_id,
      graphicUrl: publicMediaUrl,
      driveUrl: json.graphic_url,
    });
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "AbortError";
    return NextResponse.json(
      {
        ok: false,
        error: timedOut
          ? "Request timed out while saving graphic to Google Drive."
          : "Network error while saving graphic to Apps Script.",
      },
      { status: 502 }
    );
  } finally {
    clearTimeout(timer);
  }
}
