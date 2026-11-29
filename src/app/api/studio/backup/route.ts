import { NextResponse } from "next/server";
import { callAppsScript, isBackendConfigured } from "@/lib/appsScriptClient";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isBackendConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Google Sheets backend is not configured." },
      { status: 400 }
    );
  }

  const [allRes, snapshotsRes, automationRes, insightsRes, newsroomRes] =
    await Promise.all([
      callAppsScript("all"),
      callAppsScript("analytics_snapshots"),
      callAppsScript("automation_state"),
      callAppsScript("content_insights"),
      callAppsScript("newsroom_intelligence"),
    ]);

  const backup = {
    exportedAt: new Date().toISOString(),
    app: "InsideTheIOM Studio",
    coreSheets: allRes.ok ? allRes.data : { error: allRes.error },
    analyticsSnapshots: snapshotsRes.ok ? snapshotsRes.data : null,
    automationState: automationRes.ok ? automationRes.data : null,
    contentInsights: insightsRes.ok ? insightsRes.data : null,
    newsroomIntelligence: newsroomRes.ok ? newsroomRes.data : null,
  };

  const dateTag = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(backup, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="insidetheiom-backup-${dateTag}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
