"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Loader2,
  ExternalLink,
  Sliders,
  Activity,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { useStudio } from "@/context/StudioContext";
import type {
  QualityCheckIssue,
  QualityDashboardPayload,
} from "@/types/quality";

export function QualityControlView() {
  const { notify } = useStudio();
  const [data, setData] = useState<QualityDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const [platformFilter, setPlatformFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("open");
  const [selectedIssue, setSelectedIssue] = useState<QualityCheckIssue | null>(
    null
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const loadAudit = useCallback(async (isManual = false) => {
    if (isManual) setRunning(true);
    else setLoading(true);
    try {
      const res = await fetch("/api/quality", { cache: "no-store" });
      const json = (await res.json()) as QualityDashboardPayload;
      if (json.ok) {
        setData(json);
        if (isManual) {
          notify(
            "Quality Control Audit Complete",
            `Checked ${json.summary.totalChecks} items: ${json.summary.blockedCount} blocked, ${json.summary.warningsCount} warnings.`
          );
        }
      }
    } finally {
      setLoading(false);
      setRunning(false);
    }
  }, [notify]);

  useEffect(() => {
    loadAudit(false);
  }, [loadAudit]);

  const filteredIssues = useMemo(() => {
    if (!data) return [];
    return data.issues.filter((iss) => {
      if (platformFilter !== "all" && iss.platform !== platformFilter)
        return false;
      if (typeFilter !== "all" && iss.checkType !== typeFilter) return false;
      if (severityFilter !== "all" && iss.severity !== severityFilter)
        return false;
      if (statusFilter !== "all" && iss.status !== statusFilter) return false;
      return true;
    });
  }, [data, platformFilter, typeFilter, severityFilter, statusFilter]);

  const handleDismiss = async (issue: QualityCheckIssue) => {
    const res = await fetch("/api/quality", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "dismiss_issue",
        issueId: issue.id,
        mandatory: issue.mandatory,
      }),
    });
    const json = (await res.json()) as QualityDashboardPayload & {
      error?: string;
    };
    if (!res.ok || !json.ok) {
      notify(
        "Cannot Dismiss",
        json.error || "Critical mandatory checks must be resolved."
      );
      return;
    }
    setData(json);
    setSelectedIssue(null);
    notify("Issue Dismissed", "Non-critical warning dismissed.");
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSavingSettings(true);
    try {
      const res = await fetch("/api/quality", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_settings",
          settings: data.settings,
        }),
      });
      const json = (await res.json()) as { ok: boolean };
      if (json.ok) {
        notify("QC Settings Saved", "Thresholds updated.");
        await loadAudit(false);
      }
    } finally {
      setSavingSettings(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-20 text-xs text-zinc-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Running Quality Control, Fact-Checking & System Health audit…
      </div>
    );
  }

  if (!data) return null;

  const s = data.summary;

  return (
    <div>
      <PageHeader
        title="Quality Control & Safety"
        breadcrumb="Quality Control"
        description="Fact-checking, headline/caption hygiene, image licensing, duplicate detection, data consistency, and system health."
        action={
          <button
            type="button"
            disabled={running}
            onClick={() => loadAudit(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Run Quality Audit
          </button>
        }
      />

      {/* KPI Strip */}
      <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-5">
        <Card className="bg-zinc-950 text-white border-zinc-800">
          <p className="text-[11px] text-zinc-400">Checks Performed</p>
          <p className="mt-1.5 text-2xl font-semibold">{s.totalChecks}</p>
          <p className="mt-1 text-[10px] text-zinc-400">
            Passed: {s.passedChecks}
          </p>
        </Card>
        <Card className="bg-zinc-950 text-white border-zinc-800">
          <p className="text-[11px] text-zinc-400">Blocked (Critical)</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#C81E1E]">
            {s.blockedCount}
          </p>
          <p className="mt-1 text-[10px] text-zinc-400">
            Cannot publish until resolved
          </p>
        </Card>
        <Card className="bg-zinc-950 text-white border-zinc-800">
          <p className="text-[11px] text-zinc-400">Warnings</p>
          <p className="mt-1.5 text-2xl font-semibold text-amber-400">
            {s.warningsCount}
          </p>
          <p className="mt-1 text-[10px] text-zinc-400">
            Duplicates: {s.duplicateWarningsCount} · Lic: {s.licensingIssuesCount}
          </p>
        </Card>
        <Card className="bg-zinc-950 text-white border-zinc-800">
          <p className="text-[11px] text-zinc-400">Awaiting Review</p>
          <p className="mt-1.5 text-2xl font-semibold">
            {s.awaitingReviewCount}
          </p>
          <p className="mt-1 text-[10px] text-zinc-400">
            Publishing failures: {s.publishingFailuresCount}
          </p>
        </Card>
        <Card className="bg-zinc-950 text-white border-zinc-800">
          <p className="text-[11px] text-zinc-400">System Health</p>
          <p className="mt-1.5 text-2xl font-semibold uppercase">
            {s.overallHealth}
          </p>
          <p className="mt-1 text-[10px] text-zinc-400">
            Sheets · Buffer · AI · Cron
          </p>
        </Card>
      </div>

      {/* System Health + QC Settings */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="System Health Monitor"
            subtitle="Live status of Sheets, Buffer, AI providers, and automation persistence."
            action={<Activity className="h-4 w-4 text-[#C81E1E]" />}
          />
          <div className="mt-3 divide-y divide-zinc-100 rounded-xl border border-zinc-200 text-xs">
            {data.systemHealth.map((h) => (
              <div
                key={h.id}
                className="flex items-start justify-between gap-3 px-3.5 py-2.5"
              >
                <div>
                  <p className="font-semibold text-zinc-950">{h.name}</p>
                  {h.lastError ? (
                    <p className="mt-0.5 text-[11px] text-[#C81E1E]">
                      {h.lastError}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-zinc-500">
                      Operating normally
                    </p>
                  )}
                </div>
                <Badge
                  variant={
                    h.status === "healthy"
                      ? "success"
                      : h.status === "down"
                      ? "red"
                      : "warning"
                  }
                >
                  {h.status}
                </Badge>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Quality Control Settings"
            subtitle="Critical publishing safety checks (approval, media, duplicate guard) remain mandatory."
            action={<Sliders className="h-4 w-4 text-[#C81E1E]" />}
          />
          <form onSubmit={handleSaveSettings} className="mt-3 space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="text-[11px] text-zinc-500">Min Quality Score</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={data.settings.minContentQualityScore}
                  onChange={(e) =>
                    setData({
                      ...data,
                      settings: {
                        ...data.settings,
                        minContentQualityScore: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-zinc-500">Image Relevance</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={data.settings.imageRelevanceThreshold}
                  onChange={(e) =>
                    setData({
                      ...data,
                      settings: {
                        ...data.settings,
                        imageRelevanceThreshold: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-zinc-500">Dup Threshold</span>
                <input
                  type="number"
                  step="0.05"
                  min={0.2}
                  max={0.95}
                  value={data.settings.duplicateSimilarityThreshold}
                  onChange={(e) =>
                    setData({
                      ...data,
                      settings: {
                        ...data.settings,
                        duplicateSimilarityThreshold:
                          Number(e.target.value) || 0.55,
                      },
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-zinc-200 px-2.5 py-1.5 font-mono"
                />
              </label>
            </div>

            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={data.settings.requireClearLicense}
                onChange={(e) =>
                  setData({
                    ...data,
                    settings: {
                      ...data.settings,
                      requireClearLicense: e.target.checked,
                    },
                  })
                }
                className="accent-zinc-950"
              />
              <span className="text-zinc-700">
                Flag images with UNKNOWN licensing status
              </span>
            </label>

            <button
              type="submit"
              disabled={savingSettings}
              className="rounded-lg bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {savingSettings ? "Saving..." : "Save QC Settings"}
            </button>
          </form>
        </Card>
      </div>

      {/* Issues Table */}
      <Card>
        <CardHeader
          title="Detected Quality & Compliance Issues"
          subtitle={`${filteredIssues.length} issue(s) matching current filters. Click any row for evidence & repair action.`}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={platformFilter}
                onChange={(e) => setPlatformFilter(e.target.value)}
                aria-label="Filter by platform"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Platforms</option>
                <option value="instagram">Instagram</option>
                <option value="tiktok">TikTok</option>
              </select>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Filter by check type"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Check Types</option>
                <option value="fact_check">Fact Check</option>
                <option value="headline">Headline</option>
                <option value="caption">Caption</option>
                <option value="graphic">Graphic</option>
                <option value="image_relevance">Image Relevance</option>
                <option value="image_license">Image License</option>
                <option value="duplicate">Duplicate</option>
                <option value="data_consistency">Data Consistency</option>
              </select>
              <select
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                aria-label="Filter by severity"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Severities</option>
                <option value="critical">Critical</option>
                <option value="warning">Warning</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="open">Open</option>
                <option value="dismissed">Dismissed</option>
                <option value="all">All</option>
              </select>
            </div>
          }
        />

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                <th className="pb-2 pr-3">Severity</th>
                <th className="pb-2 pr-3">Type</th>
                <th className="pb-2 pr-3">Target</th>
                <th className="pb-2 pr-3">Issue</th>
                <th className="pb-2">Suggested Correction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredIssues.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 text-center text-xs text-zinc-500"
                  >
                    <CheckCircle2 className="mx-auto mb-1.5 h-5 w-5 text-emerald-600" />
                    No matching quality issues found.
                  </td>
                </tr>
              ) : (
                filteredIssues.map((iss) => (
                  <tr
                    key={iss.id}
                    onClick={() => setSelectedIssue(iss)}
                    className="cursor-pointer hover:bg-zinc-50"
                  >
                    <td className="py-2.5 pr-3">
                      <Badge
                        variant={
                          iss.severity === "critical" ? "red" : "warning"
                        }
                      >
                        {iss.severity === "critical" ? (
                          <XCircle className="h-3 w-3" />
                        ) : (
                          <AlertTriangle className="h-3 w-3" />
                        )}
                        {iss.severity}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-600">
                      {iss.checkType}
                    </td>
                    <td className="py-2.5 pr-3 max-w-[180px] truncate font-medium text-zinc-950">
                      {iss.title}
                    </td>
                    <td className="py-2.5 pr-3 text-zinc-700">
                      {iss.whatFailed}
                    </td>
                    <td className="py-2.5 text-[11px] text-zinc-500">
                      {iss.suggestedCorrection}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Issue Detail Modal */}
      <Modal
        open={Boolean(selectedIssue)}
        onClose={() => setSelectedIssue(null)}
        title={selectedIssue?.whatFailed || "Quality Issue"}
        subtitle={
          selectedIssue
            ? `${selectedIssue.checkType} · ${selectedIssue.severity.toUpperCase()} · Target: ${selectedIssue.targetId}`
            : ""
        }
        maxWidthClass="max-w-lg"
      >
        {selectedIssue && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-1.5">
              <p>
                <strong>Why it failed:</strong> {selectedIssue.whyFailed}
              </p>
              <p>
                <strong>Evidence:</strong> {selectedIssue.evidence}
              </p>
              <p>
                <strong>Suggested correction:</strong>{" "}
                {selectedIssue.suggestedCorrection}
              </p>
            </div>

            {selectedIssue.sourceUrl && (
              <a
                href={selectedIssue.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 underline"
              >
                Open Source URL
                <ExternalLink className="h-3 w-3" />
              </a>
            )}

            <div className="flex justify-end gap-2 pt-2">
              {!selectedIssue.mandatory && selectedIssue.status === "open" && (
                <button
                  type="button"
                  onClick={() => handleDismiss(selectedIssue)}
                  className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Dismiss Warning
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIssue(null)}
                className="rounded-lg bg-zinc-950 px-3.5 py-1.5 text-xs font-medium text-white"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
