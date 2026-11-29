export type AnalyticsDateRange = "today" | "7d" | "30d" | "90d" | "custom";
export type AnalyticsPlatformFilter = "all" | "instagram" | "tiktok";
export type MetricAvailabilityStatus =
  | "available"
  | "unavailable"
  | "requires_permissions"
  | "not_supported";

export interface PlatformMetricCapability {
  key: string;
  label: string;
  value: number | null;
  unit: "count" | "percentage" | "minutes" | "seconds";
  status: MetricAvailabilityStatus;
  note: string;
}

export interface PlatformAnalyticsSummary {
  platform: "instagram" | "tiktok";
  channelName: string | null;
  channelId: string | null;
  connected: boolean;
  postsPublished: number;
  views: number | null;
  reach: number | null;
  impressions: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  follows: number | null;
  totalEngagement: number | null;
  avgEngagementRate: number | null;
  followerGrowth: number | null;
  capabilities: PlatformMetricCapability[];
}

export interface AnalyticsPostRow {
  id: string;
  bufferPostId: string;
  postId: string | null;
  platform: "instagram" | "tiktok";
  headline: string;
  caption: string;
  category: string;
  format: string;
  thumbnailUrl: string | null;
  publishedAt: string;
  status: string;
  externalLink: string | null;
  views: number | null;
  reach: number | null;
  impressions: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  follows: number | null;
  totalEngagement: number | null;
  engagementRate: number | null;
  totalTimeWatchedMin: number | null;
  averageTimeWatchedSec: number | null;
  metricsUpdatedAt: string | null;
  source: "buffer" | "sheets_snapshot";
}

export interface TimeSeriesPoint {
  date: string;
  label: string;
  postsPublished: number;
  instagramPosts: number;
  tiktokPosts: number;
  views: number;
  reach: number;
  engagement: number;
}

export interface CategoryBreakdownItem {
  category: string;
  posts: number;
  views: number;
  engagement: number;
  avgEngagementRate: number | null;
}

export interface FormatBreakdownItem {
  format: string;
  posts: number;
  views: number;
  engagement: number;
}

export interface PostingDayBreakdownItem {
  day: string;
  posts: number;
  avgViews: number;
  avgEngagement: number;
}

export interface AnalyticsOverviewKpis {
  totalPublished: number;
  instagramPublished: number;
  tiktokPublished: number;
  scheduledCount: number;
  awaitingApprovalCount: number;
  failedCount: number;
  totalViews: number | null;
  totalReach: number | null;
  totalImpressions: number | null;
  totalEngagement: number | null;
  avgEngagementRate: number | null;
}

export interface AnalyticsReportPayload {
  ok: boolean;
  generatedAt: string;
  lastRefreshAt: string | null;
  cached: boolean;
  snapshotSavedCount?: number;
  snapshotWarning?: string | null;
  bufferError?: string | null;
  sheetsError?: string | null;
  filters: {
    range: AnalyticsDateRange;
    startDate: string;
    endDate: string;
    platform: AnalyticsPlatformFilter;
    category: string;
  };
  availableCategories: string[];
  overview: AnalyticsOverviewKpis;
  instagram: PlatformAnalyticsSummary;
  tiktok: PlatformAnalyticsSummary;
  timeSeries: TimeSeriesPoint[];
  categoryBreakdown: CategoryBreakdownItem[];
  formatBreakdown: FormatBreakdownItem[];
  postingDayBreakdown: PostingDayBreakdownItem[];
  topByEngagement: AnalyticsPostRow[];
  topByViews: AnalyticsPostRow[];
  bestInsightsSufficientData: boolean;
  posts: AnalyticsPostRow[];
}
