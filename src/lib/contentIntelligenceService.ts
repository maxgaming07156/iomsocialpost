import { generateStructuredAiJson, getAiKeyPresence } from "@/lib/aiProvider";
import { getAnalyticsReport } from "@/lib/analyticsService";
import {
  callAppsScript,
  isBackendConfigured,
  postToAppsScript,
} from "@/lib/appsScriptClient";
import {
  normalizeHashtags,
  sanitizeGraphicText,
  sanitizePublicCopy,
} from "@/lib/contentSanitizer";
import {
  mapAllSheetsToStudioPayload,
  RawAllSheetsResponse,
} from "@/lib/sheetMappers";
import {
  AiProviderUsed,
  ContentGapItem,
  ContentIntelligencePayload,
  HeadlineStyle,
  HeadlineStyleStat,
  TopicRecommendation,
  WeeklyStrategyReport,
} from "@/types/intelligence";

const IOM_CATEGORIES = [
  "Local government and politics",
  "Community news",
  "Business and economy",
  "Events and entertainment",
  "Isle of Man history",
  "Transport and infrastructure",
  "Education",
  "Sport",
  "Tourism",
  "Weather and environment",
  "Public services",
];

const CACHE_TTL_MS = 30 * 60 * 1000;
let cachedReport: { ts: number; payload: ContentIntelligencePayload } | null =
  null;

// In-memory fallback for recommendation statuses when Sheets isn't redeployed yet
const localRecStatuses = new Map<string, "active" | "saved" | "dismissed">();
const localWeeklyReports: WeeklyStrategyReport[] = [];

export function classifyHeadlineStyle(headline: string): HeadlineStyle {
  const h = headline.toLowerCase();
  if (h.includes("?") || /^(what|why|how|who|when|where|will|could|should)\b/.test(h)) {
    return "question";
  }
  if (/\b(breaking|urgent|alert|warning|closed|suspended|emergency|crash|collision)\b/.test(h)) {
    return "breaking";
  }
  if (/\b(discover|secret|rare|surprise|hidden|revealed|why|inside|unusual)\b/.test(h)) {
    return "curiosity";
  }
  if (/\b(community|charity|market|festival|raises|volunteers|families|school|local)\b/.test(h)) {
    return "community";
  }
  return "informational";
}

function matchCategoryBucket(rawCategory: string, text: string): string {
  const hay = `${rawCategory} ${text}`.toLowerCase();
  if (/\b(tynwald|government|minister|mhk|policy|council|election|law)\b/.test(hay))
    return "Local government and politics";
  if (/\b(charity|community|volunteer|fundrais|christmas market|village)\b/.test(hay))
    return "Community news";
  if (/\b(business|economy|bank|retail|company|jobs|tax|prices|fares)\b/.test(hay))
    return "Business and economy";
  if (/\b(event|gig|music|concert|festival|theatre|entertainment)\b/.test(hay))
    return "Events and entertainment";
  if (/\b(history|heritage|archaeolog|museum|viking|ancient|castle)\b/.test(hay))
    return "Isle of Man history";
  if (/\b(steam packet|ferry|airport|ronaldsway|bus|road|mountain road|rail|transport|flight)\b/.test(hay))
    return "Transport and infrastructure";
  if (/\b(school|college|education|university|student|exam)\b/.test(hay))
    return "Education";
  if (/\b(tt|motorsport|football|rugby|sport|race|cycling|athletics)\b/.test(hay))
    return "Sport";
  if (/\b(tourism|visitor|hotel|travel|landmark|coastal)\b/.test(hay))
    return "Tourism";
  if (/\b(weather|met office|wind|storm|flood|climate|environment|beach|wildlife)\b/.test(hay))
    return "Weather and environment";
  return "Public services";
}

export async function getContentIntelligenceReport(options?: {
  forceRefresh?: boolean;
}): Promise<ContentIntelligencePayload> {
  if (
    !options?.forceRefresh &&
    cachedReport &&
    Date.now() - cachedReport.ts < CACHE_TTL_MS
  ) {
    return {
      ...cachedReport.payload,
      meta: { ...cachedReport.payload.meta, cached: true },
    };
  }

  const [analytics, sheetsRes, insightsRes] = await Promise.all([
    getAnalyticsReport({ range: "90d", forceRefresh: Boolean(options?.forceRefresh) }),
    isBackendConfigured()
      ? callAppsScript<RawAllSheetsResponse>("all")
      : Promise.resolve(null),
    isBackendConfigured()
      ? callAppsScript<Array<Record<string, unknown>>>("content_insights")
      : Promise.resolve(null),
  ]);

  const studio =
    sheetsRes?.ok && sheetsRes.data
      ? mapAllSheetsToStudioPayload(
          sheetsRes.data,
          sheetsRes.timestamp || new Date().toISOString()
        )
      : null;

  const stories = studio?.stories ?? [];
  const socialPosts = studio?.posts ?? [];
  const analyticsPosts = analytics.posts;

  // Load saved/dismissed recommendation states + previous weekly reports from CONTENT_INSIGHTS
  const savedInsights = insightsRes?.ok && Array.isArray(insightsRes.data) ? insightsRes.data : [];
  const previousReports: WeeklyStrategyReport[] = [...localWeeklyReports];

  for (const row of savedInsights) {
    const iType = String(row.insight_type || "");
    const id = String(row.insight_id || "");
    const status = String(row.status || "active") as "active" | "saved" | "dismissed";
    if (iType === "recommendation" && id) {
      localRecStatuses.set(id, status);
    } else if (iType === "weekly_report") {
      try {
        const parsed = JSON.parse(String(row.payload_json || "{}")) as WeeklyStrategyReport;
        if (parsed.id && !previousReports.some((r) => r.id === parsed.id)) {
          previousReports.push(parsed);
        }
      } catch {
        // ignore malformed report JSON
      }
    }
  }
  previousReports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // 1. Headline Style Analysis
  const styleLabels: Record<HeadlineStyle, string> = {
    question: "Question-Based",
    breaking: "Breaking / Urgent",
    curiosity: "Curiosity-Driven",
    informational: "Informational",
    community: "Community-Focused",
  };

  const styleMap = new Map<
    HeadlineStyle,
    { posts: number; views: number[]; eng: number[]; er: number[] }
  >();
  (Object.keys(styleLabels) as HeadlineStyle[]).forEach((s) =>
    styleMap.set(s, { posts: 0, views: [], eng: [], er: [] })
  );

  const classifiedPosts = analyticsPosts.map((p) => {
    const style = classifyHeadlineStyle(p.headline);
    const bucket = styleMap.get(style)!;
    bucket.posts += 1;
    if (p.views !== null) bucket.views.push(p.views);
    if (p.totalEngagement !== null) bucket.eng.push(p.totalEngagement);
    if (p.engagementRate !== null) bucket.er.push(p.engagementRate);
    return { ...p, style };
  });

  const avgOrNull = (arr: number[]) =>
    arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null;

  const styles: HeadlineStyleStat[] = (Object.keys(styleLabels) as HeadlineStyle[]).map(
    (style) => {
      const b = styleMap.get(style)!;
      return {
        style,
        label: styleLabels[style],
        posts: b.posts,
        avgViews: avgOrNull(b.views),
        avgEngagement: avgOrNull(b.eng),
        avgEngagementRate: avgOrNull(b.er),
      };
    }
  );

  const strongestHeadlines = [...classifiedPosts]
    .sort((a, b) => (b.views ?? -1) - (a.views ?? -1))
    .slice(0, 5)
    .map((p) => ({
      id: p.id,
      headline: p.headline,
      platform: p.platform,
      views: p.views,
      engagement: p.totalEngagement,
      style: p.style,
    }));

  // 2. Content Gap Detection across 11 IOM categories
  const contentGaps: ContentGapItem[] = IOM_CATEGORIES.map((category) => {
    const newsMatches = stories.filter(
      (s) => matchCategoryBucket(s.category, `${s.headline} ${s.summary}`) === category
    );
    const postMatches = socialPosts.filter(
      (p) => matchCategoryBucket("", `${p.headline} ${p.caption}`) === category
    );
    const pubMatches = analyticsPosts.filter(
      (p) => matchCategoryBucket(p.category, `${p.headline} ${p.caption}`) === category
    );
    const viewsList = pubMatches
      .map((p) => p.views)
      .filter((v): v is number => v !== null);
    const avgViews = avgOrNull(viewsList);

    const gapStatus: ContentGapItem["gapStatus"] =
      pubMatches.length >= 3
        ? "covered"
        : newsMatches.length > 0 || postMatches.length > 0
        ? "underrepresented"
        : "untapped";

    const note =
      gapStatus === "covered"
        ? `Covered with ${pubMatches.length} published post(s).`
        : newsMatches.length > 0
        ? `${newsMatches.length} story(ies) in NEWS but only ${pubMatches.length} published post(s).`
        : "No recent coverage in NEWS or published posts.";

    return {
      category,
      newsCount: newsMatches.length,
      socialPostsCount: postMatches.length,
      publishedCount: pubMatches.length,
      avgViews,
      gapStatus,
      note,
    };
  });

  // 3. Build grounded recommendations from real NEWS + Content Gaps + Analytics
  const topStories = [...stories]
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, 6);

  const deterministicRecs: TopicRecommendation[] = topStories.slice(0, 4).map((s) => {
    const id = `rec_${s.id}`;
    const cat = matchCategoryBucket(s.category, `${s.headline} ${s.summary}`);
    return {
      id,
      topic: sanitizeGraphicText(s.headline),
      whyItMatters: `High-relevance Isle of Man story (${s.relevanceScore}/100) in ${cat}.`,
      supportingEvidence: `Found in NEWS (${s.publishedAt.slice(0, 10)}); not yet maximized across both platforms.`,
      audienceInterest:
        analyticsPosts.length >= 3
          ? `Based on ${analyticsPosts.length} analysed posts in ${analytics.filters.startDate}..${analytics.filters.endDate}.`
          : "Insufficient historical post volume for audience interest score.",
      suggestedAngle: `Clear local explainer focusing on how this affects Isle of Man residents, linking to https://insidetheiom.com.`,
      recommendedPlatform: "both",
      suggestedFormat: "1080×1350 (4:5) Editorial Card + TikTok Explainer",
      priority: s.relevanceScore >= 80 ? "high" : "medium",
      confidence: analyticsPosts.length >= 5 ? "medium" : "low",
      dataUsed: `NEWS story ${s.id} + ${analyticsPosts.length} Buffer published posts`,
      status: localRecStatuses.get(id) ?? "active",
      relatedStoryId: s.id,
    };
  });

  // Add gap-based recommendations if space
  for (const gap of contentGaps
    .filter((g) => g.gapStatus === "underrepresented")
    .slice(0, 2)) {
    const id = `rec_gap_${gap.category.toLowerCase().replace(/[^a-z0-9]/g, "_")}`;
    deterministicRecs.push({
      id,
      topic: `Cover ${gap.category} updates in the Isle of Man`,
      whyItMatters: `${gap.newsCount} story(ies) available in NEWS with only ${gap.publishedCount} published post(s).`,
      supportingEvidence: gap.note,
      audienceInterest:
        gap.avgViews !== null
          ? `Category averages ${gap.avgViews} views across ${gap.publishedCount} post(s).`
          : "No published baseline yet in this category.",
      suggestedAngle: `Summarize key local takeaways for residents without external publisher mentions.`,
      recommendedPlatform: "instagram",
      suggestedFormat: "1080×1350 (4:5) Feature Story Card",
      priority: "medium",
      confidence: analyticsPosts.length >= 5 ? "medium" : "low",
      dataUsed: "NEWS & SOCIAL_POSTS category coverage",
      status: localRecStatuses.get(id) ?? "active",
    });
  }

  // 4. Optional AI enrichment (Gemini primary -> Groq fallback -> Statistical Engine)
  let provider: AiProviderUsed = "Statistical Engine";
  let aiFallbackNote: string | null = null;

  const sortedByViews = [...analyticsPosts].sort(
    (a, b) => (b.views ?? -1) - (a.views ?? -1)
  );
  const bestPost = sortedByViews[0];
  const weakestPost = sortedByViews[sortedByViews.length - 1];

  let weeklyReport: WeeklyStrategyReport = {
    id: `weekly_${new Date().toISOString().slice(0, 10)}`,
    createdAt: new Date().toISOString(),
    dateRange: `${analytics.filters.startDate} to ${analytics.filters.endDate}`,
    postsAnalysed: analyticsPosts.length,
    provider,
    confidence:
      analyticsPosts.length >= 15
        ? "high"
        : analyticsPosts.length >= 5
        ? "medium"
        : "low",
    publishingSummary: `Analysed ${analyticsPosts.length} published post(s) (${analytics.overview.instagramPublished} Instagram, ${analytics.overview.tiktokPublished} TikTok). Total Views: ${analytics.overview.totalViews ?? "Unavailable"}, Total Reach: ${analytics.overview.totalReach ?? "Unavailable"}, Total Engagement: ${analytics.overview.totalEngagement ?? "Unavailable"}.`,
    bestPerformingContent: bestPost
      ? `"${bestPost.headline}" (${bestPost.platform}) with ${bestPost.views ?? "Unavailable"} views and ${bestPost.totalEngagement ?? "Unavailable"} engagement.`
      : "No published posts available in this period.",
    weakestPerformingContent:
      weakestPost && analyticsPosts.length > 1
        ? `"${weakestPost.headline}" (${weakestPost.platform}) with ${weakestPost.views ?? "Unavailable"} views.`
        : "Insufficient posts to identify weakest content.",
    mostEngagingTopics:
      analytics.categoryBreakdown.length > 0
        ? analytics.categoryBreakdown
            .slice(0, 3)
            .map((c) => `${c.category} (${c.views} views, ${c.engagement} eng)`)
            .join("; ")
        : "Insufficient category data.",
    audienceInterestPatterns:
      analytics.bestInsightsSufficientData && analytics.postingDayBreakdown.length > 0
        ? `Strongest observed posting days (UTC): ${analytics.postingDayBreakdown
            .slice(0, 3)
            .map((d) => `${d.day} (avg ${d.avgViews} views)`)
            .join(", ")}.`
        : "Insufficient data (< 3 posts) to determine reliable day/time patterns.",
    recommendedTopicsNextWeek: deterministicRecs.slice(0, 4).map((r) => r.topic),
    suggestedFormats: [
      "1080×1350 (4:5) Editorial Photo Card for Instagram",
      "Short vertical explainer with readable lower-third copy for TikTok",
    ],
    headlineImprovements: [
      "Lead with the Isle of Man location or direct impact on residents in the first 6 words.",
      "Keep graphic headlines under 12 words without clickbait or external outlet names.",
    ],
    captionImprovements: [
      "Open with a 1-sentence local hook before summarizing details.",
      "End every public caption with: Read more at https://insidetheiom.com",
      "Use 8–12 Manx + topic-specific hashtags consistently.",
    ],
    strategyRecommendations: [
      "Prioritise underrepresented NEWS categories that already have high relevance scores.",
      "Review NEEDS_REVIEW drafts daily so Smart Schedule can space approved posts across active days.",
    ],
  };

  const { groqConfigured, geminiConfigured } = getAiKeyPresence();
  if (groqConfigured || geminiConfigured) {
    const aiPrompt = `You are InsideTheIOM Studio's Content Strategist.
Analyse ONLY this real data (never invent numbers or external news):
- Date range: ${analytics.filters.startDate} to ${analytics.filters.endDate}
- Posts analysed: ${analyticsPosts.length} (IG: ${analytics.overview.instagramPublished}, TT: ${analytics.overview.tiktokPublished})
- Total Views: ${analytics.overview.totalViews ?? "Unavailable"}, Reach: ${analytics.overview.totalReach ?? "Unavailable"}, Engagement: ${analytics.overview.totalEngagement ?? "Unavailable"}
- Top posts: ${JSON.stringify(sortedByViews.slice(0, 3).map((p) => ({ headline: p.headline, platform: p.platform, views: p.views, eng: p.totalEngagement })))}
- Content gaps: ${JSON.stringify(contentGaps.filter((g) => g.gapStatus !== "covered").slice(0, 5))}
- Recent NEWS headlines: ${JSON.stringify(topStories.slice(0, 5).map((s) => s.headline))}

Return JSON with keys:
{
  "headlineImprovements": string[] (2-3 items),
  "captionImprovements": string[] (2-3 items, must keep https://insidetheiom.com CTA),
  "strategyRecommendations": string[] (2-3 items)
}`;

    const aiRes = await generateStructuredAiJson<{
      headlineImprovements?: string[];
      captionImprovements?: string[];
      strategyRecommendations?: string[];
    }>(aiPrompt);

    provider = aiRes.provider;
    aiFallbackNote = aiRes.note;
    if (aiRes.ok && aiRes.data) {
      weeklyReport = {
        ...weeklyReport,
        provider,
        headlineImprovements:
          aiRes.data.headlineImprovements?.length
            ? aiRes.data.headlineImprovements
            : weeklyReport.headlineImprovements,
        captionImprovements:
          aiRes.data.captionImprovements?.length
            ? aiRes.data.captionImprovements
            : weeklyReport.captionImprovements,
        strategyRecommendations:
          aiRes.data.strategyRecommendations?.length
            ? aiRes.data.strategyRecommendations
            : weeklyReport.strategyRecommendations,
      };
    }
  } else {
    aiFallbackNote =
      "Neither GROQ_API_KEY nor GEMINI_API_KEY is configured on Next.js server; displaying Statistical Engine analysis grounded in actual Buffer & Google Sheets metrics.";
  }

  const payload: ContentIntelligencePayload = {
    ok: true,
    meta: {
      generatedAt: new Date().toISOString(),
      provider,
      aiFallbackNote,
      dateRange: `${analytics.filters.startDate} to ${analytics.filters.endDate}`,
      postsAnalysed: analyticsPosts.length,
      instagramPostsAnalysed: analytics.overview.instagramPublished,
      tiktokPostsAnalysed: analytics.overview.tiktokPublished,
      missingAnalytics: [
        "Impressions (not exposed by Buffer API)",
        "Account Follower Growth (not exposed by Buffer Channel API)",
        "TikTok Saves (not exposed by Buffer for TikTok)",
      ],
      limitations: [
        "Buffer Free Plan aggregatedPostMetrics is limited to 31 days; 90-day analysis is computed from sent posts.",
        analyticsPosts.length < 5
          ? "Small dataset (< 5 posts in 90d window); confidence is marked Low."
          : "Historical comparisons are limited to posts synced through Buffer.",
      ],
      cached: false,
    },
    headlineIntelligence: {
      styles,
      strongestHeadlines,
      guidance: weeklyReport.headlineImprovements,
    },
    captionIntelligence: {
      recommendations: [
        {
          area: "Opening Hook",
          finding: "Short local-first openings retain scrollers on 4:5 and 9:16 feeds.",
          suggestion: "Start with the Isle of Man impact in the first 100 characters.",
        },
        {
          area: "Public CTA & Publisher Hygiene",
          finding: "External publisher names and links reduce brand authority.",
          suggestion:
            "Keep captions publisher-free and always close with: Read more at https://insidetheiom.com",
        },
        {
          area: "Platform Split",
          finding: "Instagram rewards saved/shared summaries; TikTok rewards crisp single-hook context.",
          suggestion:
            "Use structured 2-paragraph summaries for Instagram and a punchier 1–2 sentence hook for TikTok.",
        },
        {
          area: "Hashtags & SEO",
          finding: "Consistent Manx geo-tags improve local discovery.",
          suggestion: "Include 8–12 tags combining #IsleOfMan, #InsideTheIOM, and topic tags.",
        },
      ],
    },
    contentGaps,
    recommendations: deterministicRecs,
    weeklyReport,
    previousReports,
  };

  cachedReport = { ts: Date.now(), payload };
  return payload;
}

export async function handleIntelligenceAction(body: {
  action: string;
  recommendationId?: string;
  recommendation?: TopicRecommendation;
  headline?: string;
  caption?: string;
  platform?: "instagram" | "tiktok";
}): Promise<{
  ok: boolean;
  message?: string;
  result?: unknown;
  error?: string;
}> {
  const action = body.action;

  if (
    (action === "save_recommendation" || action === "dismiss_recommendation") &&
    body.recommendationId
  ) {
    const nextStatus = action === "save_recommendation" ? "saved" : "dismissed";
    localRecStatuses.set(body.recommendationId, nextStatus);
    cachedReport = null;

    if (isBackendConfigured()) {
      await postToAppsScript("save_content_insight", {
        insight: {
          insight_id: body.recommendationId,
          insight_type: "recommendation",
          status: nextStatus,
          title: body.recommendation?.topic || body.recommendationId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          date_range: "",
          posts_analysed: 0,
          confidence: body.recommendation?.confidence || "medium",
          payload_json: JSON.stringify(body.recommendation || {}),
        },
      });
    }
    return { ok: true, message: `Recommendation ${nextStatus}.` };
  }

  if (action === "generate_weekly_report") {
    const intel = await getContentIntelligenceReport({ forceRefresh: true });
    localWeeklyReports.unshift(intel.weeklyReport);
    if (isBackendConfigured()) {
      await postToAppsScript("save_content_insight", {
        insight: {
          insight_id: intel.weeklyReport.id,
          insight_type: "weekly_report",
          status: "saved",
          title: `Weekly Strategy Report (${intel.weeklyReport.dateRange})`,
          created_at: intel.weeklyReport.createdAt,
          updated_at: intel.weeklyReport.createdAt,
          date_range: intel.weeklyReport.dateRange,
          posts_analysed: intel.weeklyReport.postsAnalysed,
          confidence: intel.weeklyReport.confidence,
          payload_json: JSON.stringify(intel.weeklyReport),
        },
      });
    }
    return {
      ok: true,
      message: "Weekly strategy report generated and saved.",
      result: intel.weeklyReport,
    };
  }

  if (action === "create_draft_from_recommendation" && body.recommendation) {
    const rec = body.recommendation;
    const cleanHeadline = sanitizeGraphicText(rec.topic).slice(0, 110);
    const cleanCaption = sanitizePublicCopy(
      `${cleanHeadline}\n\n${rec.suggestedAngle}`,
      { includeWebsiteCta: true }
    );
    const tags = normalizeHashtags(["#IsleOfMan", "#InsideTheIOM", "#ManxNews"]);

    if (!isBackendConfigured()) {
      return {
        ok: true,
        message: "Draft prepared in Demo Mode (status: NEEDS_REVIEW).",
        result: { headline: cleanHeadline, caption: cleanCaption, hashtags: tags },
      };
    }

    const articleId = rec.relatedStoryId || `rec_${Date.now()}`;
    const res = await postToAppsScript("upsert_post_for_article", {
      article_id: articleId,
      platform: rec.recommendedPlatform === "tiktok" ? "TIKTOK" : "INSTAGRAM",
      headline: cleanHeadline,
      caption: cleanCaption,
      hashtags: tags.join(" "),
      supporting_text: sanitizeGraphicText(rec.whyItMatters),
      status: "NEEDS_REVIEW",
    });

    if (!res.ok) {
      return { ok: false, error: res.error || "Failed to save NEEDS_REVIEW draft." };
    }
    return {
      ok: true,
      message: "Draft created in SOCIAL_POSTS with status NEEDS_REVIEW.",
    };
  }

  if (action === "improve_headline" && body.headline) {
    const base = sanitizeGraphicText(body.headline);
    const ai = await generateStructuredAiJson<{ suggestions?: string[] }>(
      `Suggest 3 accurate, non-clickbait Isle of Man news headline alternatives (max 12 words each, no external publisher names) for: "${base}". Return JSON: {"suggestions": string[]}.`
    );
    const suggestions =
      ai.ok && ai.data?.suggestions?.length
        ? ai.data.suggestions.map((s) => sanitizeGraphicText(s))
        : [
            base,
            `Isle of Man: ${base}`,
            `What ${base.toLowerCase()} means for local residents`,
          ];
    return { ok: true, result: { provider: ai.provider, suggestions } };
  }

  if (action === "rewrite_caption" && body.caption) {
    const plat = body.platform || "instagram";
    const clean = sanitizePublicCopy(body.caption, { includeWebsiteCta: true });
    const ai = await generateStructuredAiJson<{ rewritten?: string }>(
      `Rewrite this InsideTheIOM ${plat} caption for clarity, local Isle of Man relevance, and strong opening hook. Never mention external publishers. End with "Read more at https://insidetheiom.com". Input: "${clean}". Return JSON: {"rewritten": string}.`
    );
    const rewritten = sanitizePublicCopy(
      ai.ok && ai.data?.rewritten ? ai.data.rewritten : clean,
      { includeWebsiteCta: true }
    );
    return { ok: true, result: { provider: ai.provider, rewritten } };
  }

  return { ok: false, error: "Unsupported intelligence action." };
}
