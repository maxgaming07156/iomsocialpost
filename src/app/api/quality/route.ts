import { NextRequest, NextResponse } from "next/server";
import {
  dismissQualityIssue,
  runFullQualityAudit,
  updateQualityControlSettings,
} from "@/lib/qualityControlService";
import { QualityControlSettings } from "@/types/quality";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const payload = await runFullQualityAudit();
    return NextResponse.json(payload, { status: 200 });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Failed to run quality control audit.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string;
      issueId?: string;
      mandatory?: boolean;
      settings?: Partial<QualityControlSettings>;
    };

    if (body.action === "dismiss_issue" && body.issueId) {
      const ok = dismissQualityIssue(body.issueId, Boolean(body.mandatory));
      if (!ok) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "Critical mandatory publishing issues cannot be dismissed until resolved.",
          },
          { status: 400 }
        );
      }
      const payload = await runFullQualityAudit();
      return NextResponse.json(payload);
    }

    if (body.action === "update_settings" && body.settings) {
      const updated = updateQualityControlSettings(body.settings);
      return NextResponse.json({ ok: true, settings: updated });
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported quality control action." },
      { status: 400 }
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Quality control action failed.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
