# INSIDETHEIOM STUDIO — SYSTEM FAILURE DIAGNOSTIC REPORT

**Date:** 2026-11-30  
**Production URL:** `https://iomsocialpost.vercel.app`  
**Scope:** End-to-end investigation of Problems 1–8 across Next.js, Vercel Cron, Google Apps Script, Google Sheets, Buffer, Supabase Storage, RSS feeds, and AI providers.  
**Safety Compliance:** Read-only diagnostic — no production posts published, no Sheets records deleted, no schedules modified.

---

## A. Executive Summary

InsideTheIOM Studio is **not production-ready for hands-off automated publishing**. While individual UI pages, authentication, Buffer channel connections, and Supabase Storage uploads work in isolation, **four core pipeline breaks** prevent scheduled posts, manual posts, and automatic news discovery from working end-to-end:

1. **Scheduled Posts Never Reach Buffer (Problem 1):** Clicking "Add to Queue" in the dashboard only writes a row to the Google Sheets `QUEUE` tab (`status = SCHEDULED`, `platform_post_id = ""`). It **never** submits the post to Buffer. All 3 November 29 posts (`68af1338`, `176359c1`, `a7c622a7`) have empty `platform_post_id` and empty `graphic_url` in Sheets, and zero matching posts exist in Buffer. Additionally, `SETTINGS.publishing_enabled` is `false` and the browser converts `datetime-local` using the user's local timezone (`UTC+5`) instead of `Europe/Isle_of_Man`.
2. **Manual Posts Cannot Upload/Attach Graphics Directly (Problem 2):** The Social Posts editor cannot create a standalone post without linking an existing `NEWS` row, has no Media Library picker, and its file upload input only sets a temporary in-memory `uploadedPhotoDataUrl` background for Canvas rendering — it never uploads to Supabase or attaches an image when saving a draft.
3. **Automatic News Discovery Discards Discovered Stories (Problem 3 & 4):** Vercel Cron **is** running daily (`2026-11-29T08:59:17Z`, `2026-11-30T08:59:19Z`), and finds 25–27 new stories per run. However, `runAutomation()` in `src/lib/automationEngine.ts` only counts `newCount++` in memory and **never saves discovered stories to the `NEWS` tab** in Google Sheets. Downstream `post_preparation` then sees 0 eligible stories (`drafts=0`, `sched=0`). Furthermore, 5 of the 8 RSS URLs in `SOURCES` are failing (HTTP 403/404 or SSL mismatch).
4. **Automation Never Generates Branded Graphics; E2E Test Sends Raw Photo First (Problem 8):** `runAutomation()` increments `graphicsGenerated++` without rendering or uploading any PNG, leaving `SOCIAL_POSTS.graphic_url` blank. Meanwhile, `E2ETestModal.tsx` passes `selImg.originalUrl` (the raw background photograph) to `quality_and_save_post` before uploading the rendered PNG, and `StudioGraphicsApi.gs` has not yet been redeployed with `save_media_record` / `delete_media_record`, causing `sheetsSaved=false` on Supabase uploads.

---

## B. Root Causes (Problems 1–8)

### Problem 1 — Scheduled Posts Are Not Publishing (Nov 29, 2026 Posts)

- **What is broken:** All 3 posts scheduled for Nov 29, 2026 (`68af1338-3220-4e89-b762-a9799ebdfc76` TikTok, `176359c1-c736-4ae9-8c28-c85dc7ca2601` TikTok, `a7c622a7-70cc-413c-8929-a1ab52c6ad6d` Instagram) show `status = SCHEDULED` in Google Sheets `QUEUE` and `SOCIAL_POSTS`, yet none were published and none exist in Buffer.
- **Why it is broken (4 compounding causes):**
  1. **Scheduling only writes to Sheets, not Buffer:** `QueueView.tsx` → `StudioContext.enqueueApprovedPost()` → `POST /api/studio/queue` → Apps Script `handleEnqueuePost_()` only appends a row to `QUEUE` with `status = SCHEDULED` and empty `platform_post_id`. Nothing automatically dispatches `QUEUE` rows to Buffer. Buffer submission only happens if the user manually clicks **"Send to Buffer"** in the Queue UI (`PublishConfirmationModal`).
  2. **Missing `graphic_url`:** All 3 Nov 29 posts in `SOCIAL_POSTS` have `graphic_url = ""`. Even if `automationEngine.ts` (`queue_management`) ran, line 596 filters `Boolean(p.graphicUrl)` and skips them.
  3. **Publishing flags disabled in Sheets `SETTINGS`:** `publishing_enabled = false`, `instagram_enabled = false`, `tiktok_enabled = false`.
  4. **Timezone mismatch:** `LOGS` shows the user queued `68af1338` for `2026-11-29T13:00` and `176359c1`/`a7c622a7` for `2026-11-29T15:00`. `QUEUE` stored `2026-11-29T08:00:00.000Z` and `2026-11-29T10:00:00.000Z` — i.e., `UTC+5` (the user's browser local timezone via `new Date(...).toISOString()`), **not** `Europe/Isle_of_Man` (`UTC+0` in November). Additionally, Buffer's own channels (`insideiom`, `insidetheiom`) currently have `timezone: "Asia/Karachi"` in Buffer.
- **Where it is broken:**
  - `src/context/StudioContext.tsx` (`enqueueApprovedPost`)
  - `src/app/api/studio/queue/route.ts`
  - `src/components/queue/QueueView.tsx`
  - `src/lib/automationEngine.ts` (lines 585–695)
- **Live Evidence:**
  - `QUEUE` rows: `c7ac3bea...` (`sched=2026-11-29T08:00:00.000Z`, `bufId=""`, `pub=""`, `err=""`), `ce787d4b...` (`sched=2026-11-29T10:00:00.000Z`, `bufId=""`), `7ad9c9ee...` (`sched=2026-11-29T10:00:00.000Z`, `bufId=""`).
  - Buffer GraphQL `posts` query: 0 scheduled posts for Nov 29 (only E2E test posts from Nov 29 08:02–08:07Z exist).
- **Recoverability:** Yes — all 3 posts can be safely recovered without duplicates by: (1) attaching a 1080×1350 branded PNG (`graphic_url`) via Supabase, (2) updating their `QUEUE` scheduled time to a future `Europe/Isle_of_Man` slot, and (3) submitting each once via **"Send to Buffer"** (only when `platform_post_id` is empty).

---

### Problem 2 — Cannot Upload Graphics to Manually Created Posts

- **What is broken:** Users cannot create standalone manual posts, upload a graphic file directly to a post, or select an existing graphic from Media Library.
- **Why it is broken:**
  1. `SocialPostsView.tsx` line 251 (`handleSaveDraft`) requires `const articleId = activePost?.storyId || selectedArticleId; if (!articleId) return;` — there is no standalone manual post creation flow.
  2. `handleGraphicFileUpload` (lines 299–309) only calls `FileReader.readAsDataURL()` into local React state (`uploadedPhotoDataUrl`) as a Canvas background. It never uploads to `/api/studio/media/upload` (Supabase) and never persists across page refreshes.
  3. `handleSaveDraft` does not send `graphic_url` to `/api/studio/posts`, and `handleUpdatePost_` in `StudioGraphicsApi.gs` only updates `headline`, `caption`, `hashtags`, `supporting_text`, and `status` (not `graphic_url`).
  4. `SocialPostsView.tsx` has no Media Library selector modal/drawer.
- **Where it is broken:** `src/components/social-posts/SocialPostsView.tsx`, `src/app/api/studio/posts/route.ts`, `apps-script/StudioGraphicsApi.gs` (`handleUpdatePost_`).

---

### Problem 3 — Automatic News Discovery Is Not Producing New Posts

- **What is broken:** RSS discovery runs and reports 25–27 discovered items, yet `NEWS` remains stuck at 15 rows (from Nov 26) and `draftsGenerated = 0`.
- **Why it is broken:**
  1. **Discovered stories are never saved to Sheets:** In `src/lib/automationEngine.ts` lines 442–459, `runAutomation()` loops through parsed RSS items, increments `newCount++`, and checks `scoreStoryRelevance()`, **but never writes the items to the Google Sheets `NEWS` tab**.
  2. **Stale `NEWS` rows have `relevance_score = 0`:** In `post_preparation` (line 496), `automationEngine.ts` filters `existingNews` (which was fetched before discovery) by `s.relevanceScore >= 65`. Existing unscored `NEWS` rows have score `0` (awaiting `Code.gs` `processSocialNews()`), and already-scored rows already have posts — so `candidateStories` is always `0`.
  3. **5 of 8 RSS feed URLs in `SOURCES` fail live:**

| Source | Configured URL in `SOURCES` | Live Result | Status |
|--------|-----------------------------|-------------|--------|
| BBC Isle of Man | `https://feeds.bbci.co.uk/news/world/europe/isle_of_man/rss.xml` | `HTTP 200` (10 items) | **Working** |
| Manx Radio | `https://www.manxradio.com/news/isle-of-man-news/feed.xml` | `HTTP 200` (200 items) | **Working** |
| Isle of Man Today | `https://www.iomtoday.co.im/news/rss/` | `HTTP 200` (20 items) | **Working** |
| Isle of Man Government | `https://www.gov.im/news/rss/` | `HTTP 404` (local) / `HTTP 403` (Vercel) | **Failing** |
| Gef | `https://gefthemongoose.com/feed/` | `ERR_TLS_CERT_ALTNAME_INVALID` (`gef.im/feed/` returns `404`) | **Failing** |
| 3FM | `https://www.three.fm/news/isle-of-man-news/rss/` | `HTTP 404` | **Failing** |
| Energy FM | `https://www.energyfm.net/cms/news/rss.xml` | `HTTP 404` | **Failing** |
| Isle of Man TT | `https://www.iomttraces.com/feed/` | `HTTP 404` | **Failing** |

  4. **AI Keys Missing Locally & `GEMINI_API_KEY` Missing on Vercel:** `vercel env ls` shows `GROQ_API_KEY` is configured in Vercel Production, **but `GEMINI_API_KEY` is not set in Vercel at all**. Locally, `.env.local` has neither `GEMINI_API_KEY` nor `GROQ_API_KEY`, so local runs fall back to `"Statistical Engine"`. Also, `automationEngine.ts` line 505 calls `buildEditorialCaptions(story)` (pure template/sanitizer), never calling Gemini/Groq!

---

### Problem 4 — Automation & Vercel Cron

- **What is broken:** Vercel Cron executes, but produces `partial` runs with `0` drafts and `0` scheduled posts.
- **Evidence & Findings:**
  - `vercel.json` is valid: `{"crons": [{"path": "/api/cron/automation", "schedule": "0 8 * * *"}]}`.
  - `CRON_SECRET` is configured in Vercel Production and validated in `src/app/api/cron/automation/route.ts`.
  - **Cron IS firing on Vercel Hobby:** `AUTOMATION_JOBS` proves two Cron executions completed:
    - `exec_1795942757344 | all_pipeline | cron | COMPLETED | 2026-11-29T08:59:17.344Z`
    - `exec_1796029159873 | all_pipeline | cron | COMPLETED | 2026-11-30T08:59:19.873Z`
    *(Note: ~59 minute delay from `08:00 UTC` is normal on Vercel Hobby plan, which allows ±1 hour jitter.)*
  - **Why it produces nothing:** Because of Problem 3 (`automationEngine.ts` not persisting discovered RSS items to `NEWS` and not generating graphics) + `SETTINGS.publishing_enabled = false`.
  - **Apps Script Web App:** `APPS_SCRIPT_URL` & `APPS_SCRIPT_SECRET` work (`action=all` and `action=automation_state` both return HTTP 200 JSON). However, `StudioGraphicsApi.gs` has **not yet been redeployed** with the new `save_media_record` / `delete_media_record` handlers, so `MEDIA` writes currently return `"Unsupported POST action: save_media_record"`.

---

### Problem 5 — Google Sheets Configuration & Triggers

1. **Does Vercel Cron already trigger automation?** **Yes** — once daily at `08:00 UTC` (observed firing at `08:59 UTC` on Nov 29 & Nov 30).
2. **Does Apps Script have required time-driven triggers?** The legacy `Code.gs` pipeline (`runDiscovery` / `processSocialNews`) was originally designed for Apps Script triggers, which you have never configured.
3. **Would adding Apps Script triggers create duplicate runs?** **Yes**, if both Vercel Cron and Apps Script `Code.gs` run RSS discovery/drafting independently without sharing the same `NEWS` persistence path, they could race — though `Code.gs` deduplicates by URL.
4. **Should RSS discovery & AI processing run through Vercel or Apps Script?** **Vercel Cron** should be the single orchestrator (via `/api/cron/automation` → `automationEngine.ts`), with `automationEngine.ts` fixed to persist discovered `NEWS` rows to Google Sheets via Apps Script so `Code.gs` triggers are **not required**.
5. **No manual Google Sheets triggers are needed** once `automationEngine.ts` persists discovered stories to `NEWS`. (If you want `Code.gs` to score existing `NEW` rows as a one-off, you can run `processSocialNews` manually once, or fix `automationEngine.ts` to score & persist directly.)

---

### Problem 6 — Complete Integration Health Check

| Integration | Status | Last Success / Evidence | Most Recent Error / Issue | Location |
|-------------|--------|-------------------------|---------------------------|----------|
| **Vercel Deployment** | **Connected** | `2026-11-30` (`iomsocialpost.vercel.app`) | Hobby Cron runs with ~59m jitter; `GEMINI_API_KEY` missing | Vercel |
| **Google Sheets** | **Connected** | `2026-11-30T08:59Z` (`all` & `automation_state` return JSON) | `MEDIA` tab has 0 rows; `SETTINGS.publishing_enabled=false` | Config / Sheets |
| **Google Apps Script** | **Partially Outdated** | `doGet` & `doPost` respond `200 OK` | Live deployment missing latest `save_media_record` / `delete_media_record` | Apps Script |
| **Buffer** | **Connected** | `insidetheiom` (IG) & `insideiom` (TT) active, automatic scope | Channel timezone set to `Asia/Karachi` instead of `Europe/Isle_of_Man` | Buffer Account |
| **Gemini** | **Misconfigured** | Not tested live | `GEMINI_API_KEY` missing in both Vercel & `.env.local` | Vercel / Env |
| **Groq** | **Configured (Prod only)** | `2026-11-29T06:18Z` in `LOGS` | Missing from `.env.local`; not used by `automationEngine.ts` | Backend / Env |
| **RSS Feeds** | **Partially Failing** | `2026-11-30` (3/8 return HTTP 200) | 5 feeds fail (`gov.im` 403/404, `gefthemongoose.com` SSL error, 3FM/Energy/TT 404) | External / `SOURCES` |
| **Image Discovery** | **Working (with bug)** | `2026-11-30` (`848ms`, `original_article`) | HTML `&amp;` in RSS image URLs not unescaped (`&amp;auto=webp`) | Backend |
| **Graphics Generation** | **Working (UI) / Missing (Cron)** | `1080×1350` PNG renders in browser Canvas | Server-side Cron (`automationEngine.ts`) never generates PNGs | Backend |
| **Supabase Storage** | **Connected** | `2026-11-30` live upload/fetch/delete `1080×1350` PNG (`200 OK`) | `MEDIA` sheet sync failed until Apps Script is redeployed | Apps Script |
| **Google Drive** | **Unavailable — Not configured** | Preserved intentionally | Expected (`Unavailable — Not configured`) | Config |
| **Analytics** | **Connected** | Refreshes in `automationEngine.ts` | None | Backend |

---

### Problem 7 — Safe 1-Story Diagnostic Test Results

Executed locally against production build (`http://localhost:3099`, no public publishing, no duplicate Sheets writes):

- **Step 1–2 (RSS Discovery + Scoring):** `PASS` (`6658ms`) — Fetched Isle of Man Today: *"David Cretney column: Showing great musical taste at a young age!"*, score `45/100`.
- **Step 3–4 (AI & SEO):** `PASS (Fallback)` (`7ms`) — Used `Statistical Engine` because `GEMINI_API_KEY` and `GROQ_API_KEY` are absent from `.env.local`.
- **Step 5–6 (Image Discovery & Verification):** `PASS` (`848ms`) — Selected `original_article` (`Gerry_and_the_Pacemakers_group_photo_1964.jpeg`), though URL contained unescaped `&amp;`.
- **Supabase 1080×1350 Storage Test (prior run):** `PASS` — Uploaded real `1080×1350` PNG (`7,345` bytes) to `insidetheiom-media`, verified public Buffer fetch (`HTTP 200`, `image/png`, `1080x1350`), listed in Media Library, and deleted cleanly. `sheetsSaved=false` because Apps Script needs redeployment.

---

### Problem 8 — Background Photo vs. Finished Graphic Trace

Tracing the image through all 12 stages reveals **two places** where the background photo replaces or blocks the finished graphic:

1. **In Scheduled Automation (`src/lib/automationEngine.ts` lines 509–555):**
   - `runAutomation()` calls `autoSelectArticleImage()` (discovers background photo), then calls `upsert_post_for_article` **without rendering a 1080×1350 graphic or uploading anything to Supabase**, and falsely increments `graphicsGenerated++`. As a result, `SOCIAL_POSTS.graphic_url` is `""` for every automated post.
2. **In 1-Story E2E Test (`src/components/automation/E2ETestModal.tsx` lines 195–260):**
   - Line 195 renders the finished 1080×1350 PNG (`rendered.dataUrl`) with headline, supporting text, and InsideTheIOM branding.
   - **Bug at Line 233:** `quality_and_save_post` sends `graphicUrl: selImg.originalUrl` (the raw background photo!) as the initial post record before `/api/studio/save-graphic` uploads `rendered.dataUrl`. If `/api/studio/save-graphic` fails or `update_post_graphic` is not deployed in Apps Script, `SOCIAL_POSTS` retains the raw background photo or empty `graphic_url`.
   - **Standardization needed:** `SOCIAL_POSTS.graphic_url` must ONLY ever store the **final rendered 1080×1350 PNG URL from Supabase** (`https://uwchnvmkeqgawnfyenrb.supabase.co/storage/v1/object/public/insidetheiom-media/graphics/...`), never the raw `originalUrl` or `NEWS.image_url`.

---

## C. Failure Classification

| Issue | Classification |
|-------|---------------|
| Queue scheduling writes only to Sheets `QUEUE`, never Buffer | **Backend + Frontend Architecture Bug** |
| `datetime-local` converted using browser local TZ instead of `Europe/Isle_of_Man` | **Frontend Bug** |
| `SocialPostsView` cannot create standalone posts or upload/attach graphics | **Frontend + Apps Script Bug** |
| `automationEngine.ts` discards discovered RSS stories without saving to `NEWS` | **Backend Bug** |
| `automationEngine.ts` fakes `graphicsGenerated++` without rendering/uploading PNGs | **Backend Bug** |
| `E2ETestModal.tsx` sends `selImg.originalUrl` in `quality_and_save_post` | **Frontend Bug** |
| `StudioGraphicsApi.gs` not redeployed with `save_media_record` / `delete_media_record` | **Missing Manual Configuration (Apps Script)** |
| 5 RSS feeds returning 403/404/SSL errors | **External Service / `SOURCES` Sheet Data** |
| `GEMINI_API_KEY` missing in Vercel; `publishing_enabled=false` in `SETTINGS` | **Missing Manual Configuration** |
| Buffer channels set to `Asia/Karachi` instead of `Europe/Isle_of_Man` | **Buffer Account Configuration** |

---

## D. Required Manual Actions (Checklist — Only What Is Missing)

*(Your Vercel deployment, `DASHBOARD_PASSWORD`, `SESSION_SECRET`, `BUFFER_API_KEY`, `CRON_SECRET`, `GROQ_API_KEY`, and Supabase env vars/bucket are already configured — do not repeat those.)*

1. **Google Apps Script:** Paste the latest [StudioGraphicsApi.gs](file:///Users/apple/Main/Clients/Francis%20Joe/InsidetheIOM/Website/Social%20Dash/apps-script/StudioGraphicsApi.gs) and click **Deploy → Manage deployments → Edit → New version → Deploy**.
2. **Buffer Dashboard:** Change timezone for both `@insidetheiom` and `@insideiom` from `Asia/Karachi` to **`Europe/Isle_of_Man`**.
3. **Google Sheets `SETTINGS` tab:** Only when you are ready for live automated publishing, change `publishing_enabled` (and `instagram_enabled` / `tiktok_enabled`) from `FALSE` to `TRUE` (requires your explicit approval).
4. **Google Sheets `SOURCES` tab:** Update or pause the 5 broken RSS URLs (`gov.im`, `gefthemongoose.com`, `three.fm`, `energyfm.net`, `iomttraces.com`).
5. **Vercel Env Vars (Optional):** Add `GEMINI_API_KEY` to Vercel Production if you want Gemini as primary AI (currently only `GROQ_API_KEY` is set).

---

## E. Recommended Fixes (Awaiting Approval Where Noted)

### Low-Risk Bug Fixes (Safe to implement without changing live publishing behaviour)
1. **Fix `SocialPostsView.tsx` + `posts/route.ts` + `StudioGraphicsApi.gs` (Problem 2):**
   - Allow standalone manual post creation (auto-generate `MANUAL_<timestamp>` `article_id` when no news story is selected).
   - Add direct **Upload Graphic (PNG/JPEG)** to Supabase (`/api/studio/media/upload`) and **Select from Media Library** modal in Social Posts, persisting `graphic_url` on save/refresh.
2. **Fix Timezone Conversion in `QueueView.tsx` & `SocialPostsView.tsx` (Problem 1):**
   - Convert `datetime-local` inputs explicitly as `Europe/Isle_of_Man` rather than browser local time.
3. **Fix `E2ETestModal.tsx` & RSS `&amp;` Unescaping (Problem 8):**
   - Decode `&amp;` in RSS image URLs (`image_url.replace(/&amp;/g, "&")`).
   - Do not pass raw `selImg.originalUrl` as `graphicUrl` in `quality_and_save_post`; render and upload the 1080×1350 PNG to Supabase **first**, then save the Supabase URL to `SOCIAL_POSTS.graphic_url` and `MEDIA`, and verify visually before Buffer preview.

### Changes Requiring Your Approval Before Implementation
1. **Auto-dispatching `QUEUE` items & `automationEngine.ts` `NEWS` persistence (Problems 1, 3, 4, 8):**
   - Add `save_discovered_news` action to Apps Script so Vercel Cron actually saves discovered RSS stories to the `NEWS` tab and generates AI captions via Groq/Gemini.
   - Server-side graphic rendering (or queuing for graphic rendering) so automated posts actually get a 1080×1350 branded PNG in Supabase.
   - Automatic Buffer submission from `QUEUE` when `publishing_enabled = true`.

---

## F. Testing Results Summary

- `npx tsc --noEmit`: **PASS**
- `npm run build`: **PASS**
- Live Google Sheets read (`action=all`, `action=automation_state`): **PASS** (revealed empty `platform_post_id` on Nov 29 `QUEUE` rows and `disc=27 drafts=0` Cron logs)
- Live Buffer GraphQL check: **PASS** (channels healthy, 0 Nov 29 posts received)
- Live 8 RSS feed probe: **3 PASS (`200`), 5 FAIL (`403`/`404`/SSL)**
- Live Supabase 1080×1350 PNG upload/fetch/list/delete: **PASS** (`sheetsSaved=false` pending Apps Script redeploy)
- Safe 1-story diagnostic (steps 1–6): **PASS** (`Statistical Engine` locally)

---

## G. Overall Verdict

**Status: NOT PRODUCTION-READY for unattended automation or scheduled publishing.**  
Manual UI flows (Login, Graphics Studio PNG export, Supabase Media Library, and direct Buffer single-post submission) work, **but** scheduled queueing, manual post graphic attachment, RSS-to-Sheets persistence, and server-side graphic generation are broken at the integration boundaries listed above. Fix the low-risk UI/upload bugs and approve the `automationEngine.ts` + Apps Script `NEWS` persistence update to make the full pipeline reliable.
