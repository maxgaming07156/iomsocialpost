import {
  callAppsScript,
  isBackendConfigured,
  postToAppsScript,
} from "@/lib/appsScriptClient";
import {
  AutomationConfig,
  AutomationJobKey,
  AutomationJobState,
  AutomationJobStatus,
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

export interface PersistentAutomationJobRecord {
  job_id: string;
  job_type: string;
  related_id: string;
  job_status: string;
  execution_attempt: number;
  created_at: string;
  updated_at: string;
  last_error: string;
}

interface RawAutomationStatePayload {
  settings?: Array<Record<string, unknown>>;
  logs?: Array<Record<string, unknown>>;
  jobs?: Array<Record<string, unknown>>;
}

// Local fallback only for Demo Mode when Apps Script is not configured
let fallbackConfig: AutomationConfig = createDefaultAutomationConfig();
const fallbackLogs: AutomationRunLog[] = [];
const fallbackLocks = new Map<string, number>();

export async function loadAutomationStatePersistent(options?: {
  query?: string;
  status?: string;
}): Promise<{
  config: AutomationConfig;
  logs: AutomationRunLog[];
  jobs: PersistentAutomationJobRecord[];
  persistenceMode: "google_sheets" | "memory_fallback";
  persistenceWarning: string | null;
}> {
  const base = createDefaultAutomationConfig();

  if (!isBackendConfigured()) {
    return {
      config: structuredClone(fallbackConfig),
      logs: filterLogs(fallbackLogs, options?.query, options?.status),
      jobs: [],
      persistenceMode: "memory_fallback",
      persistenceWarning: "Google Sheets backend not configured (Demo Mode).",
    };
  }

  const res = await callAppsScript<RawAutomationStatePayload>("automation_state");
  if (!res.ok || !res.data) {
    return {
      config: structuredClone(fallbackConfig),
      logs: filterLogs(fallbackLogs, options?.query, options?.status),
      jobs: [],
      persistenceMode: "memory_fallback",
      persistenceWarning:
        res.error ||
        "Deploy updated StudioApi.gs & StudioGraphicsApi.gs to enable persistent Google Sheets automation storage.",
    };
  }

  const settingsRows = res.data.settings ?? [];
  const masterRow = settingsRows.find(
    (r) => String(r.automation_id || "").trim() === "MASTER"
  );

  if (masterRow) {
    base.masterEnabled =
      String(masterRow.enabled).toLowerCase() === "true" ||
      masterRow.enabled === true;
    try {
      const parsedCfg = JSON.parse(String(masterRow.config_json || "{}"));
      if (parsedCfg.rules) {
        base.rules = { ...base.rules, ...parsedCfg.rules };
      }
    } catch {
      // ignore malformed JSON
    }
    try {
      const parsedSched = JSON.parse(String(masterRow.schedule_json || "{}"));
      if (parsedSched && typeof parsedSched === "object") {
        base.schedule = { ...base.schedule, ...parsedSched, timezone: "Europe/Isle_of_Man" };
      }
    } catch {
      // ignore malformed JSON
    }
  }

  base.jobs = base.jobs.map((job) => {
    const row = settingsRows.find(
      (r) => String(r.automation_id || "").trim() === job.key
    );
    if (!row) return job;
    let extra: { status?: AutomationJobStatus; lastError?: string | null } = {};
    try {
      extra = JSON.parse(String(row.config_json || "{}"));
    } catch {
      // ignore
    }
    const enabled =
      String(row.enabled).toLowerCase() === "true" || row.enabled === true;
    return {
      ...job,
      enabled,
      status: extra.status || (enabled ? "idle" : "paused"),
      lastRunAt: row.last_successful_execution
        ? String(row.last_successful_execution)
        : null,
      nextRunAt: row.next_scheduled_execution
        ? String(row.next_scheduled_execution)
        : null,
      lastError: extra.lastError ?? null,
    };
  });

  const logs: AutomationRunLog[] = (res.data.logs ?? [])
    .map((r) => ({
      id: String(r.log_id || ""),
      automationKey: (String(r.automation_name || "all_pipeline") as AutomationJobKey),
      automationName: String(r.automation_name || ""),
      startedAt: String(r.start_time || ""),
      completedAt: String(r.completion_time || ""),
      status: (String(r.status || "success") as AutomationRunLog["status"]),
      storiesDiscovered: Number(r.stories_discovered || 0),
      draftsGenerated: Number(r.drafts_generated || 0),
      imagesSelected: Number(r.images_selected || 0),
      graphicsGenerated: Number(r.graphics_generated || 0),
      postsScheduled: Number(r.posts_scheduled || 0),
      errors: r.error_details ? [String(r.error_details)] : [],
      details: String(r.execution_id || ""),
    }))
    .filter((l) => Boolean(l.id))
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));

  const jobs: PersistentAutomationJobRecord[] = (res.data.jobs ?? []).map((r) => ({
    job_id: String(r.job_id || ""),
    job_type: String(r.job_type || ""),
    related_id: String(r.related_id || ""),
    job_status: String(r.job_status || ""),
    execution_attempt: Number(r.execution_attempt || 1),
    created_at: String(r.created_at || ""),
    updated_at: String(r.updated_at || ""),
    last_error: String(r.last_error || ""),
  }));

  fallbackConfig = structuredClone(base);

  return {
    config: base,
    logs: filterLogs(logs, options?.query, options?.status),
    jobs,
    persistenceMode: "google_sheets",
    persistenceWarning: null,
  };
}

function filterLogs(
  logs: AutomationRunLog[],
  query?: string,
  status?: string
): AutomationRunLog[] {
  const q = query?.trim().toLowerCase() || "";
  const st = status?.trim().toLowerCase() || "all";
  return logs.filter((log) => {
    if (st !== "all" && log.status !== st) return false;
    if (!q) return true;
    const hay = `${log.automationName} ${log.details} ${log.errors.join(" ")}`.toLowerCase();
    return hay.includes(q);
  });
}

export async function saveAutomationConfigPersistent(
  config: AutomationConfig
): Promise<{ ok: boolean; warning?: string }> {
  fallbackConfig = structuredClone(config);
  if (!isBackendConfigured()) {
    return { ok: true };
  }

  const nowIso = new Date().toISOString();
  const rows = [
    {
      automation_id: "MASTER",
      enabled: config.masterEnabled,
      config_json: JSON.stringify({ rules: config.rules }),
      schedule_json: JSON.stringify(config.schedule),
      last_successful_execution: "",
      next_scheduled_execution: "",
      updated_at: nowIso,
    },
    ...config.jobs.map((job) => ({
      automation_id: job.key,
      enabled: job.enabled,
      config_json: JSON.stringify({
        status: job.status,
        lastError: job.lastError,
      }),
      schedule_json: job.scheduleLabel,
      last_successful_execution: job.lastRunAt || "",
      next_scheduled_execution: job.nextRunAt || "",
      updated_at: nowIso,
    })),
  ];

  const res = await postToAppsScript("save_automation_settings", { rows });
  if (!res.ok) {
    return { ok: false, warning: res.error };
  }
  return { ok: true };
}

export async function appendAutomationLogPersistent(
  log: AutomationRunLog
): Promise<void> {
  fallbackLogs.unshift(log);
  if (fallbackLogs.length > 200) fallbackLogs.length = 200;

  if (!isBackendConfigured()) return;

  await postToAppsScript("append_automation_log", {
    log: {
      log_id: log.id,
      automation_name: log.automationName,
      execution_id: log.details,
      start_time: log.startedAt,
      completion_time: log.completedAt,
      status: log.status,
      stories_discovered: log.storiesDiscovered,
      drafts_generated: log.draftsGenerated,
      images_selected: log.imagesSelected,
      graphics_generated: log.graphicsGenerated,
      posts_scheduled: log.postsScheduled,
      error_details: log.errors.join(" | ").slice(0, 1000),
    },
  });
}

export async function upsertAutomationJobPersistent(
  job: PersistentAutomationJobRecord
): Promise<void> {
  if (!isBackendConfigured()) return;
  await postToAppsScript("upsert_automation_job", { job });
}

export async function acquirePersistentLock(
  lockKey: string,
  ownerId: string,
  ttlMs = 600000
): Promise<boolean> {
  if (isBackendConfigured()) {
    const res = await postToAppsScript<{ acquired?: boolean }>(
      "acquire_automation_lock",
      { lock_key: lockKey, owner_id: ownerId, ttl_ms: ttlMs }
    );
    if (res.ok && typeof res.data?.acquired === "boolean") {
      return res.data.acquired;
    }
  }

  const existing = fallbackLocks.get(lockKey);
  if (existing && Date.now() - existing < ttlMs) {
    return false;
  }
  fallbackLocks.set(lockKey, Date.now());
  return true;
}

export async function releasePersistentLock(lockKey: string): Promise<void> {
  fallbackLocks.delete(lockKey);
  if (!isBackendConfigured()) return;
  await postToAppsScript("release_automation_lock", { lock_key: lockKey });
}
