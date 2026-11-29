import { Platform } from "@/types/studio";

export type AutomationJobKey =
  | "news_discovery"
  | "news_scoring"
  | "caption_generation"
  | "image_discovery"
  | "graphic_generation"
  | "post_preparation"
  | "queue_management"
  | "analytics_refresh";

export type AutomationJobStatus =
  | "idle"
  | "running"
  | "success"
  | "error"
  | "paused";

export interface AutomationJobState {
  key: AutomationJobKey;
  label: string;
  description: string;
  enabled: boolean;
  status: AutomationJobStatus;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastError: string | null;
  scheduleLabel: string;
}

export interface SmartScheduleConfig {
  timezone: "Europe/Isle_of_Man";
  postsPerDay: number;
  maxScheduledPerDay: number;
  minHoursBetweenPosts: number;
  preferredTimes: string[]; // HH:mm in Europe/Isle_of_Man
  activeDays: string[]; // Mon..Sun
  platforms: Platform[];
  categories: string[];
  useAnalyticsTiming: boolean;
}

export interface AutomationRulesConfig {
  relevanceThreshold: number; // 0-100
  dailyPostLimit: number;
  preventDuplicateStories: boolean;
  avoidSameSubjectOverload: boolean;
  flagMissingImages: boolean;
  flagUncertainLicensing: boolean;
  flagLowQualityAi: boolean;
  autoRetryRecoverableFailures: boolean;
  maxRetries: number;
}

export interface AutomationConfig {
  masterEnabled: boolean;
  jobs: AutomationJobState[];
  schedule: SmartScheduleConfig;
  rules: AutomationRulesConfig;
}

export interface AutomationRunLog {
  id: string;
  automationKey: AutomationJobKey | "all_pipeline";
  automationName: string;
  startedAt: string;
  completedAt: string;
  status: "success" | "partial" | "error" | "skipped";
  storiesDiscovered: number;
  draftsGenerated: number;
  imagesSelected: number;
  graphicsGenerated: number;
  postsScheduled: number;
  errors: string[];
  details: string;
}
