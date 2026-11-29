"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Instagram,
  Video,
  Layers,
  Loader2,
  ShieldCheck,
  BellRing,
  Zap,
  Building2,
} from "lucide-react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { useStudio } from "@/context/StudioContext";
import type {
  BufferChannelSummary,
  BufferConnectionStatus,
} from "@/lib/bufferClient";

function statusBadgeVariant(status: BufferConnectionStatus["status"]) {
  switch (status) {
    case "CONNECTED":
      return "success";
    case "CONNECTION_ERROR":
      return "red";
    case "ACTION_REQUIRED":
      return "warning";
    default:
      return "muted";
  }
}

function BufferChannelCard({
  title,
  icon: Icon,
  channel,
  platformLabel,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  channel: BufferChannelSummary | null;
  platformLabel: string;
}) {
  const isConnected =
    channel && !channel.isDisconnected && !channel.isLocked;

  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-900">
            <Icon className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-zinc-950">{title}</p>
            <p className="text-[11px] text-zinc-500">
              {channel ? `@${channel.name}` : `No ${platformLabel} channel found`}
            </p>
          </div>
        </div>
        <Badge
          variant={
            isConnected ? "success" : channel ? "warning" : "muted"
          }
        >
          {isConnected
            ? "Connected"
            : channel
            ? channel.isDisconnected
              ? "Disconnected"
              : "Locked"
            : "Missing"}
        </Badge>
      </div>

      {channel ? (
        <div className="mt-3 space-y-2 border-t border-zinc-200/80 pt-3 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-500">Buffer Channel ID</span>
            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-zinc-800 border border-zinc-200">
              {channel.id}
            </code>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-500">Account Type</span>
            <span className="font-medium capitalize text-zinc-800">
              {channel.type || channel.service}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-zinc-500">Publishing Mode</span>
            <Badge
              variant={
                channel.supportedSchedulingType === "automatic"
                  ? "success"
                  : "warning"
              }
            >
              {channel.supportedSchedulingType === "automatic" ? (
                <>
                  <Zap className="h-3 w-3" />
                  Automatic API
                </>
              ) : (
                <>
                  <BellRing className="h-3 w-3" />
                  Mobile Notification
                </>
              )}
            </Badge>
          </div>
          <p className="text-[10px] leading-relaxed text-zinc-500">
            {channel.automaticPublishingReason}
          </p>
        </div>
      ) : (
        <p className="mt-3 border-t border-zinc-200/80 pt-3 text-[11px] text-zinc-500">
          Connect your {platformLabel} account inside Buffer so InsideTheIOM
          Studio can schedule and publish posts to it.
        </p>
      )}
    </div>
  );
}

export function BufferIntegrationSection() {
  const { notify } = useStudio();
  const [data, setData] = useState<BufferConnectionStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);

  const loadStatus = useCallback(async (isManualTest = false) => {
    if (isManualTest) setTesting(true);
    else setLoading(true);
    try {
      const res = await fetch("/api/buffer/status", { cache: "no-store" });
      const json = (await res.json()) as BufferConnectionStatus;
      setData(json);
      if (isManualTest) {
        if (json.ok && json.status === "CONNECTED") {
          notify(
            "Buffer API connected",
            `Verified ${json.organizations[0]?.name ?? "Buffer organization"} with ${json.allChannels.length} channel(s).`
          );
        } else {
          notify(
            "Buffer connection issue",
            json.error || "Check BUFFER_API_KEY and connected channels."
          );
        }
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to reach /api/buffer/status";
      if (isManualTest) {
        notify("Buffer test failed", message);
      }
    } finally {
      setLoading(false);
      setTesting(false);
    }
  }, [notify]);

  useEffect(() => {
    loadStatus(false);
  }, [loadStatus]);

  const checkedLabel = data?.checkedAt
    ? new Date(data.checkedAt).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  return (
    <div className="mb-8">
      <Card>
        <CardHeader
          title="Buffer Publishing Provider (Active)"
          subtitle="All Instagram & TikTok scheduling and publishing runs server-side via Buffer GraphQL API (https://api.buffer.com)."
          action={
            <div className="flex items-center gap-2">
              {data ? (
                <Badge variant={statusBadgeVariant(data.status)}>
                  {data.status === "CONNECTED" ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertTriangle className="h-3 w-3" />
                  )}
                  {data.status}
                </Badge>
              ) : (
                <Badge variant="muted">Checking…</Badge>
              )}
              <button
                type="button"
                onClick={() => loadStatus(true)}
                disabled={testing || loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50 disabled:opacity-50"
              >
                {testing || loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Test Connection
              </button>
            </div>
          }
        />

        {loading && !data ? (
          <div className="mt-4 flex items-center gap-2 text-xs text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            Verifying Buffer API key and connected channels…
          </div>
        ) : !data?.configured ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            <p className="font-semibold">BUFFER_API_KEY is not configured</p>
            <p className="mt-1 leading-relaxed text-amber-800">
              Generate an API key in Buffer → Settings → API, then add{" "}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                BUFFER_API_KEY
              </code>{" "}
              to <code className="font-mono">.env.local</code> locally and to
              Vercel Project Settings → Environment Variables.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {data.error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {data.error}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 text-xs sm:grid-cols-3">
              <div className="flex items-center gap-2.5">
                <Building2 className="h-4 w-4 text-zinc-500" />
                <div>
                  <p className="text-[11px] text-zinc-500">Organization</p>
                  <p className="font-semibold text-zinc-950">
                    {data.organizations[0]?.name ?? "—"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <Layers className="h-4 w-4 text-zinc-500" />
                <div>
                  <p className="text-[11px] text-zinc-500">Account</p>
                  <p className="font-semibold text-zinc-950">
                    {data.account?.email || data.account?.name || "—"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-zinc-500" />
                <div>
                  <p className="text-[11px] text-zinc-500">
                    Last Connection Check
                  </p>
                  <p className="font-semibold text-zinc-950">{checkedLabel}</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <BufferChannelCard
                title="Instagram Channel"
                icon={Instagram}
                channel={data.instagramChannel}
                platformLabel="Instagram"
              />
              <BufferChannelCard
                title="TikTok Channel"
                icon={Video}
                channel={data.tiktokChannel}
                platformLabel="TikTok"
              />
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
