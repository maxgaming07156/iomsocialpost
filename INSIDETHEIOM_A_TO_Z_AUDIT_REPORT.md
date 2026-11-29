# InsideTheIOM Studio — Complete A–Z System Audit Report

**Audit Date:** 29 November 2026  
**Target Environment:** `https://iomsocialpost.vercel.app` (Next.js 15 + Google Apps Script / Sheets + Buffer GraphQL API)  
**Build Verification:** `npx tsc --noEmit` & `npm run build` exited `0` (all 34 routes compiled).

---

## A. Overall Result

**Status: READY WITH LIMITATIONS**

Core workflows (Google Sheets live sync, Buffer GraphQL connection & safe draft creation, Analytics over 41 real published posts, Automation persistence, Quality Control gates, and 1080×1350 PNG export for Templates A, B, and C) are verified and working. Two non-blocking limitations remain for you to finish:
1. **Groq / Gemini LLM Key in Vercel Production**: `/api/intelligence` reported `GEMINI_API_KEY / GROQ_API_KEY not configured on Next.js server` (likely added to Vercel without a subsequent Redeploy, or scoped only to Preview). Statistical Engine fallback is active and working cleanly.
2. **Several Default RSS Feed URLs**: 5 of the 8 default RSS candidate URLs return HTTP 403/404 or timeout when fetched from Vercel, while `Isle of Man Today` (`200`) and Google Apps Script `Code.gs` ingestion (`15` live `NEWS` rows) work cleanly.

---

## B. Feature-by-Feature Results

| Feature | Status | Actual Test Performed & Evidence |
| --- | --- | --- |
| **Overview Dashboard (`/`)** | **PASS** | HTTP `200`, displays live counts (`15` stories, `12` posts, `1` queued) and Buffer Provider strip (`CONNECTED`). |
| **Newsroom & Trend Discovery (`/newsroom`)** | **PASS** | HTTP `200`, rendered 15 live `NEWS` stories; `/api/newsroom/intelligence` returned `15` groups, `2` developing, `5` trends, `4` events, `2` opportunities, `8` sources. |
| **Social Posts & Approval (`/social-posts`)** | **PASS** | HTTP `200`, 12 live `SOCIAL_POSTS` loaded; unapproved `DRAFT` blocked (`400`) from Buffer. |
| **Graphics Studio (`/graphics-studio`)** | **PASS** | Browser-verified: Templates A, B, and C rendered with `1080×1350` PNG generation and `2.0 MB` PNG download (`0` console errors). |
| **Image Discovery (`/api/studio/images/auto-select`)** | **PARTIALLY WORKING (Fixed)** | Tested 10 real `NEWS` stories: 5 used `original_article` (`iomtoday`), 3 used `online_subject` (Wikimedia), 2 failed `contextual_fallback` (`502` on `"Isle of Man Douglas harbour landscape"`). Fixed fallback query to `"Douglas Isle of Man"`. |
| **Publishing Queue (`/queue`)** | **PASS** | HTTP `200`, Buffer `Send via Buffer` modal + `Cancel in Buffer` wired; Pre-Publish Quality Gate enforced. |
| **Publishing Calendar (`/calendar`)** | **PASS** | HTTP `200`, `Europe/Isle_of_Man` timezone configured. |
| **Media Library (`/media-library`)** | **PASS** | HTTP `200`, 0 manual entries required for automatic discovery. |
| **Analytics (`/analytics`)** | **PASS** | `/api/analytics?range=90d` returned `41` real published posts (`20` IG, `21` TT), `2,221` views, `1,973` reach, `26` engagement; `Impressions` & `Follower Growth` honestly marked `Unavailable`. |
| **Content Intelligence (`/intelligence`)** | **PASS (Statistical Fallback)** | Analysed `41` posts, `6` recommendations, `11` content gaps; awaits Vercel redeploy/scope check for `GROQ_API_KEY`. |
| **Quality Control (`/quality-control`)** | **PASS** | Audited `32` checks (`17` passed, `12` critical blocked due to missing saved graphics, `3` warnings); Pre-Publish Gate blocked external publisher mention (`422`) and duplicate submission (`409`). |
| **Automation (`/automation`)** | **PASS** | `Master Automation: ON`, `persistence: "google_sheets"`, `1` activity log, `2` job records persisted in Sheets. |
| **Settings & Backup (`/settings`, `/api/studio/backup`)** | **PASS** | Buffer status `CONNECTED`; `/api/studio/backup` exported `71` `ANALYTICS_SNAPSHOTS` + `AUTOMATION_SETTINGS`. |
| **Vercel Cron (`/api/cron/automation`)** | **PASS (Auth Verified)** | Unauthenticated request returned HTTP `401` (`Unauthorized cron invocation.`). |

---

## C. Graphics Report (Templates A, B, and C)

Verified live in Chrome on `https://iomsocialpost.vercel.app/graphics-studio`:
- **Template A (`Breaking News (Signature)`)**: Circular InsideTheIOM seal, date, full-bleed photo, dark gradient, slanted red/white `BREAKING | NEWS` badge, headline, truncated supporting text, `insidetheiom.com` pill, credit. No overflow.
- **Template B (`Editorial Spotlight`)**: Circular seal, category tag, full-bleed photo, centered headline with red keyword highlight, supporting text, `insidetheiom.com` pill, credit. No overflow.
- **Template C (`Feature Story Card`)**: Header lockup, date, full-bleed photo, red accent rule, left-aligned headline & supporting text, `insidetheiom.com` pill, credit. No overflow.
- **Export**: Generated `1080 × 1350 px` PNG and downloaded `insidetheiom-59f6436d-6688-47d9-9914-4aaf11ac99c1-instagram-1080x1350.png` (`2.0 MB`, zero console errors).

---

## D. Automation Report

- **Persistence**: Verified `google_sheets` mode active (`persistenceWarning: null`), `AUTOMATION_SETTINGS`, `AUTOMATION_LOGS`, and `AUTOMATION_JOBS` persisted across requests.
- **Execution**: `Full Automation Pipeline` discovered `25` stories and refreshed `22` Buffer 30d posts.
- **Approval Guard**: `0` unapproved drafts were scheduled (`NEEDS_REVIEW` only).

---

## E. Integration Report

- **Google Sheets & Apps Script**: `ok: true` (`15` `NEWS`, `12` `SOCIAL_POSTS`, `1` `QUEUE`, `71` `ANALYTICS_SNAPSHOTS`).
- **Buffer**: `CONNECTED` (`My organization`, `@insidetheiom` IG `automatic`, `@insideiom` TikTok `automatic`). Safe IG draft created (`6b0bd6f31a50ad4050a2ae6e`) and deleted immediately.
- **Groq / Gemini**: `Statistical Engine` active on Vercel (`GROQ_API_KEY` not yet visible to live Vercel runtime).
- **Vercel Cron**: `0 8 * * *` UTC active; rejects unauthorized requests with `401`.

---

## F. Bugs Found & Fixed During This Audit

1. **[CRITICAL — FIXED] Buffer Instagram `createPost` missing required metadata**: Live draft test failed with `Invalid post: Instagram posts require a type (post, story, or reel)`. Fixed in `src/lib/bufferClient.ts`, `src/app/api/buffer/publish/route.ts`, and `src/lib/automationEngine.ts` by sending `metadata: { instagram: { type: "post", shouldShareToFeed: true } }`. Re-tested and verified (`id: 6b0bd6f31a50ad4050a2ae6e`, `status: "draft"`).
2. **[HIGH — FIXED] Contextual image fallback returned 0 results (`502`)**: `"Isle of Man Douglas harbour landscape"` was too narrow for Wikimedia Commons `AND` search on Stories 7 & 9 (`SPC freezes Flexi Fare`, `Fynoderee whiskey`). Fixed default fallback in `src/lib/imageQueryBuilder.ts` to `"Douglas Isle of Man"`.
3. **[MEDIUM — FIXED earlier in session] RSS feed errors leaking to downstream automation cards**: Isolated per-step errors in `src/lib/automationEngine.ts`.
4. **[MEDIUM — OPEN] Story 8 (`Body-worn cameras 'play a vital role' in armed policing`)**: Wikimedia returned a weakly related `"Museum Visual Orientation Signs"` photo when Manx Radio's S3 image failed. Adding `PEXELS_API_KEY` or manual selection in Graphics Studio resolves this.
5. **[LOW — OPEN] 5 of 8 RSS feed URLs**: `IOM Gov` (`403`), `3FM` (`404`), `Energy FM` (`404`), `IOM TT` (`404`), `Gef` (fetch failed) fail on those candidate URLs; `IOM Today` (`200`) and `Code.gs` ingestion work.

---

## G. Manual Actions Required

1. **Redeploy Vercel for `GROQ_API_KEY`**: Ensure `GROQ_API_KEY` is checked for **Production** in Vercel → Settings → Environment Variables, then trigger a **Redeploy** so `/api/intelligence` switches from `Statistical Engine` to `Groq`.
2. **Optional `PEXELS_API_KEY`**: Add a free Pexels API key if/when Pexels re-opens API key issuance for stronger fallback stock photography.
3. **Save Graphics for Existing Drafts**: Your 12 existing `SOCIAL_POSTS` rows currently have empty `graphicUrl`s (which Quality Control rightly flags as `BLOCKED`). Open Graphics Studio and click **Save to Drive & Sheet** for the posts you want to publish.

---

## H. Final Launch Recommendation

**You can start using InsideTheIOM Studio for daily semi-automated publishing immediately** (with **Test Mode OFF** when ready, or **Test Mode ON** for your first live Buffer draft run). Keep the daily 1-minute review step (**Graphics Studio → Save to Drive & Sheet**, then **Social Posts → Approve**) so only verified stories and relevant photographs are scheduled into Buffer.
