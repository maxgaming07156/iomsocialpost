import { NextRequest, NextResponse } from "next/server";
import {
  computeNextSmartScheduleSlots,
  runAutomation,
} from "@/lib/automationEngine";
import {
  getAutomationConfig,
  getAutomationLogs,
  updateAutomationConfig,
} from "@/lib/automationStore";
import { getAnalyticsReport } from "@/lib/analyticsService";
import {
  AutomationJobKey,
  AutomationRulesConfig,
  SmartScheduleConfig,
} from "@/types/automation";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const q = sp.get("q") || "";
    const status = sp.get("status") || "all";

    const config = getAutomationConfig();
    const logs = getAutomationLogs(q, status);

    let preferredDays: string[] = [];
    try {
      const analytics = await getAnalyticsReport({ range: "30d" });
      if (analytics.bestInsightsSufficientData) {
        preferredDays = analytics.postingDayBreakdown
          .slice(0, 3)
          .map((d) => d.day);
      }
    } catch {
      // Non-fatal if analytics unavailable
    }

    const schedulePreview = computeNextSmartScheduleSlots(
      config.schedule,
      [],
      Math.min(6, config.schedule.postsPerDay * 2),
      preferredDays
    );

    return NextResponse.json({
      ok: true,
      config,
      logs,
      schedulePreview,
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to load automation state.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string;
      enabled?: boolean;
      key?: AutomationJobKey | "all_pipeline";
      schedule?: Partial<SmartScheduleConfig>;
      rules?: Partial<AutomationRulesConfig>;
    };

    const action = body.action?.trim();

    if (action === "toggle_master") {
      const config = updateAutomationConfig((prev) => ({
        ...prev,
        masterEnabled: Boolean(body.enabled),
      }));
      return NextResponse.json({ ok: true, config });
    }

    if (action === "toggle_job" && body.key) {
      const config = updateAutomationConfig((prev) => ({
        ...prev,
        jobs: prev.jobs.map((j) =>
          j.key === body.key
            ? {
                ...j,
                enabled: Boolean(body.enabled),
                status: Boolean(body.enabled) ? "idle" : "paused",
              }
            : j
        ),
      }));
      return NextResponse.json({ ok: true, config });
    }

    if (action === "update_schedule" && body.schedule) {
      const config = updateAutomationConfig((prev) => ({
        ...prev,
        schedule: {
          ...prev.schedule,
          ...body.schedule,
          timezone: "Europe/Isle_of_Man",
          postsPerDay: Math.max(
            1,
            Math.min(10, Number(body.schedule?.postsPerDay ?? prev.schedule.postsPerDay))
          ),
          maxScheduledPerDay: Math.max(
            1,
            Math.min(
              12,
              Number(body.schedule?.maxScheduledPerDay ?? prev.schedule.maxScheduledPerDay)
            )
          ),
          minHoursBetweenPosts: Math.max(
            1,
            Math.min(
              24,
              Number(
                body.schedule?.minHoursBetweenPosts ??
                  prev.schedule.minHoursBetweenPosts
              )
            )
          ),
        },
      }));
      return NextResponse.json({ ok: true, config });
    }

    if (action === "update_rules" && body.rules) {
      const config = updateAutomationConfig((prev) => ({
        ...prev,
        rules: {
          ...prev.rules,
          ...body.rules,
          relevanceThreshold: Math.max(
            0,
            Math.min(
              100,
              Number(body.rules?.relevanceThreshold ?? prev.rules.relevanceThreshold)
            )
          ),
          dailyPostLimit: Math.max(
            1,
            Math.min(
              10,
              Number(body.rules?.dailyPostLimit ?? prev.rules.dailyPostLimit)
            )
          ),
        },
      }));
      return NextResponse.json({ ok: true, config });
    }

    if (action === "run_now") {
      const target = body.key || "all_pipeline";
      const publicOrigin =
        process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
        (req.nextUrl.origin.includes("localhost")
          ? "https://iomsocialpost.vercel.app"
          : req.nextUrl.origin);

      const log = await runAutomation(target, {
        manual: true,
        publicOrigin,
      });

      return NextResponse.json({
        ok: log.status !== "error",
        log,
        config: getAutomationConfig(),
        logs: getAutomationLogs(),
      });
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported automation action." },
      { status: 400 }
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Automation update failed.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
