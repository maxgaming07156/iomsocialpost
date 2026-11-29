export type DevelopmentStatus =
  | "NEW"
  | "DEVELOPING"
  | "UPDATED"
  | "FOLLOW_UP"
  | "CLOSED";

export interface StoryTimelineEntry {
  date: string;
  source: string;
  headline: string;
  changeNote: string;
  url: string;
}

export interface StoryGroup {
  groupId: string;
  mainHeadline: string;
  category: string;
  developmentStatus: DevelopmentStatus;
  originalPublishedAt: string;
  latestUpdateAt: string;
  publisherCount: number;
  publishers: string[];
  sourceUrls: string[];
  storyIds: string[];
  maxRelevanceScore: number;
  timeline: StoryTimelineEntry[];
}

export interface EmergingTrend {
  id: string;
  topic: string;
  area: string;
  whyGainingAttention: string;
  supportingArticleIds: string[];
  supportingHeadlines: string[];
  articleCount: number;
  publisherCount: number;
  dateRange: string;
  confidence: "high" | "medium" | "low";
  labelType: "Emerging Coverage Pattern" | "Multi-Source Coverage Spike";
}

export interface DiscoveredEvent {
  id: string;
  name: string;
  dateTime: string;
  location: string;
  description: string;
  source: string;
  sourceUrl: string;
  lastVerifiedAt: string;
  confirmed: boolean;
}

export interface StoryOpportunity {
  id: string;
  angle: string;
  whyItMatters: string;
  supportingEvidence: string;
  relatedCoverage: string[];
  researchQuestions: string[];
  potentialContacts: string[];
  priority: "high" | "medium" | "low";
  isEditorialSuggestion: true;
}

export interface SourceMonitorItem {
  id: string;
  name: string;
  feedUrl: string;
  sourceType: "RSS" | "Official" | "Community";
  enabled: boolean;
  lastSuccessfulCheck: string | null;
  lastArticleDiscovered: string | null;
  articlesDiscoveredCount: number;
  errorStatus: string | null;
  recentArticles: Array<{ headline: string; url: string; publishedAt: string }>;
}

export interface StoryResearchBrief {
  storyId: string;
  provider: string;
  generatedAt: string;
  whatHappened: string;
  whatIsConfirmed: string;
  whatIsUnclear: string;
  whatChanged: string;
  otherSourcesCovering: Array<{
    source: string;
    headline: string;
    url: string;
  }>;
  localImpact: string;
  nextQuestions: string[];
  missingInfoNote: string;
}

export interface NewsroomIntelligencePayload {
  ok: boolean;
  generatedAt: string;
  groups: StoryGroup[];
  developing: StoryGroup[];
  trends: EmergingTrend[];
  events: DiscoveredEvent[];
  opportunities: StoryOpportunity[];
  sources: SourceMonitorItem[];
  persistenceWarning?: string | null;
}
