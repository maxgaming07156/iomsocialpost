import {
  AutomationConfig,
  AutomationJobKey,
  AutomationJobState,
  AutomationRunLog,
} from "@/types/automation";

function createDefaultJobs(): AutomationJobState[] {
  return [
    {
      key: "news_discovery",
      label: "News Discovery",
      description:
        "Fetches Isle of Man RSS feeds (BBC IOM, Manx Radio, IOM Gov, Gef, IOM Today, 3FM, Energy FM, IOM TT) and deduplicates stories.",
      enabled: true,
      status: "idle",
      lastRunAt: null,
      nextRunAt: null,
      lastError: null,
      scheduleLabel: "Daily Cron (08:00 UTC) + Manual",
    },
    {
      key: "news_scoring",
      label: "News Filtering & Scoring",
      description:
        "Scores discovered stories by Isle of Man relevance, civic impact, and timeliness against the configured threshold.",
      enabled: true,
      status: "idle",
      lastRunAt: null,
      nextRunAt: null,
      lastError: null,
      scheduleLabel: "After News Discovery",
    },
    {
      key: "caption_generation",
      label: "AI Caption Generation",
      description:
        "Generates separate Instagram and TikTok captions, hashtags, and graphic copy with https://insidetheiom.com CTA and no publisher mentions.",
      enabled: true,
      status: "idle",
      lastRunAt: null,
      nextRunAt: null,
      lastError: null,
      scheduleLabel: "On Eligible Stories",
    },
    {
      key: "image_discovery",
      label: "Image Discovery",
      description:
        "Selects relevant licensed photographs (article image -> Wikimedia/online search -> contextual fallback) and flags missing/uncertain licenses.",
      enabled: true,
      status: "idle",
      lastRunAt: null,
      nextRunAt: null,
      lastError: null,
      scheduleLabel: "On Draft Preparation",
    },
    {
      key: "graphic_generation",
      label: "Graphic Generation",
      description:
        "Prepares 1080×1350 editorial graphic metadata and flags drafts that need manual visual review.",
      enabled: true,
      status: "idle",
      lastRunAt: null,
      nextRunAt: null,
      lastError: null,
      scheduleLabel: "With Post Preparation",
    },
    {
      key: "post_preparation",
      label: "Post Preparation (NEEDS_REVIEW)",
      description:
        "Saves prepared drafts into SOCIAL_POSTS with status NEEDS_REVIEW. Never bypasses human approval.",
      enabled: true,
      status: "idle",
      lastRunAt: null,
      nextRunAt: null,
      lastError: null,
      scheduleLabel: "Daily Cron + Manual",
    },
    {
      key: "queue_management",
      label: "Publishing Queue Management",
      description:
        "Schedules only APPROVED posts into Buffer using Smart Schedule spacing and duplicate prevention.",
      enabled: true,
      status: "idle",
      lastRunAt: null,
      nextRunAt: null,
      lastError: null,
      scheduleLabel: "Every Run (Approved Only)",
    },
    {
      key: "analytics_refresh",
      label: "Analytics Refresh",
      description:
        "Refreshes Buffer post metrics and stores daily snapshots in ANALYTICS_SNAPSHOTS.",
      enabled: true,
      status: "idle",
      lastRunAt: null,
      nextRunAt: null,
      lastError: null,
      scheduleLabel: "Daily Cron + 15m In-App",
    },
  ];
}

export function createDefaultAutomationConfig(): AutomationConfig {
  return {
    masterEnabled: false,
    jobs: createDefaultJobs(),
    schedule: {
      timezone: "Europe/Isle_of_Man",
      postsPerDay: 2,
      maxScheduledPerDay: 3,
      minHoursBetweenPosts: 4,
      preferredTimes: ["09:00", "17:30"],
      activeDays: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      platforms: ["instagram", "tiktok"],
      categories: [],
      useAnalyticsTiming: true,
    },
    rules: {
      relevanceThreshold: 65,
      dailyPostLimit: 2,
      preventDuplicateStories: true,
      avoidSameSubjectOverload: true,
      flagMissingImages: true,
      flagUncertainLicensing: true,
      flagLowQualityAi: true,
      autoRetryRecoverableFailures: true,
      maxRetries: 2,
    },
  };
}

// Singleton in-memory state (safe across requests in a warm serverless instance)
let stateConfig: AutomationConfig = createDefaultAutomationConfig();
const runLogs: AutomationRunLog[] = [];
const activeJobLocks = new Set<string>();
const processingStoryIds = new Set<string>();

export function getAutomationConfig(): AutomationConfig {
  return structuredClone(stateConfig);
}

export function updateAutomationConfig(
  updater: (prev: AutomationConfig) => AutomationConfig
): AutomationConfig {
  stateConfig = updater(structuredClone(stateConfig));
  return getAutomationConfig();
}

export function updateJobState(
  key: AutomationJobKey,
  patch: Partial<AutomationJobState>
): void {
  stateConfig.jobs = stateConfig.jobs.map((j) =>
    j.key === key ? { ...j, ...patch } : j
  );
}

export function appendAutomationLog(log: AutomationRunLog): void {
  runLogs.unshift(log);
  if (runLogs.length > 200) {
    runLogs.length = 200;
  }
}

export function getAutomationLogs(query?: string, status?: string): AutomationRunLog[] {
  const q = query?.trim().toLowerCase() || "";
  const st = status?.trim().toLowerCase() || "all";

  return runLogs.filter((log) => {
    if (st !== "all" && log.status !== st) return false;
    if (!q) return true;
    const haystack = `${log.automationName} ${log.details} ${log.errors.join(" ")}`.toLowerCase();
    return haystack.includes(q);
  });
}

export function acquireJobLock(lockKey: string): boolean {
  if (activeJobLocks.has(lockKey)) return false;
  activeJobLocks.add(lockKey);
  return true;
}

export function releaseJobLock(lockKey: string): void {
  activeJobLocks.delete(lockKey);
}

export function acquireStoryLock(storyId: string): boolean {
  if (processingStoryIds.has(storyId)) return false;
  processingStoryIds.add(storyId);
  return true;
}

export function releaseStoryLock(storyId: string): void {
  processingStoryIds.delete(storyId);
}
