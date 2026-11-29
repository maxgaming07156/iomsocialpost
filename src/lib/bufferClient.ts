export interface BufferOrganization {
  id: string;
  name: string;
}

export interface BufferChannelSummary {
  id: string;
  name: string;
  displayName: string;
  service: string;
  type: string;
  avatar: string;
  isDisconnected: boolean;
  isLocked: boolean;
  isQueuePaused: boolean;
  scopes: string[];
  hasActiveMemberDevice: boolean;
  timezone: string;
  supportedSchedulingType: "automatic" | "notification";
  automaticPublishingReason: string;
}

export interface BufferConnectionStatus {
  ok: boolean;
  configured: boolean;
  status: "CONNECTED" | "NOT_CONNECTED" | "ACTION_REQUIRED" | "CONNECTION_ERROR";
  account: {
    id: string;
    name: string;
    email: string;
  } | null;
  organizations: BufferOrganization[];
  instagramChannel: BufferChannelSummary | null;
  tiktokChannel: BufferChannelSummary | null;
  allChannels: BufferChannelSummary[];
  checkedAt: string;
  error?: string;
}

export interface BufferCreatePostParams {
  channelId: string;
  platform?: "instagram" | "tiktok";
  text: string;
  schedulingType: "automatic" | "notification";
  mode: "addToQueue" | "customScheduled" | "shareNow";
  dueAt?: string;
  saveToDraft?: boolean;
  imageUrl?: string;
}

export interface BufferPostResult {
  id: string;
  status: string;
  dueAt?: string | null;
  schedulingType: string;
  shareMode?: string | null;
  error?: string | null;
}

const BUFFER_ENDPOINT = "https://api.buffer.com";

export function isBufferConfigured(): boolean {
  return Boolean(process.env.BUFFER_API_KEY?.trim());
}

async function queryBufferGraphQL<T>(
  query: string,
  variables?: Record<string, unknown>,
  timeoutMs = 15000
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const apiKey = process.env.BUFFER_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      error: "BUFFER_API_KEY is not configured in server environment.",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(BUFFER_ENDPOINT, {
      method: "POST",
      signal: controller.signal,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        error: "Buffer API key is invalid or unauthorized.",
      };
    }

    if (res.status === 429) {
      return {
        ok: false,
        error: "Buffer API rate limit reached. Please wait and try again.",
      };
    }

    const rawText = await res.text();
    let parsed: {
      data?: T;
      errors?: Array<{ message?: string }>;
    };
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return {
        ok: false,
        error: `Buffer API returned invalid JSON (HTTP ${res.status}).`,
      };
    }

    if (parsed.errors && parsed.errors.length > 0) {
      return {
        ok: false,
        error: parsed.errors[0].message || "Buffer GraphQL error.",
      };
    }

    if (!res.ok || !parsed.data) {
      return {
        ok: false,
        error: `Buffer API returned HTTP ${res.status}.`,
      };
    }

    return { ok: true, data: parsed.data };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, error: "Buffer API request timed out." };
    }
    return { ok: false, error: "Unable to reach Buffer API." };
  } finally {
    clearTimeout(timer);
  }
}

function resolveSchedulingCapability(ch: {
  service: string;
  scopes?: string[];
  isDisconnected?: boolean;
}): {
  supportedSchedulingType: "automatic" | "notification";
  automaticPublishingReason: string;
} {
  const scopes = ch.scopes || [];
  const service = ch.service.toLowerCase();

  if (ch.isDisconnected) {
    return {
      supportedSchedulingType: "notification",
      automaticPublishingReason: "Channel is disconnected in Buffer.",
    };
  }

  if (service === "instagram") {
    const canAuto =
      scopes.includes("instagram_business_content_publish") ||
      scopes.includes("instagram_content_publish");
    return {
      supportedSchedulingType: canAuto ? "automatic" : "notification",
      automaticPublishingReason: canAuto
        ? "Instagram Business publishing scope verified (automatic)."
        : "Missing content publish scope in Buffer; requires notification publishing.",
    };
  }

  if (service === "tiktok") {
    const canAuto = scopes.includes("video.publish");
    return {
      supportedSchedulingType: canAuto ? "automatic" : "notification",
      automaticPublishingReason: canAuto
        ? "TikTok video.publish scope verified (automatic)."
        : "Missing video.publish scope; requires Buffer mobile notification.",
    };
  }

  return {
    supportedSchedulingType: "automatic",
    automaticPublishingReason: "Supported via Buffer.",
  };
}

export async function getBufferConnectionStatus(): Promise<BufferConnectionStatus> {
  const checkedAt = new Date().toISOString();

  if (!isBufferConfigured()) {
    return {
      ok: false,
      configured: false,
      status: "NOT_CONNECTED",
      account: null,
      organizations: [],
      instagramChannel: null,
      tiktokChannel: null,
      allChannels: [],
      checkedAt,
      error: "BUFFER_API_KEY is not set in server environment.",
    };
  }

  const acctQuery = `
    query GetBufferAccount {
      account {
        id
        email
        name
        organizations {
          id
          name
        }
      }
    }
  `;

  const acctRes = await queryBufferGraphQL<{
    account?: {
      id: string;
      email: string;
      name: string;
      organizations?: BufferOrganization[];
    };
  }>(acctQuery);

  if (!acctRes.ok || !acctRes.data?.account) {
    return {
      ok: false,
      configured: true,
      status: "CONNECTION_ERROR",
      account: null,
      organizations: [],
      instagramChannel: null,
      tiktokChannel: null,
      allChannels: [],
      checkedAt,
      error: acctRes.error || "Failed to fetch Buffer account.",
    };
  }

  const account = acctRes.data.account;
  const organizations = account.organizations || [];

  if (organizations.length === 0) {
    return {
      ok: true,
      configured: true,
      status: "ACTION_REQUIRED",
      account: { id: account.id, name: account.name, email: account.email },
      organizations: [],
      instagramChannel: null,
      tiktokChannel: null,
      allChannels: [],
      checkedAt,
      error: "No Buffer organizations found.",
    };
  }

  const channelsQuery = `
    query GetBufferChannels($orgId: OrganizationId!) {
      channels(input: { organizationId: $orgId }) {
        id
        name
        displayName
        service
        type
        avatar
        isDisconnected
        isLocked
        isQueuePaused
        scopes
        hasActiveMemberDevice
        timezone
      }
    }
  `;

  const allChannels: BufferChannelSummary[] = [];

  for (const org of organizations) {
    const chRes = await queryBufferGraphQL<{
      channels?: Array<{
        id: string;
        name: string;
        displayName?: string;
        service: string;
        type: string;
        avatar?: string;
        isDisconnected?: boolean;
        isLocked?: boolean;
        isQueuePaused?: boolean;
        scopes?: string[];
        hasActiveMemberDevice?: boolean;
        timezone?: string;
      }>;
    }>(channelsQuery, { orgId: org.id });

    if (chRes.ok && chRes.data?.channels) {
      for (const ch of chRes.data.channels) {
        const cap = resolveSchedulingCapability(ch);
        allChannels.push({
          id: ch.id,
          name: ch.name,
          displayName: ch.displayName || ch.name,
          service: ch.service.toLowerCase(),
          type: ch.type,
          avatar: ch.avatar || "",
          isDisconnected: Boolean(ch.isDisconnected),
          isLocked: Boolean(ch.isLocked),
          isQueuePaused: Boolean(ch.isQueuePaused),
          scopes: ch.scopes || [],
          hasActiveMemberDevice: Boolean(ch.hasActiveMemberDevice),
          timezone: ch.timezone || "Europe/Isle_of_Man",
          ...cap,
        });
      }
    }
  }

  const instagramChannel =
    allChannels.find((c) => c.service === "instagram") || null;
  const tiktokChannel =
    allChannels.find((c) => c.service === "tiktok") || null;

  const missingOrDisconnected =
    !instagramChannel ||
    !tiktokChannel ||
    instagramChannel.isDisconnected ||
    tiktokChannel.isDisconnected;

  return {
    ok: true,
    configured: true,
    status: missingOrDisconnected ? "ACTION_REQUIRED" : "CONNECTED",
    account: { id: account.id, name: account.name, email: account.email },
    organizations,
    instagramChannel,
    tiktokChannel,
    allChannels,
    checkedAt,
    error: missingOrDisconnected
      ? "One or more required channels (Instagram / TikTok) are missing or disconnected in Buffer."
      : undefined,
  };
}

/**
 * Normalizes Google Drive view URLs to our public Next.js media stream endpoint
 * and verifies that the URL is publicly accessible as an image.
 */
export async function prepareAndVerifyMediaUrl(
  rawUrl: string,
  publicOrigin: string,
  platform: "instagram" | "tiktok"
): Promise<{ ok: boolean; url?: string; error?: string }> {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { ok: false, error: "A graphic image URL is required for publishing." };
  }

  let resolvedUrl = trimmed;

  // Convert Drive uc?export=view&id=... to our direct image proxy endpoint
  const driveMatch = trimmed.match(/drive\.google\.com\/uc\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
  if (driveMatch && driveMatch[1]) {
    const ext = platform === "tiktok" ? "jpg" : "png";
    resolvedUrl = `${publicOrigin}/api/studio/media/${driveMatch[1]}.${ext}`;
  }

  if (!resolvedUrl.startsWith("https://")) {
    return {
      ok: false,
      error: "Buffer requires a publicly accessible HTTPS image URL (not localhost or blob URLs).",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(resolvedUrl, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        ok: false,
        error: `Media URL returned HTTP ${res.status} and is not publicly accessible.`,
      };
    }

    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.startsWith("image/")) {
      return {
        ok: false,
        error: `Media URL did not return an image (content-type: ${ct || "unknown"}).`,
      };
    }

    return { ok: true, url: resolvedUrl };
  } catch {
    return {
      ok: false,
      error: "Could not verify public accessibility of media URL.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function createBufferPost(
  params: BufferCreatePostParams
): Promise<{ ok: boolean; post?: BufferPostResult; error?: string }> {
  const mutation = `
    mutation CreateStudioBufferPost($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess {
          post {
            id
            status
            dueAt
            schedulingType
            shareMode
            error {
              message
            }
          }
        }
        ... on MutationError {
          message
        }
      }
    }
  `;

  const input: Record<string, unknown> = {
    channelId: params.channelId,
    text: params.text,
    schedulingType: params.schedulingType,
    mode: params.mode,
    needsApproval: false,
    assets: params.imageUrl
      ? [{ image: { url: params.imageUrl } }]
      : [],
  };

  if (params.mode === "customScheduled" && params.dueAt) {
    input.dueAt = params.dueAt;
  }

  if (typeof params.saveToDraft === "boolean") {
    input.saveToDraft = params.saveToDraft;
  }

  if (params.platform === "instagram") {
    input.metadata = {
      instagram: {
        type: "post",
        shouldShareToFeed: true,
      },
    };
  }

  const res = await queryBufferGraphQL<{
    createPost?: {
      post?: {
        id: string;
        status: string;
        dueAt?: string | null;
        schedulingType: string;
        shareMode?: string | null;
        error?: { message?: string } | null;
      };
      message?: string;
    };
  }>(mutation, { input });

  if (!res.ok || !res.data?.createPost) {
    return { ok: false, error: res.error || "Buffer createPost failed." };
  }

  const payload = res.data.createPost;
  if (payload.message) {
    return { ok: false, error: payload.message };
  }

  if (!payload.post) {
    return { ok: false, error: "Buffer did not return a created post." };
  }

  return {
    ok: true,
    post: {
      id: payload.post.id,
      status: payload.post.status,
      dueAt: payload.post.dueAt,
      schedulingType: payload.post.schedulingType,
      shareMode: payload.post.shareMode,
      error: payload.post.error?.message || null,
    },
  };
}

export async function deleteBufferPost(
  bufferPostId: string
): Promise<{ ok: boolean; error?: string }> {
  const mutation = `
    mutation DeleteStudioBufferPost($input: DeletePostInput!) {
      deletePost(input: $input) {
        ... on DeletePostSuccess {
          id
        }
        ... on VoidMutationError {
          message
        }
      }
    }
  `;

  const res = await queryBufferGraphQL<{
    deletePost?: { id?: string; message?: string };
  }>(mutation, { input: { id: bufferPostId } });

  if (!res.ok) {
    return { ok: false, error: res.error || "Failed to delete Buffer post." };
  }

  if (res.data?.deletePost?.message) {
    return { ok: false, error: res.data.deletePost.message };
  }

  return { ok: true };
}

export interface BufferPostMetricItem {
  type: string;
  name: string;
  value: number;
  unit?: string;
}

export interface BufferSentPostNode {
  id: string;
  status: string;
  channelId: string;
  channelService: string;
  sentAt: string | null;
  dueAt: string | null;
  text: string | null;
  externalLink: string | null;
  thumbnailUrl: string | null;
  metricsUpdatedAt: string | null;
  metrics: BufferPostMetricItem[];
}

export async function fetchBufferSentPosts(
  organizationId: string,
  maxPages = 4
): Promise<{ ok: boolean; posts: BufferSentPostNode[]; error?: string }> {
  const query = `
    query StudioBufferSentPosts($first: Int, $after: String, $input: PostsInput!) {
      posts(first: $first, after: $after, input: $input) {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            id
            status
            channelId
            channelService
            sentAt
            dueAt
            text
            externalLink
            metricsUpdatedAt
            assets {
              thumbnail
              source
            }
            metrics {
              type
              name
              value
              unit
            }
          }
        }
      }
    }
  `;

  const collected: BufferSentPostNode[] = [];
  let after: string | null = null;

  for (let page = 0; page < maxPages; page++) {
    const res: {
      ok: boolean;
      data?: {
        posts?: {
          pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
          edges?: Array<{
            node?: {
              id: string;
              status: string;
              channelId: string;
              channelService: string;
              sentAt?: string | null;
              dueAt?: string | null;
              text?: string | null;
              externalLink?: string | null;
              metricsUpdatedAt?: string | null;
              assets?: Array<{ thumbnail?: string | null; source?: string | null }>;
              metrics?: BufferPostMetricItem[];
            };
          }>;
        };
      };
      error?: string;
    } = await queryBufferGraphQL(query, {
      first: 50,
      after,
      input: {
        organizationId,
        filter: { status: ["sent"] },
      },
    });

    if (!res.ok) {
      return {
        ok: collected.length > 0,
        posts: collected,
        error: res.error || "Failed to fetch Buffer sent posts.",
      };
    }

    const edges = res.data?.posts?.edges ?? [];
    for (const edge of edges) {
      const node = edge.node;
      if (!node) continue;
      const firstAsset = node.assets?.[0];
      collected.push({
        id: node.id,
        status: node.status,
        channelId: node.channelId,
        channelService: node.channelService,
        sentAt: node.sentAt ?? null,
        dueAt: node.dueAt ?? null,
        text: node.text ?? null,
        externalLink: node.externalLink ?? null,
        thumbnailUrl: firstAsset?.thumbnail || firstAsset?.source || null,
        metricsUpdatedAt: node.metricsUpdatedAt ?? null,
        metrics: node.metrics ?? [],
      });
    }

    const pageInfo = res.data?.posts?.pageInfo;
    if (!pageInfo?.hasNextPage || !pageInfo.endCursor) {
      break;
    }
    after = pageInfo.endCursor;
  }

  return { ok: true, posts: collected };
}

export async function fetchBufferAggregatedMetrics(
  organizationId: string,
  channelIds: string[],
  startDateTime: string,
  endDateTime: string
): Promise<{
  ok: boolean;
  metricsUpdatedAt: string | null;
  metrics: BufferPostMetricItem[];
  error?: string;
}> {
  const query = `
    query StudioAggregatedMetrics($input: AggregatedPostMetricsInput!) {
      aggregatedPostMetrics(input: $input) {
        metricsUpdatedAt
        metrics {
          type
          name
          value
          unit
        }
      }
    }
  `;

  const res = await queryBufferGraphQL<{
    aggregatedPostMetrics?: {
      metricsUpdatedAt?: string | null;
      metrics?: BufferPostMetricItem[];
    };
  }>(query, {
    input: {
      organizationId,
      channelIds: channelIds.length > 0 ? channelIds : undefined,
      startDateTime,
      endDateTime,
    },
  });

  if (!res.ok || !res.data?.aggregatedPostMetrics) {
    return {
      ok: false,
      metricsUpdatedAt: null,
      metrics: [],
      error: res.error || "Failed to fetch aggregated post metrics.",
    };
  }

  return {
    ok: true,
    metricsUpdatedAt: res.data.aggregatedPostMetrics.metricsUpdatedAt ?? null,
    metrics: res.data.aggregatedPostMetrics.metrics ?? [],
  };
}
