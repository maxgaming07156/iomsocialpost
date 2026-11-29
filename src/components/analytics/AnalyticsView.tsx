"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  RefreshCw,
  Download,
  Instagram,
  Video,
  Eye,
  Heart,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  ArrowUpDown,
  Lock,
  Ban,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { useStudio } from "@/context/StudioContext";
import type {
  AnalyticsDateRange,
  AnalyticsPlatformFilter,
  AnalyticsPostRow,
  AnalyticsReportPayload,
  MetricAvailabilityStatus,
  PlatformAnalyticsSummary,
} from "@/types/analytics";

type SortKey = "views" | "engagement" | "likes" | "newest" | "oldest";

function formatNumber(val: number | null | undefined, suffix = ""): string {
  if (val === null || val === undefined) return "Unavailable";
  return `${val.toLocaleString("en-GB")}${suffix}`;
}

function availabilityBadge(status: MetricAvailabilityStatus) {
  switch (status) {
    case "available":
      return (
        <Badge variant="success">
          <CheckCircle2 className="h-3 w-3" />
          Available
        </Badge>
      );
    case "requires_permissions":
      return (
        <Badge variant="warning">
          <Lock className="h-3 w-3" />
          Extra Permissions
        </Badge>
      );
    case "not_supported":
      return (
        <Badge variant="muted">
          <Ban className="h-3 w-3" />
          Not Supported
        </Badge>
      );
    default:
      return <Badge variant="muted">Unavailable</Badge>;
  }
}

function SimpleBarChart({
  title,
  subtitle,
  items,
  colorClass = "bg-[#C81E1E]",
  emptyText = "No data in selected date range.",
}: {
  title: string;
  subtitle: string;
  items: Array<{ label: string; value: number; hint?: string }>;
  colorClass?: string;
  emptyText?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);

  return (
    <Card>
      <CardHeader title={title} subtitle={subtitle} />
      {items.length === 0 ? (
        <p className="py-10 text-center text-xs text-zinc-500">{emptyText}</p>
      ) : (
        <div className="mt-4 flex h-44 items-end gap-1.5 overflow-x-auto pb-1">
          {items.map((item) => {
            const pct = Math.max(4, Math.round((item.value / max) * 100));
            return (
              <div
                key={item.label}
                className="group flex min-w-[28px] flex-1 flex-col items-center gap-1.5"
                title={item.hint || `${item.label}: ${item.value.toLocaleString("en-GB")}`}
              >
                <span className="text-[10px] font-medium text-zinc-500 opacity-0 transition group-hover:opacity-100">
                  {item.value.toLocaleString("en-GB")}
                </span>
                <div className="flex h-28 w-full items-end rounded-t bg-zinc-100 px-0.5">
                  <div
                    className={`w-full rounded-t transition-all ${colorClass}`}
                    style={{ height: `${item.value === 0 ? 2 : pct}%` }}
                  />
                </div>
                <span className="truncate text-[10px] text-zinc-500">
                  {item.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function PlatformCard({ summary }: { summary: PlatformAnalyticsSummary }) {
  const isIg = summary.platform === "instagram";
  const Icon = isIg ? Instagram : Video;

  return (
    <Card>
      <CardHeader
        title={isIg ? "Instagram Performance" : "TikTok Performance"}
        subtitle={
          summary.channelName
            ? `@${summary.channelName} via Buffer`
            : "Channel not detected in Buffer"
        }
        action={
          <div className="flex items-center gap-2">
            <Badge variant={summary.connected ? "success" : "warning"}>
              {summary.connected ? "Connected" : "Disconnected"}
            </Badge>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-950 text-white">
              <Icon className="h-4 w-4" />
            </div>
          </div>
        }
      />

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">
            Published
          </p>
          <p className="mt-1 text-base font-semibold text-zinc-950">
            {summary.postsPublished}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">
            Views
          </p>
          <p className="mt-1 text-base font-semibold text-zinc-950">
            {formatNumber(summary.views)}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">
            Reach
          </p>
          <p className="mt-1 text-base font-semibold text-zinc-950">
            {formatNumber(summary.reach)}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">
            Avg Eng. Rate
          </p>
          <p className="mt-1 text-base font-semibold text-zinc-950">
            {formatNumber(summary.avgEngagementRate, "%")}
          </p>
        </div>
      </div>

      <div className="mt-4 divide-y divide-zinc-100 rounded-xl border border-zinc-200">
        {summary.capabilities.map((cap) => (
          <div
            key={cap.key}
            className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
          >
            <div className="min-w-0">
              <p className="font-medium text-zinc-900">{cap.label}</p>
              <p className="truncate text-[10px] text-zinc-500" title={cap.note}>
                {cap.note}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="font-mono text-xs font-semibold text-zinc-900">
                {cap.value !== null
                  ? formatNumber(cap.value, cap.unit === "percentage" ? "%" : "")
                  : "—"}
              </span>
              {availabilityBadge(cap.status)}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function AnalyticsView() {
  const { notify } = useStudio();
  const [range, setRange] = useState<AnalyticsDateRange>("30d");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [platform, setPlatform] = useState<AnalyticsPlatformFilter>("all");
  const [category, setCategory] = useState("all");
  const [sortBy, setSortBy] = useState<SortKey>("views");

  const [report, setReport] = useState<AnalyticsReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPost, setSelectedPost] = useState<AnalyticsPostRow | null>(
    null
  );

  const buildQueryString = useCallback(
    (forceRefresh = false, format?: "csv") => {
      const params = new URLSearchParams();
      params.set("range", range);
      if (range === "custom" && customStart && customEnd) {
        params.set("start", customStart);
        params.set("end", customEnd);
      }
      params.set("platform", platform);
      params.set("category", category);
      if (forceRefresh) params.set("refresh", "1");
      if (format) params.set("format", format);
      return params.toString();
    },
    [range, customStart, customEnd, platform, category]
  );

  const fetchAnalytics = useCallback(
    async (forceRefresh = false) => {
      if (range === "custom" && (!customStart || !customEnd)) return;
      if (forceRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await fetch(`/api/analytics?${buildQueryString(forceRefresh)}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as AnalyticsReportPayload & {
          error?: string;
        };
        if (!res.ok || !json.ok) {
          setError(json.error || "Failed to load analytics.");
          return;
        }
        setReport(json);
        if (forceRefresh) {
          notify(
            "Analytics refreshed",
            json.snapshotSavedCount
              ? `Updated from Buffer and saved ${json.snapshotSavedCount} snapshot row(s) to Sheets.`
              : "Updated from Buffer API."
          );
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Network error loading analytics."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [buildQueryString, range, customStart, customEnd, notify]
  );

  useEffect(() => {
    fetchAnalytics(false);
  }, [fetchAnalytics]);

  // Non-blocking periodic refresh every 15 minutes while page is open
  useEffect(() => {
    const timer = setInterval(() => {
      fetchAnalytics(true);
    }, 15 * 60 * 1000);
    return () => clearInterval(timer);
  }, [fetchAnalytics]);

  const sortedPosts = useMemo(() => {
    if (!report) return [];
    const list = [...report.posts];
    list.sort((a, b) => {
      switch (sortBy) {
        case "views":
          return (b.views ?? -1) - (a.views ?? -1);
        case "engagement":
          return (b.totalEngagement ?? -1) - (a.totalEngagement ?? -1);
        case "likes":
          return (b.likes ?? -1) - (a.likes ?? -1);
        case "oldest":
          return a.publishedAt.localeCompare(b.publishedAt);
        case "newest":
        default:
          return b.publishedAt.localeCompare(a.publishedAt);
      }
    });
    return list;
  }, [report, sortBy]);

  const handleExportCsv = () => {
    window.location.href = `/api/analytics?${buildQueryString(false, "csv")}`;
  };

  const lastRefreshLabel = report?.lastRefreshAt
    ? new Date(report.lastRefreshAt).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  const ov = report?.overview;

  return (
    <div>
      <PageHeader
        title="Publishing Analytics"
        breadcrumb="Analytics"
        description="Real-time performance across Instagram & TikTok sourced from Buffer API and Google Sheets snapshots."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              <Clock className="h-3 w-3 text-zinc-500" />
              Refreshed: {lastRefreshLabel}
            </Badge>
            <button
              type="button"
              onClick={() => fetchAnalytics(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50 disabled:opacity-50"
            >
              {refreshing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!report}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        }
      />

      {/* Filter Bar */}
      <Card className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "today", label: "Today" },
                { id: "7d", label: "Last 7 days" },
                { id: "30d", label: "Last 30 days" },
                { id: "90d", label: "Last 90 days" },
                { id: "custom", label: "Custom" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRange(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  range === item.id
                    ? "bg-zinc-950 text-white"
                    : "border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                }`}
              >
                {item.label}
              </button>
            ))}
            {range === "custom" && (
              <div className="ml-2 flex items-center gap-2 text-xs">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="rounded-lg border border-zinc-200 px-2 py-1 text-xs"
                />
                <span className="text-zinc-400">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="rounded-lg border border-zinc-200 px-2 py-1 text-xs"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={platform}
              onChange={(e) =>
                setPlatform(e.target.value as AnalyticsPlatformFilter)
              }
              aria-label="Filter by platform"
              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800"
            >
              <option value="all">All Platforms</option>
              <option value="instagram">Instagram</option>
              <option value="tiktok">TikTok</option>
            </select>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Filter by category"
              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800"
            >
              <option value="all">All Categories</option>
              {(report?.availableCategories ?? []).map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {(error || report?.bufferError || report?.snapshotWarning) && (
        <div className="mb-6 space-y-2">
          {(error || report?.bufferError) && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-[#C81E1E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error || report?.bufferError}</span>
            </div>
          )}
          {report?.snapshotWarning && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{report.snapshotWarning}</span>
            </div>
          )}
        </div>
      )}

      {loading && !report ? (
        <div className="flex items-center justify-center rounded-xl border border-zinc-200 bg-white py-20 text-xs text-zinc-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading Buffer & Google Sheets analytics…
        </div>
      ) : (
        <div className="space-y-6">
          {/* Overview KPI Cards */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {[
              {
                label: "Published Posts",
                value: ov ? String(ov.totalPublished) : "0",
                sub: `IG: ${ov?.instagramPublished ?? 0} · TT: ${ov?.tiktokPublished ?? 0}`,
                icon: BarChart3,
              },
              {
                label: "Total Views",
                value: formatNumber(ov?.totalViews),
                sub: "Buffer PostMetrics",
                icon: Eye,
              },
              {
                label: "Total Reach",
                value: formatNumber(ov?.totalReach),
                sub: "Unique accounts",
                icon: TrendingUp,
              },
              {
                label: "Total Engagement",
                value: formatNumber(ov?.totalEngagement),
                sub: "Likes + Comments + Shares + Saves",
                icon: Heart,
              },
              {
                label: "Avg Engagement Rate",
                value: formatNumber(ov?.avgEngagementRate, "%"),
                sub: `Impressions: Unavailable`,
                icon: TrendingUp,
              },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <Card key={kpi.label} className="bg-zinc-950 text-white border-zinc-800">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-400">
                      {kpi.label}
                    </span>
                    <Icon className="h-4 w-4 text-[#C81E1E]" />
                  </div>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-white">
                    {kpi.value}
                  </p>
                  <p className="mt-1 text-[10px] text-zinc-400">{kpi.sub}</p>
                </Card>
              );
            })}
          </div>

          {/* Workflow Pipeline Counts */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="flex items-center justify-between">
              <div>
                <p className="text-xs text-zinc-500">Scheduled in Queue</p>
                <p className="mt-1 text-xl font-semibold text-zinc-950">
                  {ov?.scheduledCount ?? 0}
                </p>
              </div>
              <Badge variant="dark">QUEUE</Badge>
            </Card>
            <Card className="flex items-center justify-between">
              <div>
                <p className="text-xs text-zinc-500">Awaiting Approval</p>
                <p className="mt-1 text-xl font-semibold text-zinc-950">
                  {ov?.awaitingApprovalCount ?? 0}
                </p>
              </div>
              <Badge variant="warning">SOCIAL_POSTS</Badge>
            </Card>
            <Card className="flex items-center justify-between">
              <div>
                <p className="text-xs text-zinc-500">Failed Queue Items</p>
                <p className="mt-1 text-xl font-semibold text-zinc-950">
                  {ov?.failedCount ?? 0}
                </p>
              </div>
              <Badge variant={(ov?.failedCount ?? 0) > 0 ? "red" : "muted"}>
                STATUS
              </Badge>
            </Card>
          </div>

          {/* Platform Performance */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {report?.instagram && <PlatformCard summary={report.instagram} />}
            {report?.tiktok && <PlatformCard summary={report.tiktok} />}
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SimpleBarChart
              title="Posts Published Over Time"
              subtitle="Daily published posts in selected date window"
              colorClass="bg-zinc-950"
              items={(report?.timeSeries ?? []).map((t) => ({
                label: t.label,
                value: t.postsPublished,
                hint: `${t.date}: ${t.postsPublished} post(s) (IG ${t.instagramPosts}, TT ${t.tiktokPosts})`,
              }))}
            />
            <SimpleBarChart
              title="Views Over Time"
              subtitle="Daily post views across selected platforms"
              colorClass="bg-[#C81E1E]"
              items={(report?.timeSeries ?? []).map((t) => ({
                label: t.label,
                value: t.views,
                hint: `${t.date}: ${t.views.toLocaleString("en-GB")} views`,
              }))}
            />
            <SimpleBarChart
              title="Engagement Over Time"
              subtitle="Likes + comments + shares + saves by day"
              colorClass="bg-zinc-800"
              items={(report?.timeSeries ?? []).map((t) => ({
                label: t.label,
                value: t.engagement,
                hint: `${t.date}: ${t.engagement} engagements`,
              }))}
            />
            <SimpleBarChart
              title="Instagram vs TikTok & Categories"
              subtitle="Views comparison by platform and content category"
              colorClass="bg-[#C81E1E]"
              items={[
                {
                  label: "Instagram",
                  value: report?.instagram.views ?? 0,
                  hint: `Instagram Views: ${formatNumber(report?.instagram.views)}`,
                },
                {
                  label: "TikTok",
                  value: report?.tiktok.views ?? 0,
                  hint: `TikTok Views: ${formatNumber(report?.tiktok.views)}`,
                },
                ...(report?.categoryBreakdown ?? []).slice(0, 5).map((c) => ({
                  label: c.category,
                  value: c.views,
                  hint: `${c.category}: ${c.views} views (${c.posts} posts)`,
                })),
              ]}
            />
          </div>

          {/* Best-Performing Content */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Card>
              <CardHeader
                title="Top 5 by Engagement"
                subtitle="Likes + comments + shares + saves"
              />
              <div className="mt-3 space-y-2.5">
                {(report?.topByEngagement ?? []).length === 0 ? (
                  <p className="py-6 text-center text-xs text-zinc-500">
                    No published posts in range.
                  </p>
                ) : (
                  report!.topByEngagement.map((post, idx) => (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => setSelectedPost(post)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-200 p-2.5 text-left transition hover:bg-zinc-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-zinc-950">
                          {idx + 1}. {post.headline}
                        </p>
                        <p className="text-[10px] uppercase text-zinc-500">
                          {post.platform} · {post.publishedAt.slice(0, 10)}
                        </p>
                      </div>
                      <Badge variant="red">
                        {formatNumber(post.totalEngagement)}
                      </Badge>
                    </button>
                  ))
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Top 5 by Views"
                subtitle="Highest video / post views"
              />
              <div className="mt-3 space-y-2.5">
                {(report?.topByViews ?? []).length === 0 ? (
                  <p className="py-6 text-center text-xs text-zinc-500">
                    No published posts in range.
                  </p>
                ) : (
                  report!.topByViews.map((post, idx) => (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => setSelectedPost(post)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-zinc-200 p-2.5 text-left transition hover:bg-zinc-50"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-zinc-950">
                          {idx + 1}. {post.headline}
                        </p>
                        <p className="text-[10px] uppercase text-zinc-500">
                          {post.platform} · {post.publishedAt.slice(0, 10)}
                        </p>
                      </div>
                      <Badge variant="dark">{formatNumber(post.views)}</Badge>
                    </button>
                  ))
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Category, Format & Day Insights"
                subtitle="Requires at least 3 posts for reliable patterns"
              />
              {!report?.bestInsightsSufficientData ? (
                <div className="mt-4 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 p-5 text-center text-xs text-zinc-500">
                  Insufficient data in this date range (need at least 3
                  published posts to rank categories, formats, and posting days).
                </div>
              ) : (
                <div className="mt-3 space-y-3 text-xs">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Top Categories
                    </p>
                    <div className="mt-1.5 space-y-1">
                      {report.categoryBreakdown.slice(0, 3).map((c) => (
                        <div
                          key={c.category}
                          className="flex items-center justify-between"
                        >
                          <span className="font-medium text-zinc-800">
                            {c.category} ({c.posts})
                          </span>
                          <span className="font-mono text-zinc-600">
                            {c.views.toLocaleString("en-GB")} views · {c.engagement} eng
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-zinc-100 pt-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Best Formats
                    </p>
                    <div className="mt-1.5 space-y-1">
                      {report.formatBreakdown.slice(0, 2).map((f) => (
                        <div
                          key={f.format}
                          className="flex items-center justify-between"
                        >
                          <span className="font-medium text-zinc-800">
                            {f.format}
                          </span>
                          <span className="font-mono text-zinc-600">
                            {f.views.toLocaleString("en-GB")} views ({f.posts})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-zinc-100 pt-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Best Posting Days (UTC)
                    </p>
                    <div className="mt-1.5 space-y-1">
                      {report.postingDayBreakdown.slice(0, 3).map((d) => (
                        <div
                          key={d.day}
                          className="flex items-center justify-between"
                        >
                          <span className="font-medium text-zinc-800">
                            {d.day} ({d.posts} posts)
                          </span>
                          <span className="font-mono text-zinc-600">
                            avg {d.avgViews} views · {d.avgEngagement} eng
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* Post Performance Table */}
          <Card>
            <CardHeader
              title="Post Performance"
              subtitle={`${sortedPosts.length} published post(s) matching current filters. Click any row for details.`}
              action={
                <div className="flex items-center gap-2">
                  <ArrowUpDown className="h-3.5 w-3.5 text-zinc-400" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    aria-label="Sort posts"
                    className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800"
                  >
                    <option value="views">Most views</option>
                    <option value="engagement">Most engagement</option>
                    <option value="likes">Most likes</option>
                    <option value="newest">Newest</option>
                    <option value="oldest">Oldest</option>
                  </select>
                </div>
              }
            />

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    <th className="pb-2.5 pr-3">Post</th>
                    <th className="pb-2.5 pr-3">Platform</th>
                    <th className="pb-2.5 pr-3">Published</th>
                    <th className="pb-2.5 pr-3">Status</th>
                    <th className="pb-2.5 pr-3 text-right">Views</th>
                    <th className="pb-2.5 pr-3 text-right">Reach</th>
                    <th className="pb-2.5 pr-3 text-right">Likes</th>
                    <th className="pb-2.5 pr-3 text-right">Comments</th>
                    <th className="pb-2.5 pr-3 text-right">Shares</th>
                    <th className="pb-2.5 text-right">Eng. Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {sortedPosts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={10}
                        className="py-10 text-center text-xs text-zinc-500"
                      >
                        No published posts found for the selected filters.
                      </td>
                    </tr>
                  ) : (
                    sortedPosts.map((row) => (
                      <tr
                        key={row.id}
                        onClick={() => setSelectedPost(row)}
                        className="cursor-pointer transition hover:bg-zinc-50"
                      >
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2.5">
                            {row.thumbnailUrl ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={row.thumbnailUrl}
                                alt=""
                                className="h-9 w-9 shrink-0 rounded border border-zinc-200 object-cover"
                              />
                            ) : (
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-zinc-200 bg-zinc-100 text-[10px] text-zinc-400">
                                —
                              </div>
                            )}
                            <div className="min-w-0 max-w-[240px]">
                              <p className="truncate font-medium text-zinc-950">
                                {row.headline}
                              </p>
                              <p className="truncate text-[10px] text-zinc-400">
                                {row.category}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant="dark" className="uppercase">
                            {row.platform}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-600">
                          {row.publishedAt ? row.publishedAt.slice(0, 10) : "—"}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant="success">{row.status}</Badge>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {formatNumber(row.views)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {formatNumber(row.reach)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {formatNumber(row.likes)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {formatNumber(row.comments)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono">
                          {formatNumber(row.shares)}
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold text-zinc-950">
                          {formatNumber(row.engagementRate, "%")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Post Performance Detail Modal */}
      <Modal
        open={Boolean(selectedPost)}
        onClose={() => setSelectedPost(null)}
        title={selectedPost?.headline || "Post Performance"}
        subtitle={
          selectedPost
            ? `${selectedPost.platform.toUpperCase()} · Published ${selectedPost.publishedAt.slice(0, 16).replace("T", " ")}`
            : ""
        }
        maxWidthClass="max-w-xl"
      >
        {selectedPost && (
          <div className="space-y-4 text-xs">
            <div className="flex gap-4">
              {selectedPost.thumbnailUrl && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={selectedPost.thumbnailUrl}
                  alt={selectedPost.headline}
                  className="h-32 w-24 shrink-0 rounded-lg border border-zinc-200 object-cover"
                />
              )}
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="dark" className="uppercase">
                    {selectedPost.platform}
                  </Badge>
                  <Badge variant="outline">{selectedPost.category}</Badge>
                  <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600">
                    Buffer: {selectedPost.bufferPostId}
                  </code>
                </div>
                <p className="max-h-24 overflow-y-auto whitespace-pre-line text-zinc-600">
                  {selectedPost.caption || "No caption text."}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3">
              <div>
                <p className="text-[10px] text-zinc-500">Views</p>
                <p className="font-semibold text-zinc-950">
                  {formatNumber(selectedPost.views)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Reach</p>
                <p className="font-semibold text-zinc-950">
                  {formatNumber(selectedPost.reach)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Impressions</p>
                <p className="font-semibold text-zinc-500">Unavailable</p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Likes</p>
                <p className="font-semibold text-zinc-950">
                  {formatNumber(selectedPost.likes)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Comments</p>
                <p className="font-semibold text-zinc-950">
                  {formatNumber(selectedPost.comments)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Shares</p>
                <p className="font-semibold text-zinc-950">
                  {formatNumber(selectedPost.shares)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Saves</p>
                <p className="font-semibold text-zinc-950">
                  {formatNumber(selectedPost.saves)}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Engagement Rate</p>
                <p className="font-semibold text-zinc-950">
                  {formatNumber(selectedPost.engagementRate, "%")}
                </p>
              </div>
              <div>
                <p className="text-[10px] text-zinc-500">Avg Watch Time</p>
                <p className="font-semibold text-zinc-950">
                  {formatNumber(selectedPost.averageTimeWatchedSec, "s")}
                </p>
              </div>
            </div>

            {selectedPost.externalLink && (
              <div className="flex justify-end">
                <a
                  href={selectedPost.externalLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800"
                >
                  Open on {selectedPost.platform}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
