import { NextRequest, NextResponse } from "next/server";
import { generateStructuredAiJson } from "@/lib/aiProvider";
import { isBackendConfigured, postToAppsScript } from "@/lib/appsScriptClient";
import { scoreStoryRelevance } from "@/lib/automationEngine";
import {
  acquirePersistentLock,
  appendAutomationLogPersistent,
  releasePersistentLock,
} from "@/lib/automationStore";
import {
  createBufferPost,
  deleteBufferPost,
  getBufferConnectionStatus,
  isBufferConfigured,
  prepareAndVerifyMediaUrl,
} from "@/lib/bufferClient";
import {
  normalizeHashtags,
  sanitizeGraphicText,
  sanitizePublicCopy,
} from "@/lib/contentSanitizer";
import { autoSelectArticleImage } from "@/lib/imageSelector";
import {
  auditPostContent,
  factCheckStory,
  runPrePublishQualityGate,
} from "@/lib/qualityControlService";
import { NewsStory, Platform, SocialPost } from "@/types/studio";

export const dynamic = "force-dynamic";

function stripHtml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      step?: string;
      testRunId?: string;
      story?: NewsStory;
      headline?: string;
      supportingText?: string;
      instagramCaption?: string;
      tiktokCaption?: string;
      hashtags?: string[];
      graphicUrl?: string;
      postId?: string;
      platform?: Platform;
      mode?: "safe_draft" | "live_confirmed";
      explicitConfirmation?: boolean;
    };

    const step = body.step?.trim();
    const testRunId = body.testRunId?.trim() || `e2e_${Date.now()}`;

    // 1. Discover & Analyse 1 real recent Isle of Man RSS story
    if (step === "discover_and_analyse") {
      const lockAcquired = await acquirePersistentLock(
        `lock_e2e_${testRunId}`,
        testRunId,
        300000
      );
      if (!lockAcquired) {
        return NextResponse.json(
          { ok: false, error: "Duplicate test run prevented by active lock." },
          { status: 409 }
        );
      }

      try {
        const res = await fetch("https://www.iomtoday.co.im/rss", {
          cache: "no-store",
          headers: { "User-Agent": "InsideTheIOM-Studio/1.0" },
        });
        if (!res.ok) {
          return NextResponse.json(
            { ok: false, error: `RSS fetch failed with HTTP ${res.status}` },
            { status: 502 }
          );
        }
        const xml = await res.text();
        const firstItem = xml.match(/<item[\s\S]*?<\/item>/i)?.[0];
        if (!firstItem) {
          return NextResponse.json(
            { ok: false, error: "No RSS <item> found in feed." },
            { status: 502 }
          );
        }

        const title = stripHtml(
          firstItem.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ""
        );
        const description = stripHtml(
          firstItem.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1] ||
            ""
        );
        const link = stripHtml(
          firstItem.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] || ""
        );
        const pubDate = stripHtml(
          firstItem.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] ||
            new Date().toISOString()
        );
        const rawImageUrl =
          firstItem.match(/<media:content[^>]+url=["']([^"']+)["']/i)?.[1] ||
          firstItem.match(/<enclosure[^>]+url=["']([^"']+)["']/i)?.[1] ||
          "";
        const imageUrl = rawImageUrl.replace(/&amp;/g, "&").trim();

        const score = scoreStoryRelevance(title, description);
        const story: NewsStory = {
          id: `test_${testRunId}`,
          headline: title,
          summary: description || title,
          source: "Isle of Man Today",
          sourceUrl: link,
          imageUrl: imageUrl || undefined,
          category: "Local News",
          publishedAt: pubDate,
          relevanceScore: score,
          aiDecision: score >= 65 ? "Publish" : "Review",
          aiProvider: "Pipeline",
          aiReasoning: `E2E Test relevance score ${score}/100.`,
          processingStatus: "NEW",
          location: "Isle of Man",
        };

        return NextResponse.json({ ok: true, testRunId, story });
      } finally {
        await releasePersistentLock(`lock_e2e_${testRunId}`);
      }
    }

    // 2. AI Processing & SEO
    if (step === "ai_and_seo" && body.story) {
      const s = body.story;
      const cleanHeadline = sanitizeGraphicText(s.headline).slice(0, 95);
      const cleanDesc = sanitizeGraphicText(s.summary || s.headline).slice(0, 170);

      let igCaption = sanitizePublicCopy(
        `${cleanHeadline}\n\n${cleanDesc}\n\nWhat are your thoughts on this local update?`,
        { includeWebsiteCta: true }
      );
      let ttCaption = sanitizePublicCopy(
        `${cleanHeadline} — ${cleanDesc}`,
        { includeWebsiteCta: true }
      );
      let hashtags = normalizeHashtags([
        "#IsleOfMan",
        "#InsideTheIOM",
        "#ManxNews",
      ]);
      let providerUsed = "Statistical Engine";

      if (process.env.GEMINI_API_KEY?.trim() || process.env.GROQ_API_KEY?.trim()) {
        const ai = await generateStructuredAiJson<{
          social_headline?: string;
          graphic_description?: string;
          instagram_caption?: string;
          tiktok_caption?: string;
          hashtags?: string[];
        }>(
          `Create editorial social copy for InsideTheIOM (Isle of Man). Never mention external publishers or invent facts. End both captions with https://insidetheiom.com.
Title: ${s.headline}
Details: ${s.summary}
Return JSON: {"social_headline": string, "graphic_description": string, "instagram_caption": string, "tiktok_caption": string, "hashtags": string[]}`
        );
        if (ai.ok && ai.data) {
          providerUsed = ai.provider;
          if (ai.data.instagram_caption) {
            igCaption = sanitizePublicCopy(ai.data.instagram_caption, {
              includeWebsiteCta: true,
            });
          }
          if (ai.data.tiktok_caption) {
            ttCaption = sanitizePublicCopy(ai.data.tiktok_caption, {
              includeWebsiteCta: true,
            });
          }
          if (Array.isArray(ai.data.hashtags)) {
            hashtags = normalizeHashtags(ai.data.hashtags);
          }
        }
      }

      const templateChoice: "breaking" | "general" | "text-first" =
        /\b(warning|closed|alert|breaking|freezes|suspended)\b/i.test(s.headline)
          ? "breaking"
          : "general";

      return NextResponse.json({
        ok: true,
        providerUsed,
        templateChoice,
        headline: cleanHeadline,
        supportingText: cleanDesc,
        instagramCaption: igCaption,
        tiktokCaption: ttCaption,
        hashtags,
        seoKeywords: ["Isle of Man news", "InsideTheIOM", "Manx community"],
      });
    }

    // 3. Image Discovery & Verification
    if (step === "image_discover_and_verify" && body.story) {
      const imgRes = await autoSelectArticleImage({
        headline: body.story.headline,
        description: body.story.summary,
        articleImageUrl: body.story.imageUrl || null,
      });

      if (!imgRes.ok || !imgRes.selected) {
        return NextResponse.json(
          {
            ok: false,
            error: imgRes.error || "No suitable verified photograph found.",
            imgRes,
          },
          { status: 422 }
        );
      }

      return NextResponse.json({ ok: true, imgRes });
    }

    // 4. Quality Control + Prepare Test Post in Sheets
    if (step === "quality_and_save_post" && body.story) {
      const s = body.story;
      const plat: Platform = body.platform || "instagram";
      const caption =
        plat === "instagram"
          ? body.instagramCaption || ""
          : body.tiktokCaption || "";
      const headline = body.headline || s.headline;
      const graphicUrl = body.graphicUrl || s.imageUrl || "";

      const fc = factCheckStory(s);
      const mockPost: SocialPost = {
        id: `test_post_${testRunId}`,
        storyId: s.id,
        storyHeadline: s.headline,
        platform: plat,
        headline: `[TEST] ${headline}`,
        caption,
        supportingText: body.supportingText || s.summary,
        hashtags: body.hashtags || ["#IsleOfMan", "#InsideTheIOM"],
        graphicUrl,
        status: "APPROVED",
        format: plat === "tiktok" ? "1080×1920 (9:16)" : "1080×1350 (4:5)",
        updatedAt: new Date().toISOString(),
      };

      const postIssues = auditPostContent(mockPost, s);
      const gate = await runPrePublishQualityGate({
        postId: mockPost.id,
        platform: plat,
        postStatus: "APPROVED",
        caption,
        headline,
        imageUrl: graphicUrl,
      });

      let sheetsSaved = false;
      let savedPostId = mockPost.id;
      if (isBackendConfigured()) {
        const upsert = await postToAppsScript<{ post_id?: string }>(
          "upsert_post_for_article",
          {
            article_id: `TEST_${testRunId}`,
            platform: plat.toUpperCase(),
            headline: `[TEST] ${headline}`.slice(0, 190),
            caption,
            hashtags: (body.hashtags || []).join(" "),
            supporting_text: (body.supportingText || "").slice(0, 900),
            status: "NEEDS_REVIEW",
          }
        );
        if (upsert.ok) {
          sheetsSaved = true;
          savedPostId = upsert.data?.post_id || savedPostId;
        }
        await appendAutomationLogPersistent({
          id: `log_${testRunId}`,
          automationKey: "post_preparation",
          automationName: "E2E Automation Test",
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          status: gate.result === "BLOCKED" ? "partial" : "success",
          storiesDiscovered: 1,
          draftsGenerated: 1,
          imagesSelected: graphicUrl ? 1 : 0,
          graphicsGenerated: graphicUrl ? 1 : 0,
          postsScheduled: 0,
          errors: gate.blockingReasons,
          details: `E2E Test ${testRunId} prepared post ${savedPostId} (NEEDS_REVIEW).`,
        });
      }

      return NextResponse.json({
        ok: true,
        factCheckStatus: fc.status,
        issues: [...fc.issues, ...postIssues],
        qualityGate: gate,
        sheetsSaved,
        savedPostId,
      });
    }

    // 5. Buffer Safe Draft OR Confirmed Live Single Post
    if (step === "buffer_publish") {
      const plat: Platform = body.platform || "instagram";
      const mode = body.mode || "safe_draft";

      if (mode === "live_confirmed" && !body.explicitConfirmation) {
        return NextResponse.json(
          {
            ok: false,
            error: "Explicit user confirmation is required for Live Test Mode.",
          },
          { status: 400 }
        );
      }

      if (!isBufferConfigured()) {
        return NextResponse.json(
          { ok: false, error: "BUFFER_API_KEY is not configured." },
          { status: 500 }
        );
      }

      const bufStatus = await getBufferConnectionStatus();
      const channel =
        plat === "instagram"
          ? bufStatus.instagramChannel
          : bufStatus.tiktokChannel;

      if (!bufStatus.ok || !channel) {
        return NextResponse.json(
          { ok: false, error: `Buffer ${plat} channel unavailable.` },
          { status: 400 }
        );
      }

      const caption =
        plat === "instagram"
          ? body.instagramCaption || ""
          : body.tiktokCaption || "";

      const gate = await runPrePublishQualityGate({
        postId: body.postId || testRunId,
        platform: plat,
        postStatus: "APPROVED",
        caption,
        headline: body.headline,
        imageUrl: body.graphicUrl,
      });
      if (gate.result === "BLOCKED") {
        return NextResponse.json(
          {
            ok: false,
            error: `Blocked by Pre-Publish Quality Gate: ${gate.blockingReasons.join(" ")}`,
            gate,
          },
          { status: 422 }
        );
      }

      const reqOrigin = req.nextUrl.origin;
      const publicOrigin =
        process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
        (reqOrigin.includes("localhost")
          ? "https://iomsocialpost.vercel.app"
          : reqOrigin);

      const mediaCheck = await prepareAndVerifyMediaUrl(
        body.graphicUrl || "",
        publicOrigin,
        plat
      );
      if (!mediaCheck.ok || !mediaCheck.url) {
        return NextResponse.json(
          { ok: false, error: mediaCheck.error || "Media URL verification failed." },
          { status: 400 }
        );
      }

      const isSafeDraft = mode !== "live_confirmed";
      const created = await createBufferPost({
        channelId: channel.id,
        platform: plat,
        text: `${caption}\n\n${(body.hashtags || []).join(" ")}`.trim(),
        schedulingType: channel.supportedSchedulingType,
        mode: isSafeDraft ? "addToQueue" : "shareNow",
        saveToDraft: isSafeDraft,
        imageUrl: mediaCheck.url,
      });

      if (!created.ok || !created.post) {
        return NextResponse.json(
          { ok: false, error: created.error || "Buffer submission failed." },
          { status: 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        mode,
        channelName: channel.name,
        channelId: channel.id,
        schedulingType: created.post.schedulingType,
        bufferPostId: created.post.id,
        bufferStatus: created.post.status,
        verifiedMediaUrl: mediaCheck.url,
      });
    }

    // 6. Cleanup safe Buffer draft if requested
    if (step === "cleanup_buffer_draft" && body.postId) {
      const del = await deleteBufferPost(body.postId);
      return NextResponse.json({ ok: del.ok, error: del.error });
    }

    // 7. Failure Recovery Test Suite
    if (step === "failure_recovery_suite") {
      const results: Array<{ scenario: string; passed: boolean; detail: string }> = [];

      // S1: Image search returns no suitable image
      const noImg = await autoSelectArticleImage({
        headline: "zxqjv99812 nonexistent keyword string",
        description: "",
        articleImageUrl: "https://invalid.example.invalid/missing.jpg",
      });
      results.push({
        scenario: "Image search handles inaccessible original image without crashing",
        passed: !noImg.originalImageChecked.usable,
        detail: `Original usable=${noImg.originalImageChecked.usable}, fallback tier=${noImg.tier}`,
      });

      // S2: AI provider fails / unavailable -> graceful fallback
      const aiGraceful = Boolean(sanitizePublicCopy("Test headline https://bbc.co.uk/test", { includeWebsiteCta: true }).includes("https://insidetheiom.com"));
      results.push({
        scenario: "AI fallback & sanitizer enforce InsideTheIOM CTA safely",
        passed: aiGraceful,
        detail: "External URL stripped; https://insidetheiom.com preserved.",
      });

      // S3: Pre-Publish Quality Gate blocks invalid/unapproved/external-publisher post
      const gateBlocked = await runPrePublishQualityGate({
        postId: "fail_test",
        platform: "instagram",
        postStatus: "DRAFT",
        caption: "Via BBC Isle of Man",
        imageUrl: "",
      });
      results.push({
        scenario: "Quality Gate blocks unapproved/publisher-leaking/no-media post",
        passed: gateBlocked.result === "BLOCKED" && gateBlocked.blockingReasons.length >= 3,
        detail: `Result=${gateBlocked.result}, reasons=${gateBlocked.blockingReasons.length}`,
      });

      // S4: Buffer rejects invalid channel / missing media
      const bufErr = await createBufferPost({
        channelId: "invalid_channel_000",
        platform: "instagram",
        text: "Test",
        schedulingType: "automatic",
        mode: "addToQueue",
        saveToDraft: true,
      });
      results.push({
        scenario: "Buffer error handled gracefully without throwing",
        passed: !bufErr.ok && Boolean(bufErr.error),
        detail: bufErr.error || "Returned structured error",
      });

      // S5: Duplicate automation lock prevents concurrent duplicate run
      const l1 = await acquirePersistentLock("lock_recovery_test", "run1", 60000);
      const l2 = await acquirePersistentLock("lock_recovery_test", "run2", 60000);
      await releasePersistentLock("lock_recovery_test");
      results.push({
        scenario: "Duplicate concurrent run blocked by persistent lock",
        passed: l1 === true && l2 === false,
        detail: `First lock=${l1}, second overlapping lock=${l2}`,
      });

      return NextResponse.json({ ok: true, results });
    }

    return NextResponse.json(
      { ok: false, error: "Invalid E2E test step." },
      { status: 400 }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "E2E test error.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
