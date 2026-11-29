import { NextRequest, NextResponse } from "next/server";
import { buildAnalyticsCsv, getAnalyticsReport } from "@/lib/analyticsService";
import { AnalyticsDateRange, AnalyticsPlatformFilter } from "@/types/analytics";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const rawRange = (sp.get("range") || "30d") as AnalyticsDateRange;
    const validRanges = new Set<AnalyticsDateRange>([
      "today",
      "7d",
      "30d",
      "90d",
      "custom",
    ]);
    const range: AnalyticsDateRange = validRanges.has(rawRange)
      ? rawRange
      : "30d";

    const rawPlat = (sp.get("platform") || "all") as AnalyticsPlatformFilter;
    const platform: AnalyticsPlatformFilter =
      rawPlat === "instagram" || rawPlat === "tiktok" ? rawPlat : "all";

    const category = sp.get("category") || "all";
    const startDate = sp.get("start") || undefined;
    const endDate = sp.get("end") || undefined;
    const forceRefresh = sp.get("refresh") === "1";
    const format = sp.get("format") || "json";

    const report = await getAnalyticsReport({
      range,
      startDate,
      endDate,
      platform,
      category,
      forceRefresh,
    });

    if (format === "csv") {
      const csv = buildAnalyticsCsv(report);
      const fileName = `insidetheiom-analytics-${report.filters.platform}-${report.filters.startDate}-to-${report.filters.endDate}.csv`;
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json(report, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to load analytics report.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
