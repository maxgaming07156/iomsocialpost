import { NextRequest, NextResponse } from "next/server";
import { runAutomation } from "@/lib/automationEngine";
import { handleIntelligenceAction } from "@/lib/contentIntelligenceService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization")?.trim() || "";
  const querySecret = req.nextUrl.searchParams.get("secret")?.trim() || "";

  if (!cronSecret) {
    return NextResponse.json(
      {
        ok: false,
        error: "CRON_SECRET is not configured in server environment.",
      },
      { status: 500 }
    );
  }

  const authorized =
    authHeader === `Bearer ${cronSecret}` || querySecret === cronSecret;
  if (!authorized) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized cron invocation." },
      { status: 401 }
    );
  }

  const publicOrigin =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://iomsocialpost.vercel.app";

  const log = await runAutomation("all_pipeline", {
    manual: false,
    publicOrigin,
  });

  // Automatically generate & persist weekly strategy report on Sundays
  let weeklyReportGenerated = false;
  if (new Date().getUTCDay() === 0 && log.status !== "skipped") {
    const weekly = await handleIntelligenceAction({
      action: "generate_weekly_report",
    });
    weeklyReportGenerated = weekly.ok;
  }

  return NextResponse.json({
    ok: log.status !== "error",
    log,
    weeklyReportGenerated,
  });
}
