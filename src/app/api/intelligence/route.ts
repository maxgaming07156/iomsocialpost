import { NextRequest, NextResponse } from "next/server";
import {
  getContentIntelligenceReport,
  handleIntelligenceAction,
} from "@/lib/contentIntelligenceService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const refresh = req.nextUrl.searchParams.get("refresh") === "1";
    const report = await getContentIntelligenceReport({ forceRefresh: refresh });
    return NextResponse.json(report, { status: 200 });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "Failed to load Content Intelligence.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const res = await handleIntelligenceAction(body);
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Intelligence action failed.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
