import {
  callAppsScript,
  isBackendConfigured,
  postToAppsScript,
} from "@/lib/appsScriptClient";
import {
  BufferPostMetricItem,
  BufferSentPostNode,
  fetchBufferSentPosts,
  getBufferConnectionStatus,
} from "@/lib/bufferClient";
import {
  mapAllSheetsToStudioPayload,
  RawAllSheetsResponse,
} from "@/lib/sheetMappers";
import {
  AnalyticsDateRange,
  AnalyticsPlatformFilter,
  AnalyticsPostRow,
  AnalyticsReportPayload,
  CategoryBreakdownItem,
  FormatBreakdownItem,
  PlatformAnalyticsSummary,
  PlatformMetricCapability,
  PostingDayBreakdownItem,
  TimeSeriesPoint,
} from "@/types/analytics";

type StudioDataPayload = ReturnType<typeof mapAllSheetsToStudioPayload>;

interface CachedSourceData {
  fetchedAt: number;
  lastRefreshAt: string;
  bufferPosts: BufferSentPostNode[];
  bufferError: string | null;
  igChannelId: string | null;
  igChannelName: string | null;
  igConnected: boolean;
  ttChannelId: string | null;
  ttChannelName: string | null;
  ttConnected: boolean;
  studioData: StudioDataPayload | null;
  sheetsError: string | null;
}

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
let cachedSource: CachedSourceData | null = null;

function getMetricValue(
  metrics: BufferPostMetricItem[],
  type: string
): number | null {
  const found = metrics.find((m) => m.type === type);
  return found && typeof found.value === "number" ? found.value : null;
}

function deriveHeadlineFromText(text: string | null): string {
  if (!text) return "Untitled Post";
  const firstLine = text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!firstLine) return "Untitled Post";
  return firstLine.length > 90 ? `${firstLine.slice(0, 87)}...` : firstLine;
}

function resolveDateWindow(
  range: AnalyticsDateRange,
  customStart?: string,
  customEnd?: string
): { startMs: number; endMs: number; startDate: string; endDate: string } {
  const now = new Date();
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  if (range === "custom" && customStart && customEnd) {
    const s = new Date(customStart);
    const e = new Date(customEnd);
    e.setHours(23, 59, 59, 999);
    if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime())) {
      return {
        startMs: s.getTime(),
        endMs: e.getTime(),
        startDate: s.toISOString().slice(0, 10),
        endDate: e.toISOString().slice(0, 10),
      };
    }
  }

  const start = new Date(now);
  if (range === "today") {
    start.setHours(0, 0, 0, 0);
  } else if (range === "7d") {
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else if (range === "90d") {
    start.setDate(start.getDate() - 89);
    start.setHours(0, 0, 0, 0);
  } else {
    // default 30d
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
  }

  return {
    startMs: start.getTime(),
    endMs: endOfToday.getTime(),
    startDate: start.toISOString().slice(0, 10),
    endDate: endOfToday.toISOString().slice(0, 10),
  };
}

async function loadSourceData(forceRefresh: boolean): Promise<{
  source: CachedSourceData;
  wasCached: boolean;
  snapshotSavedCount?: number;
  snapshotWarning?: string | null;
}> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedSource && nowMs - cachedSource.fetchedAt < CACHE_TTL_MS) {
    return { source: cachedSource, wasCached: true };
  }

  const [bufferStatus, sheetsRes] = await Promise.all([
    getBufferConnectionStatus(),
    isBackendConfigured()
      ? callAppsScript<RawAllSheetsResponse>("all")
      : Promise.resolve(null),
  ]);

  let bufferPosts: BufferSentPostNode[] = [];
  let bufferError: string | null = bufferStatus.error ?? null;

  if (bufferStatus.ok && bufferStatus.organizations[0]?.id) {
    const sentRes = await fetchBufferSentPosts(
      bufferStatus.organizations[0].id,
      4
    );
    bufferPosts = sentRes.posts;
    if (sentRes.error) {
      bufferError = sentRes.error;
    }
  }

  let studioData: StudioDataPayload | null = null;
  let sheetsError: string | null = null;

  if (sheetsRes) {
    if (sheetsRes.ok && sheetsRes.data) {
      studioData = mapAllSheetsToStudioPayload(
        sheetsRes.data,
        sheetsRes.timestamp || new Date().toISOString()
      );
    } else {
      sheetsError = sheetsRes.error || "Failed to load Google Sheets data.";
    }
  }

  const lastRefreshAt = new Date().toISOString();
  const nextSource: CachedSourceData = {
    fetchedAt: nowMs,
    lastRefreshAt,
    bufferPosts,
    bufferError,
    igChannelId: bufferStatus.instagramChannel?.id ?? null,
    igChannelName: bufferStatus.instagramChannel?.name ?? null,
    igConnected: Boolean(
      bufferStatus.instagramChannel &&
        !bufferStatus.instagramChannel.isDisconnected &&
        !bufferStatus.instagramChannel.isLocked
    ),
    ttChannelId: bufferStatus.tiktokChannel?.id ?? null,
    ttChannelName: bufferStatus.tiktokChannel?.name ?? null,
    ttConnected: Boolean(
      bufferStatus.tiktokChannel &&
        !bufferStatus.tiktokChannel.isDisconnected &&
        !bufferStatus.tiktokChannel.isLocked
    ),
    studioData,
    sheetsError,
  };

  cachedSource = nextSource;

  let snapshotSavedCount: number | undefined;
  let snapshotWarning: string | null = null;

  if (forceRefresh && isBackendConfigured() && bufferPosts.length > 0) {
    try {
      const dateKey = lastRefreshAt.slice(0, 10);
      const snapshots = bufferPosts.slice(0, 100).map((bp) => {
        const likes = getMetricValue(bp.metrics, "reactions");
        const comments = getMetricValue(bp.metrics, "comments");
        const shares = getMetricValue(bp.metrics, "shares");
        const saves = getMetricValue(bp.metrics, "saves");
        const views = getMetricValue(bp.metrics, "views");
        const reach = getMetricValue(bp.metrics, "reach");
        const er = getMetricValue(bp.metrics, "engagementRate");
        return {
          snapshot_id: `${dateKey}_${bp.id}`,
          captured_at: lastRefreshAt,
          date_key: dateKey,
          platform: bp.channelService.toUpperCase(),
          channel_id: bp.channelId,
          buffer_post_id: bp.id,
          post_id: "",
          category: "Uncategorised",
          headline: deriveHeadlineFromText(bp.text),
          published_at: bp.sentAt || bp.dueAt || "",
          views: views ?? "",
          reach: reach ?? "",
          likes: likes ?? "",
          comments: comments ?? "",
          shares: shares ?? "",
          saves: saves ?? "",
          engagement_rate: er ?? "",
          external_link: bp.externalLink ?? "",
          source: "buffer",
        };
      });

      const saveRes = await postToAppsScript<{ saved?: number }>(
        "save_analytics_snapshots",
        { snapshots }
      );
      if (saveRes.ok) {
        snapshotSavedCount = saveRes.data?.saved ?? snapshots.length;
      } else {
        snapshotWarning =
          saveRes.error ||
          "Snapshot persistence skipped (deploy updated StudioGraphicsApi.gs to enable ANALYTICS_SNAPSHOTS).";
      }
    } catch (err) {
      snapshotWarning =
        err instanceof Error ? err.message : "Failed to save analytics snapshot.";
    }
  }

  return {
    source: nextSource,
    wasCached: false,
    snapshotSavedCount,
    snapshotWarning,
  };
}

function buildPlatformSummary(
  platform: "instagram" | "tiktok",
  rows: AnalyticsPostRow[],
  channelId: string | null,
  channelName: string | null,
  connected: boolean
): PlatformAnalyticsSummary {
  const pRows = rows.filter((r) => r.platform === platform);
  const sumNullable = (vals: Array<number | null>): number | null => {
    const present = vals.filter((v): v is number => v !== null);
    if (present.length === 0) return null;
    return present.reduce((a, b) => a + b, 0);
  };

  const views = sumNullable(pRows.map((r) => r.views));
  const reach = sumNullable(pRows.map((r) => r.reach));
  const likes = sumNullable(pRows.map((r) => r.likes));
  const comments = sumNullable(pRows.map((r) => r.comments));
  const shares = sumNullable(pRows.map((r) => r.shares));
  const saves = platform === "instagram" ? sumNullable(pRows.map((r) => r.saves)) : null;
  const follows = platform === "instagram" ? sumNullable(pRows.map((r) => r.follows)) : null;
  const totalEngagement = sumNullable(pRows.map((r) => r.totalEngagement));

  const erValues = pRows
    .map((r) => r.engagementRate)
    .filter((v): v is number => v !== null);
  const avgEngagementRate =
    erValues.length > 0
      ? Number((erValues.reduce((a, b) => a + b, 0) / erValues.length).toFixed(2))
      : null;

  const capabilities: PlatformMetricCapability[] = [
    {
      key: "views",
      label: "Views",
      value: views,
      unit: "count",
      status: views !== null ? "available" : "unavailable",
      note:
        views !== null
          ? "Provided by Buffer PostMetrics."
          : "No post view metrics in selected range.",
    },
    {
      key: "reach",
      label: "Reach",
      value: reach,
      unit: "count",
      status: reach !== null ? "available" : "unavailable",
      note:
        reach !== null
          ? "Unique accounts reached (Buffer PostMetrics)."
          : "No reach metrics in selected range.",
    },
    {
      key: "impressions",
      label: "Impressions",
      value: null,
      unit: "count",
      status: "not_supported",
      note:
        platform === "instagram"
          ? "Not exposed by Buffer API (Meta replaced Impressions with Views)."
          : "Not supported by TikTok API / Buffer (TikTok exposes Views & Reach).",
    },
    {
      key: "likes",
      label: "Likes / Reactions",
      value: likes,
      unit: "count",
      status: likes !== null ? "available" : "unavailable",
      note: "Provided by Buffer PostMetrics (reactions).",
    },
    {
      key: "comments",
      label: "Comments",
      value: comments,
      unit: "count",
      status: comments !== null ? "available" : "unavailable",
      note: "Provided by Buffer PostMetrics.",
    },
    {
      key: "shares",
      label: "Shares",
      value: shares,
      unit: "count",
      status: shares !== null ? "available" : "unavailable",
      note: "Provided by Buffer PostMetrics.",
    },
    {
      key: "saves",
      label: "Saves",
      value: saves,
      unit: "count",
      status: platform === "instagram" ? (saves !== null ? "available" : "unavailable") : "not_supported",
      note:
        platform === "instagram"
          ? "Provided by Buffer PostMetrics for Instagram."
          : "Not exposed by Buffer for TikTok posts.",
    },
    {
      key: "engagementRate",
      label: "Avg Engagement Rate",
      value: avgEngagementRate,
      unit: "percentage",
      status: avgEngagementRate !== null ? "available" : "unavailable",
      note: "Average of per-post engagement rates from Buffer.",
    },
    {
      key: "followerGrowth",
      label: "Follower Growth",
      value: null,
      unit: "count",
      status: "requires_permissions",
      note:
        platform === "instagram"
          ? "Not exposed by Buffer Channel API; requires direct Meta instagram_manage_insights snapshots."
          : "Not exposed by Buffer Channel API; requires direct TikTok user.info.stats snapshots.",
    },
  ];

  return {
    platform,
    channelName,
    channelId,
    connected,
    postsPublished: pRows.length,
    views,
    reach,
    impressions: null,
    likes,
    comments,
    shares,
    saves,
    follows,
    totalEngagement,
    avgEngagementRate,
    followerGrowth: null,
    capabilities,
  };
}

export async function getAnalyticsReport(options: {
  range?: AnalyticsDateRange;
  startDate?: string;
  endDate?: string;
  platform?: AnalyticsPlatformFilter;
  category?: string;
  forceRefresh?: boolean;
}): Promise<AnalyticsReportPayload> {
  const range = options.range ?? "30d";
  const platformFilter = options.platform ?? "all";
  const categoryFilter = options.category?.trim() || "all";

  const { startMs, endMs, startDate, endDate } = resolveDateWindow(
    range,
    options.startDate,
    options.endDate
  );

  const { source, wasCached, snapshotSavedCount, snapshotWarning } =
    await loadSourceData(Boolean(options.forceRefresh));

  const studio = source.studioData;
  const storiesById = new Map(
    (studio?.stories ?? []).map((s) => [s.id, s])
  );
  const postsById = new Map(
    (studio?.posts ?? []).map((p) => [p.id, p])
  );
  const queueByBufferId = new Map(
    (studio?.queue ?? [])
      .filter((q) => q.platformPostId)
      .map((q) => [q.platformPostId!, q])
  );

  // Merge Buffer sent posts with Studio metadata where linked
  const allRows: AnalyticsPostRow[] = [];

  for (const bp of source.bufferPosts) {
    const plat = bp.channelService === "tiktok" ? "tiktok" : bp.channelService === "instagram" ? "instagram" : null;
    if (!plat) continue;

    const queueMatch = queueByBufferId.get(bp.id);
    const studioPost = queueMatch ? postsById.get(queueMatch.postId) : undefined;
    const story = studioPost ? storiesById.get(studioPost.storyId) : undefined;

    const publishedAt = bp.sentAt || bp.dueAt || "";
    const likes = getMetricValue(bp.metrics, "reactions");
    const comments = getMetricValue(bp.metrics, "comments");
    const shares = getMetricValue(bp.metrics, "shares");
    const saves = plat === "instagram" ? getMetricValue(bp.metrics, "saves") : null;
    const follows = plat === "instagram" ? getMetricValue(bp.metrics, "follows") : null;
    const views = getMetricValue(bp.metrics, "views");
    const reach = getMetricValue(bp.metrics, "reach");
    const engagementRate = getMetricValue(bp.metrics, "engagementRate");
    const totalTimeWatchedMin = getMetricValue(bp.metrics, "totalTimeWatched");
    const averageTimeWatchedSec = getMetricValue(bp.metrics, "averageTimeWatched");

    const engParts = [likes, comments, shares, saves].filter(
      (v): v is number => v !== null
    );
    const totalEngagement =
      engParts.length > 0 ? engParts.reduce((a, b) => a + b, 0) : null;

    allRows.push({
      id: bp.id,
      bufferPostId: bp.id,
      postId: studioPost?.id ?? null,
      platform: plat,
      headline: studioPost?.headline || deriveHeadlineFromText(bp.text),
      caption: studioPost?.caption || bp.text || "",
      category: story?.category || "Isle of Man",
      format:
        studioPost?.format ||
        (plat === "tiktok" ? "1080×1920 (9:16)" : "1080×1350 (4:5)"),
      thumbnailUrl: studioPost?.graphicUrl || bp.thumbnailUrl,
      publishedAt,
      status: "PUBLISHED",
      externalLink: bp.externalLink,
      views,
      reach,
      impressions: null,
      likes,
      comments,
      shares,
      saves,
      follows,
      totalEngagement,
      engagementRate,
      totalTimeWatchedMin,
      averageTimeWatchedSec,
      metricsUpdatedAt: bp.metricsUpdatedAt,
      source: "buffer",
    });
  }

  const availableCategories = Array.from(
    new Set(allRows.map((r) => r.category).filter(Boolean))
  ).sort();

  // Filter by date window, platform, and category
  const filteredRows = allRows.filter((row) => {
    if (platformFilter !== "all" && row.platform !== platformFilter) {
      return false;
    }
    if (categoryFilter !== "all" && row.category !== categoryFilter) {
      return false;
    }
    if (row.publishedAt) {
      const ts = Date.parse(row.publishedAt);
      if (!Number.isNaN(ts)) {
        return ts >= startMs && ts <= endMs;
      }
    }
    return false;
  });

  // Queue / Approval status counts from Google Sheets (or 0 in Demo)
  const queueItems = studio?.queue ?? [];
  const socialPosts = studio?.posts ?? [];
  const scheduledCount = queueItems.filter((q) => {
    const s = q.status.toUpperCase();
    return s === "SCHEDULED" || s === "NOTIFICATION_REQUIRED";
  }).length;
  const awaitingApprovalCount = socialPosts.filter(
    (p) => p.status === "NEEDS_REVIEW" || p.status === "DRAFT"
  ).length;
  const failedCount = queueItems.filter(
    (q) => q.status.toUpperCase() === "FAILED"
  ).length;

  const instagram = buildPlatformSummary(
    "instagram",
    filteredRows,
    source.igChannelId,
    source.igChannelName,
    source.igConnected
  );
  const tiktok = buildPlatformSummary(
    "tiktok",
    filteredRows,
    source.ttChannelId,
    source.ttChannelName,
    source.ttConnected
  );

  const sumMetric = (vals: Array<number | null>): number | null => {
    const valid = vals.filter((v): v is number => v !== null);
    return valid.length > 0 ? valid.reduce((a, b) => a + b, 0) : null;
  };

  const erList = filteredRows
    .map((r) => r.engagementRate)
    .filter((v): v is number => v !== null);

  const overview = {
    totalPublished: filteredRows.length,
    instagramPublished: instagram.postsPublished,
    tiktokPublished: tiktok.postsPublished,
    scheduledCount,
    awaitingApprovalCount,
    failedCount,
    totalViews: sumMetric(filteredRows.map((r) => r.views)),
    totalReach: sumMetric(filteredRows.map((r) => r.reach)),
    totalImpressions: null,
    totalEngagement: sumMetric(filteredRows.map((r) => r.totalEngagement)),
    avgEngagementRate:
      erList.length > 0
        ? Number((erList.reduce((a, b) => a + b, 0) / erList.length).toFixed(2))
        : null,
  };

  // Time series grouped by day
  const byDay = new Map<string, TimeSeriesPoint>();
  for (const row of filteredRows) {
    const dayKey = row.publishedAt.slice(0, 10);
    if (!dayKey) continue;
    const existing = byDay.get(dayKey) ?? {
      date: dayKey,
      label: dayKey.slice(5),
      postsPublished: 0,
      instagramPosts: 0,
      tiktokPosts: 0,
      views: 0,
      reach: 0,
      engagement: 0,
    };
    existing.postsPublished += 1;
    if (row.platform === "instagram") existing.instagramPosts += 1;
    else existing.tiktokPosts += 1;
    existing.views += row.views ?? 0;
    existing.reach += row.reach ?? 0;
    existing.engagement += row.totalEngagement ?? 0;
    byDay.set(dayKey, existing);
  }
  const timeSeries = Array.from(byDay.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  // Category breakdown
  const catMap = new Map<
    string,
    { posts: number; views: number; engagement: number; ers: number[] }
  >();
  for (const row of filteredRows) {
    const cur = catMap.get(row.category) ?? {
      posts: 0,
      views: 0,
      engagement: 0,
      ers: [],
    };
    cur.posts += 1;
    cur.views += row.views ?? 0;
    cur.engagement += row.totalEngagement ?? 0;
    if (row.engagementRate !== null) cur.ers.push(row.engagementRate);
    catMap.set(row.category, cur);
  }
  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(
    catMap.entries()
  )
    .map(([category, v]) => ({
      category,
      posts: v.posts,
      views: v.views,
      engagement: v.engagement,
      avgEngagementRate:
        v.ers.length > 0
          ? Number((v.ers.reduce((a, b) => a + b, 0) / v.ers.length).toFixed(2))
          : null,
    }))
    .sort((a, b) => b.engagement - a.engagement || b.views - a.views);

  // Format breakdown
  const fmtMap = new Map<string, FormatBreakdownItem>();
  for (const row of filteredRows) {
    const cur = fmtMap.get(row.format) ?? {
      format: row.format,
      posts: 0,
      views: 0,
      engagement: 0,
    };
    cur.posts += 1;
    cur.views += row.views ?? 0;
    cur.engagement += row.totalEngagement ?? 0;
    fmtMap.set(row.format, cur);
  }
  const formatBreakdown = Array.from(fmtMap.values()).sort(
    (a, b) => b.views - a.views
  );

  // Posting day breakdown
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dowMap = new Map<string, { posts: number; views: number; eng: number }>();
  for (const row of filteredRows) {
    const dt = new Date(row.publishedAt);
    if (Number.isNaN(dt.getTime())) continue;
    const dayName = dayNames[dt.getUTCDay()];
    const cur = dowMap.get(dayName) ?? { posts: 0, views: 0, eng: 0 };
    cur.posts += 1;
    cur.views += row.views ?? 0;
    cur.eng += row.totalEngagement ?? 0;
    dowMap.set(dayName, cur);
  }
  const postingDayBreakdown: PostingDayBreakdownItem[] = Array.from(
    dowMap.entries()
  )
    .map(([day, v]) => ({
      day,
      posts: v.posts,
      avgViews: Math.round(v.views / v.posts),
      avgEngagement: Number((v.eng / v.posts).toFixed(1)),
    }))
    .sort((a, b) => b.avgEngagement - a.avgEngagement || b.avgViews - a.avgViews);

  const topByEngagement = [...filteredRows]
    .sort((a, b) => (b.totalEngagement ?? -1) - (a.totalEngagement ?? -1))
    .slice(0, 5);

  const topByViews = [...filteredRows]
    .sort((a, b) => (b.views ?? -1) - (a.views ?? -1))
    .slice(0, 5);

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    lastRefreshAt: source.lastRefreshAt,
    cached: wasCached,
    snapshotSavedCount,
    snapshotWarning,
    bufferError: source.bufferError,
    sheetsError: source.sheetsError,
    filters: {
      range,
      startDate,
      endDate,
      platform: platformFilter,
      category: categoryFilter,
    },
    availableCategories,
    overview,
    instagram,
    tiktok,
    timeSeries,
    categoryBreakdown,
    formatBreakdown,
    postingDayBreakdown,
    topByEngagement,
    topByViews,
    bestInsightsSufficientData: filteredRows.length >= 3,
    posts: filteredRows,
  };
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "Unavailable";
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildAnalyticsCsv(report: AnalyticsReportPayload): string {
  const headers = [
    "Buffer Post ID",
    "Studio Post ID",
    "Platform",
    "Headline",
    "Category",
    "Format",
    "Published At",
    "Status",
    "Views",
    "Reach",
    "Impressions",
    "Likes",
    "Comments",
    "Shares",
    "Saves",
    "Total Engagement",
    "Engagement Rate (%)",
    "External Link",
  ];

  const lines = [headers.map(csvCell).join(",")];
  for (const row of report.posts) {
    lines.push(
      [
        row.bufferPostId,
        row.postId ?? "",
        row.platform,
        row.headline,
        row.category,
        row.format,
        row.publishedAt,
        row.status,
        row.views,
        row.reach,
        row.impressions,
        row.likes,
        row.comments,
        row.shares,
        row.saves,
        row.totalEngagement,
        row.engagementRate,
        row.externalLink ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  return lines.join("\n");
}
