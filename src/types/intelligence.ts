export type AiProviderUsed = "Gemini" | "Groq" | "Statistical Engine";

export type HeadlineStyle =
  | "question"
  | "breaking"
  | "curiosity"
  | "informational"
  | "community";

export interface HeadlineStyleStat {
  style: HeadlineStyle;
  label: string;
  posts: number;
  avgViews: number | null;
  avgEngagement: number | null;
  avgEngagementRate: number | null;
}

export interface ContentGapItem {
  category: string;
  newsCount: number;
  socialPostsCount: number;
  publishedCount: number;
  avgViews: number | null;
  gapStatus: "covered" | "underrepresented" | "untapped";
  note: string;
}

export interface TopicRecommendation {
  id: string;
  topic: string;
  whyItMatters: string;
  supportingEvidence: string;
  audienceInterest: string;
  suggestedAngle: string;
  recommendedPlatform: "instagram" | "tiktok" | "both";
  suggestedFormat: string;
  priority: "high" | "medium" | "low";
  confidence: "high" | "medium" | "low";
  dataUsed: string;
  status: "active" | "saved" | "dismissed";
  relatedStoryId?: string;
}

export interface WeeklyStrategyReport {
  id: string;
  createdAt: string;
  dateRange: string;
  postsAnalysed: number;
  provider: AiProviderUsed;
  confidence: "high" | "medium" | "low";
  publishingSummary: string;
  bestPerformingContent: string;
  weakestPerformingContent: string;
  mostEngagingTopics: string;
  audienceInterestPatterns: string;
  recommendedTopicsNextWeek: string[];
  suggestedFormats: string[];
  headlineImprovements: string[];
  captionImprovements: string[];
  strategyRecommendations: string[];
}

export interface ContentIntelligencePayload {
  ok: boolean;
  meta: {
    generatedAt: string;
    provider: AiProviderUsed;
    aiFallbackNote: string | null;
    dateRange: string;
    postsAnalysed: number;
    instagramPostsAnalysed: number;
    tiktokPostsAnalysed: number;
    missingAnalytics: string[];
    limitations: string[];
    cached: boolean;
  };
  headlineIntelligence: {
    styles: HeadlineStyleStat[];
    strongestHeadlines: Array<{
      id: string;
      headline: string;
      platform: string;
      views: number | null;
      engagement: number | null;
      style: HeadlineStyle;
    }>;
    guidance: string[];
  };
  captionIntelligence: {
    recommendations: Array<{
      area: string;
      finding: string;
      suggestion: string;
    }>;
  };
  contentGaps: ContentGapItem[];
  recommendations: TopicRecommendation[];
  weeklyReport: WeeklyStrategyReport;
  previousReports: WeeklyStrategyReport[];
}
