# InsideTheIOM Studio — Full End-to-End Automated Post Test Report

**Test Date:** 29 November 2026  
**Environment:** `https://iomsocialpost.vercel.app/automation`  
**Total Processing Time:** **16.23s**  
**Publishing Mode Used:** **Safe Test Mode** (Buffer Draft created; zero public posts published)

---

## 1. Real News Story Discovered & Processed

- **Headline:** `A forgotten Manx murder and the story behind it`
- **Source:** `Isle of Man Today` (live RSS feed `https://www.iomtoday.co.im/rss`)
- **Relevance Score:** `75 / 100`
- **Location:** `Isle of Man`
- **Fact-Check Status:** `PARTIALLY_VERIFIED`
- **Quality Gate:** `PASS`

---

## 2. Step-by-Step Execution Results (12 / 12 Passed)

| Step | Status | Duration | Observed Output |
| --- | --- | --- | --- |
| 1. Discover News (RSS) | **PASSED** | `5351 ms` | `Isle of Man Today` |
| 2. Analyse Story | **PASSED** | `12 ms` | `Score 75/100 · Isle of Man` |
| 3. AI Processing (IG & TikTok) | **PASSED** | `367 ms` | `Provider: Statistical Engine` |
| 4. SEO & Hashtags | **PASSED** | `8 ms` | `8 hashtags` |
| 5. Image Discovery | **PASSED** | `326 ms` | `Original Article (original_article)` |
| 6. Image Verification | **PASSED** | `15 ms` | `Licence: ARTICLE_ORIGINAL` |
| 7. Graphic Generation (1080×1350) | **PASSED** | `1798 ms` | `Template: general` |
| 8. Graphic Export (PNG) | **PASSED** | `25 ms` | `1080×1350 PNG (1492 KB)` |
| 9. Quality Control | **PASSED** | `3943 ms` | `Gate: PASS` |
| 10. Post Preparation | **PASSED** | `10 ms` | `Post ffbff1c7-b59e-4e14-bc6c-bd56999b9297 (NEEDS_REVIEW)` |
| 11. Google Sheets Save | **PASSED** | `10 ms` | `Saved to SOCIAL_POSTS & AUTOMATION_LOGS` |
| 12. Buffer Safe Validation (Draft) | **PASSED** | `705 ms` | `Safe Draft ID: 6b0bd9b016ff01c0e5099130 (@insidetheiom)` |

---

## 3. Generated Content & Assets

### Instagram Caption
> A forgotten Manx murder and the story behind it
>
> ‘I wanted to understand the woman who had lived for more than fifty years before that happened.’
>
> What are your thoughts on this local update?
>
> Read more at https://insidetheiom.com

### TikTok Caption
> A forgotten Manx murder and the story behind it — ‘I wanted to understand the woman who had lived for more than fifty years before that happened.’
>
> Read more at https://insidetheiom.com

### Image, Graphic & Persistence
- **Image Source & Licence:** `Original Article` (`original_article`, `ARTICLE_ORIGINAL`)
- **Exported PNG:** `1080 × 1350 px` (`1492 KB`)
- **Google Sheets Record:** `SOCIAL_POSTS` post ID `ffbff1c7-b59e-4e14-bc6c-bd56999b9297` (`NEEDS_REVIEW`) + `AUTOMATION_LOGS` entry
- **Buffer Safe Draft ID:** `6b0bd9b016ff01c0e5099130` (`@insidetheiom`, `saveToDraft: true`)
- **Browser Evidence Screenshot:** `browser_evidence/c3fa2d74-5de3-417d-9f62-0341d85bc04f/final_step_16.png`

---

## 4. Failure Recovery Suite Results (5 / 5 Passed)

| Scenario | Result |
| --- | --- |
| Image search handles inaccessible original image without crashing | **PASS** |
| AI fallback & sanitizer enforce InsideTheIOM CTA safely | **PASS** |
| Quality Gate blocks unapproved / publisher-leaking / no-media post | **PASS** |
| Buffer error handled gracefully without throwing | **PASS** |
| Duplicate concurrent run blocked by persistent lock | **PASS** |

---

## 5. Notes on Live Test Mode

- **Live Test Mode** is implemented in [E2ETestModal.tsx](src/components/automation/E2ETestModal.tsx) and `/api/automation/e2e-test`, requiring an explicit checkbox confirmation (`explicitConfirmation: true`) and single-platform selection (`instagram` or `tiktok`) before calling Buffer `shareNow`.
- As instructed, Live Test Mode was **not** triggered during automated testing so zero public posts were published.
