import { generateStructuredAiJson } from "@/lib/aiProvider";
import {
  callAppsScript,
  isBackendConfigured,
  postToAppsScript,
} from "@/lib/appsScriptClient";
import {
  mapAllSheetsToStudioPayload,
  RawAllSheetsResponse,
} from "@/lib/sheetMappers";
import {
  DevelopmentStatus,
  DiscoveredEvent,
  EmergingTrend,
  NewsroomIntelligencePayload,
  SourceMonitorItem,
  StoryGroup,
  StoryOpportunity,
  StoryResearchBrief,
} from "@/types/newsroom";
import { NewsStory } from "@/types/studio";

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "isle", "man", "manx",
  "into", "over", "after", "amid", "says", "said", "will", "new", "more",
  "than", "about", "been", "have", "has", "are", "was", "were", "who", "what",
  "when", "where", "why", "how", "could", "would", "should", "its", "their",
]);

const DEFAULT_SOURCES: Array<{
  id: string;
  name: string;
  feedUrl: string;
  sourceType: SourceMonitorItem["sourceType"];
}> = [
  { id: "src_bbc_iom", name: "BBC Isle of Man", feedUrl: "https://feeds.bbci.co.uk/news/world/europe/isle_of_man/rss.xml", sourceType: "RSS" },
  { id: "src_manx_radio", name: "Manx Radio", feedUrl: "https://www.manxradio.com/news/isle-of-man-news/rss/", sourceType: "RSS" },
  { id: "src_iom_gov", name: "Isle of Man Government", feedUrl: "https://www.gov.im/news/rss/", sourceType: "Official" },
  { id: "src_gef", name: "Gef", feedUrl: "https://gef.im/feed/", sourceType: "Community" },
  { id: "src_iom_today", name: "Isle of Man Today", feedUrl: "https://www.iomtoday.co.im/rss", sourceType: "RSS" },
  { id: "src_3fm", name: "3FM", feedUrl: "https://www.three.fm/news/isle-of-man-news/rss/", sourceType: "RSS" },
  { id: "src_energy_fm", name: "Energy FM", feedUrl: "https://www.energyfm.net/cms/rss.xml", sourceType: "RSS" },
  { id: "src_iom_tt", name: "Isle of Man TT", feedUrl: "https://www.iomttraces.com/rss/", sourceType: "Official" },
];

// Local state cache for source checks & enabled overrides (persisted to Sheets when redeployed)
const sourceStateMap = new Map<string, SourceMonitorItem>();

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}

export function groupStoriesByEvent(stories: NewsStory[]): StoryGroup[] {
  const sorted = [...stories].sort((a, b) =>
    a.publishedAt.localeCompare(b.publishedAt)
  );
  const groups: Array<{
    tokens: string[];
    stories: NewsStory[];
  }> = [];

  for (const story of sorted) {
    const tokens = tokenize(`${story.headline} ${story.summary.slice(0, 120)}`);
    const storyTs = Date.parse(story.publishedAt) || 0;

    let matchedGroup: (typeof groups)[number] | null = null;
    for (const grp of groups) {
      const sim = jaccardSimilarity(tokens, grp.tokens);
      const grpTs = Date.parse(grp.stories[0].publishedAt) || 0;
      const within72h =
        storyTs === 0 ||
        grpTs === 0 ||
        Math.abs(storyTs - grpTs) <= 72 * 3600 * 1000;

      if (sim >= 0.34 && within72h) {
        matchedGroup = grp;
        break;
      }
    }

    if (matchedGroup) {
      matchedGroup.stories.push(story);
      matchedGroup.tokens = Array.from(
        new Set([...matchedGroup.tokens, ...tokens])
      );
    } else {
      groups.push({ tokens, stories: [story] });
    }
  }

  return groups
    .map((grp, idx) => {
      const items = grp.stories;
      const publishers = Array.from(new Set(items.map((s) => s.source)));
      const sourceUrls = Array.from(
        new Set(items.map((s) => s.sourceUrl).filter(Boolean))
      );
      const first = items[0];
      const latest = items[items.length - 1];
      const hasUpdateKeyword = items.some((s) =>
        /\b(update|updated|latest|reopened|closed|appeal|follow)\b/i.test(
          s.headline
        )
      );

      let developmentStatus: DevelopmentStatus = "NEW";
      if (publishers.length >= 2 && hasUpdateKeyword) {
        developmentStatus = "UPDATED";
      } else if (publishers.length >= 2 || items.length >= 2) {
        developmentStatus = "DEVELOPING";
      } else if (hasUpdateKeyword) {
        developmentStatus = "FOLLOW_UP";
      }

      const timeline = items.map((s, tIdx) => ({
        date: s.publishedAt,
        source: s.source,
        headline: s.headline,
        changeNote:
          tIdx === 0
            ? "Initial report discovered"
            : `Additional coverage from ${s.source}`,
        url: s.sourceUrl,
      }));

      return {
        groupId: `grp_${first.id || idx}`,
        mainHeadline: latest.headline,
        category: first.category || "Local News",
        developmentStatus,
        originalPublishedAt: first.publishedAt,
        latestUpdateAt: latest.publishedAt,
        publisherCount: publishers.length,
        publishers,
        sourceUrls,
        storyIds: items.map((s) => s.id),
        maxRelevanceScore: Math.max(...items.map((s) => s.relevanceScore)),
        timeline,
      };
    })
    .sort((a, b) => b.latestUpdateAt.localeCompare(a.latestUpdateAt));
}

export function detectEmergingTrends(
  stories: NewsStory[],
  groups: StoryGroup[]
): EmergingTrend[] {
  const tokenMap = new Map<
    string,
    { stories: NewsStory[]; publishers: Set<string> }
  >();

  for (const s of stories) {
    const words = Array.from(new Set(tokenize(s.headline)));
    for (const w of words) {
      if (w.length < 4) continue;
      const cur = tokenMap.get(w) ?? { stories: [], publishers: new Set() };
      cur.stories.push(s);
      cur.publishers.add(s.source);
      tokenMap.set(w, cur);
    }
  }

  const trends: EmergingTrend[] = [];
  for (const [token, info] of tokenMap.entries()) {
    // Never label something as trending based on a single article
    if (info.stories.length < 2) continue;

    const pubCount = info.publishers.size;
    const dates = info.stories
      .map((s) => s.publishedAt.slice(0, 10))
      .filter(Boolean)
      .sort();
    const dateRange =
      dates.length > 0
        ? `${dates[0]} to ${dates[dates.length - 1]}`
        : "Recent";

    trends.push({
      id: `trend_${token}`,
      topic: token.charAt(0).toUpperCase() + token.slice(1),
      area: info.stories[0]?.category || "Local News",
      whyGainingAttention: `Appears in ${info.stories.length} recent articles across ${pubCount} publisher(s).`,
      supportingArticleIds: info.stories.map((s) => s.id),
      supportingHeadlines: info.stories.slice(0, 4).map((s) => s.headline),
      articleCount: info.stories.length,
      publisherCount: pubCount,
      dateRange,
      confidence: pubCount >= 2 && info.stories.length >= 3 ? "high" : "medium",
      labelType:
        pubCount >= 2
          ? "Multi-Source Coverage Spike"
          : "Emerging Coverage Pattern",
    });
  }

  // Also include multi-publisher developing groups
  for (const g of groups.filter((grp) => grp.publisherCount >= 2).slice(0, 3)) {
    const id = `trend_grp_${g.groupId}`;
    if (!trends.some((t) => t.id === id)) {
      trends.push({
        id,
        topic: g.mainHeadline.slice(0, 60),
        area: g.category,
        whyGainingAttention: `Covered independently by ${g.publisherCount} publishers (${g.publishers.join(", ")}).`,
        supportingArticleIds: g.storyIds,
        supportingHeadlines: g.timeline.map((t) => t.headline),
        articleCount: g.storyIds.length,
        publisherCount: g.publisherCount,
        dateRange: `${g.originalPublishedAt.slice(0, 10)} to ${g.latestUpdateAt.slice(0, 10)}`,
        confidence: "high",
        labelType: "Multi-Source Coverage Spike",
      });
    }
  }

  return trends
    .sort((a, b) => b.publisherCount - a.publisherCount || b.articleCount - a.articleCount)
    .slice(0, 8);
}

export function extractConfirmedEvents(stories: NewsStory[]): DiscoveredEvent[] {
  const eventKeywords =
    /\b(festival|market|concert|gigs|show|tt\b|exhibition|parade|marathon|ceremony|fair|weekend|christmas|firework|charity)\b/i;

  return stories
    .filter((s) => eventKeywords.test(`${s.headline} ${s.summary}`))
    .slice(0, 12)
    .map((s) => ({
      id: `evt_${s.id}`,
      name: s.headline,
      dateTime: s.publishedAt.slice(0, 10),
      location: s.location || "Isle of Man",
      description: s.summary || s.headline,
      source: s.source,
      sourceUrl: s.sourceUrl,
      lastVerifiedAt: s.discoveredAt || s.publishedAt || new Date().toISOString(),
      confirmed: Boolean(s.sourceUrl),
    }));
}

export function buildStoryOpportunities(
  stories: NewsStory[],
  groups: StoryGroup[],
  trends: EmergingTrend[]
): StoryOpportunity[] {
  const opps: StoryOpportunity[] = [];

  for (const grp of groups
    .filter((g) => g.developmentStatus === "DEVELOPING" || g.developmentStatus === "UPDATED")
    .slice(0, 3)) {
    opps.push({
      id: `opp_${grp.groupId}`,
      angle: `Follow-up explainer: ${grp.mainHeadline}`,
      whyItMatters: `Developing story covered by ${grp.publisherCount} publisher(s); local audience will want a clear summary of what changed.`,
      supportingEvidence: `${grp.storyIds.length} related article(s) between ${grp.originalPublishedAt.slice(0, 10)} and ${grp.latestUpdateAt.slice(0, 10)}.`,
      relatedCoverage: grp.publishers,
      researchQuestions: [
        "What official confirmation or timeline has been issued?",
        "Which Isle of Man residents, commuters, or businesses are directly impacted?",
      ],
      potentialContacts: ["Isle of Man Government / relevant department", "Local community stakeholders"],
      priority: grp.maxRelevanceScore >= 75 ? "high" : "medium",
      isEditorialSuggestion: true,
    });
  }

  for (const trend of trends.slice(0, 2)) {
    opps.push({
      id: `opp_${trend.id}`,
      angle: `Deep dive into recurring topic: ${trend.topic}`,
      whyItMatters: trend.whyGainingAttention,
      supportingEvidence: trend.supportingHeadlines.slice(0, 2).join(" | "),
      relatedCoverage: [trend.area],
      researchQuestions: [
        "Why is this topic resurfacing now?",
        "Are there upcoming dates, consultations, or public impacts to highlight?",
      ],
      potentialContacts: ["Local councillors / MHKs", "Affected local organisations"],
      priority: trend.confidence === "high" ? "high" : "medium",
      isEditorialSuggestion: true,
    });
  }

  if (opps.length === 0 && stories.length > 0) {
    const top = [...stories].sort((a, b) => b.relevanceScore - a.relevanceScore)[0];
    opps.push({
      id: `opp_${top.id}`,
      angle: `Community impact angle: ${top.headline}`,
      whyItMatters: `Highest-scored story (${top.relevanceScore}/100) currently in Newsroom.`,
      supportingEvidence: `Sourced from ${top.source}.`,
      relatedCoverage: [top.source],
      researchQuestions: [
        "What practical takeaway should Isle of Man readers know?",
      ],
      potentialContacts: [],
      priority: "medium",
      isEditorialSuggestion: true,
    });
  }

  return opps;
}

function stripXml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

export async function checkSourceNow(source: {
  id: string;
  name: string;
  feedUrl: string;
  sourceType?: SourceMonitorItem["sourceType"];
  enabled?: boolean;
}): Promise<SourceMonitorItem> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  const nowIso = new Date().toISOString();

  try {
    const res = await fetch(source.feedUrl, {
      signal: controller.signal,
      cache: "no-store",
      headers: { "User-Agent": "InsideTheIOM-Studio/1.0" },
    });

    if (!res.ok) {
      const item: SourceMonitorItem = {
        id: source.id,
        name: source.name,
        feedUrl: source.feedUrl,
        sourceType: source.sourceType ?? "RSS",
        enabled: source.enabled !== false,
        lastSuccessfulCheck: sourceStateMap.get(source.id)?.lastSuccessfulCheck ?? null,
        lastArticleDiscovered: sourceStateMap.get(source.id)?.lastArticleDiscovered ?? null,
        articlesDiscoveredCount: 0,
        errorStatus: `HTTP ${res.status}`,
        recentArticles: [],
      };
      sourceStateMap.set(source.id, item);
      return item;
    }

    const xml = await res.text();
    const matches = xml.match(/<(item|entry)[\s\S]*?<\/\1>/gi) ?? [];
    const recentArticles = matches.slice(0, 5).map((block) => {
      const title = stripXml(
        block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "Untitled"
      );
      const url =
        block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ||
        stripXml(block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)?.[1] || "");
      const pub = stripXml(
        block.match(/<(pubDate|published|updated)[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ||
          nowIso
      );
      return { headline: title, url, publishedAt: pub };
    });

    const item: SourceMonitorItem = {
      id: source.id,
      name: source.name,
      feedUrl: source.feedUrl,
      sourceType: source.sourceType ?? "RSS",
      enabled: source.enabled !== false,
      lastSuccessfulCheck: nowIso,
      lastArticleDiscovered: recentArticles[0]?.headline ?? null,
      articlesDiscoveredCount: matches.length,
      errorStatus: null,
      recentArticles,
    };
    sourceStateMap.set(source.id, item);
    return item;
  } catch (err) {
    const item: SourceMonitorItem = {
      id: source.id,
      name: source.name,
      feedUrl: source.feedUrl,
      sourceType: source.sourceType ?? "RSS",
      enabled: source.enabled !== false,
      lastSuccessfulCheck: sourceStateMap.get(source.id)?.lastSuccessfulCheck ?? null,
      lastArticleDiscovered: sourceStateMap.get(source.id)?.lastArticleDiscovered ?? null,
      articlesDiscoveredCount: 0,
      errorStatus: err instanceof Error ? err.message : "Feed request failed",
      recentArticles: [],
    };
    sourceStateMap.set(source.id, item);
    return item;
  } finally {
    clearTimeout(timer);
  }
}

export async function researchIndividualStory(
  story: NewsStory,
  allStories: NewsStory[],
  group?: StoryGroup
): Promise<StoryResearchBrief> {
  const otherSourcesCovering = allStories
    .filter((s) => s.id !== story.id && group?.storyIds.includes(s.id))
    .map((s) => ({ source: s.source, headline: s.headline, url: s.sourceUrl }));

  let brief: StoryResearchBrief = {
    storyId: story.id,
    provider: "Statistical Engine",
    generatedAt: new Date().toISOString(),
    whatHappened: story.summary || story.headline,
    whatIsConfirmed: `Reported by ${story.source} on ${story.publishedAt.slice(0, 10)}: ${story.headline}.`,
    whatIsUnclear:
      "Full primary details beyond the RSS summary have not been independently verified in Studio yet.",
    whatChanged:
      otherSourcesCovering.length > 0
        ? `${otherSourcesCovering.length} additional source(s) covered this event.`
        : "Single-source report so far; no subsequent updates detected.",
    otherSourcesCovering,
    localImpact: `Relevant to ${story.location || "Isle of Man"} (${story.category}).`,
    nextQuestions: [
      "Is there an official Isle of Man Government or organisation statement?",
      "Are there specific dates, prices, or affected locations readers need?",
    ],
    missingInfoNote:
      "Open the internal source URL to verify full article quotes before publishing.",
  };

  if (process.env.GEMINI_API_KEY?.trim() || process.env.GROQ_API_KEY?.trim()) {
    const prompt = `You are an editorial research assistant for InsideTheIOM (Isle of Man).
Using ONLY this source material (never invent quotes, stats, or facts):
- Headline: ${story.headline}
- Summary: ${story.summary}
- Source: ${story.source} (${story.publishedAt})
- Related coverage: ${JSON.stringify(otherSourcesCovering)}

Return JSON with keys:
{
  "whatHappened": string,
  "whatIsConfirmed": string,
  "whatIsUnclear": string,
  "whatChanged": string,
  "localImpact": string,
  "nextQuestions": string[] (2-3 items)
}`;
    const ai = await generateStructuredAiJson<Partial<StoryResearchBrief>>(prompt);
    if (ai.ok && ai.data) {
      brief = {
        ...brief,
        provider: ai.provider,
        whatHappened: ai.data.whatHappened || brief.whatHappened,
        whatIsConfirmed: ai.data.whatIsConfirmed || brief.whatIsConfirmed,
        whatIsUnclear: ai.data.whatIsUnclear || brief.whatIsUnclear,
        whatChanged: ai.data.whatChanged || brief.whatChanged,
        localImpact: ai.data.localImpact || brief.localImpact,
        nextQuestions:
          ai.data.nextQuestions && ai.data.nextQuestions.length > 0
            ? ai.data.nextQuestions
            : brief.nextQuestions,
      };
    }
  }

  return brief;
}

export async function getNewsroomIntelligence(options?: {
  persist?: boolean;
}): Promise<NewsroomIntelligencePayload> {
  const sheetsRes = isBackendConfigured()
    ? await callAppsScript<RawAllSheetsResponse>("all")
    : null;

  const studio =
    sheetsRes?.ok && sheetsRes.data
      ? mapAllSheetsToStudioPayload(
          sheetsRes.data,
          sheetsRes.timestamp || new Date().toISOString()
        )
      : null;

  const stories = studio?.stories ?? [];
  const groups = groupStoriesByEvent(stories);
  const developing = groups.filter(
    (g) =>
      g.developmentStatus === "DEVELOPING" ||
      g.developmentStatus === "UPDATED" ||
      g.developmentStatus === "FOLLOW_UP"
  );
  const trends = detectEmergingTrends(stories, groups);
  const events = extractConfirmedEvents(stories);
  const opportunities = buildStoryOpportunities(stories, groups, trends);

  const configuredSources =
    studio?.settings.newsSources && studio.settings.newsSources.length > 0
      ? studio.settings.newsSources.map((s) => ({
          id: s.id,
          name: s.name,
          feedUrl: s.feedUrl,
          sourceType: "RSS" as const,
          enabled: s.enabled,
        }))
      : DEFAULT_SOURCES.map((s) => ({ ...s, enabled: true }));

  const sources: SourceMonitorItem[] = configuredSources.map((s) => {
    const cached = sourceStateMap.get(s.id);
    if (cached) return { ...cached, enabled: s.enabled };
    return {
      id: s.id,
      name: s.name,
      feedUrl: s.feedUrl,
      sourceType: s.sourceType,
      enabled: s.enabled,
      lastSuccessfulCheck: null,
      lastArticleDiscovered: null,
      articlesDiscoveredCount: stories.filter((st) => st.source === s.name).length,
      errorStatus: null,
      recentArticles: stories
        .filter((st) => st.source === s.name)
        .slice(0, 5)
        .map((st) => ({
          headline: st.headline,
          url: st.sourceUrl,
          publishedAt: st.publishedAt,
        })),
    };
  });

  let persistenceWarning: string | null = null;
  if (options?.persist && isBackendConfigured()) {
    const saveRes = await postToAppsScript("save_newsroom_intelligence", {
      groups: groups.slice(0, 40),
      trends: trends.slice(0, 20),
      events: events.slice(0, 25),
      opportunities: opportunities.slice(0, 20),
      sources,
    });
    if (!saveRes.ok) {
      persistenceWarning = saveRes.error ?? null;
    }
  }

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    groups,
    developing,
    trends,
    events,
    opportunities,
    sources,
    persistenceWarning,
  };
}
