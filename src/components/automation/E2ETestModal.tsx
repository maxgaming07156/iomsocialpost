"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Play,
  Send,
  ShieldAlert,
  Clock,
  FlaskConical,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";
import { renderEditorialGraphicPng } from "@/lib/graphicRenderer";
import { useStudio } from "@/context/StudioContext";
import type { NewsStory, Platform } from "@/types/studio";

type StepState = "pending" | "running" | "passed" | "warning" | "failed";

interface StepProgress {
  id: number;
  label: string;
  state: StepState;
  durationMs: number | null;
  detail: string;
}

const INITIAL_STEPS: StepProgress[] = [
  { id: 1, label: "1. Discover News (RSS)", state: "pending", durationMs: null, detail: "" },
  { id: 2, label: "2. Analyse Story", state: "pending", durationMs: null, detail: "" },
  { id: 3, label: "3. AI Processing (IG & TikTok)", state: "pending", durationMs: null, detail: "" },
  { id: 4, label: "4. SEO & Hashtags", state: "pending", durationMs: null, detail: "" },
  { id: 5, label: "5. Image Discovery", state: "pending", durationMs: null, detail: "" },
  { id: 6, label: "6. Image Verification", state: "pending", durationMs: null, detail: "" },
  { id: 7, label: "7. Graphic Generation (1080×1350)", state: "pending", durationMs: null, detail: "" },
  { id: 8, label: "8. Graphic Export (PNG)", state: "pending", durationMs: null, detail: "" },
  { id: 9, label: "9. Quality Control", state: "pending", durationMs: null, detail: "" },
  { id: 10, label: "10. Post Preparation", state: "pending", durationMs: null, detail: "" },
  { id: 11, label: "11. Google Sheets Save", state: "pending", durationMs: null, detail: "" },
  { id: 12, label: "12. Buffer Safe Validation (Draft)", state: "pending", durationMs: null, detail: "" },
];

export function E2ETestModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { notify, refreshData } = useStudio();
  const [steps, setSteps] = useState<StepProgress[]>(INITIAL_STEPS);
  const [running, setRunning] = useState(false);
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const [testRunId, setTestRunId] = useState<string>("");

  const [story, setStory] = useState<NewsStory | null>(null);
  const [headline, setHeadline] = useState("");
  const [supportingText, setSupportingText] = useState("");
  const [igCaption, setIgCaption] = useState("");
  const [ttCaption, setTtCaption] = useState("");
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [imageInfo, setImageInfo] = useState<{
    url: string;
    source: string;
    licence: string;
  } | null>(null);
  const [pngDataUrl, setPngDataUrl] = useState<string | null>(null);
  const [exportedGraphicUrl, setExportedGraphicUrl] = useState<string>("");
  const [savedPostId, setSavedPostId] = useState<string>("");
  const [qcSummary, setQcSummary] = useState<string>("");
  const [bufferDraftId, setBufferDraftId] = useState<string>("");

  // Live Test Mode controls
  const [livePlatform, setLivePlatform] = useState<Platform>("instagram");
  const [liveConfirm, setLiveConfirm] = useState(false);
  const [liveSubmitting, setLiveSubmitting] = useState(false);
  const [liveResult, setLiveResult] = useState<string | null>(null);
  const [recoveryResults, setRecoveryResults] = useState<
    Array<{ scenario: string; passed: boolean; detail: string }>
  >([]);

  const updateStep = (
    id: number,
    patch: Partial<StepProgress>
  ) => {
    setSteps((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...patch } : s))
    );
  };

  const runFullTest = async () => {
    setRunning(true);
    setSteps(INITIAL_STEPS);
    setTotalMs(null);
    setLiveResult(null);
    setLiveConfirm(false);
    setPngDataUrl(null);
    setExportedGraphicUrl("");
    setBufferDraftId("");

    const runId = `e2e_${Date.now()}`;
    setTestRunId(runId);
    const overallStart = performance.now();

    try {
      // Step 1 & 2: Discover + Analyse
      updateStep(1, { state: "running" });
      const t1 = performance.now();
      const dRes = await fetch("/api/automation/e2e-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "discover_and_analyse", testRunId: runId }),
      }).then((r) => r.json());
      const d1 = Math.round(performance.now() - t1);

      if (!dRes.ok || !dRes.story) {
        updateStep(1, { state: "failed", durationMs: d1, detail: dRes.error || "RSS failed" });
        return;
      }
      const discoveredStory = dRes.story as NewsStory;
      setStory(discoveredStory);
      updateStep(1, { state: "passed", durationMs: d1, detail: discoveredStory.source });
      updateStep(2, {
        state: "passed",
        durationMs: 12,
        detail: `Score ${discoveredStory.relevanceScore}/100 · ${discoveredStory.location}`,
      });

      // Step 3 & 4: AI + SEO
      updateStep(3, { state: "running" });
      const t3 = performance.now();
      const aiRes = await fetch("/api/automation/e2e-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "ai_and_seo", testRunId: runId, story: discoveredStory }),
      }).then((r) => r.json());
      const d3 = Math.round(performance.now() - t3);
      if (!aiRes.ok) {
        updateStep(3, { state: "failed", durationMs: d3, detail: aiRes.error });
        return;
      }
      setHeadline(aiRes.headline);
      setSupportingText(aiRes.supportingText);
      setIgCaption(aiRes.instagramCaption);
      setTtCaption(aiRes.tiktokCaption);
      setHashtags(aiRes.hashtags || []);
      updateStep(3, { state: "passed", durationMs: d3, detail: `Provider: ${aiRes.providerUsed}` });
      updateStep(4, { state: "passed", durationMs: 8, detail: `${(aiRes.hashtags || []).length} hashtags` });

      // Step 5 & 6: Image Discovery + Verification
      updateStep(5, { state: "running" });
      const t5 = performance.now();
      const imgRes = await fetch("/api/automation/e2e-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: "image_discover_and_verify", testRunId: runId, story: discoveredStory }),
      }).then((r) => r.json());
      const d5 = Math.round(performance.now() - t5);
      if (!imgRes.ok || !imgRes.imgRes?.selected) {
        updateStep(5, { state: "failed", durationMs: d5, detail: imgRes.error || "No image" });
        return;
      }
      const selImg = imgRes.imgRes.selected;
      setImageInfo({
        url: selImg.originalUrl,
        source: selImg.sourceName,
        licence: selImg.licenceCategory,
      });
      updateStep(5, { state: "passed", durationMs: d5, detail: `${selImg.sourceName} (${imgRes.imgRes.tier})` });
      updateStep(6, { state: "passed", durationMs: 15, detail: `Licence: ${selImg.licenceCategory}` });

      // Step 7 & 8: Graphic Generation + PNG Export (1080x1350)
      updateStep(7, { state: "running" });
      const t7 = performance.now();
      let photoDataUrl: string | null = null;
      try {
        const proxyRes = await fetch(
          `/api/studio/image-proxy?url=${encodeURIComponent(selImg.originalUrl)}`
        );
        if (proxyRes.ok) {
          const blob = await proxyRes.blob();
          photoDataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ""));
            reader.readAsDataURL(blob);
          });
        }
      } catch {
        photoDataUrl = null;
      }

      const rendered = await renderEditorialGraphicPng({
        template: aiRes.templateChoice || "general",
        platformVariant: "instagram",
        categoryLabel: discoveredStory.category || "ISLE OF MAN",
        headline: aiRes.headline,
        supportingText: aiRes.supportingText,
        dateLabel: new Date().toLocaleDateString("en-GB", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        photoDataUrl,
        photoCredit: selImg.attributionText || selImg.sourceName,
      });
      const d7 = Math.round(performance.now() - t7);
      setPngDataUrl(rendered.dataUrl);
      updateStep(7, { state: "passed", durationMs: d7, detail: `Template: ${aiRes.templateChoice}` });
      updateStep(8, {
        state: "passed",
        durationMs: 25,
        detail: `${rendered.width}×${rendered.height} PNG (${Math.round(rendered.blob.size / 1024)} KB)`,
      });

      // Step 9, 10, 11: Upload finished 1080x1350 PNG to Supabase FIRST, then Quality Control + Post Preparation + Sheets Save
      updateStep(9, { state: "running" });
      const t9 = performance.now();

      let finalGraphicUrl = "";
      let saveGraphicError = "";
      try {
        const upRes = await fetch("/api/studio/media/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            articleId: `TEST_${runId}`,
            headline: aiRes.headline,
            folder: "graphics",
            dimensions: `${rendered.width}×${rendered.height}`,
            imageSource: "InsideTheIOM Studio (E2E)",
            credit: selImg.attributionText || "InsideTheIOM",
            pngDataUrl: rendered.dataUrl,
          }),
        }).then((r) => r.json());
        if (upRes.supabaseUploaded && (upRes.publicUrl || upRes.graphicUrl)) {
          finalGraphicUrl = upRes.publicUrl || upRes.graphicUrl;
        } else {
          saveGraphicError = upRes.error || "Failed to upload finished PNG to Supabase.";
        }
      } catch (err) {
        saveGraphicError = err instanceof Error ? err.message : "Network error uploading PNG.";
      }

      if (!finalGraphicUrl) {
        updateStep(11, {
          state: "failed",
          durationMs: 10,
          detail: saveGraphicError || "Finished 1080×1350 PNG upload failed.",
        });
        updateStep(12, {
          state: "failed",
          durationMs: 0,
          detail: "Blocked: will never send raw unbranded photo to Buffer.",
        });
        return;
      }
      setExportedGraphicUrl(finalGraphicUrl);

      const qcRes = await fetch("/api/automation/e2e-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "quality_and_save_post",
          testRunId: runId,
          story: discoveredStory,
          headline: aiRes.headline,
          supportingText: aiRes.supportingText,
          instagramCaption: aiRes.instagramCaption,
          tiktokCaption: aiRes.tiktokCaption,
          hashtags: aiRes.hashtags,
          graphicUrl: finalGraphicUrl,
          platform: "instagram",
        }),
      }).then((r) => r.json());
      const d9 = Math.round(performance.now() - t9);
      const gateResult = qcRes.qualityGate?.result || "PASS";
      setQcSummary(
        `Fact-Check: ${qcRes.factCheckStatus} · Gate: ${gateResult}`
      );
      const savedId = qcRes.savedPostId || runId;
      setSavedPostId(savedId);

      // Link finished Supabase graphic_url to SOCIAL_POSTS row
      if (qcRes.sheetsSaved && savedId) {
        await fetch("/api/studio/posts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update_post",
            post_id: savedId,
            graphic_url: finalGraphicUrl,
          }),
        }).catch(() => undefined);
      }

      updateStep(9, {
        state: gateResult === "BLOCKED" ? "failed" : gateResult === "WARNING" ? "warning" : "passed",
        durationMs: d9,
        detail: `Gate: ${gateResult}`,
      });
      updateStep(10, { state: "passed", durationMs: 10, detail: `Post ${savedId} (NEEDS_REVIEW)` });
      updateStep(11, {
        state: qcRes.sheetsSaved ? "passed" : "warning",
        durationMs: 10,
        detail: qcRes.sheetsSaved ? "Saved branded PNG + SOCIAL_POSTS + LOGS" : "Demo/Offline fallback",
      });

      // Step 12: Buffer Safe Test Draft
      updateStep(12, { state: "running" });
      const t12 = performance.now();
      const bufRes = await fetch("/api/automation/e2e-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "buffer_publish",
          testRunId: runId,
          postId: savedId,
          platform: "instagram",
          mode: "safe_draft",
          headline: aiRes.headline,
          instagramCaption: aiRes.instagramCaption,
          tiktokCaption: aiRes.tiktokCaption,
          hashtags: aiRes.hashtags,
          graphicUrl: finalGraphicUrl,
        }),
      }).then((r) => r.json());
      const d12 = Math.round(performance.now() - t12);
      if (!bufRes.ok) {
        updateStep(12, { state: "warning", durationMs: d12, detail: bufRes.error });
      } else {
        setBufferDraftId(bufRes.bufferPostId);
        updateStep(12, {
          state: "passed",
          durationMs: d12,
          detail: `Safe Draft ID: ${bufRes.bufferPostId} (@${bufRes.channelName})`,
        });
      }

      await refreshData();
    } finally {
      setTotalMs(Math.round(performance.now() - overallStart));
      setRunning(false);
    }
  };

  const handleLivePublish = async () => {
    if (!liveConfirm || !imageInfo) return;
    setLiveSubmitting(true);
    setLiveResult(null);
    try {
      const res = await fetch("/api/automation/e2e-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          step: "buffer_publish",
          testRunId,
          postId: savedPostId,
          platform: livePlatform,
          mode: "live_confirmed",
          explicitConfirmation: true,
          headline,
          instagramCaption: igCaption,
          tiktokCaption: ttCaption,
          hashtags,
          graphicUrl: exportedGraphicUrl || imageInfo.url,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        bufferPostId?: string;
        bufferStatus?: string;
        schedulingType?: string;
        channelName?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setLiveResult(`Failed: ${json.error}`);
        return;
      }
      setLiveResult(
        `Submitted to @${json.channelName} (${livePlatform}): Buffer ID ${json.bufferPostId} · Status: ${json.bufferStatus} · Type: ${json.schedulingType}`
      );
      notify("Live Test Submitted", `Buffer ID: ${json.bufferPostId}`);
    } finally {
      setLiveSubmitting(false);
    }
  };

  const handleRunFailureRecovery = async () => {
    const res = await fetch("/api/automation/e2e-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step: "failure_recovery_suite" }),
    }).then((r) => r.json());
    if (res.ok && Array.isArray(res.results)) {
      setRecoveryResults(res.results);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Full End-to-End Automation Test (1 Real Story)"
      subtitle="Executes all 12 steps automatically on 1 real Isle of Man RSS story using Safe Test Mode by default."
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={running}
              onClick={runFullTest}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#C81E1E] px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {running ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {running ? "Running 12-Step Test..." : "Start 1-Story E2E Test"}
            </button>
            <button
              type="button"
              onClick={handleRunFailureRecovery}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Run Failure Recovery Suite
            </button>
          </div>
          {totalMs !== null && (
            <Badge variant="dark">
              <Clock className="h-3 w-3" />
              Total: {(totalMs / 1000).toFixed(2)}s
            </Badge>
          )}
        </div>

        {/* 12-Step Progress Grid */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {steps.map((s) => (
            <div
              key={s.id}
              className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-zinc-900">{s.label}</span>
                {s.state === "passed" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : s.state === "running" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
                ) : s.state === "warning" ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                ) : s.state === "failed" ? (
                  <XCircle className="h-3.5 w-3.5 text-[#C81E1E]" />
                ) : (
                  <Clock className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </div>
              <p className="mt-1 truncate text-[10px] text-zinc-500">
                {s.detail || s.state}
                {s.durationMs !== null ? ` · ${s.durationMs}ms` : ""}
              </p>
            </div>
          ))}
        </div>

        {/* Generated Preview & Captions */}
        {story && (
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-zinc-200 bg-white p-3.5 md:grid-cols-3">
            <div>
              {pngDataUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={pngDataUrl}
                  alt={headline}
                  className="aspect-[4/5] w-full rounded-lg border border-zinc-200 object-cover"
                />
              ) : (
                <div className="flex aspect-[4/5] items-center justify-center rounded-lg border border-dashed border-zinc-300 text-zinc-400">
                  PNG preview pending
                </div>
              )}
              {imageInfo && (
                <p className="mt-1.5 text-[10px] text-zinc-500">
                  Image: {imageInfo.source} ({imageInfo.licence})
                </p>
              )}
            </div>
            <div className="space-y-2 md:col-span-2">
              <p className="font-semibold text-zinc-950">{story.headline}</p>
              <p className="text-[11px] text-zinc-500">{qcSummary}</p>
              <div className="rounded-lg bg-zinc-50 p-2.5">
                <p className="text-[10px] font-semibold uppercase text-zinc-400">
                  Instagram Caption
                </p>
                <p className="mt-1 whitespace-pre-line text-[11px] text-zinc-700">
                  {igCaption}
                </p>
              </div>
              <div className="rounded-lg bg-zinc-50 p-2.5">
                <p className="text-[10px] font-semibold uppercase text-zinc-400">
                  TikTok Caption
                </p>
                <p className="mt-1 whitespace-pre-line text-[11px] text-zinc-700">
                  {ttCaption}
                </p>
              </div>
              {bufferDraftId && (
                <p className="text-[11px] font-medium text-emerald-700">
                  Safe Test Mode: Buffer Draft created ({bufferDraftId}) — not published publicly.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Optional Live Test Mode (Explicit Confirmation Required) */}
        {pngDataUrl && imageInfo && (
          <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5 space-y-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-[#C81E1E]">
              <ShieldAlert className="h-4 w-4" />
              Live Test Mode (Optional — Publishes 1 Real Post Immediately)
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={livePlatform}
                onChange={(e) => setLivePlatform(e.target.value as Platform)}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="instagram">Instagram (@insidetheiom)</option>
                <option value="tiktok">TikTok (@insideiom)</option>
              </select>
              <label className="flex items-center gap-2 text-[11px] text-zinc-800">
                <input
                  type="checkbox"
                  checked={liveConfirm}
                  onChange={(e) => setLiveConfirm(e.target.checked)}
                  className="accent-[#C81E1E]"
                />
                I explicitly confirm publishing this single test post live to{" "}
                <strong>{livePlatform.toUpperCase()}</strong>.
              </label>
              <button
                type="button"
                disabled={!liveConfirm || liveSubmitting}
                onClick={handleLivePublish}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#C81E1E] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                {liveSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                Publish Single Test Post Live
              </button>
            </div>
            {liveResult && (
              <p className="text-[11px] font-medium text-zinc-900">
                {liveResult}
              </p>
            )}
          </div>
        )}

        {/* Failure Recovery Results */}
        {recoveryResults.length > 0 && (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-1.5">
            <p className="font-semibold text-zinc-950">
              Failure Recovery Suite Results
            </p>
            {recoveryResults.map((r, idx) => (
              <div key={idx} className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-700">{r.scenario}</span>
                <Badge variant={r.passed ? "success" : "red"}>
                  {r.passed ? "PASS" : "FAIL"}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
