import {
  callAppsScript,
  isBackendConfigured,
} from "@/lib/appsScriptClient";
import { getBufferConnectionStatus, isBufferConfigured } from "@/lib/bufferClient";
import { loadAutomationStatePersistent } from "@/lib/automationStore";
import {
  mapAllSheetsToStudioPayload,
  RawAllSheetsResponse,
} from "@/lib/sheetMappers";
import {
  FactCheckStatus,
  LicenseStatus,
  PrePublishGateReport,
  QualityCheckIssue,
  QualityControlSettings,
  QualityDashboardPayload,
  QualityGateResult,
  SystemHealthItem,
} from "@/types/quality";
import { MediaAsset, NewsStory, QueueItem, SocialPost } from "@/types/studio";

const EXTERNAL_PUBLISHER_REGEX =
  /\b(bbc(?:\s+isle\s+of\s+man)?|manx\s+radio|isle\s+of\s+man\s+today|iom\s+today|3fm|energy\s+fm|gef(?:\s+the\s+mongoose)?|gov\.im)\b/i;

const CLICKBAIT_REGEX =
  /\b(you won'?t believe|shocking|mind-?blowing|jaw-?dropping|secret they don'?t want|urgent!!+)\b/i;

const EXTERNAL_URL_REGEX = /https?:\/\/(?!insidetheiom\.com\b)[^\s)]+/i;

const DEFAULT_QC_SETTINGS: QualityControlSettings = {
  minContentQualityScore: 70,
  imageRelevanceThreshold: 60,
  duplicateSimilarityThreshold: 0.55,
  requireClearLicense: true,
  autoRecheckEnabled: true,
  warningOnlyChecks: [],
};

let qcSettings: QualityControlSettings = { ...DEFAULT_QC_SETTINGS };
const dismissedIssueIds = new Set<string>();

export function getQualityControlSettings(): QualityControlSettings {
  return structuredClone(qcSettings);
}

export function updateQualityControlSettings(
  patch: Partial<QualityControlSettings>
): QualityControlSettings {
  qcSettings = {
    ...qcSettings,
    ...patch,
    minContentQualityScore: Math.max(
      0,
      Math.min(100, Number(patch.minContentQualityScore ?? qcSettings.minContentQualityScore))
    ),
    imageRelevanceThreshold: Math.max(
      0,
      Math.min(100, Number(patch.imageRelevanceThreshold ?? qcSettings.imageRelevanceThreshold))
    ),
    duplicateSimilarityThreshold: Math.max(
      0.2,
      Math.min(0.95, Number(patch.duplicateSimilarityThreshold ?? qcSettings.duplicateSimilarityThreshold))
    ),
  };
  return getQualityControlSettings();
}

export function dismissQualityIssue(issueId: string, isMandatory: boolean): boolean {
  // Never automatically dismiss unresolved critical mandatory issues
  if (isMandatory) return false;
  dismissedIssueIds.add(issueId);
  return true;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function jaccard(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const x of setA) if (setB.has(x)) inter++;
  return inter / new Set([...setA, ...setB]).size;
}

export function mapPermissionToLicenseStatus(
  rawPermission?: string,
  imageSource?: string
): LicenseStatus {
  const p = (rawPermission || "").toLowerCase();
  const s = (imageSource || "").toLowerCase();
  if (p.includes("restricted") || p.includes("copyright")) return "RESTRICTED";
  if (p.includes("permission")) return "PERMISSION_REQUIRED";
  if (p.includes("attribution") || p.includes("cc-by") || p.includes("cc_by"))
    return "ATTRIBUTION_REQUIRED";
  if (p.includes("public") || p.includes("cc0") || p.includes("allowed") || s.includes("pexels") || s.includes("wikimedia"))
    return "REUSE_ALLOWED";
  return "UNKNOWN";
}

export function factCheckStory(story: NewsStory): {
  status: FactCheckStatus;
  issues: QualityCheckIssue[];
} {
  const issues: QualityCheckIssue[] = [];
  const now = new Date().toISOString();

  if (!story.summary?.trim() || !story.sourceUrl?.trim()) {
    issues.push({
      id: `fc_missing_${story.id}`,
      checkType: "fact_check",
      severity: "warning",
      status: "open",
      targetType: "story",
      targetId: story.id,
      title: story.headline,
      platform: "all",
      whatFailed: "Missing source summary or original source URL",
      whyFailed:
        "Verification cannot be completed reliably when source material or URL is missing.",
      evidence: `Summary length: ${story.summary?.length ?? 0}, Source URL present: ${Boolean(story.sourceUrl)}`,
      sourceUrl: story.sourceUrl,
      suggestedCorrection: "Open the original feed item and verify details before drafting.",
      confidence: "high",
      detectedAt: now,
      mandatory: false,
    });
    return { status: "UNVERIFIED", issues };
  }

  // Check numbers/dates in headline vs summary
  const headlineNums = story.headline.match(/\b\d+\b/g) ?? [];
  const summaryNums = new Set(story.summary.match(/\b\d+\b/g) ?? []);
  const unbackedNums = headlineNums.filter((n) => !summaryNums.has(n));

  if (unbackedNums.length > 0) {
    issues.push({
      id: `fc_nums_${story.id}`,
      checkType: "fact_check",
      severity: "warning",
      status: "open",
      targetType: "story",
      targetId: story.id,
      title: story.headline,
      platform: "all",
      whatFailed: `Headline number(s) [${unbackedNums.join(", ")}] not found in summary`,
      whyFailed: "Numbers in headlines must match the available source evidence.",
      evidence: `Headline: "${story.headline}"`,
      sourceUrl: story.sourceUrl,
      suggestedCorrection: "Confirm the figures in the full article before publishing.",
      confidence: "medium",
      detectedAt: now,
      mandatory: false,
    });
    return { status: "PARTIALLY_VERIFIED", issues };
  }

  return { status: "PARTIALLY_VERIFIED", issues };
}

export function auditPostContent(
  post: SocialPost,
  relatedStory?: NewsStory,
  relatedMedia?: MediaAsset,
  allMediaUrlsCount?: Map<string, number>
): QualityCheckIssue[] {
  const issues: QualityCheckIssue[] = [];
  const now = new Date().toISOString();

  // 1. Headline accuracy & clickbait
  if (CLICKBAIT_REGEX.test(post.headline) || (post.headline.match(/!/g)?.length ?? 0) >= 2) {
    issues.push({
      id: `hl_clickbait_${post.id}`,
      checkType: "headline",
      severity: "warning",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: "Sensational or clickbait headline phrasing detected",
      whyFailed: "InsideTheIOM headlines must be accurate, calm, and non-sensational.",
      evidence: `Headline: "${post.headline}"`,
      suggestedCorrection: "Rewrite headline in neutral British newsroom style.",
      confidence: "high",
      detectedAt: now,
      mandatory: false,
    });
  }

  if (post.headline.length > 120) {
    issues.push({
      id: `graphic_overflow_${post.id}`,
      checkType: "graphic",
      severity: "warning",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: "Graphic headline exceeds 120 characters (risk of text overflow)",
      whyFailed: "Long headlines overflow or crowd 1080×1350 editorial templates.",
      evidence: `Length: ${post.headline.length} chars`,
      suggestedCorrection: "Shorten graphic headline to 5–10 crisp words.",
      confidence: "high",
      detectedAt: now,
      mandatory: false,
    });
  }

  // 2. Caption quality & hygiene
  if (EXTERNAL_PUBLISHER_REGEX.test(`${post.headline} ${post.caption}`)) {
    issues.push({
      id: `cap_pub_${post.id}`,
      checkType: "caption",
      severity: "critical",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: "External publisher name mentioned in public copy",
      whyFailed: "Public captions and graphics must never expose internal RSS source names.",
      evidence: `Matched publisher pattern in post ${post.id}`,
      suggestedCorrection: "Remove external publisher name and keep attribution internal.",
      confidence: "high",
      detectedAt: now,
      mandatory: true,
    });
  }

  if (EXTERNAL_URL_REGEX.test(post.caption)) {
    issues.push({
      id: `cap_url_${post.id}`,
      checkType: "caption",
      severity: "critical",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: "External URL found in public caption",
      whyFailed: "Public captions must only link to https://insidetheiom.com.",
      evidence: `External URL detected in caption`,
      suggestedCorrection: "Replace external URL with https://insidetheiom.com.",
      confidence: "high",
      detectedAt: now,
      mandatory: true,
    });
  }

  // 2b. Repetition & Hashtag Spam Checks
  if (post.supportingText) {
    const supSim = jaccard(tokenize(post.headline), tokenize(post.supportingText));
    if (supSim >= 0.6) {
      issues.push({
        id: `rep_sup_${post.id}`,
        checkType: "caption",
        severity: "warning",
        status: "open",
        targetType: "post",
        targetId: post.id,
        title: post.headline,
        platform: post.platform,
        whatFailed: "Graphic supporting text repeats the graphic headline",
        whyFailed: "Supporting graphic text should add a distinct detail or be left blank.",
        evidence: `Similarity: ${Math.round(supSim * 100)}%`,
        suggestedCorrection: "Rewrite supporting text with a useful detail or remove it.",
        confidence: "high",
        detectedAt: now,
        mandatory: false,
      });
    }
  }

  const hlSet = new Set(tokenize(post.headline));
  const capNewTokens = tokenize(post.caption).filter((t) => !hlSet.has(t));
  if (capNewTokens.length < 4) {
    issues.push({
      id: `rep_cap_${post.id}`,
      checkType: "caption",
      severity: "warning",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: "Caption repeats the graphic headline without adding context",
      whyFailed: "Captions must add context (what happened, where, why it matters) beyond the graphic.",
      evidence: `Only ${capNewTokens.length} new context words beyond headline`,
      suggestedCorrection: "Expand the caption with source-supported context and an opening hook.",
      confidence: "high",
      detectedAt: now,
      mandatory: false,
    });
  }

  const spamTags = post.hashtags.filter((t) =>
    /^#(fyp|foryou|foryoupage|viral|trending|explorepage)$/i.test(t)
  );
  if (spamTags.length > 0) {
    issues.push({
      id: `tag_spam_${post.id}`,
      checkType: "caption",
      severity: "warning",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: `Generic spam hashtag(s) detected: ${spamTags.join(", ")}`,
      whyFailed: "Use specific Isle of Man topic/location hashtags instead of #FYP or #Viral.",
      evidence: spamTags.join(", "),
      suggestedCorrection: "Remove #FYP/#Viral and keep 3–6 story-relevant tags.",
      confidence: "high",
      detectedAt: now,
      mandatory: false,
    });
  }

  if (!/insidetheiom\.com/i.test(post.caption)) {
    issues.push({
      id: `cap_cta_${post.id}`,
      checkType: "caption",
      severity: "warning",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: "Missing https://insidetheiom.com CTA in caption",
      whyFailed: "Every public caption should direct readers to https://insidetheiom.com.",
      evidence: "No insidetheiom.com link found in caption.",
      suggestedCorrection: "Append 'Read more at https://insidetheiom.com'.",
      confidence: "high",
      detectedAt: now,
      mandatory: false,
    });
  }

  // 3. Graphic & Image checks
  if (!post.graphicUrl) {
    issues.push({
      id: `img_missing_${post.id}`,
      checkType: "graphic",
      severity: "critical",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: "No saved graphic URL for post",
      whyFailed: "A 1080×1350 graphic background is required before publishing.",
      evidence: `graphicUrl is empty for post ${post.id}`,
      suggestedCorrection: "Open Graphics Studio and click Save to Drive & Sheet.",
      confidence: "high",
      detectedAt: now,
      mandatory: true,
    });
  } else {
    if (allMediaUrlsCount && (allMediaUrlsCount.get(post.graphicUrl) ?? 0) > 1) {
      issues.push({
        id: `img_dup_${post.id}`,
        checkType: "image_relevance",
        severity: "warning",
        status: "open",
        targetType: "post",
        targetId: post.id,
        title: post.headline,
        platform: post.platform,
        whatFailed: "Image URL duplicated across multiple posts",
        whyFailed: "Reusing identical graphics across separate posts reduces visual quality.",
        evidence: `graphicUrl used ${allMediaUrlsCount.get(post.graphicUrl)} times`,
        suggestedCorrection: "Select a distinct story-specific photograph in Graphics Studio.",
        confidence: "high",
        detectedAt: now,
        mandatory: false,
      });
    }
  }

  if (relatedMedia) {
    const lic = mapPermissionToLicenseStatus(
      relatedMedia.permissionStatus,
      relatedMedia.imageSource
    );
    if (lic === "RESTRICTED" || (qcSettings.requireClearLicense && lic === "UNKNOWN")) {
      issues.push({
        id: `lic_${post.id}`,
        checkType: "image_license",
        severity: lic === "RESTRICTED" ? "critical" : "warning",
        status: "open",
        targetType: "post",
        targetId: post.id,
        title: post.headline,
        platform: post.platform,
        whatFailed: `Image licensing status is ${lic}`,
        whyFailed: "Images with restricted or unverified reuse rights must not be auto-published.",
        evidence: `Source: ${relatedMedia.imageSource || "unknown"}, Permission: ${relatedMedia.permissionStatus || "unknown"}`,
        suggestedCorrection: "Replace with a verified Wikimedia Commons / Pexels photograph or document permission.",
        confidence: "high",
        detectedAt: now,
        mandatory: lic === "RESTRICTED",
      });
    }
  }

  if (relatedStory && !relatedStory.imageUrl && !post.graphicUrl) {
    issues.push({
      id: `rel_no_img_${post.id}`,
      checkType: "image_relevance",
      severity: "warning",
      status: "open",
      targetType: "post",
      targetId: post.id,
      title: post.headline,
      platform: post.platform,
      whatFailed: "Story lacks original image and graphic background",
      whyFailed: "Requires automatic Wikimedia/online photographic search or manual selection.",
      evidence: `Story ${relatedStory.id} has no imageUrl`,
      suggestedCorrection: "Use Auto-Select Image in Graphics Studio.",
      confidence: "high",
      detectedAt: now,
      mandatory: false,
    });
  }

  return issues;
}

export async function runPrePublishQualityGate(params: {
  postId: string;
  platform: "instagram" | "tiktok";
  postStatus: string;
  caption: string;
  headline?: string;
  imageUrl?: string;
  existingPlatformPostId?: string;
  queueStatus?: string;
}): Promise<PrePublishGateReport> {
  const checks: PrePublishGateReport["checks"] = [];
  const blockingReasons: string[] = [];
  const warnings: string[] = [];

  // 1. Approval gate (mandatory)
  const allowedStatuses = new Set(["APPROVED", "SCHEDULED"]);
  const statusOk = allowedStatuses.has(params.postStatus.toUpperCase());
  checks.push({
    name: "Approval Status",
    result: statusOk ? "PASS" : "BLOCKED",
    detail: statusOk
      ? `Post status is ${params.postStatus}.`
      : `Post status is ${params.postStatus}; must be APPROVED or SCHEDULED.`,
    mandatory: true,
  });
  if (!statusOk) blockingReasons.push(`Post is not approved (${params.postStatus}).`);

  // 2. Duplicate submission (mandatory)
  const isDuplicate =
    Boolean(params.existingPlatformPostId) &&
    params.queueStatus?.toUpperCase() !== "FAILED" &&
    params.queueStatus?.toUpperCase() !== "CANCELLED";
  checks.push({
    name: "Duplicate Submission Guard",
    result: isDuplicate ? "BLOCKED" : "PASS",
    detail: isDuplicate
      ? `Already submitted to Buffer (${params.existingPlatformPostId}).`
      : "No duplicate Buffer submission detected.",
    mandatory: true,
  });
  if (isDuplicate) blockingReasons.push("Duplicate submission prevented.");

  // 3. Public Media URL (mandatory)
  const hasImage = Boolean(params.imageUrl?.trim());
  checks.push({
    name: "Media Background",
    result: hasImage ? "PASS" : "BLOCKED",
    detail: hasImage ? "Graphic/media URL present." : "No graphic URL saved for this post.",
    mandatory: true,
  });
  if (!hasImage) blockingReasons.push("Missing saved graphic URL.");

  // 4. Publisher & External URL Hygiene (mandatory)
  const hasPublisher = EXTERNAL_PUBLISHER_REGEX.test(
    `${params.headline || ""} ${params.caption}`
  );
  const hasExtUrl = EXTERNAL_URL_REGEX.test(params.caption);
  const hygieneOk = !hasPublisher && !hasExtUrl;
  checks.push({
    name: "Editorial & Publisher Hygiene",
    result: hygieneOk ? "PASS" : "BLOCKED",
    detail: hygieneOk
      ? "No external publisher names or external URLs detected."
      : "External publisher name or external URL found in public caption.",
    mandatory: true,
  });
  if (!hygieneOk) {
    blockingReasons.push(
      "Caption contains external publisher mention or non-InsideTheIOM URL."
    );
  }

  // 5. CTA Check (warning)
  const hasCta = /insidetheiom\.com/i.test(params.caption);
  checks.push({
    name: "InsideTheIOM CTA",
    result: hasCta ? "PASS" : "WARNING",
    detail: hasCta
      ? "Includes insidetheiom.com CTA."
      : "Missing https://insidetheiom.com read-more CTA.",
    mandatory: false,
  });
  if (!hasCta) warnings.push("Caption is missing https://insidetheiom.com CTA.");

  const result: QualityGateResult =
    blockingReasons.length > 0
      ? "BLOCKED"
      : warnings.length > 0
      ? "WARNING"
      : "PASS";

  return { result, checks, blockingReasons, warnings };
}

export async function runFullQualityAudit(): Promise<QualityDashboardPayload> {
  const checkedAt = new Date().toISOString();
  const issues: QualityCheckIssue[] = [];
  const systemHealth: SystemHealthItem[] = [];

  const [sheetsRes, bufferStatus, automationState] = await Promise.all([
    isBackendConfigured()
      ? callAppsScript<RawAllSheetsResponse>("all")
      : Promise.resolve(null),
    isBufferConfigured() ? getBufferConnectionStatus() : Promise.resolve(null),
    loadAutomationStatePersistent(),
  ]);

  // System Health checks (never exposing secrets)
  systemHealth.push({
    id: "health_sheets",
    name: "Google Apps Script & Sheets",
    status: !isBackendConfigured()
      ? "unconfigured"
      : sheetsRes?.ok
      ? "healthy"
      : "down",
    lastCheckedAt: checkedAt,
    lastError: sheetsRes && !sheetsRes.ok ? sheetsRes.error || "Apps Script error" : null,
    failureCount: sheetsRes && !sheetsRes.ok ? 1 : 0,
    suggestedResolution: "Verify APPS_SCRIPT_URL, APPS_SCRIPT_SECRET, and Web App deployment.",
  });

  systemHealth.push({
    id: "health_buffer",
    name: "Buffer Publishing & Analytics API",
    status: !isBufferConfigured()
      ? "unconfigured"
      : bufferStatus?.ok && bufferStatus.status === "CONNECTED"
      ? "healthy"
      : "degraded",
    lastCheckedAt: checkedAt,
    lastError: bufferStatus?.error ?? null,
    failureCount: bufferStatus && !bufferStatus.ok ? 1 : 0,
    suggestedResolution: "Check BUFFER_API_KEY and connected IG/TikTok channels in Buffer.",
  });

  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  systemHealth.push({
    id: "health_ai",
    name: "AI Providers (Gemini Primary / Groq Fallback)",
    status: hasGemini ? "healthy" : hasGroq ? "degraded" : "unconfigured",
    lastCheckedAt: checkedAt,
    lastError: !hasGemini && !hasGroq ? "Neither GEMINI_API_KEY nor GROQ_API_KEY set on Next.js server." : null,
    failureCount: 0,
    suggestedResolution: "Add GEMINI_API_KEY and GROQ_API_KEY in Vercel Environment Variables if needed.",
  });

  const failedJobs = automationState.jobs.filter(
    (j) => j.job_status === "FAILED"
  );
  systemHealth.push({
    id: "health_automation",
    name: "Automation Engine & Persistence",
    status:
      failedJobs.length > 0
        ? "degraded"
        : automationState.persistenceMode === "google_sheets"
        ? "healthy"
        : "degraded",
    lastCheckedAt: checkedAt,
    lastError: automationState.persistenceWarning || failedJobs[0]?.last_error || null,
    failureCount: failedJobs.length,
    suggestedResolution: "Deploy updated StudioApi.gs & StudioGraphicsApi.gs and check failed job logs.",
  });

  const studio =
    sheetsRes?.ok && sheetsRes.data
      ? mapAllSheetsToStudioPayload(
          sheetsRes.data,
          sheetsRes.timestamp || checkedAt
        )
      : null;

  const stories = studio?.stories ?? [];
  const posts = studio?.posts ?? [];
  const media = studio?.mediaAssets ?? [];
  const queue = studio?.queue ?? [];

  const storiesById = new Map(stories.map((s) => [s.id, s]));
  const postsById = new Map(posts.map((p) => [p.id, p]));
  const mediaByStory = new Map(media.map((m) => [m.storyId, m]));

  const graphicUrlCounts = new Map<string, number>();
  for (const p of posts) {
    if (p.graphicUrl) {
      graphicUrlCounts.set(p.graphicUrl, (graphicUrlCounts.get(p.graphicUrl) ?? 0) + 1);
    }
  }

  // Fact-checking stories
  for (const story of stories.slice(0, 40)) {
    const fc = factCheckStory(story);
    issues.push(...fc.issues);
  }

  // Post content, graphics, image & licensing audits
  for (const post of posts) {
    const relStory = storiesById.get(post.storyId);
    const relMedia = mediaByStory.get(post.storyId);
    issues.push(...auditPostContent(post, relStory, relMedia, graphicUrlCounts));
  }

  // Duplicate post headline detection
  for (let i = 0; i < posts.length; i++) {
    for (let j = i + 1; j < posts.length; j++) {
      if (posts[i].platform !== posts[j].platform) continue;
      const sim = jaccard(tokenize(posts[i].headline), tokenize(posts[j].headline));
      if (sim >= qcSettings.duplicateSimilarityThreshold) {
        issues.push({
          id: `dup_post_${posts[i].id}_${posts[j].id}`,
          checkType: "duplicate",
          severity: "warning",
          status: "open",
          targetType: "post",
          targetId: posts[j].id,
          title: posts[j].headline,
          platform: posts[j].platform,
          whatFailed: `Potential duplicate ${posts[j].platform} draft (${Math.round(sim * 100)}% similarity)`,
          whyFailed: "Similar headline already exists for the same platform.",
          evidence: `Matches post ${posts[i].id}: "${posts[i].headline}"`,
          suggestedCorrection: "Review both drafts and reject or merge the duplicate.",
          confidence: "medium",
          detectedAt: checkedAt,
          mandatory: false,
        });
      }
    }
  }

  // Data consistency across Sheets tabs
  for (const q of queue) {
    if (!postsById.has(q.postId)) {
      issues.push({
        id: `orphan_queue_${q.queueId}`,
        checkType: "data_consistency",
        severity: "warning",
        status: "open",
        targetType: "queue",
        targetId: q.queueId,
        title: `Queue ${q.queueId}`,
        platform: q.platform,
        whatFailed: "Orphaned QUEUE record (missing matching SOCIAL_POSTS row)",
        whyFailed: "Queue item references a post_id not found in SOCIAL_POSTS.",
        evidence: `post_id=${q.postId}`,
        suggestedCorrection: "Inspect SOCIAL_POSTS and QUEUE in Google Sheets before removing.",
        confidence: "high",
        detectedAt: checkedAt,
        mandatory: false,
      });
    }
    if (q.status.toUpperCase() === "PUBLISHED" && !q.platformPostId) {
      issues.push({
        id: `missing_buf_id_${q.queueId}`,
        checkType: "data_consistency",
        severity: "warning",
        status: "open",
        targetType: "queue",
        targetId: q.queueId,
        title: `Queue ${q.queueId}`,
        platform: q.platform,
        whatFailed: "PUBLISHED queue row missing Buffer/Platform Post ID",
        whyFailed: "Every confirmed published post should store its Buffer post ID.",
        evidence: `status=PUBLISHED, platformPostId is empty`,
        suggestedCorrection: "Verify post delivery in Buffer dashboard.",
        confidence: "high",
        detectedAt: checkedAt,
        mandatory: false,
      });
    }
  }

  const visibleIssues = issues.map((iss) => ({
    ...iss,
    status:
      !iss.mandatory && dismissedIssueIds.has(iss.id)
        ? ("dismissed" as const)
        : iss.status,
  }));

  const openIssues = visibleIssues.filter((i) => i.status === "open");
  const totalChecks = stories.length + posts.length + queue.length + systemHealth.length;
  const blockedCount = openIssues.filter((i) => i.severity === "critical").length;
  const warningsCount = openIssues.filter((i) => i.severity === "warning").length;

  const overallHealth: "healthy" | "degraded" | "down" = systemHealth.some(
    (h) => h.status === "down"
  )
    ? "down"
    : systemHealth.some((h) => h.status === "degraded" || h.status === "unconfigured")
    ? "degraded"
    : "healthy";

  return {
    ok: true,
    checkedAt,
    summary: {
      totalChecks,
      passedChecks: Math.max(0, totalChecks - blockedCount - warningsCount),
      warningsCount,
      blockedCount,
      awaitingReviewCount: posts.filter((p) => p.status === "NEEDS_REVIEW").length,
      licensingIssuesCount: openIssues.filter((i) => i.checkType === "image_license").length,
      relevanceIssuesCount: openIssues.filter((i) => i.checkType === "image_relevance").length,
      duplicateWarningsCount: openIssues.filter((i) => i.checkType === "duplicate").length,
      publishingFailuresCount: queue.filter((q) => q.status.toUpperCase() === "FAILED").length,
      overallHealth,
    },
    issues: visibleIssues,
    systemHealth,
    settings: getQualityControlSettings(),
  };
}
