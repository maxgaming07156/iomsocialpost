"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  Newspaper,
  Check,
  X,
  RefreshCw,
  Loader2,
  TrendingUp,
  CalendarDays,
  Lightbulb,
  Radio,
  GitBranch,
  ExternalLink,
} from "lucide-react";
import { useStudio } from "@/context/StudioContext";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { StoryDetailPanel } from "@/components/newsroom/StoryDetailPanel";
import { StoryAiDecision } from "@/types/studio";
import type {
  NewsroomIntelligencePayload,
  SourceMonitorItem,
} from "@/types/newsroom";

type NewsroomTab =
  | "stories"
  | "developing"
  | "trends"
  | "events"
  | "opportunities"
  | "sources";

export function NewsroomView() {
  const { mode, stories, posts, updateStoryStatus, notify } = useStudio();
  const [activeTab, setActiveTab] = useState<NewsroomTab>("stories");
  const [intel, setIntel] = useState<NewsroomIntelligencePayload | null>(null);
  const [intelLoading, setIntelLoading] = useState(false);
  const [checkingSourceId, setCheckingSourceId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [decisionFilter, setDecisionFilter] = useState<StoryAiDecision | "all">(
    "all"
  );
  const [minScoreFilter, setMinScoreFilter] = useState<number>(0);
  const [devStatusFilter, setDevStatusFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string | null>(
    stories[0]?.id ?? null
  );

  const loadIntelligence = useCallback(async (persist = false) => {
    setIntelLoading(true);
    try {
      const res = await fetch(
        `/api/newsroom/intelligence${persist ? "?persist=1" : ""}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as NewsroomIntelligencePayload;
      if (json.ok) setIntel(json);
    } finally {
      setIntelLoading(false);
    }
  }, []);

  useEffect(() => {
    loadIntelligence(false);
  }, [loadIntelligence]);

  const handleCheckSource = async (src: SourceMonitorItem) => {
    setCheckingSourceId(src.id);
    try {
      const res = await fetch("/api/newsroom/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check_source", source: src }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        source?: SourceMonitorItem;
      };
      if (json.ok && json.source && intel) {
        setIntel({
          ...intel,
          sources: intel.sources.map((s) =>
            s.id === src.id ? json.source! : s
          ),
        });
        notify(
          `Checked ${src.name}`,
          json.source.errorStatus
            ? `Error: ${json.source.errorStatus}`
            : `Found ${json.source.articlesDiscoveredCount} feed item(s).`
        );
      }
    } finally {
      setCheckingSourceId(null);
    }
  };

  const sources = useMemo(
    () => Array.from(new Set(stories.map((s) => s.source))),
    [stories]
  );

  const categories = useMemo(
    () => Array.from(new Set(stories.map((s) => s.category).filter(Boolean))),
    [stories]
  );

  const statuses = useMemo(
    () => Array.from(new Set(stories.map((s) => s.processingStatus))),
    [stories]
  );

  const groupByStoryId = useMemo(() => {
    const map = new Map<
      string,
      NewsroomIntelligencePayload["groups"][number]
    >();
    for (const grp of intel?.groups ?? []) {
      for (const sid of grp.storyIds) map.set(sid, grp);
    }
    return map;
  }, [intel]);

  const filteredStories = useMemo(() => {
    return stories.filter((story) => {
      const matchesQuery =
        searchQuery.trim() === "" ||
        story.headline.toLowerCase().includes(searchQuery.toLowerCase()) ||
        story.source.toLowerCase().includes(searchQuery.toLowerCase()) ||
        story.category.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesSource =
        sourceFilter === "all" || story.source === sourceFilter;
      const matchesCat =
        categoryFilter === "all" || story.category === categoryFilter;
      const matchesStatus =
        statusFilter === "all" || story.processingStatus === statusFilter;
      const matchesDecision =
        decisionFilter === "all" || story.aiDecision === decisionFilter;
      const matchesScore = story.relevanceScore >= minScoreFilter;
      const grp = groupByStoryId.get(story.id);
      const matchesDev =
        devStatusFilter === "all" ||
        (grp?.developmentStatus ?? "NEW") === devStatusFilter;

      return (
        matchesQuery &&
        matchesSource &&
        matchesCat &&
        matchesStatus &&
        matchesDecision &&
        matchesScore &&
        matchesDev
      );
    });
  }, [
    stories,
    searchQuery,
    sourceFilter,
    categoryFilter,
    statusFilter,
    decisionFilter,
    minScoreFilter,
    devStatusFilter,
    groupByStoryId,
  ]);

  const selectedStory = useMemo(
    () =>
      stories.find((s) => s.id === selectedId) ??
      filteredStories[0] ??
      null,
    [stories, filteredStories, selectedId]
  );

  const linkedPosts = useMemo(
    () =>
      selectedStory
        ? posts.filter((p) => p.storyId === selectedStory.id)
        : [],
    [posts, selectedStory]
  );

  const clearFilters = () => {
    setSearchQuery("");
    setSourceFilter("all");
    setCategoryFilter("all");
    setStatusFilter("all");
    setDecisionFilter("all");
    setMinScoreFilter(0);
    setDevStatusFilter("all");
  };

  return (
    <div>
      <PageHeader
        title="Newsroom & Trend Discovery"
        breadcrumb="Newsroom"
        description={
          mode === "live"
            ? "Intelligent Isle of Man news discovery, multi-source grouping, developing timelines, trends, events, and AI research."
            : "Collected Isle of Man stories evaluated by Gemini (primary) and Groq (fallback)."
        }
        action={
          <button
            type="button"
            onClick={() => loadIntelligence(true)}
            disabled={intelLoading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
          >
            {intelLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Refresh Intelligence
          </button>
        }
      />

      {/* Phase 10 Sub-Navigation Tabs */}
      <div className="mb-5 flex flex-wrap gap-1.5 rounded-xl border border-zinc-200 bg-white p-2">
        {(
          [
            { id: "stories", label: `All Stories (${stories.length})`, icon: Newspaper },
            { id: "developing", label: `Developing (${intel?.developing.length ?? 0})`, icon: GitBranch },
            { id: "trends", label: `Trends (${intel?.trends.length ?? 0})`, icon: TrendingUp },
            { id: "events", label: `Events (${intel?.events.length ?? 0})`, icon: CalendarDays },
            { id: "opportunities", label: `Opportunities (${intel?.opportunities.length ?? 0})`, icon: Lightbulb },
            { id: "sources", label: `Sources (${intel?.sources.length ?? 0})`, icon: Radio },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === tab.id
                  ? "bg-zinc-950 text-white"
                  : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "developing" && (
        <div className="space-y-4">
          {(intel?.developing ?? []).length === 0 ? (
            <Card>
              <p className="py-10 text-center text-xs text-zinc-500">
                No multi-source or developing stories detected in current NEWS records yet.
              </p>
            </Card>
          ) : (
            intel!.developing.map((grp) => (
              <Card key={grp.groupId}>
                <CardHeader
                  title={grp.mainHeadline}
                  subtitle={`${grp.publisherCount} publisher(s): ${grp.publishers.join(", ")} · First: ${grp.originalPublishedAt.slice(0, 10)} · Latest: ${grp.latestUpdateAt.slice(0, 10)}`}
                  action={<Badge variant="red">{grp.developmentStatus}</Badge>}
                />
                <div className="mt-3 space-y-2 border-l-2 border-zinc-200 pl-3 text-xs">
                  {grp.timeline.map((t, i) => (
                    <div key={i} className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-zinc-950">
                          [{t.source}] {t.headline}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {t.changeNote} · {t.date.slice(0, 16).replace("T", " ")}
                        </p>
                      </div>
                      {t.url && (
                        <a
                          href={t.url}
                          target="_blank"
                          rel="noreferrer"
                          className="shrink-0 text-zinc-400 hover:text-zinc-900"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {activeTab === "trends" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(intel?.trends ?? []).length === 0 ? (
            <Card className="md:col-span-2">
              <p className="py-10 text-center text-xs text-zinc-500">
                Insufficient multi-article coverage patterns in current NEWS records.
              </p>
            </Card>
          ) : (
            intel!.trends.map((t) => (
              <Card key={t.id}>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={t.confidence === "high" ? "red" : "warning"}>
                    {t.labelType}
                  </Badge>
                  <Badge variant="outline">Confidence: {t.confidence}</Badge>
                </div>
                <h3 className="mt-2.5 text-sm font-semibold text-zinc-950">
                  {t.topic}
                </h3>
                <p className="mt-1 text-xs text-zinc-600">
                  {t.whyGainingAttention}
                </p>
                <p className="mt-1 text-[11px] text-zinc-400">
                  {t.articleCount} articles · {t.publisherCount} publishers ·{" "}
                  {t.dateRange}
                </p>
                <ul className="mt-2.5 space-y-1 border-t border-zinc-100 pt-2 text-[11px] text-zinc-600">
                  {t.supportingHeadlines.map((h, i) => (
                    <li key={i} className="truncate">
                      • {h}
                    </li>
                  ))}
                </ul>
              </Card>
            ))
          )}
        </div>
      )}

      {activeTab === "events" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(intel?.events ?? []).length === 0 ? (
            <Card className="md:col-span-2">
              <p className="py-10 text-center text-xs text-zinc-500">
                No confirmed local events extracted from current NEWS feeds.
              </p>
            </Card>
          ) : (
            intel!.events.map((ev) => (
              <Card key={ev.id}>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={ev.confirmed ? "success" : "warning"}>
                    {ev.confirmed ? "Confirmed Source" : "Unverified"}
                  </Badge>
                  <span className="font-mono text-[10px] text-zinc-400">
                    {ev.dateTime}
                  </span>
                </div>
                <h3 className="mt-2 text-sm font-semibold text-zinc-950">
                  {ev.name}
                </h3>
                <p className="mt-1 text-xs text-zinc-600">{ev.description}</p>
                <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-2 text-[11px] text-zinc-500">
                  <span>
                    {ev.location} · {ev.source}
                  </span>
                  {ev.sourceUrl && (
                    <a
                      href={ev.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-zinc-900 underline"
                    >
                      Verify
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {activeTab === "opportunities" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(intel?.opportunities ?? []).map((opp) => (
            <Card key={opp.id}>
              <div className="flex items-center justify-between gap-2">
                <Badge variant={opp.priority === "high" ? "red" : "dark"}>
                  {opp.priority} priority
                </Badge>
                <Badge variant="outline">Editorial Suggestion</Badge>
              </div>
              <h3 className="mt-2 text-sm font-semibold text-zinc-950">
                {opp.angle}
              </h3>
              <p className="mt-1 text-xs text-zinc-600">{opp.whyItMatters}</p>
              <p className="mt-1.5 text-[11px] text-zinc-500">
                <strong>Evidence:</strong> {opp.supportingEvidence}
              </p>
              <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-zinc-600">
                {opp.researchQuestions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}

      {activeTab === "sources" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(intel?.sources ?? []).map((src) => (
            <Card key={src.id}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-950">
                    {src.name}
                  </h3>
                  <p className="mt-0.5 break-all font-mono text-[10px] text-zinc-400">
                    {src.feedUrl}
                  </p>
                </div>
                <Badge variant={src.errorStatus ? "red" : src.enabled ? "success" : "muted"}>
                  {src.errorStatus ? src.errorStatus : src.enabled ? "Enabled" : "Disabled"}
                </Badge>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-zinc-100 pt-2.5 text-[11px] text-zinc-600">
                <span>
                  {src.articlesDiscoveredCount} item(s) ·{" "}
                  {src.lastSuccessfulCheck
                    ? `Checked ${src.lastSuccessfulCheck.slice(11, 16)}`
                    : "Not checked live yet"}
                </span>
                <button
                  type="button"
                  disabled={checkingSourceId === src.id}
                  onClick={() => handleCheckSource(src)}
                  className="inline-flex items-center gap-1 rounded-lg bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800 disabled:opacity-50"
                >
                  {checkingSourceId === src.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  Check Now
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {activeTab !== "stories" ? null : (
        <>
          {/* Search & Filter Bar */}
          <div className="mb-5 flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-3.5 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search headlines, sources, or categories..."
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2 pl-9 pr-3 text-xs text-zinc-950 placeholder:text-zinc-400 focus:border-zinc-950 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                aria-label="Filter by source"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-700"
              >
                <option value="all">All Sources</option>
                {sources.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-700"
              >
                <option value="all">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={devStatusFilter}
                onChange={(e) => setDevStatusFilter(e.target.value)}
                aria-label="Filter by development status"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-700"
              >
                <option value="all">All Dev Statuses</option>
                <option value="NEW">NEW</option>
                <option value="DEVELOPING">DEVELOPING</option>
                <option value="UPDATED">UPDATED</option>
                <option value="FOLLOW_UP">FOLLOW_UP</option>
              </select>

              <select
                value={minScoreFilter}
                onChange={(e) => setMinScoreFilter(Number(e.target.value))}
                aria-label="Filter by minimum relevance"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-700"
              >
                <option value={0}>Any Score</option>
                <option value={50}>Score ≥ 50</option>
                <option value={70}>Score ≥ 70</option>
                <option value={85}>Score ≥ 85</option>
              </select>

              <select
                value={decisionFilter}
                onChange={(e) =>
                  setDecisionFilter(e.target.value as StoryAiDecision | "all")
                }
                aria-label="Filter by AI decision"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-700"
              >
                <option value="all">All AI Decisions</option>
                <option value="Publish">Publish</option>
                <option value="Review">Review</option>
                <option value="Skip">Skip</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by processing status"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs text-zinc-700"
              >
                <option value="all">All Statuses</option>
                {statuses.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

      {/* Main Split View: Table + Detail Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {filteredStories.length === 0 ? (
            <EmptyState
              icon={Newspaper}
              title={
                stories.length === 0
                  ? "No stories in NEWS sheet"
                  : "No matching stories"
              }
              description={
                stories.length === 0
                  ? "Run news discovery in Apps Script or switch to Demo Mode to view sample stories."
                  : "No stories match your current search or filter criteria."
              }
              action={
                stories.length > 0 ? (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
                  >
                    Clear Filters
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/80 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      <th className="px-4 py-3">Headline</th>
                      <th className="px-3 py-3">Source</th>
                      <th className="px-3 py-3">Date</th>
                      <th className="px-3 py-3 text-right">Score</th>
                      <th className="px-3 py-3">AI Decision</th>
                      <th className="px-3 py-3">Status</th>
                      {mode === "demo" && (
                        <th className="px-4 py-3 text-right">Demo Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredStories.map((story) => {
                      const isSelected = selectedStory?.id === story.id;
                      const isApproved =
                        story.processingStatus === "Approved" ||
                        story.processingStatus === "Drafts Generated" ||
                        story.processingStatus === "AI_APPROVED";
                      const isRejected =
                        story.processingStatus === "Rejected" ||
                        story.processingStatus === "REJECTED" ||
                        story.processingStatus === "AI_ERROR";

                      return (
                        <tr
                          key={story.id}
                          onClick={() => setSelectedId(story.id)}
                          className={`cursor-pointer transition ${
                            isSelected
                              ? "bg-zinc-100/80"
                              : "hover:bg-zinc-50/80"
                          }`}
                        >
                          <td className="max-w-[260px] px-4 py-3">
                            <p className="line-clamp-2 font-medium text-zinc-950">
                              {story.headline}
                            </p>
                            <span className="mt-0.5 inline-block text-[10px] text-zinc-400">
                              {story.category} · {story.location}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-600">
                            {story.source}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-zinc-500">
                            {(() => {
                              const d = new Date(story.publishedAt);
                              return Number.isNaN(d.getTime())
                                ? "—"
                                : d.toLocaleDateString("en-GB", {
                                    day: "2-digit",
                                    month: "short",
                                  });
                            })()}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold text-zinc-900">
                            {story.relevanceScore}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <Badge
                              variant={
                                story.aiDecision === "Publish"
                                  ? "dark"
                                  : story.aiDecision === "Review"
                                    ? "warning"
                                    : "muted"
                              }
                            >
                              {story.aiDecision}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <Badge
                              variant={
                                isApproved
                                  ? "success"
                                  : isRejected
                                    ? "muted"
                                    : "warning"
                              }
                            >
                              {story.processingStatus}
                            </Badge>
                          </td>
                          {mode === "demo" && (
                            <td
                              className="whitespace-nowrap px-4 py-3 text-right"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Approve story (Demo)"
                                  onClick={() =>
                                    updateStoryStatus(story.id, "Approved")
                                  }
                                  className="rounded-md border border-zinc-200 bg-white p-1.5 text-zinc-700 transition hover:border-zinc-950 hover:bg-zinc-950 hover:text-white"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Reject story (Demo)"
                                  onClick={() =>
                                    updateStoryStatus(story.id, "Rejected")
                                  }
                                  className="rounded-md border border-zinc-200 bg-white p-1.5 text-zinc-700 transition hover:border-[#C81E1E] hover:bg-red-50 hover:text-[#C81E1E]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Story Detail Panel */}
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-16">
            <StoryDetailPanel
              story={selectedStory}
              linkedPosts={linkedPosts}
              storyGroup={
                selectedStory ? groupByStoryId.get(selectedStory.id) ?? null : null
              }
              mode={mode}
              onClose={() => setSelectedId(null)}
              onApprove={(id) => updateStoryStatus(id, "Approved")}
              onReject={(id) => updateStoryStatus(id, "Rejected")}
            />
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
