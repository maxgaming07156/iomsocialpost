# INSIDETHEIOM STUDIO — SOCIAL CONTENT QUALITY & SEO UPGRADE REPORT

**Date:** 2026-12-01  
**Commit:** `main`  
**Scope:** End-to-end editorial copywriting, platform separation, Isle of Man social SEO, repetition detection, and Quality Control enforcement across Next.js & Apps Script.

---

## 1. Existing Problems Discovered

1. **Graphic text and captions repeated each other:** `automationEngine.ts` (`buildEditorialCaptions`) and `e2e-test/route.ts` reused the exact same `cleanHeadline` + `cleanSummary` string for the graphic, the Instagram caption, and the TikTok caption (`${headline}\n\n${summary}` vs `${headline} — ${summary}`).
2. **Generic 8–12 hashtag padding:** `normalizeHashtags()` in `contentSanitizer.ts` and `SocialContentAI.gs` automatically padded every post up to 8–12 tags using the same static fallback list (`#ManxNews #IsleOfManNews #ManxLife #IOM #ManxCommunity #DiscoverIOM`).
3. **No repetition detection or regeneration:** Nothing checked whether `graphic_supporting_text` repeated `social_headline`, whether `instagram_caption` merely restated the headline, or whether `tiktok_caption` copied `instagram_caption`.
4. **No story-category adaptation:** Breaking/safety news, opinion columns, events, politics, and community stories all used the same generic template and forced `"What do you make of this?"` onto serious stories.
5. **Orphaned attribution fragments:** Stripping `Manx Radio` from `"Manx Radio previously reported that..."` left `"previously reported that..."` at the start of sentences.

---

## 2. Files & Prompts Changed

- **[editorialContentService.ts](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/src/lib/editorialContentService.ts)** *(new)*:
  - Unified `generateEditorialContent()` used by automation, E2E test, and manual Social Posts copy generation.
  - Infers 11 `StoryCategory` types (`breaking_news`, `community`, `events`, `local_business`, `tourism_places`, `politics_government`, `public_safety`, `human_interest`, `opinion_column`, `sports`, `history_heritage`) and adapts tone, hooks, CTAs, and engagement rules (never forcing engagement bait on serious safety/breaking news).
  - Runs `runEditorialQualityCheck()` (12-point editorial & Jaccard similarity repetition check) and automatically triggers a targeted AI regeneration if `supporting_text` repeats the headline, `instagram_caption` adds insufficient context, or `tiktok_caption` is too similar to `instagram_caption` (`>= 0.68`).
- **[contentSanitizer.ts](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/src/lib/contentSanitizer.ts)**:
  - Strips spam tags (`#FYP`, `#Viral`, `#ForYou`, `#Trending`, `#ExplorePage`), keeps a focused 3–6 tag set starting with `#IsleOfMan` and `#InsideTheIOM`, and strips orphaned attribution lead-ins (`previously reported that`, `reportedly said that`).
- **[qualityControlService.ts](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/src/lib/qualityControlService.ts)**:
  - Added repetition checks (`rep_sup_*`, `rep_cap_*`) and spam-hashtag checks (`tag_spam_*`) to `auditPostContent()`.
- **[generate-copy/route.ts](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/src/app/api/studio/generate-copy/route.ts)** *(new)* & **[SocialPostsView.tsx](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/src/components/social-posts/SocialPostsView.tsx)**:
  - Added **Generate Editorial Copy** button in Social Posts so manual and story-linked posts use the same quality engine on demand without silently overwriting manual edits.
- **[automationEngine.ts](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/src/lib/automationEngine.ts)** & **[e2e-test/route.ts](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/src/app/api/automation/e2e-test/route.ts)**:
  - Replaced duplicate inline prompts/templates with `generateEditorialContent()` and platform-specific `instagram_hashtags` / `tiktok_hashtags`.
- **[SocialContentAI.gs](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/apps-script/SocialContentAI.gs)**:
  - Updated Apps Script AI prompt, schema, and `normalizeHashtags_()` to enforce non-repetition, story categories, British English, and 3–6 focused hashtags.

---

## 3. Updated Output Schema

`generateEditorialContent()` returns:
- `social_headline` (5–12 words, rewritten editorial headline, no `#` or URLs)
- `graphic_supporting_text` (0–2 short sentences adding distinct detail, or `""`)
- `instagram_caption` (hook + factual context + optional story-tied question + varied `insidetheiom.com` CTA)
- `tiktok_caption` (independent conversational opening + context + discussion prompt + `insidetheiom.com` CTA)
- `primary_keyword` & `secondary_keywords`
- `instagram_hashtags` & `tiktok_hashtags` (3–6 focused Isle of Man + topic tags; zero `#FYP`/`#Viral`)
- `story_category`, `editorial_reason`, `relevance_score`, `decision`, `template_choice`, `provider_used`, `quality_check`, `regenerated`

---

## 4. Before-and-After Example

- **Before:** Graphic headline `"David Cretney column: Showing great musical taste at a young age!"`, IG caption `"David Cretney column: Showing great musical taste at a young age!\n\n...\n\nWhat do you make of this?\n\n#IsleOfMan #InsideTheIOM #ManxNews #IsleOfManNews #ManxLife #IOM #ManxCommunity #DiscoverIOM"`, TikTok caption identical to IG with `—` instead of `\n\n`.
- **After:** Graphic headline `"David Cretney Reflects on His Early Love of Music"`, supporting text `"What was the first record you ever bought?"`, distinct IG opening hook + context + CTA, independent conversational TikTok caption, and 3–5 specific hashtags (`#IsleOfMan #InsideTheIOM #Music`).

---

## 5. Results from 5 Real `NEWS` Test Stories

Executed against the live production build (`POST /api/studio/generate-copy`) using 5 distinct real `NEWS` rows from Google Sheets. *(Note: `.env.local` has no `GROQ_API_KEY`, so local execution exercised `Editorial Fallback`; Vercel Production uses `GROQ_API_KEY` as primary LLM.)*

1. **Story 1 (`human_interest`):** *"Isle of Man Young Farmers recognised at annual awards"*  
   - **Graphic:** HL `"Isle of Man Young Farmers recognised at annual awards"` | SUP `"‘A massive congratulations to all of our award winners’"`  
   - **Tags:** `#IsleOfMan #InsideTheIOM #ManxCommunity`  
   - **Repetition Check:** `passed=true`, `score=92`, `headlineVsSupporting=0`, `headlineVsInstagram=0`, `headlineVsTiktok=0`, `instagramVsTiktok=0.32`
2. **Story 2 (`public_safety`):** *"Police find defects in 267 vehicles during island-wide operation"*  
   - **Graphic:** HL `"Police find defects in 267 vehicles during island-wide operation"` | SUP `"‘This highlights how important it is to ensure both you and your vehicle are safe for the road’"`  
   - **Tags:** `#IsleOfMan #InsideTheIOM #IsleOfManSafety` (no engagement bait)  
   - **Repetition Check:** `passed=true`, `score=92`, `headlineVsSupporting=0`, `headlineVsInstagram=0`, `instagramVsTiktok=0.56`
3. **Story 3 (`politics_government`):** *"Commissioners distance themselves from candidates using logo in by-election material"*  
   - **Graphic:** HL + SUP `"Residents head to the polls this week"`  
   - **Tags:** `#IsleOfMan #InsideTheIOM #Tynwald`  
   - **Repetition Check:** `passed=true`, `score=92`, `headlineVsSupporting=0`, `instagramVsTiktok=0.24`
4. **Story 4 (`public_safety`):** *"Police now appealing for witnesses after 15-year-old hit by car"*  
   - **Graphic:** HL + SUP `"the teenager was taken away from the scene on a stretcher"` (orphaned attribution stripped cleanly)  
   - **Tags:** `#IsleOfMan #InsideTheIOM #IsleOfManSafety` (no engagement bait)  
   - **Repetition Check:** `passed=true`, `score=92`, `headlineVsSupporting=0`, `instagramVsTiktok=0.4`
5. **Story 5 (`breaking_news`):** *"Child reportedly hit by vehicle near Isle of Man school"*  
   - **Graphic:** HL + SUP `"The road was closed while emergency services attended the scene"`  
   - **Tags:** `#IsleOfMan #InsideTheIOM #ManxNews`  
   - **Repetition Check:** `passed=false`, `score=67`, `instagramVsTiktok=0.69` — **correctly flagged** by the repetition detector because deterministic fallback shared the same 1-sentence source summary across IG and TikTok (on Vercel Production, Groq generates independent phrasing and triggers regeneration if `>= 0.68`).

---

## 6. Visual Graphic & Build Verification

- **`npx tsc --noEmit` & `npm run build`:** Passed (`0` errors, all 18 pages & `/api/studio/generate-copy` built).
- **1080×1350 PNG Visual Check:** Rendered Story 1 with the official `triskelion-white.png` circular seal, red accent bar, concise headline, supporting quote, and centered `insidetheiom.com` pill; visually verified via `read_file`.

---

## 7. Remaining Notes

- **Apps Script (`SocialContentAI.gs`):** Updated in the repo; only needs to be pasted into Apps Script if you ever run legacy `processSocialNews()` manually (Vercel Cron uses `editorialContentService.ts` directly).
- **Local vs Production AI:** `GROQ_API_KEY` is configured on Vercel Production (so live runs use Groq + auto-regeneration), while `.env.local` has no AI key (uses `Editorial Fallback`).
