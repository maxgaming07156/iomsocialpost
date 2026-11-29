# InsideTheIOM Studio

Editorial social media management, newsroom discovery, graphics generation, and Buffer publishing platform for **InsideTheIOM** (`https://insidetheiom.com`).

## Tech Stack

- **Framework**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4
- **Backend / Database**: Google Sheets + Google Apps Script (`Code.gs`, `StudioApi.gs`, `StudioGraphicsApi.gs`)
- **Media Storage**: Google Drive (via Apps Script) + `/api/studio/media/[fileId]` public binary proxy
- **Publishing & Analytics**: Buffer GraphQL API (`https://api.buffer.com`) for Instagram & TikTok
- **AI Providers**: Gemini (primary) & Groq (fallback), with deterministic Statistical Engine fallback
- **Hosting & Cron**: Vercel (with daily Hobby-compatible Cron at `0 8 * * *` UTC)

## Local Development

```bash
npm install
cp .env.example .env.local
# Fill in required server-side variables in .env.local
npm run dev
```

## Environment Variables Checklist

### Required (Production & Live Mode)

| Variable | Purpose |
| --- | --- |
| `APPS_SCRIPT_URL` | Deployed Google Apps Script Web App `/exec` URL |
| `APPS_SCRIPT_SECRET` | Shared secret matching `STUDIO_API_SECRET` in Apps Script Properties |
| `BUFFER_API_KEY` | Buffer GraphQL API key (Buffer → Settings → API) |
| `STUDIO_TOKEN_ENCRYPTION_KEY` | 64-hex-char AES-256-GCM key for server-side cookies |
| `CRON_SECRET` | Bearer token protecting `/api/cron/automation` |

### Optional

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Primary AI key for Content Intelligence & Research Assistant |
| `GROQ_API_KEY` | Fallback AI key if Gemini is unavailable |
| `PEXELS_API_KEY` | Optional Pexels fallback in automatic image search |
| `NEXT_PUBLIC_SITE_URL` | Canonical production origin (`https://iomsocialpost.vercel.app`) |

## Google Apps Script & Sheets Setup

1. Keep `Code.gs` intact in your Google Apps Script project.
2. Add/update `apps-script/StudioApi.gs` (`doGet`) and `apps-script/StudioGraphicsApi.gs` (`doPost`).
3. Ensure `appsscript.json` includes `oauthScopes` with `spreadsheets`, `drive`, and `script.external_request`.
4. Run `authorizeStudioDrive` once to grant Drive permissions.
5. Deploy via **Deploy → Manage deployments → Edit → Version: New version → Deploy** (Execute as: **Me**, Who has access: **Anyone**).

### Google Sheets Tabs

- Core: `SOURCES`, `NEWS`, `SOCIAL_POSTS`, `MEDIA`, `QUEUE`, `SETTINGS`, `LOGS`
- Phase 7–10 (created idempotently on first write): `ANALYTICS_SNAPSHOTS`, `AUTOMATION_SETTINGS`, `AUTOMATION_LOGS`, `AUTOMATION_JOBS`, `CONTENT_INSIGHTS`, `STORY_GROUPS`, `STORY_DEVELOPMENTS`, `TREND_INSIGHTS`, `EVENTS`, `SOURCE_MONITORING`, `STORY_OPPORTUNITIES`

## Vercel Deployment & Cron

- `vercel.json` schedules `/api/cron/automation` daily at `0 8 * * *` UTC.
- Protected by `Authorization: Bearer <CRON_SECRET>`.
- On Sundays, the cron also generates and persists a Weekly AI Strategy Report to `CONTENT_INSIGHTS`.

## Backup & Recovery

- **Download Backup**: Go to **Settings → Google Sheets Backup Export** (or `GET /api/studio/backup`) to download a full JSON snapshot of all tabs.
- **Google Sheets Version History**: Google Sheets also retains automatic revision history under **File → Version history** for zero-cost point-in-time recovery.
- **Restore**: Re-import any rows from the downloaded JSON backup into the corresponding Google Sheet tab without overwriting unrelated tabs.

## Common Errors & Fixes

- **`DriveApp.Folder.createFile` permission error**: Add `oauthScopes` (including `https://www.googleapis.com/auth/drive`) to `appsscript.json`, run `authorizeStudioDrive`, and deploy a **New version** of the Web App.
- **`Buffer Pre-Publishing Quality Gate BLOCKED`**: Check that the post is `APPROVED`, has a saved graphic URL, and contains no external publisher names or external URLs.
- **Automation skipped**: Ensure **Master Automation** is switched **ON** in `/automation`.
