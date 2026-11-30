"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Sparkles,
  RefreshCw,
  FileText,
  Bookmark,
  X,
  PlusCircle,
  Loader2,
  AlertTriangle,
  Wand2,
  CheckCircle2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { useStudio } from "@/context/StudioContext";
import type {
  ContentIntelligencePayload,
  TopicRecommendation,
  WeeklyStrategyReport,
} from "@/types/intelligence";

export function ContentIntelligenceView() {
  const { notify, refreshData } = useStudio();
  const [data, setData] = useState<ContentIntelligencePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [generatingWeekly, setGeneratingWeekly] = useState(false);
  const [activeWeekly, setActiveWeekly] = useState<WeeklyStrategyReport | null>(
    null
  );

  // Interactive Headline & Caption Workbench
  const [headlineInput, setHeadlineInput] = useState("");
  const [headlineSuggestions, setHeadlineSuggestions] = useState<string[]>([]);
  const [captionInput, setCaptionInput] = useState("");
  const [captionPlatform, setCaptionPlatform] = useState<"instagram" | "tiktok">(
    "instagram"
  );
  const [rewrittenCaption, setRewrittenCaption] = useState("");
  const [workbenchLoading, setWorkbenchLoading] = useState(false);

  const loadIntelligence = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch(
        `/api/intelligence${force ? "?refresh=1" : ""}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as ContentIntelligencePayload;
      if (json.ok) {
        setData(json);
        setActiveWeekly(json.weeklyReport);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadIntelligence(false);
  }, [loadIntelligence]);

  const handleRecAction = async (
    action:
      | "save_recommendation"
      | "dismiss_recommendation"
      | "create_draft_from_recommendation",
    rec: TopicRecommendation
  ) => {
    const res = await fetch("/api/intelligence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        recommendationId: rec.id,
        recommendation: rec,
      }),
    });
    const json = (await res.json()) as {
      ok: boolean;
      message?: string;
      error?: string;
    };
    if (json.ok) {
      notify("Content Intelligence", json.message || "Action completed.");
      if (action === "create_draft_from_recommendation") {
        await refreshData();
      } else {
        await loadIntelligence(false);
      }
    } else {
      notify("Action Failed", json.error || "Could not complete action.");
    }
  };

  const handleGenerateWeekly = async () => {
    setGeneratingWeekly(true);
    try {
      const res = await fetch("/api/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate_weekly_report" }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        message?: string;
        result?: WeeklyStrategyReport;
      };
      if (json.ok && json.result) {
        setActiveWeekly(json.result);
        notify(
          "Weekly Strategy Report Saved",
          json.message || "Stored in CONTENT_INSIGHTS."
        );
        await loadIntelligence(false);
      }
    } finally {
      setGeneratingWeekly(false);
    }
  };

  const handleImproveHeadline = async () => {
    if (!headlineInput.trim()) return;
    setWorkbenchLoading(true);
    try {
      const res = await fetch("/api/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "improve_headline",
          headline: headlineInput,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        result?: { suggestions?: string[] };
      };
      if (json.ok && json.result?.suggestions) {
        setHeadlineSuggestions(json.result.suggestions);
      }
    } finally {
      setWorkbenchLoading(false);
    }
  };

  const handleRewriteCaption = async () => {
    if (!captionInput.trim()) return;
    setWorkbenchLoading(true);
    try {
      const res = await fetch("/api/intelligence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rewrite_caption",
          caption: captionInput,
          platform: captionPlatform,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        result?: { rewritten?: string };
      };
      if (json.ok && json.result?.rewritten) {
        setRewrittenCaption(json.result.rewritten);
      }
    } finally {
      setWorkbenchLoading(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-20 text-xs text-zinc-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Analysing Buffer metrics, NEWS, and SOCIAL_POSTS…
      </div>
    );
  }

  if (!data) return null;

  const visibleRecs = data.recommendations.filter(
    (r) => r.status !== "dismissed"
  );

  return (
    <div>
      <PageHeader
        title="AI Content Intelligence"
        breadcrumb="Content Intelligence"
        description="Data-grounded editorial strategy combining real Buffer performance, Google Sheets history, and Gemini/Groq analysis."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={data.meta.provider === "Statistical Engine" ? "outline" : "dark"}>
              Provider:{" "}
              {data.meta.provider === "Groq"
                ? "Groq AI"
                : data.meta.provider === "Gemini"
                  ? "Gemini AI"
                  : "Statistical Engine"}
            </Badge>
            <button
              type="button"
              onClick={() => loadIntelligence(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
            >
              {refreshing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Refresh Analysis
            </button>
            <button
              type="button"
              onClick={handleGenerateWeekly}
              disabled={generatingWeekly}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
            >
              {generatingWeekly ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              Save Weekly Report
            </button>
          </div>
        }
      />

      {/* Transparency & Data Provenance Strip */}
      <div className="mb-6 rounded-xl border border-zinc-200 bg-zinc-950 p-4 text-xs text-zinc-200">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-white">
            <Sparkles className="h-4 w-4 text-[#C81E1E]" />
            Analysis Provenance & Transparency
          </div>
          <span className="font-mono text-[11px] text-zinc-400">
            Range: {data.meta.dateRange} · Analysed {data.meta.postsAnalysed}{" "}
            posts (IG {data.meta.instagramPostsAnalysed}, TT{" "}
            {data.meta.tiktokPostsAnalysed})
          </span>
        </div>
        {data.meta.aiFallbackNote && (
          <p
            className={`mt-2 text-[11px] ${
              data.meta.provider === "Statistical Engine"
                ? "text-amber-300"
                : "text-emerald-300"
            }`}
          >
            {data.meta.aiFallbackNote}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-2 text-[10px] text-zinc-400">
          <span>
            <strong>Missing analytics:</strong>{" "}
            {data.meta.missingAnalytics.join(" · ")}
          </span>
        </div>
      </div>

      {/* Weekly AI Strategy Report + History */}
      {activeWeekly && (
        <Card className="mb-6">
          <CardHeader
            title="Weekly AI Strategy Report"
            subtitle={`Generated ${activeWeekly.createdAt.slice(0, 16).replace("T", " ")} · Confidence: ${activeWeekly.confidence.toUpperCase()} · ${activeWeekly.postsAnalysed} posts analysed`}
            action={
              data.previousReports.length > 0 ? (
                <select
                  value={activeWeekly.id}
                  onChange={(e) => {
                    const found = [data.weeklyReport, ...data.previousReports].find(
                      (r) => r.id === e.target.value
                    );
                    if (found) setActiveWeekly(found);
                  }}
                  aria-label="Select weekly report"
                  className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value={data.weeklyReport.id}>
                    Current ({data.weeklyReport.dateRange})
                  </option>
                  {data.previousReports.map((r) => (
                    <option key={r.id} value={r.id}>
                      Saved: {r.createdAt.slice(0, 10)} ({r.postsAnalysed} posts)
                    </option>
                  ))}
                </select>
              ) : null
            }
          />

          <div className="mt-4 grid grid-cols-1 gap-4 text-xs md:grid-cols-2">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="font-semibold text-zinc-950">
                1. Publishing Summary (Actual Data)
              </p>
              <p className="mt-1 text-zinc-600">
                {activeWeekly.publishingSummary}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="font-semibold text-zinc-950">
                2. Best & Weakest Content (Actual Data)
              </p>
              <p className="mt-1 text-zinc-600">
                <strong>Best:</strong> {activeWeekly.bestPerformingContent}
              </p>
              <p className="mt-1 text-zinc-600">
                <strong>Weakest:</strong>{" "}
                {activeWeekly.weakestPerformingContent}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="font-semibold text-zinc-950">
                3. Engaging Topics & Audience Patterns
              </p>
              <p className="mt-1 text-zinc-600">
                {activeWeekly.mostEngagingTopics}
              </p>
              <p className="mt-1 text-zinc-500">
                {activeWeekly.audienceInterestPatterns}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="font-semibold text-zinc-950">
                4. Strategy & Format Recommendations (AI Interpretation)
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-zinc-600">
                {activeWeekly.strategyRecommendations.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      )}

      {/* Smart Topic Recommendations */}
      <Card className="mb-6">
        <CardHeader
          title="Smart Topic Recommendations"
          subtitle="Grounded in NEWS relevance, Buffer performance, and category gaps. Drafts enter NEEDS_REVIEW."
        />
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {visibleRecs.map((rec) => (
            <div
              key={rec.id}
              className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-4 text-xs"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Badge
                      variant={
                        rec.priority === "high" ? "red" : "outline"
                      }
                    >
                      {rec.priority} priority
                    </Badge>
                    <Badge variant="dark">{rec.recommendedPlatform}</Badge>
                    <Badge variant="muted">
                      Confidence: {rec.confidence}
                    </Badge>
                  </div>
                  {rec.status === "saved" && (
                    <Badge variant="success">
                      <CheckCircle2 className="h-3 w-3" />
                      Saved
                    </Badge>
                  )}
                </div>
                <h4 className="mt-2.5 text-sm font-semibold text-zinc-950">
                  {rec.topic}
                </h4>
                <p className="mt-1 text-zinc-600">{rec.whyItMatters}</p>
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  <strong>Evidence:</strong> {rec.supportingEvidence} ·{" "}
                  {rec.audienceInterest}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  <strong>Angle:</strong> {rec.suggestedAngle}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-3">
                <button
                  type="button"
                  onClick={() =>
                    handleRecAction("create_draft_from_recommendation", rec)
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
                >
                  <PlusCircle className="h-3 w-3" />
                  Create NEEDS_REVIEW Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleRecAction("save_recommendation", rec)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <Bookmark className="h-3 w-3" />
                  Save
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleRecAction("dismiss_recommendation", rec)
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-[11px] font-medium text-zinc-500 hover:bg-zinc-50"
                >
                  <X className="h-3 w-3" />
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Headline & Caption Intelligence + Workbench */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Headline Intelligence"
            subtitle="Historical headline styles vs actual performance + non-clickbait rewriter."
          />
          <div className="mt-3 divide-y divide-zinc-100 rounded-xl border border-zinc-200 text-xs">
            {data.headlineIntelligence.styles.map((st) => (
              <div
                key={st.style}
                className="flex items-center justify-between px-3 py-2"
              >
                <span className="font-medium text-zinc-900">
                  {st.label} ({st.posts})
                </span>
                <span className="font-mono text-[11px] text-zinc-600">
                  Avg Views: {st.avgViews ?? "Unavailable"} · Eng:{" "}
                  {st.avgEngagement ?? "Unavailable"}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-2 border-t border-zinc-100 pt-3 text-xs">
            <p className="font-semibold text-zinc-900">
              Improve Upcoming Headline
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={headlineInput}
                onChange={(e) => setHeadlineInput(e.target.value)}
                placeholder="Paste a draft headline..."
                className="flex-1 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={workbenchLoading || !headlineInput.trim()}
                onClick={handleImproveHeadline}
                className="inline-flex items-center gap-1 rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Suggest
              </button>
            </div>
            {headlineSuggestions.length > 0 && (
              <ul className="space-y-1 rounded-lg bg-zinc-50 p-2.5 text-[11px] text-zinc-800">
                {headlineSuggestions.map((s, idx) => (
                  <li key={idx}>• {s}</li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Caption Intelligence"
            subtitle="Hook, readability, SEO & https://insidetheiom.com CTA rewriter."
          />
          <div className="mt-3 space-y-2">
            {data.captionIntelligence.recommendations.map((c) => (
              <div
                key={c.area}
                className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-xs"
              >
                <p className="font-semibold text-zinc-950">{c.area}</p>
                <p className="mt-0.5 text-[11px] text-zinc-600">
                  {c.suggestion}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-2 border-t border-zinc-100 pt-3 text-xs">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-zinc-900">Rewrite Caption</p>
              <select
                value={captionPlatform}
                onChange={(e) =>
                  setCaptionPlatform(e.target.value as "instagram" | "tiktok")
                }
                className="rounded border border-zinc-200 px-2 py-1 text-[11px]"
              >
                <option value="instagram">Instagram</option>
                <option value="tiktok">TikTok</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={captionInput}
              onChange={(e) => setCaptionInput(e.target.value)}
              placeholder="Paste a draft caption..."
              className="w-full rounded-lg border border-zinc-200 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={workbenchLoading || !captionInput.trim()}
              onClick={handleRewriteCaption}
              className="inline-flex items-center gap-1 rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
            >
              <Wand2 className="h-3.5 w-3.5" />
              Rewrite with InsideTheIOM Rules
            </button>
            {rewrittenCaption && (
              <pre className="whitespace-pre-wrap rounded-lg bg-zinc-50 p-2.5 font-sans text-[11px] text-zinc-800">
                {rewrittenCaption}
              </pre>
            )}
          </div>
        </Card>
      </div>

      {/* Content Gap Detection */}
      <Card>
        <CardHeader
          title="Isle of Man Content Gap Detection"
          subtitle="Actual coverage across 11 local categories from NEWS, SOCIAL_POSTS, and Buffer."
        />
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                <th className="pb-2 pr-3">Category</th>
                <th className="pb-2 pr-3">Status</th>
                <th className="pb-2 pr-3 text-right">NEWS</th>
                <th className="pb-2 pr-3 text-right">Drafts</th>
                <th className="pb-2 pr-3 text-right">Published</th>
                <th className="pb-2">Observation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {data.contentGaps.map((g) => (
                <tr key={g.category}>
                  <td className="py-2 pr-3 font-medium text-zinc-950">
                    {g.category}
                  </td>
                  <td className="py-2 pr-3">
                    <Badge
                      variant={
                        g.gapStatus === "covered"
                          ? "success"
                          : g.gapStatus === "underrepresented"
                          ? "warning"
                          : "muted"
                      }
                    >
                      {g.gapStatus}
                    </Badge>
                  </td>
                  <td className="py-2 pr-3 text-right font-mono">
                    {g.newsCount}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono">
                    {g.socialPostsCount}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono">
                    {g.publishedCount}
                  </td>
                  <td className="py-2 text-[11px] text-zinc-600">{g.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
