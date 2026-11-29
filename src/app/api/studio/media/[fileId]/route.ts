import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId: rawParam } = await context.params;
  // Support /api/studio/media/<fileId>.png or /api/studio/media/<fileId>.jpg or bare <fileId>
  const cleanId = rawParam.replace(/\.(png|jpe?g|webp)$/i, "").trim();

  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(cleanId)) {
    return NextResponse.json(
      { ok: false, error: "Invalid media file ID." },
      { status: 400 }
    );
  }

  const driveUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(
    cleanId
  )}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(driveUrl, {
      redirect: "follow",
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `Upstream Drive returned HTTP ${res.status}.` },
        { status: 502 }
      );
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.startsWith("image/")) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "Media file is not directly accessible as an image. Ensure Drive sharing is set to Anyone with the link.",
        },
        { status: 502 }
      );
    }

    const buffer = await res.arrayBuffer();
    const inferredType = rawParam.toLowerCase().endsWith(".jpg") ||
      rawParam.toLowerCase().endsWith(".jpeg")
      ? "image/jpeg"
      : contentType;

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": inferredType,
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Failed to stream media file." },
      { status: 502 }
    );
  } finally {
    clearTimeout(timer);
  }
}
