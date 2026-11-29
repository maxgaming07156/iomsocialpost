"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Play,
  Power,
  ShieldCheck,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Search,
  CalendarClock,
  Sliders,
  FlaskConical,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { E2ETestModal } from "@/components/automation/E2ETestModal";
import { useStudio } from "@/context/StudioContext";
import type {
  AutomationConfig,
  AutomationJobKey,
  AutomationJobStatus,
  AutomationRunLog,
} from "@/types/automation";

function jobStatusVariant(status: AutomationJobStatus) {
  switch (status) {
    case "success":
      return "success";
    case "error":
      return "red";
    case "running":
      return "warning";
    case "paused":
      return "muted";
    default:
      return "outline";
  }
}

function logStatusVariant(status: AutomationRunLog["status"]) {
  switch (status) {
    case "success":
      return "success";
    case "partial":
      return "warning";
    case "error":
      return "red";
    default:
      return "muted";
  }
}

export function AutomationView() {
  const { notify } = useStudio();
  const [config, setConfig] = useState<AutomationConfig | null>(null);
  const [logs, setLogs] = useState<AutomationRunLog[]>([]);
  const [scheduleNote, setScheduleNote] = useState<string>("");
  const [nextSlots, setNextSlots] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningKey, setRunningKey] = useState<string | null>(null);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [savingRules, setSavingRules] = useState(false);

  const [logSearch, setLogSearch] = useState("");
  const [logStatusFilter, setLogStatusFilter] = useState("all");
  const [e2eOpen, setE2eOpen] = useState(false);

  const loadAutomation = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (logSearch.trim()) params.set("q", logSearch.trim());
      if (logStatusFilter !== "all") params.set("status", logStatusFilter);
      const res = await fetch(`/api/automation?${params.toString()}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok: boolean;
        config?: AutomationConfig;
        logs?: AutomationRunLog[];
        schedulePreview?: { slots: string[]; analyticsInsightNote: string };
      };
      if (json.ok && json.config) {
        setConfig(json.config);
        setLogs(json.logs ?? []);
        setNextSlots(json.schedulePreview?.slots ?? []);
        setScheduleNote(json.schedulePreview?.analyticsInsightNote ?? "");
      }
    } finally {
      setLoading(false);
    }
  }, [logSearch, logStatusFilter]);

  useEffect(() => {
    loadAutomation();
  }, [loadAutomation]);

  const handleToggleMaster = async () => {
    if (!config) return;
    const next = !config.masterEnabled;
    const res = await fetch("/api/automation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle_master", enabled: next }),
    });
    const json = (await res.json()) as { ok: boolean; config?: AutomationConfig };
    if (json.ok && json.config) {
      setConfig(json.config);
      notify(
        next ? "Master Automation Enabled" : "Master Automation Paused",
        "Existing drafts, scheduled posts, and published content were preserved."
      );
    }
  };

  const handleToggleJob = async (key: AutomationJobKey, enabled: boolean) => {
    const res = await fetch("/api/automation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle_job", key, enabled }),
    });
    const json = (await res.json()) as { ok: boolean; config?: AutomationConfig };
    if (json.ok && json.config) {
      setConfig(json.config);
    }
  };

  const handleRunNow = async (key: AutomationJobKey | "all_pipeline") => {
    setRunningKey(key);
    try {
      const res = await fetch("/api/automation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_now", key }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        log?: AutomationRunLog;
        config?: AutomationConfig;
        logs?: AutomationRunLog[];
      };
      if (json.config) setConfig(json.config);
      if (json.logs) setLogs(json.logs);
      if (json.log) {
        notify(
          `${json.log.automationName} (${json.log.status})`,
          json.log.details
        );
      }
    } finally {
      setRunningKey(null);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSavingSchedule(true);
    try {
      const res = await fetch("/api/automation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_schedule",
          schedule: config.schedule,
        }),
      });
      const json = (await res.json()) as { ok: boolean; config?: AutomationConfig };
      if (json.ok && json.config) {
        setConfig(json.config);
        notify("Smart Schedule Saved", "Posting cadence and spacing updated.");
        await loadAutomation();
      }
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleSaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    setSavingRules(true);
    try {
      const res = await fetch("/api/automation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_rules",
          rules: config.rules,
        }),
      });
      const json = (await res.json()) as { ok: boolean; config?: AutomationConfig };
      if (json.ok && json.config) {
        setConfig(json.config);
        notify("Automation Rules Saved", "Relevance threshold and safety guards updated.");
      }
    } finally {
      setSavingRules(false);
    }
  };

  if (loading && !config) {
    return (
      <div className="flex items-center justify-center py-20 text-xs text-zinc-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading Automation Control Centre…
      </div>
    );
  }

  if (!config) return null;

  return (
    <div>
      <PageHeader
        title="Automation Control Centre"
        breadcrumb="Automation"
        description="Semi-automated RSS discovery, AI draft preparation (NEEDS_REVIEW), smart scheduling, and Buffer queue management."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleMaster}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                config.masterEnabled
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              Master Automation: {config.masterEnabled ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              onClick={() => setE2eOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C81E1E] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-700"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Run Full Automation Test
            </button>
            <button
              type="button"
              disabled={runningKey !== null}
              onClick={() => handleRunNow("all_pipeline")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50"
            >
              {runningKey === "all_pipeline" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Run Full Pipeline
            </button>
          </div>
        }
      />

      {/* Safety Notice */}
      <div className="mb-6 flex items-start gap-3 rounded-xl border border-zinc-200 bg-zinc-950 p-4 text-xs text-zinc-200">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#C81E1E]" />
        <div className="leading-relaxed">
          <strong className="text-white">Approval Guard Active:</strong>{" "}
          Automated drafts always enter{" "}
          <code className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[11px] text-white">
            NEEDS_REVIEW
          </code>
          . Only{" "}
          <code className="rounded bg-zinc-800 px-1 py-0.5 font-mono text-[11px] text-white">
            APPROVED
          </code>{" "}
          posts are ever scheduled into Buffer. Turning off automation never
          deletes drafts, scheduled posts, or published content.
        </div>
      </div>

      {/* 8 Automation Cards */}
      <div className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {config.jobs.map((job) => {
          const isRunning = runningKey === job.key || job.status === "running";
          return (
            <Card key={job.key} className="flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-semibold text-zinc-950">
                    {job.label}
                  </h3>
                  <Badge variant={jobStatusVariant(job.status)}>
                    {job.status}
                  </Badge>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
                  {job.description}
                </p>
              </div>

              <div className="mt-4 space-y-2.5 border-t border-zinc-100 pt-3 text-[11px]">
                <div className="flex items-center justify-between text-zinc-500">
                  <span>Schedule</span>
                  <span className="font-medium text-zinc-800">
                    {job.scheduleLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between text-zinc-500">
                  <span>Last run</span>
                  <span className="font-mono text-[10px] text-zinc-700">
                    {job.lastRunAt
                      ? new Date(job.lastRunAt).toLocaleString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Never"}
                  </span>
                </div>
                {job.lastError && (
                  <p className="rounded bg-red-50 px-2 py-1 text-[10px] text-[#C81E1E]">
                    {job.lastError}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleToggleJob(job.key, !job.enabled)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      job.enabled
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-zinc-200 bg-zinc-50 text-zinc-500"
                    }`}
                  >
                    {job.enabled ? "Enabled" : "Disabled"}
                  </button>
                  <button
                    type="button"
                    disabled={runningKey !== null}
                    onClick={() => handleRunNow(job.key)}
                    className="inline-flex items-center gap-1 rounded-lg bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {isRunning ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Play className="h-3 w-3" />
                    )}
                    Run Now
                  </button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Smart Schedule + Automation Rules */}
      <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Smart Posting Schedule"
            subtitle="Europe/Isle_of_Man spacing, daily caps, and analytics-assisted timing."
            action={<CalendarClock className="h-4 w-4 text-[#C81E1E]" />}
          />
          <form onSubmit={handleSaveSchedule} className="mt-4 space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="text-[11px] text-zinc-500">Posts / Day</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={config.schedule.postsPerDay}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      schedule: {
                        ...config.schedule,
                        postsPerDay: Number(e.target.value) || 1,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-zinc-500">Max Sched / Day</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={config.schedule.maxScheduledPerDay}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      schedule: {
                        ...config.schedule,
                        maxScheduledPerDay: Number(e.target.value) || 1,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-zinc-500">Min Gap (hrs)</span>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={config.schedule.minHoursBetweenPosts}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      schedule: {
                        ...config.schedule,
                        minHoursBetweenPosts: Number(e.target.value) || 1,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-[11px] text-zinc-500">
                Preferred Times (comma-separated HH:mm, Europe/Isle_of_Man)
              </span>
              <input
                type="text"
                value={config.schedule.preferredTimes.join(", ")}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    schedule: {
                      ...config.schedule,
                      preferredTimes: e.target.value
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    },
                  })
                }
                className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
              />
            </label>

            <label className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                checked={config.schedule.useAnalyticsTiming}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    schedule: {
                      ...config.schedule,
                      useAnalyticsTiming: e.target.checked,
                    },
                  })
                }
                className="accent-zinc-950"
              />
              <span className="text-zinc-700">
                Use historical analytics to highlight higher-performing days (only when ≥ 3 posts exist)
              </span>
            </label>

            {scheduleNote && (
              <p className="rounded-lg bg-zinc-50 px-3 py-2 text-[11px] text-zinc-600">
                {scheduleNote}
                {nextSlots.length > 0 && (
                  <span className="mt-1 block font-mono text-[10px] text-zinc-500">
                    Next slots: {nextSlots.slice(0, 3).map((s) => s.slice(0, 16).replace("T", " ")).join(" · ")}
                  </span>
                )}
              </p>
            )}

            <button
              type="submit"
              disabled={savingSchedule}
              className="rounded-lg bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {savingSchedule ? "Saving..." : "Save Smart Schedule"}
            </button>
          </form>
        </Card>

        <Card>
          <CardHeader
            title="Automation Rules & Safety Guards"
            subtitle="Relevance thresholds, duplicate prevention, and automatic flagging."
            action={<Sliders className="h-4 w-4 text-[#C81E1E]" />}
          />
          <form onSubmit={handleSaveRules} className="mt-4 space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] text-zinc-500">
                  Relevance Threshold (0–100)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={config.rules.relevanceThreshold}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      rules: {
                        ...config.rules,
                        relevanceThreshold: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-zinc-500">
                  Daily Draft Limit
                </span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={config.rules.dailyPostLimit}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      rules: {
                        ...config.rules,
                        dailyPostLimit: Number(e.target.value) || 1,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  ["preventDuplicateStories", "Prevent duplicate stories"],
                  ["avoidSameSubjectOverload", "Avoid same-subject overload"],
                  ["flagMissingImages", "Flag stories with missing images"],
                  ["flagUncertainLicensing", "Flag uncertain image licenses"],
                  ["flagLowQualityAi", "Flag low-quality AI copy"],
                  ["autoRetryRecoverableFailures", "Auto-retry recoverable errors"],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(config.rules[field])}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        rules: {
                          ...config.rules,
                          [field]: e.target.checked,
                        },
                      })
                    }
                    className="accent-zinc-950"
                  />
                  <span className="text-[11px] text-zinc-700">{label}</span>
                </label>
              ))}
            </div>

            <button
              type="submit"
              disabled={savingRules}
              className="rounded-lg bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {savingRules ? "Saving..." : "Save Automation Rules"}
            </button>
          </form>
        </Card>
      </div>

      {/* Automation Logs */}
      <Card>
        <CardHeader
          title="Automation Activity Logs"
          subtitle="Searchable execution history (secrets and API keys are never logged)."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Search logs..."
                  className="rounded-lg border border-zinc-200 bg-white pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
              <select
                value={logStatusFilter}
                onChange={(e) => setLogStatusFilter(e.target.value)}
                aria-label="Filter log status"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="success">Success</option>
                <option value="partial">Partial</option>
                <option value="error">Error</option>
                <option value="skipped">Skipped</option>
              </select>
            </div>
          }
        />

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                <th className="pb-2 pr-3">Automation</th>
                <th className="pb-2 pr-3">Status</th>
                <th className="pb-2 pr-3">Time</th>
                <th className="pb-2 pr-3 text-right">Stories</th>
                <th className="pb-2 pr-3 text-right">Drafts</th>
                <th className="pb-2 pr-3 text-right">Images</th>
                <th className="pb-2 pr-3 text-right">Scheduled</th>
                <th className="pb-2">Details / Errors</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {logs.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-10 text-center text-xs text-zinc-500"
                  >
                    No automation runs recorded yet. Click <strong>Run Now</strong> on any card above to test.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 pr-3 font-medium text-zinc-950">
                      {log.automationName}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={logStatusVariant(log.status)}>
                        {log.status === "success" ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : log.status === "error" ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <Clock className="h-3 w-3" />
                        )}
                        {log.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[10px] text-zinc-500">
                      {log.completedAt.slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {log.storiesDiscovered}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {log.draftsGenerated}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {log.imagesSelected}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">
                      {log.postsScheduled}
                    </td>
                    <td className="py-2.5 text-[11px] text-zinc-600">
                      <p>{log.details}</p>
                      {log.errors.length > 0 && (
                        <p className="mt-0.5 text-[10px] text-[#C81E1E]">
                          {log.errors.join(" | ")}
                        </p>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <E2ETestModal open={e2eOpen} onClose={() => setE2eOpen(false)} />
    </div>
  );
}
