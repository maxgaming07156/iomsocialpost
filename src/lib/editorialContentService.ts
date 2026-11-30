/**
 * editorialContentService.ts
 *
 * Unified AI Editorial, Social SEO, and Repetition-Detection Engine for InsideTheIOM Studio.
 * Used across:
 *  - Automated news processing (automationEngine.ts)
 *  - 1-Story E2E Test (api/automation/e2e-test)
 *  - Manual / Social Posts AI generation (api/studio/generate-copy)
 */

import { generateStructuredAiJson } from "@/lib/aiProvider";
import {
  normalizeHashtags,
  sanitizeGraphicText,
  sanitizePublicCopy,
} from "@/lib/contentSanitizer";
import type { AiProviderUsed } from "@/types/intelligence";

export type StoryCategory =
  | "breaking_news"
  | "community"
  | "events"
  | "local_business"
  | "tourism_places"
  | "politics_government"
  | "public_safety"
  | "human_interest"
  | "opinion_column"
  | "sports"
  | "history_heritage";

export interface EditorialQualityCheckResult {
  passed: boolean;
  score: number;
  failures: string[];
  warnings: string[];
  similarityMetrics: {
    headlineVsSupporting: number;
    headlineVsInstagram: number;
    headlineVsTiktok: number;
    instagramVsTiktok: number;
  };
}

export interface EditorialContentOutput {
  social_headline: string;
  graphic_supporting_text: string;
  instagram_caption: string;
  tiktok_caption: string;
  primary_keyword: string;
  secondary_keywords: string[];
  instagram_hashtags: string[];
  tiktok_hashtags: string[];
  story_category: StoryCategory;
  editorial_reason: string;
  relevance_score: number;
  decision: "APPROVE" | "REVIEW" | "REJECT";
  template_choice: "breaking" | "general" | "text-first";
  provider_used: AiProviderUsed | "Editorial Fallback";
  quality_check: EditorialQualityCheckResult;
  regenerated: boolean;
}

const CLICKBAIT_PATTERNS = [
  /\byou won'?t believe\b/i,
  /\bthis is huge\b/i,
  /\bshocking\b/i,
  /\bmind-?blowing\b/i,
  /\bjaw-?dropping\b/i,
  /\bexciting news for the island\b/i,
  /\bwait until you see\b/i,
];

const EXTERNAL_PUBLISHER_REGEX =
  /\b(bbc(?:\s+isle\s+of\s+man)?|manx\s+radio|isle\s+of\s+man\s+today|iom\s+today|3fm|energy\s+fm|gef(?:\s+the\s+mongoose)?|gov\.im)\b/i;

function tokenizeContentWords(text: string): string[] {
  const stop = new Set([
    "the", "and", "for", "with", "that", "this", "from", "have", "has", "was",
    "were", "are", "been", "into", "more", "read", "isle", "man", "manx",
    "insidetheiom", "com", "https", "what", "your", "you", "about", "will",
  ]);
  return String(text || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, "")
    .replace(/#\w+/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
}

function jaccardSimilarity(a: string, b: string): number {
  const tokA = new Set(tokenizeContentWords(a));
  const tokB = new Set(tokenizeContentWords(b));
  if (tokA.size === 0 || tokB.size === 0) return 0;
  let inter = 0;
  for (const t of tokA) if (tokB.has(t)) inter++;
  const union = new Set([...tokA, ...tokB]).size;
  return Number((inter / union).toFixed(2));
}

export function inferStoryCategory(headline: string, summary: string): StoryCategory {
  const text = `${headline} ${summary}`.toLowerCase();
  if (/\b(column|opinion|reflects|comment)\b/.test(text)) return "opinion_column";
  if (/\b(police|crash|collision|fire|warning|alert|closed|road closure|emergency|rescue|bird flu)\b/.test(text))
    return /\b(warning|alert|safety|police|fire|bird flu|rescue)\b/.test(text)
      ? "public_safety"
      : "breaking_news";
  if (/\b(tynwald|minister|mhk|government|council|commissioners|bill|legislation|budget)\b/.test(text))
    return "politics_government";
  if (/\b(festival|concert|market|exhibition|tickets|line-?up|show|workshop|charity)\b/.test(text))
    return "events";
  if (/\b(fc|rugby|tt|manx grand prix|champion|match|race|tournament|football|cricket|darts|paradarts)\b/.test(text))
    return "sports";
  if (/\b(cafe|restaurant|shop|distillery|business|company|store|bakery|hotel|opens|opening)\b/.test(text))
    return "local_business";
  if (/\b(heritage|castle|museum|history|historic|archaeology|19\d\d|18\d\d|century)\b/.test(text))
    return "history_heritage";
  if (/\b(ferry|steam packet|airport|ronaldsway|glens|beach|walk|coast|tourism|visit)\b/.test(text))
    return "tourism_places";
  if (/\b(honour|award|family|volunteer|fundraiser|tribute|story|community)\b/.test(text))
    return "human_interest";
  return "community";
}

function selectCtaForCategory(category: StoryCategory): string {
  switch (category) {
    case "events":
    case "tourism_places":
      return "Discover more local events and places at insidetheiom.com";
    case "local_business":
      return "Explore more Isle of Man stories at insidetheiom.com";
    case "breaking_news":
    case "public_safety":
      return "Stay updated with Isle of Man news at insidetheiom.com";
    default:
      return "Find more Isle of Man news at insidetheiom.com";
  }
}

export function runEditorialQualityCheck(
  output: Omit<EditorialContentOutput, "quality_check" | "regenerated" | "provider_used" | "template_choice">,
  sourceTitle: string
): EditorialQualityCheckResult {
  const failures: string[] = [];
  const warnings: string[] = [];

  const hlWords = output.social_headline.trim().split(/\s+/).filter(Boolean).length;
  if (hlWords < 3 || hlWords > 15) {
    warnings.push(`Headline word count (${hlWords}) outside ideal 5–12 word range.`);
  }
  if (output.social_headline.trim().toLowerCase() === sourceTitle.trim().toLowerCase()) {
    warnings.push("Graphic headline copied original publisher headline verbatim.");
  }
  if (/#|https?:\/\//i.test(output.social_headline) || /#|https?:\/\//i.test(output.graphic_supporting_text)) {
    failures.push("Graphic text must never contain hashtags or URLs.");
  }

  for (const pat of CLICKBAIT_PATTERNS) {
    if (
      pat.test(output.social_headline) ||
      pat.test(output.instagram_caption) ||
      pat.test(output.tiktok_caption)
    ) {
      failures.push("Contains banned clickbait or generic AI hype phrase.");
      break;
    }
  }

  if (
    EXTERNAL_PUBLISHER_REGEX.test(output.social_headline) ||
    EXTERNAL_PUBLISHER_REGEX.test(output.instagram_caption) ||
    EXTERNAL_PUBLISHER_REGEX.test(output.tiktok_caption)
  ) {
    failures.push("Contains external publisher branding.");
  }

  const headlineVsSupporting = output.graphic_supporting_text
    ? jaccardSimilarity(output.social_headline, output.graphic_supporting_text)
    : 0;
  const headlineVsInstagram = jaccardSimilarity(
    output.social_headline,
    output.instagram_caption
  );
  const headlineVsTiktok = jaccardSimilarity(
    output.social_headline,
    output.tiktok_caption
  );
  const instagramVsTiktok = jaccardSimilarity(
    output.instagram_caption,
    output.tiktok_caption
  );

  if (headlineVsSupporting >= 0.55) {
    failures.push(
      `Graphic supporting text repeats the headline (similarity ${headlineVsSupporting}).`
    );
  }

  // Check if Instagram caption opens with the exact headline or barely adds any context beyond it
  const igTokens = tokenizeContentWords(output.instagram_caption);
  const hlTokens = new Set(tokenizeContentWords(output.social_headline));
  const newIgContextTokens = igTokens.filter((t) => !hlTokens.has(t));
  if (newIgContextTokens.length < 5) {
    failures.push("Instagram caption repeats the graphic headline without adding enough context.");
  }

  if (instagramVsTiktok >= 0.68) {
    failures.push(
      `TikTok caption is too similar to Instagram caption (similarity ${instagramVsTiktok}).`
    );
  }

  if (!/insidetheiom\.com/i.test(output.instagram_caption)) {
    failures.push("Instagram caption missing insidetheiom.com CTA.");
  }
  if (!/insidetheiom\.com/i.test(output.tiktok_caption)) {
    failures.push("TikTok caption missing insidetheiom.com CTA.");
  }

  const score = Math.max(0, 100 - failures.length * 25 - warnings.length * 8);
  return {
    passed: failures.length === 0,
    score,
    failures,
    warnings,
    similarityMetrics: {
      headlineVsSupporting,
      headlineVsInstagram,
      headlineVsTiktok,
      instagramVsTiktok,
    },
  };
}

function buildEditorialPrompt(params: {
  title: string;
  summary: string;
  category: StoryCategory;
  location?: string;
  retryFeedback?: string[];
}): string {
  const retryBlock =
    params.retryFeedback && params.retryFeedback.length > 0
      ? `\nIMPORTANT — YOUR PREVIOUS DRAFT FAILED QUALITY CHECKS:\n- ${params.retryFeedback.join("\n- ")}\nFix every one of these issues in this revision.\n`
      : "";

  return `You are the senior social media editor for InsideTheIOM, an independent Isle of Man digital publication.
Write in natural British English (honour, programme, colour, centre, local council, etc.).
Never invent facts, quotes, dates, figures, or locations not present in the supplied source.
Never mention external publishers (BBC, Manx Radio, Gef, IOM Today, 3FM, Energy FM, gov.im).
Never use clickbait ("You won't believe", "This is HUGE", "Exciting news for the island", "Shocking") or hashtag spam (#FYP, #Viral).

STORY CATEGORY: ${params.category}
SOURCE TITLE: ${params.title}
SOURCE DETAILS: ${params.summary}
LOCATION: ${params.location || "Isle of Man"}
${retryBlock}
CRITICAL SEPARATION RULE — DO NOT REPEAT TEXT ACROSS FIELDS:
1. "social_headline" (5–12 words): Rewrite the original headline into a crisp, scroll-stopping editorial graphic headline. Use specific people/places when helpful. Do NOT copy the source title word-for-word. Do NOT default to starting with "Isle of Man".
2. "graphic_supporting_text" (0–2 short sentences): Add ONE useful detail, date, location, or engaging angle NOT already in social_headline. If nothing useful can be added without repeating the headline, return "".
3. "instagram_caption":
   - Opening hook (1st sentence that makes readers want to read on — do NOT repeat social_headline).
   - Context paragraph explaining what happened, who/where/when/why it matters using ONLY verified details.
   - Optional natural engagement question directly tied to the story (skip on serious/tragic news).
   - End with a natural InsideTheIOM CTA (e.g. "${selectCtaForCategory(params.category)}").
4. "tiktok_caption":
   - Must be written INDEPENDENTLY from Instagram (different opening sentence, conversational tone, not a copy-paste).
   - Explain the story clearly with natural Isle of Man search keywords.
   - Encourage genuine discussion when appropriate.
   - End with a concise CTA to insidetheiom.com.
5. SEO & Hashtags:
   - "primary_keyword": natural Isle of Man search phrase for this story.
   - "secondary_keywords": 2–4 natural search phrases.
   - "instagram_hashtags": 3–6 specific relevant tags (always include #IsleOfMan and #InsideTheIOM + topic/place tags).
   - "tiktok_hashtags": 3–5 specific relevant tags (always include #IsleOfMan and #InsideTheIOM + topic/place tags).

Return ONLY valid JSON matching this exact schema:
{
  "social_headline": string,
  "graphic_supporting_text": string,
  "instagram_caption": string,
  "tiktok_caption": string,
  "primary_keyword": string,
  "secondary_keywords": string[],
  "instagram_hashtags": string[],
  "tiktok_hashtags": string[],
  "story_category": "${params.category}",
  "editorial_reason": string,
  "relevance_score": number,
  "decision": "APPROVE" | "REVIEW" | "REJECT"
}`;
}

function buildDeterministicEditorialFallback(params: {
  title: string;
  summary: string;
  category: StoryCategory;
}): Omit<EditorialContentOutput, "quality_check" | "regenerated" | "provider_used" | "template_choice"> {
  const cleanTitle = sanitizeGraphicText(params.title).replace(/^[^:]{3,28}:\s*/i, "");
  const words = cleanTitle.split(/\s+/).filter(Boolean);
  const social_headline = (words.length > 12 ? words.slice(0, 12).join(" ") : cleanTitle).slice(0, 95);

  const cleanSummary = sanitizeGraphicText(params.summary);
  const sentences = cleanSummary
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);

  // Pick a supporting line that is NOT just the headline repeated
  let graphic_supporting_text = "";
  for (const s of sentences) {
    if (jaccardSimilarity(social_headline, s) < 0.45) {
      graphic_supporting_text = s.slice(0, 140);
      break;
    }
  }

  const cta = selectCtaForCategory(params.category);
  const bodyContext =
    sentences.length > 0
      ? sentences.slice(0, 2).join(" ")
      : cleanSummary || social_headline;

  const isSerious =
    params.category === "public_safety" || params.category === "breaking_news";

  const igHookMap: Record<StoryCategory, string> = {
    breaking_news: "An important update has emerged on the Isle of Man.",
    public_safety: "Residents and road users should be aware of this update.",
    politics_government: "A new political and local governance update is developing.",
    events: "Something to note for your Isle of Man calendar.",
    local_business: "An update from the island's local business community.",
    tourism_places: "A closer look at travel and places around the island.",
    human_interest: "A local story worth sharing from across the community.",
    opinion_column: "A fresh perspective on life in the Isle of Man.",
    sports: "The latest from Manx sport.",
    history_heritage: "Looking back at a piece of Isle of Man heritage.",
    community: "News from around the Isle of Man community.",
  };

  const igEngagement = isSerious
    ? ""
    : params.category === "opinion_column"
      ? "\n\nWhat is your view on this?"
      : "\n\nWhat are your thoughts on this?";

  const ttLead = isSerious
    ? `Important Isle of Man update: ${bodyContext}`
    : `Here's what's happening on the Isle of Man: ${bodyContext}\n\nHave your say in the comments.`;

  const instagram_caption = sanitizePublicCopy(
    `${igHookMap[params.category]}\n\n${bodyContext}${igEngagement}\n\n${cta}`,
    { includeWebsiteCta: true, ctaText: cta }
  );

  const tiktok_caption = sanitizePublicCopy(
    `${ttLead}\n\nMore at insidetheiom.com`,
    { includeWebsiteCta: true, ctaText: "More at insidetheiom.com" }
  );

  const topicTagMap: Record<StoryCategory, string> = {
    events: "#IsleOfManEvents",
    sports: "#ManxSport",
    local_business: "#ManxBusiness",
    politics_government: "#Tynwald",
    history_heritage: "#ManxHeritage",
    tourism_places: "#VisitIsleOfMan",
    public_safety: "#IsleOfManSafety",
    breaking_news: "#ManxNews",
    human_interest: "#ManxCommunity",
    opinion_column: "#ManxLife",
    community: "#ManxCommunity",
  };
  const topicTag = topicTagMap[params.category] || "#ManxNews";

  return {
    social_headline,
    graphic_supporting_text,
    instagram_caption,
    tiktok_caption,
    primary_keyword: "Isle of Man news",
    secondary_keywords: ["InsideTheIOM", params.category.replace(/_/g, " ")],
    instagram_hashtags: normalizeHashtags([topicTag], { max: 5 }),
    tiktok_hashtags: normalizeHashtags([topicTag], { max: 4 }),
    story_category: params.category,
    editorial_reason: "Prepared from verified source summary using British English editorial rules.",
    relevance_score: 70,
    decision: "APPROVE",
  };
}

export async function generateEditorialContent(params: {
  title: string;
  summary: string;
  location?: string;
  categoryHint?: string;
}): Promise<EditorialContentOutput> {
  const category = inferStoryCategory(params.title, params.summary);
  const template_choice: "breaking" | "general" | "text-first" =
    category === "breaking_news" || category === "public_safety"
      ? "breaking"
      : category === "opinion_column" || category === "human_interest"
        ? "text-first"
        : "general";

  let provider_used: AiProviderUsed | "Editorial Fallback" = "Editorial Fallback";
  let draft = buildDeterministicEditorialFallback({
    title: params.title,
    summary: params.summary,
    category,
  });

  let regenerated = false;
  const hasAiKey = Boolean(
    process.env.GROQ_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim()
  );

  if (hasAiKey) {
    let retryFeedback: string[] | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const prompt = buildEditorialPrompt({
        title: params.title,
        summary: params.summary,
        category,
        location: params.location,
        retryFeedback,
      });

      const ai = await generateStructuredAiJson<{
        social_headline?: string;
        graphic_supporting_text?: string;
        instagram_caption?: string;
        tiktok_caption?: string;
        primary_keyword?: string;
        secondary_keywords?: string[];
        instagram_hashtags?: string[];
        tiktok_hashtags?: string[];
        story_category?: StoryCategory;
        editorial_reason?: string;
        relevance_score?: number;
        decision?: "APPROVE" | "REVIEW" | "REJECT";
      }>(prompt);

      if (!ai.ok || !ai.data) break;

      provider_used = ai.provider;
      const d = ai.data;
      const cta = selectCtaForCategory(d.story_category || category);

      const candidate: Omit<
        EditorialContentOutput,
        "quality_check" | "regenerated" | "provider_used" | "template_choice"
      > = {
        social_headline: sanitizeGraphicText(d.social_headline || draft.social_headline).slice(0, 110),
        graphic_supporting_text: sanitizeGraphicText(d.graphic_supporting_text || "").slice(0, 160),
        instagram_caption: sanitizePublicCopy(d.instagram_caption || draft.instagram_caption, {
          includeWebsiteCta: true,
          ctaText: cta,
        }),
        tiktok_caption: sanitizePublicCopy(d.tiktok_caption || draft.tiktok_caption, {
          includeWebsiteCta: true,
          ctaText: "More from the Isle of Man at insidetheiom.com",
        }),
        primary_keyword: String(d.primary_keyword || "Isle of Man news").trim(),
        secondary_keywords: Array.isArray(d.secondary_keywords)
          ? d.secondary_keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 5)
          : draft.secondary_keywords,
        instagram_hashtags: normalizeHashtags(
          Array.isArray(d.instagram_hashtags) ? d.instagram_hashtags : [],
          { max: 6 }
        ),
        tiktok_hashtags: normalizeHashtags(
          Array.isArray(d.tiktok_hashtags) ? d.tiktok_hashtags : [],
          { max: 5 }
        ),
        story_category: d.story_category || category,
        editorial_reason: String(d.editorial_reason || draft.editorial_reason).trim(),
        relevance_score: Math.max(0, Math.min(100, Number(d.relevance_score ?? 75))),
        decision: d.decision || "APPROVE",
      };

      const qc = runEditorialQualityCheck(candidate, params.title);
      draft = candidate;

      if (qc.passed || attempt === 1) {
        return {
          ...draft,
          template_choice,
          provider_used,
          quality_check: qc,
          regenerated,
        };
      }

      // Trigger targeted regeneration for repetition / quality failures
      retryFeedback = qc.failures;
      regenerated = true;
    }
  }

  const finalQc = runEditorialQualityCheck(draft, params.title);
  return {
    ...draft,
    template_choice,
    provider_used,
    quality_check: finalQc,
    regenerated,
  };
}
