/**
 * POST /api/studio/generate-copy
 * Generates coordinated, non-repetitive editorial graphic text, Instagram caption,
 * TikTok caption, and Isle of Man social SEO keywords/hashtags for any story or manual topic.
 * Protected by dashboard session middleware.
 */

import { NextRequest, NextResponse } from "next/server";
import { generateEditorialContent } from "@/lib/editorialContentService";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { title?: string; summary?: string; location?: string };
  try {
    body = (await req.json()) as { title?: string; summary?: string; location?: string };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const title = String(body.title || "").trim();
  const summary = String(body.summary || "").trim();
  if (!title) {
    return NextResponse.json(
      { ok: false, error: "title is required to generate editorial copy." },
      { status: 400 }
    );
  }

  const result = await generateEditorialContent({
    title,
    summary: summary || title,
    location: body.location || "Isle of Man",
  });

  return NextResponse.json({
    ok: true,
    ...result,
  });
}
