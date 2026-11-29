import { NextRequest, NextResponse } from "next/server";
import {
  checkSourceNow,
  getNewsroomIntelligence,
  researchIndividualStory,
} from "@/lib/newsroomIntelligenceService";
import { NewsStory } from "@/types/studio";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const persist = req.nextUrl.searchParams.get("persist") === "1";
    const data = await getNewsroomIntelligence({ persist });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "Failed to load newsroom intelligence.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: string;
      source?: {
        id: string;
        name: string;
        feedUrl: string;
        sourceType?: "RSS" | "Official" | "Community";
        enabled?: boolean;
      };
      story?: NewsStory;
    };

    if (body.action === "check_source" && body.source) {
      const checked = await checkSourceNow(body.source);
      return NextResponse.json({ ok: true, source: checked });
    }

    if (body.action === "research_story" && body.story) {
      const intel = await getNewsroomIntelligence({ persist: false });
      const group = intel.groups.find((g) =>
        g.storyIds.includes(body.story!.id)
      );
      const brief = await researchIndividualStory(
        body.story,
        [],
        group
      );
      return NextResponse.json({ ok: true, brief });
    }

    if (body.action === "refresh_all") {
      const intel = await getNewsroomIntelligence({ persist: true });
      return NextResponse.json(intel);
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported newsroom intelligence action." },
      { status: 400 }
    );
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Newsroom intelligence action failed.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
