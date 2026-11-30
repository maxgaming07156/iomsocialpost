import { generateStructuredAiJson } from "@/lib/aiProvider";
import {
  callAppsScript,
  isBackendConfigured,
  postToAppsScript,
} from "@/lib/appsScriptClient";
import { getAnalyticsReport } from "@/lib/analyticsService";
import {
  acquirePersistentLock,
  appendAutomationLogPersistent,
  loadAutomationStatePersistent,
  releasePersistentLock,
  saveAutomationConfigPersistent,
  upsertAutomationJobPersistent,
} from "@/lib/automationStore";
import {
  createBufferPost,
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
import { readPublishingControls } from "@/lib/publishingControls";
import { renderServerGraphicPng } from "@/lib/serverGraphicRenderer";
import {
  mapAllSheetsToStudioPayload,
  RawAllSheetsResponse,
} from "@/lib/sheetMappers";
import {
  isSupabaseConfigured,
  uploadToSupabaseStorage,
} from "@/lib/supabaseStorage";
import {
  isleOfManLocalToUtcIso,
  utcIsoToIsleOfManLocal,
} from "@/lib/timezone";
import {
  AutomationJobKey,
  AutomationRunLog,
  SmartScheduleConfig,
} from "@/types/automation";
import { NewsStory, Platform, SocialPost } from "@/types/studio";

const DEFAULT_IOM_RSS_FEEDS: Array<{ name: string; url: string; category: string }> = [
  { name: "BBC Isle of Man", url: "https://feeds.bbci.co.uk/news/world/europe/isle_of_man/rss.xml", category: "Local News" },
  { name: "Manx Radio", url: "https://www.manxradio.com/news/isle-of-man-news/rss/", category: "Local News" },
  { name: "Isle of Man Government", url: "https://www.gov.im/news/rss/", category: "Government" },
  { name: "Gef", url: "https://gef.im/feed/", category: "Community" },
  { name: "Isle of Man Today", url: "https://www.iomtoday.co.im/rss", category: "Local News" },
  { name: "3FM", url: "https://www.three.fm/news/isle-of-man-news/rss/", category: "Local News" },
  { name: "Energy FM", url: "https://www.energyfm.net/cms/rss.xml", category: "Local News" },
  { name: "Isle of Man TT", url: "https://www.iomttraces.com/rss/", category: "Motorsport" },
];

const IOM_HIGH_VALUE_KEYWORDS = [
  "isle of man",
  "douglas",
  "ramsey",
  "peel",
  "castletown",
  "tynwald",
  "steam packet",
  "tt",
  "manx",
  "airport",
  "ronaldsway",
  "mountain road",
  "government",
  "festival",
  "weather",
  "warning",
  "heritage",
  "archaeology",
];

async function withRetry<T>(
  fn: () => Promise<T>,
  retries: number,
  shouldRetry: (err: unknown) => boolean = () => true
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === retries || !shouldRetry(err)) break;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastErr;
}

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

function extractXmlTag(block: string, tag: string): string {
  const match = block.match(
    new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i")
  );
  return match ? stripHtml(match[1]) : "";
}

function decodeHtmlEntities(str: string): string {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function extractRssItems(
  xml: string,
  sourceName: string,
  category: string
): Array<{
  headline: string;
  summary: string;
  source: string;
  sourceUrl: string;
  imageUrl?: string;
  publishedAt: string;
  category: string;
}> {
  const items: Array<{
    headline: string;
    summary: string;
    source: string;
    sourceUrl: string;
    imageUrl?: string;
    publishedAt: string;
    category: string;
  }> = [];

  const matches = xml.match(/<(item|entry)[\s\S]*?<\/\1>/gi) ?? [];
  for (const rawItem of matches.slice(0, 12)) {
    const headline = extractXmlTag(rawItem, "title");
    const summary =
      extractXmlTag(rawItem, "description") ||
      extractXmlTag(rawItem, "summary") ||
      extractXmlTag(rawItem, "content");
    const linkMatch = decodeHtmlEntities(
      rawItem.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ||
        extractXmlTag(rawItem, "link")
    );
    const pubDate =
      extractXmlTag(rawItem, "pubDate") ||
      extractXmlTag(rawItem, "published") ||
      extractXmlTag(rawItem, "updated") ||
      new Date().toISOString();
    const rawImgMatch =
      rawItem.match(/<media:content[^>]+url=["']([^"']+)["']/i)?.[1] ||
      rawItem.match(/<enclosure[^>]+url=["']([^"']+)["']/i)?.[1];
    const imgMatch = rawImgMatch ? decodeHtmlEntities(rawImgMatch) : undefined;

    if (headline && linkMatch) {
      items.push({
        headline,
        summary,
        source: sourceName,
        sourceUrl: linkMatch,
        imageUrl: imgMatch,
        publishedAt: pubDate,
        category,
      });
    }
  }
  return items;
}

export function scoreStoryRelevance(headline: string, summary: string): number {
  const haystack = `${headline} ${summary}`.toLowerCase();
  let score = 45;
  for (const kw of IOM_HIGH_VALUE_KEYWORDS) {
    if (haystack.includes(kw)) score += 10;
  }
  if (summary.length > 80) score += 10;
  return Math.min(100, Math.max(10, score));
}

function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function computeNextSmartScheduleSlots(
  schedule: SmartScheduleConfig,
  existingScheduledIso: string[],
  count: number,
  preferredDaysFromAnalytics?: string[]
): { slots: string[]; analyticsInsightNote: string } {
  const slots: string[] = [];
  const usedTimes = existingScheduledIso
    .map((s) => Date.parse(s))
    .filter((t) => !Number.isNaN(t));

  const minGapMs = Math.max(1, schedule.minHoursBetweenPosts) * 3600 * 1000;
  const times =
    schedule.preferredTimes.length > 0
      ? schedule.preferredTimes
      : ["09:00", "17:30"];

  const activeDaysSet = new Set(
    schedule.activeDays.length > 0
      ? schedule.activeDays
      : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
  );
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  const now = new Date();
  for (let dayOffset = 0; dayOffset < 14 && slots.length < count; dayOffset++) {
    const candidateDay = new Date(now);
    candidateDay.setDate(now.getDate() + dayOffset);
    const dayName = dayNames[candidateDay.getDay()];
    if (!activeDaysSet.has(dayName)) continue;

    const iomDateStr = utcIsoToIsleOfManLocal(candidateDay.toISOString()).slice(0, 10);
    const sameDayCount = usedTimes.filter((ts) => {
      return utcIsoToIsleOfManLocal(new Date(ts).toISOString()).slice(0, 10) === iomDateStr;
    }).length;

    if (sameDayCount >= schedule.maxScheduledPerDay) continue;

    let scheduledForDay = sameDayCount;
    for (const hhmm of times) {
      if (scheduledForDay >= schedule.postsPerDay) break;
      if (scheduledForDay >= schedule.maxScheduledPerDay) break;
      if (slots.length >= count) break;

      const [hh, mm] = hhmm.split(":").map((n) => String(Number(n) || 0).padStart(2, "0"));
      const slotIso = isleOfManLocalToUtcIso(`${iomDateStr}T${hh}:${mm}`);
      const ts = Date.parse(slotIso);
      if (Number.isNaN(ts) || ts <= Date.now() + 15 * 60 * 1000) continue;

      const tooClose = usedTimes.some((u) => Math.abs(u - ts) < minGapMs);
      if (tooClose) continue;

      usedTimes.push(ts);
      scheduledForDay += 1;
      slots.push(slotIso);
    }
  }

  const analyticsInsightNote =
    schedule.useAnalyticsTiming &&
    preferredDaysFromAnalytics &&
    preferredDaysFromAnalytics.length > 0
      ? `Analytics suggests stronger engagement on: ${preferredDaysFromAnalytics.join(", ")}.`
      : "Using configured preferred times (insufficient historical analytics for day optimization).";

  return { slots, analyticsInsightNote };
}

async function loadStudioStateSafe() {
  if (!isBackendConfigured()) {
    return null;
  }
  const res = await callAppsScript<RawAllSheetsResponse>("all");
  if (!res.ok || !res.data) return null;
  return mapAllSheetsToStudioPayload(
    res.data,
    res.timestamp || new Date().toISOString()
  );
}

function buildEditorialCaptions(story: NewsStory): {
  headline: string;
  supportingText: string;
  instagramCaption: string;
  tiktokCaption: string;
  hashtags: string[];
} {
  const cleanHeadline = sanitizeGraphicText(story.headline).slice(0, 110);
  const cleanSummary = sanitizeGraphicText(story.summary || story.headline).slice(
    0,
    240
  );

  const igRaw = `${cleanHeadline}\n\n${cleanSummary}\n\nWhat do you make of this?`;
  const ttRaw = `${cleanHeadline} — ${cleanSummary}`;

  const instagramCaption = sanitizePublicCopy(igRaw, {
    includeWebsiteCta: true,
  });
  const tiktokCaption = sanitizePublicCopy(ttRaw, {
    includeWebsiteCta: true,
  });

  const hashtags = normalizeHashtags([
    "#IsleOfMan",
    "#InsideTheIOM",
    "#ManxNews",
    story.category ? `#${story.category.replace(/[^a-zA-Z0-9]/g, "")}` : "#IOM",
  ]);

  return {
    headline: cleanHeadline,
    supportingText: cleanSummary,
    instagramCaption,
    tiktokCaption,
    hashtags,
  };
}

export async function runAutomation(
  target: AutomationJobKey | "all_pipeline",
  options: { manual?: boolean; publicOrigin?: string } = {}
): Promise<AutomationRunLog> {
  const loadedState = await loadAutomationStatePersistent();
  const cfg = loadedState.config;
  const startedAt = new Date().toISOString();
  const executionId = `exec_${Date.now()}`;
  const lockKey = `lock_${target === "all_pipeline" ? "all_pipeline" : target}`;

  const updateJobState = (
    key: AutomationJobKey,
    patch: Partial<(typeof cfg.jobs)[number]>
  ) => {
    cfg.jobs = cfg.jobs.map((j) => (j.key === key ? { ...j, ...patch } : j));
  };

  if (!options.manual && !cfg.masterEnabled) {
    const skipped: AutomationRunLog = {
      id: `run_${Date.now()}`,
      automationKey: target,
      automationName: target,
      startedAt,
      completedAt: new Date().toISOString(),
      status: "skipped",
      storiesDiscovered: 0,
      draftsGenerated: 0,
      imagesSelected: 0,
      graphicsGenerated: 0,
      postsScheduled: 0,
      errors: [],
      details: "Skipped: Master automation switch is OFF.",
    };
    await appendAutomationLogPersistent(skipped);
    return skipped;
  }

  const locked = await acquirePersistentLock(lockKey, executionId, 600000);
  if (!locked) {
    const overlapLog: AutomationRunLog = {
      id: `run_${Date.now()}`,
      automationKey: target,
      automationName: target,
      startedAt,
      completedAt: new Date().toISOString(),
      status: "skipped",
      storiesDiscovered: 0,
      draftsGenerated: 0,
      imagesSelected: 0,
      graphicsGenerated: 0,
      postsScheduled: 0,
      errors: ["Overlapping execution prevented by persistent Google Sheets lock."],
      details: "Another run for this automation is already in progress.",
    };
    await appendAutomationLogPersistent(overlapLog);
    return overlapLog;
  }

  await upsertAutomationJobPersistent({
    job_id: executionId,
    job_type: target,
    related_id: options.manual ? "manual" : "cron",
    job_status: "RUNNING",
    execution_attempt: 1,
    created_at: startedAt,
    updated_at: startedAt,
    last_error: "",
  });

  const errors: string[] = [];
  let storiesDiscovered = 0;
  let draftsGenerated = 0;
  let imagesSelected = 0;
  let graphicsGenerated = 0;
  let postsScheduled = 0;
  const detailsParts: string[] = [];

  try {
    const studio = await loadStudioStateSafe();
    const existingNews = studio?.stories ?? [];
    const existingPosts = studio?.posts ?? [];
    const existingQueue = studio?.queue ?? [];

    const existingTitleKeys = new Set(
      existingNews.map((n) => normalizeTitleKey(n.headline))
    );
    const existingUrls = new Set(
      existingNews.map((n) => n.sourceUrl.trim().toLowerCase()).filter(Boolean)
    );

    const shouldRun = (k: AutomationJobKey) => {
      if (target === k) return true;
      if (target !== "all_pipeline") return false;
      const job = cfg.jobs.find((j) => j.key === k);
      return Boolean(job?.enabled);
    };

    // 1. News Discovery & Scoring
    if (shouldRun("news_discovery") || shouldRun("news_scoring")) {
      updateJobState("news_discovery", { status: "running", lastError: null });
      updateJobState("news_scoring", { status: "running", lastError: null });

      const feedList =
        studio?.settings.newsSources && studio.settings.newsSources.length > 0
          ? studio.settings.newsSources
              .filter((s) => s.enabled && s.feedUrl)
              .map((s) => ({ name: s.name, url: s.feedUrl, category: "Local News" }))
          : DEFAULT_IOM_RSS_FEEDS;

      const feedResults = await Promise.allSettled(
        feedList.map(async (feed) => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          try {
            const res = await fetch(feed.url, {
              signal: controller.signal,
              cache: "no-store",
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const xml = await res.text();
            return extractRssItems(xml, feed.name, feed.category);
          } finally {
            clearTimeout(timer);
          }
        })
      );

      let newCount = 0;
      let eligibleCount = 0;
      let failedFeeds = 0;
      let persistedCount = 0;
      const discoveredForSheets: Array<{
        article_id: string;
        source_id: string;
        source_name: string;
        original_title: string;
        description: string;
        source_url: string;
        image_url: string;
        published_at: string;
        discovered_at: string;
        relevance_score: number;
        status: string;
      }> = [];
      const discoveredStoriesLocal: NewsStory[] = [];

      for (let i = 0; i < feedResults.length; i++) {
        const res = feedResults[i];
        if (res.status === "rejected") {
          failedFeeds++;
          errors.push(`Feed ${feedList[i].name} failed: ${String(res.reason)}`);
          continue;
        }
        for (const item of res.value) {
          const tKey = normalizeTitleKey(item.headline);
          const uKey = item.sourceUrl.trim().toLowerCase();
          if (
            cfg.rules.preventDuplicateStories &&
            (existingTitleKeys.has(tKey) || existingUrls.has(uKey))
          ) {
            continue;
          }
          existingTitleKeys.add(tKey);
          existingUrls.add(uKey);
          newCount++;
          const score = scoreStoryRelevance(item.headline, item.summary);
          if (score >= cfg.rules.relevanceThreshold) {
            eligibleCount++;
          }
          const articleId = `ART_${Date.now()}_${newCount}`;
          const discoveredAt = new Date().toISOString();
          const sourceId = item.source
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, "_")
            .slice(0, 24);

          discoveredForSheets.push({
            article_id: articleId,
            source_id: sourceId,
            source_name: item.source,
            original_title: item.headline,
            description: item.summary,
            source_url: item.sourceUrl,
            image_url: item.imageUrl || "",
            published_at: item.publishedAt,
            discovered_at: discoveredAt,
            relevance_score: score,
            status: score >= cfg.rules.relevanceThreshold ? "AI_APPROVED" : "NEW",
          });

          discoveredStoriesLocal.push({
            id: articleId,
            headline: item.headline,
            summary: item.summary || item.headline,
            source: item.source,
            sourceUrl: item.sourceUrl,
            imageUrl: item.imageUrl || undefined,
            category: item.category || "Local News",
            publishedAt: item.publishedAt,
            discoveredAt,
            relevanceScore: score,
            aiDecision: score >= cfg.rules.relevanceThreshold ? "Publish" : "Review",
            aiProvider: "Pipeline",
            aiReasoning: `Scored ${score}/100 by Isle of Man relevance engine.`,
            processingStatus: score >= cfg.rules.relevanceThreshold ? "AI_APPROVED" : "NEW",
            location: "Isle of Man",
          });
        }
      }

      // Persist discovered stories to Google Sheets NEWS tab (cap 30 per run to stay within Apps Script limits)
      if (isBackendConfigured() && discoveredForSheets.length > 0) {
        const batch = discoveredForSheets.slice(0, 30);
        const saveRes = await postToAppsScript<{ saved_count?: number }>(
          "save_discovered_news",
          { items: batch }
        );
        if (saveRes.ok) {
          persistedCount = saveRes.data?.saved_count ?? batch.length;
        } else {
          errors.push(`Failed saving discovered stories to NEWS: ${saveRes.error}`);
        }
      }

      // Prepend newly discovered stories so post_preparation can process them in this same run
      if (discoveredStoriesLocal.length > 0) {
        existingNews.unshift(...discoveredStoriesLocal);
      }

      storiesDiscovered = newCount;
      const doneAt = new Date().toISOString();
      updateJobState("news_discovery", {
        status: failedFeeds === feedList.length ? "error" : "success",
        lastRunAt: doneAt,
        lastError: failedFeeds > 0 ? `${failedFeeds} feed(s) failed` : null,
      });
      updateJobState("news_scoring", {
        status: "success",
        lastRunAt: doneAt,
        lastError: null,
      });
      detailsParts.push(
        `Discovery: ${newCount} new story(ies) (${persistedCount} saved to NEWS), ${eligibleCount} >= ${cfg.rules.relevanceThreshold} score (${failedFeeds} feed error(s)).`
      );
    }

    // 2. Content Preparation (Captions + Image + NEEDS_REVIEW Drafts)
    if (
      shouldRun("caption_generation") ||
      shouldRun("image_discovery") ||
      shouldRun("graphic_generation") ||
      shouldRun("post_preparation")
    ) {
      for (const k of [
        "caption_generation",
        "image_discovery",
        "graphic_generation",
        "post_preparation",
      ] as AutomationJobKey[]) {
        if (shouldRun(k)) updateJobState(k, { status: "running", lastError: null });
      }

      let prepError: string | null = null;
      const storiesWithPosts = new Set(existingPosts.map((p) => p.storyId));
      const candidateStories = existingNews
        .filter((s) => s.relevanceScore >= cfg.rules.relevanceThreshold)
        .filter((s) => !storiesWithPosts.has(s.id))
        .slice(0, cfg.rules.dailyPostLimit);

      for (const story of candidateStories) {
        const storyLockKey = `lock_story_${story.id}`;
        if (!(await acquirePersistentLock(storyLockKey, executionId, 300000))) continue;
        try {
          let copy = buildEditorialCaptions(story);

          // Use Groq (primary) or Gemini (optional fallback) when configured
          if (process.env.GROQ_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim()) {
            const ai = await generateStructuredAiJson<{
              social_headline?: string;
              graphic_description?: string;
              instagram_caption?: string;
              tiktok_caption?: string;
              hashtags?: string[];
            }>(
              `Create editorial social copy for InsideTheIOM (Isle of Man). Never mention external publishers or invent facts. End both captions with https://insidetheiom.com.
Title: ${story.headline}
Details: ${story.summary}
Return JSON: {"social_headline": string, "graphic_description": string, "instagram_caption": string, "tiktok_caption": string, "hashtags": string[]}`
            );
            if (ai.ok && ai.data) {
              copy = {
                headline: ai.data.social_headline
                  ? sanitizeGraphicText(ai.data.social_headline).slice(0, 110)
                  : copy.headline,
                supportingText: ai.data.graphic_description
                  ? sanitizeGraphicText(ai.data.graphic_description).slice(0, 240)
                  : copy.supportingText,
                instagramCaption: ai.data.instagram_caption
                  ? sanitizePublicCopy(ai.data.instagram_caption, { includeWebsiteCta: true })
                  : copy.instagramCaption,
                tiktokCaption: ai.data.tiktok_caption
                  ? sanitizePublicCopy(ai.data.tiktok_caption, { includeWebsiteCta: true })
                  : copy.tiktokCaption,
                hashtags: Array.isArray(ai.data.hashtags)
                  ? normalizeHashtags(ai.data.hashtags)
                  : copy.hashtags,
              };
            }
          }

          // Image discovery using existing intelligent selector
          let imageStatusNote = "";
          let selectedBgUrl: string | null = null;
          let selectedPhotoCredit: string | null = null;
          try {
            const imgRes = await withRetry(
              () =>
                autoSelectArticleImage({
                  headline: story.headline,
                  description: story.summary,
                  articleImageUrl: story.imageUrl || null,
                }),
              cfg.rules.autoRetryRecoverableFailures ? cfg.rules.maxRetries : 0
            );
            if (imgRes.ok && imgRes.selected) {
              imagesSelected++;
              selectedBgUrl = imgRes.selected.originalUrl || null;
              selectedPhotoCredit =
                imgRes.selected.attributionText || imgRes.selected.sourceName || null;
              if (
                cfg.rules.flagUncertainLicensing &&
                imgRes.selected.licenceCategory === "ARTICLE_ORIGINAL"
              ) {
                imageStatusNote = " [FLAG: Verify original article image reuse rights before approving]";
              }
            } else if (cfg.rules.flagMissingImages) {
              imageStatusNote = " [FLAG: No verified image found — manual review needed]";
            }
          } catch (imgErr) {
            errors.push(`Image search failed for ${story.id}: ${String(imgErr)}`);
            imageStatusNote = " [FLAG: Image search error]";
          }

          // Render genuine 1080x1350 branded PNG and upload to Supabase Storage
          let finalGraphicUrl = "";
          if (isSupabaseConfigured()) {
            const rendered = await renderServerGraphicPng({
              headline: copy.headline,
              supportingText: copy.supportingText,
              categoryLabel: story.category || "ISLE OF MAN",
              template: /\b(warning|closed|alert|breaking|freezes|suspended)\b/i.test(copy.headline)
                ? "breaking"
                : "general",
              backgroundImageUrl: selectedBgUrl,
              photoCredit: selectedPhotoCredit,
            });
            if (rendered.ok) {
              const uploadRes = await uploadToSupabaseStorage({
                buffer: rendered.buffer,
                mimeType: "image/png",
                folder: "graphics",
                headline: copy.headline,
                uniqueId: story.id,
              });
              if (uploadRes.ok) {
                finalGraphicUrl = uploadRes.publicUrl;
                graphicsGenerated++;
                if (isBackendConfigured()) {
                  await postToAppsScript("save_media_record", {
                    media_id: `MED_${story.id}`,
                    article_id: story.id,
                    file_name: uploadRes.fileName,
                    storage_path: uploadRes.storagePath,
                    image_url: uploadRes.publicUrl,
                    headline: copy.headline,
                    dimensions: "1080×1350",
                    storage_provider: "SUPABASE",
                    upload_status: "UPLOADED",
                    image_source: "InsideTheIOM Studio",
                    permission_status: "OWNED",
                    credit: selectedPhotoCredit || "InsideTheIOM",
                    file_size: `${Math.max(1, Math.round(uploadRes.fileSizeBytes / 1024))} KB`,
                    mime_type: "image/png",
                  }).catch(() => undefined);
                }
              } else {
                errors.push(`Supabase upload failed for ${story.id}: ${uploadRes.error}`);
              }
            } else {
              errors.push(`Graphic render failed for ${story.id}: ${rendered.error}`);
            }
          }

          if (isBackendConfigured()) {
            for (const plat of cfg.schedule.platforms) {
              const captionText =
                plat === "instagram" ? copy.instagramCaption : copy.tiktokCaption;
              const upsertRes = await postToAppsScript("upsert_post_for_article", {
                article_id: story.id,
                platform: plat.toUpperCase(),
                headline: copy.headline,
                caption: captionText,
                hashtags: copy.hashtags.join(" "),
                supporting_text: `${copy.supportingText}${imageStatusNote}`.slice(0, 1000),
                graphic_url: finalGraphicUrl,
                status: "NEEDS_REVIEW",
              });
              if (upsertRes.ok) {
                draftsGenerated++;
              } else {
                prepError = `Failed saving ${plat} NEEDS_REVIEW draft for ${story.id}: ${upsertRes.error}`;
                errors.push(prepError);
              }
            }
          } else {
            draftsGenerated += cfg.schedule.platforms.length;
          }
        } finally {
          await releasePersistentLock(`lock_story_${story.id}`);
        }
      }

      const doneAt = new Date().toISOString();
      for (const k of [
        "caption_generation",
        "image_discovery",
        "graphic_generation",
        "post_preparation",
      ] as AutomationJobKey[]) {
        if (shouldRun(k)) {
          updateJobState(k, {
            status: prepError ? "error" : "success",
            lastRunAt: doneAt,
            lastError: prepError,
          });
        }
      }
      detailsParts.push(
        `Prepared ${draftsGenerated} NEEDS_REVIEW draft(s) across ${candidateStories.length} eligible story(ies); ${imagesSelected} image(s) verified.`
      );
    }

    // 3. Buffer Queue Management (STRICTLY APPROVED ONLY)
    if (shouldRun("queue_management")) {
      updateJobState("queue_management", { status: "running", lastError: null });

      let queueError: string | null = null;
      const controls = await readPublishingControls();
      const queuedPostIds = new Set(existingQueue.map((q) => q.postId));
      const postsById = new Map(existingPosts.map((p) => [p.id, p]));

      // 1) Approved posts not yet in QUEUE
      const approvedUnqueued: Array<{ post: SocialPost; presetSlotIso?: string }> = existingPosts
        .filter(
          (p) =>
            p.status === "APPROVED" &&
            !queuedPostIds.has(p.id) &&
            cfg.schedule.platforms.includes(p.platform as Platform) &&
            Boolean(p.graphicUrl)
        )
        .map((post) => ({ post }));

      // 2) Existing QUEUE items with status=SCHEDULED and empty platformPostId (never sent to Buffer yet)
      for (const q of existingQueue) {
        if (
          q.status.toUpperCase() === "SCHEDULED" &&
          !q.platformPostId &&
          q.scheduledAt &&
          Date.parse(q.scheduledAt) > Date.now()
        ) {
          const linked = postsById.get(q.postId);
          if (linked && linked.graphicUrl) {
            approvedUnqueued.push({ post: linked, presetSlotIso: q.scheduledAt });
          }
        }
      }

      if (approvedUnqueued.length > 0 && !controls.publishingEnabled) {
        detailsParts.push(
          "Queue management skipped Buffer submission: Global Publishing is OFF in Settings."
        );
      } else if (approvedUnqueued.length > 0 && isBufferConfigured()) {
        const bufferStatus = await getBufferConnectionStatus();
        if (!bufferStatus.ok) {
          queueError = bufferStatus.error || "Buffer connection unavailable.";
          errors.push(queueError);
        } else {
          const existingScheduledIso = existingQueue
            .map((q) => q.scheduledAt)
            .filter(Boolean);
          const { slots } = computeNextSmartScheduleSlots(
            cfg.schedule,
            existingScheduledIso,
            approvedUnqueued.length
          );

          const publicOrigin =
            options.publicOrigin || "https://iomsocialpost.vercel.app";

          for (let i = 0; i < approvedUnqueued.length; i++) {
            const { post, presetSlotIso } = approvedUnqueued[i];
            const slotIso = presetSlotIso || slots[i];
            if (!slotIso) break;

            const publishLock = `lock_publish_${post.id}`;
            if (!(await acquirePersistentLock(publishLock, executionId, 300000))) {
              continue;
            }

            try {
              const channel =
                post.platform === "instagram"
                  ? bufferStatus.instagramChannel
                  : bufferStatus.tiktokChannel;
              if (!channel || channel.isDisconnected || channel.isLocked) {
                errors.push(`Buffer channel unavailable for ${post.platform}`);
                continue;
              }

              const mediaCheck = await prepareAndVerifyMediaUrl(
                post.graphicUrl || "",
                publicOrigin,
                post.platform
              );
              if (!mediaCheck.ok || !mediaCheck.url) {
                const msg = `Media URL invalid for ${post.id}: ${mediaCheck.error}`;
                errors.push(msg);
                if (isBackendConfigured()) {
                  await postToAppsScript("record_publish_result", {
                    post_id: post.id,
                    platform: post.platform,
                    status: "FAILED",
                    error_message: msg,
                  }).catch(() => undefined);
                }
                continue;
              }

              try {
                const created = await withRetry(
                  () =>
                    createBufferPost({
                      channelId: channel.id,
                      platform: post.platform,
                      text: `${post.caption}\n\n${post.hashtags.join(" ")}`.trim(),
                      schedulingType: channel.supportedSchedulingType,
                      mode: "customScheduled",
                      dueAt: slotIso,
                      saveToDraft: controls.testMode,
                      imageUrl: mediaCheck.url,
                    }),
                  cfg.rules.autoRetryRecoverableFailures ? cfg.rules.maxRetries : 0
                );

                if (created.ok && created.post?.id) {
                  postsScheduled++;
                  if (isBackendConfigured()) {
                    await postToAppsScript("enqueue_post", {
                      post_id: post.id,
                      scheduled_at: slotIso,
                    });
                    await postToAppsScript("record_publish_result", {
                      post_id: post.id,
                      platform: post.platform,
                      status: controls.testMode
                        ? "DRAFT"
                        : created.post.schedulingType === "notification"
                        ? "NOTIFICATION_REQUIRED"
                        : "SCHEDULED",
                      job_id: `auto_${created.post.id}`,
                      platform_post_id: created.post.id,
                      buffer_post_id: created.post.id,
                      scheduled_at: slotIso,
                    });
                  }
                } else {
                  queueError = `Buffer rejected post ${post.id}: ${created.error || "Missing post ID"}`;
                  errors.push(queueError);
                  if (isBackendConfigured()) {
                    await postToAppsScript("record_publish_result", {
                      post_id: post.id,
                      platform: post.platform,
                      status: "FAILED",
                      error_message: queueError,
                    }).catch(() => undefined);
                  }
                }
              } catch (bufErr) {
                queueError = `Buffer retry exhausted for ${post.id}: ${String(bufErr)}`;
                errors.push(queueError);
                if (isBackendConfigured()) {
                  await postToAppsScript("record_publish_result", {
                    post_id: post.id,
                    platform: post.platform,
                    status: "FAILED",
                    error_message: queueError,
                  }).catch(() => undefined);
                }
              }
            } finally {
              await releasePersistentLock(publishLock);
            }
          }
        }
      }

      updateJobState("queue_management", {
        status: queueError ? "error" : "success",
        lastRunAt: new Date().toISOString(),
        lastError: queueError,
      });
      detailsParts.push(`Queue: ${postsScheduled} approved post(s) scheduled.`);
    }

    // 4. Analytics Refresh
    if (shouldRun("analytics_refresh")) {
      updateJobState("analytics_refresh", { status: "running", lastError: null });
      const report = await getAnalyticsReport({
        range: "30d",
        forceRefresh: true,
      });
      updateJobState("analytics_refresh", {
        status: report.ok ? "success" : "error",
        lastRunAt: new Date().toISOString(),
        lastError: report.bufferError ?? null,
      });
      detailsParts.push(
        `Analytics refreshed (${report.overview.totalPublished} published posts in 30d window).`
      );
    }

    const log: AutomationRunLog = {
      id: `run_${Date.now()}`,
      automationKey: target,
      automationName:
        target === "all_pipeline"
          ? "Full Automation Pipeline"
          : cfg.jobs.find((j) => j.key === target)?.label || target,
      startedAt,
      completedAt: new Date().toISOString(),
      status:
        errors.length === 0
          ? "success"
          : storiesDiscovered + draftsGenerated + postsScheduled > 0
          ? "partial"
          : "error",
      storiesDiscovered,
      draftsGenerated,
      imagesSelected,
      graphicsGenerated,
      postsScheduled,
      errors,
      details: detailsParts.join(" ") || "Completed.",
    };
    await saveAutomationConfigPersistent(cfg);
    await upsertAutomationJobPersistent({
      job_id: executionId,
      job_type: target,
      related_id: options.manual ? "manual" : "cron",
      job_status: log.status === "error" ? "FAILED" : "COMPLETED",
      execution_attempt: 1,
      created_at: startedAt,
      updated_at: log.completedAt,
      last_error: errors[0] ?? "",
    });
    await appendAutomationLogPersistent(log);
    return log;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected automation error.";
    errors.push(msg);
    const failLog: AutomationRunLog = {
      id: `run_${Date.now()}`,
      automationKey: target,
      automationName: target,
      startedAt,
      completedAt: new Date().toISOString(),
      status: "error",
      storiesDiscovered,
      draftsGenerated,
      imagesSelected,
      graphicsGenerated,
      postsScheduled,
      errors,
      details: msg,
    };
    await upsertAutomationJobPersistent({
      job_id: executionId,
      job_type: target,
      related_id: options.manual ? "manual" : "cron",
      job_status: "FAILED",
      execution_attempt: 1,
      created_at: startedAt,
      updated_at: failLog.completedAt,
      last_error: msg,
    });
    await appendAutomationLogPersistent(failLog);
    return failLog;
  } finally {
    await releasePersistentLock(lockKey);
  }
}
