# ACCESSIFY — Technical Design Integration Guide

This guide explains how to integrate redesigned UI markup/styles generated from Google Stitch back into the existing ACCESSIFY React + Express codebase while keeping **100% of existing API routes, browser speech engines, validation rules, state flows, and accessibility behaviors intact**.

---

## 1. Non-Negotiable Preservation Checklist

Before applying any Stitch output, verify these invariants:
- **Never** import `@google/genai` or place `GEMINI_API_KEY` in `src/`. All Gemini calls live exclusively in `server.ts`.
- **Never** replace real API calls or Web Speech APIs with static placeholder strings or simulated timers.
- **Never** store raw image base64 strings, uploaded PDFs, extracted text, or live caption transcripts in `localStorage`. Only preferences (`accessify_preferences_v1`), activity metadata titles/timestamps (`accessify_activity_meta_v1`), and integer counters (`accessify_usage_counts_v1`) belong in `localStorage`.

---

## 2. File & Component Preservation Matrix

### 2.1 Files to Preserve Unchanged (Core Logic, Backend & State)
| File | Responsibility | Integration Rule |
| :--- | :--- | :--- |
| `server.ts` | Express server, MIME/byte validation, Gemini Interactions API (`gemini-helium`, `store: false`), error mapping, Vite dev/prod serving | **Do not modify.** Endpoints `/api/health`, `/api/analyze-image`, `/api/extract-document`, `/api/assistant` must keep exact request/response contracts. |
| `src/context/AccessibilityContext.tsx` | Persistent preferences, `<html>` theme/scale/font classes, metadata-only activity log, in-memory `activeImageContext` & `activeDocumentContext`, toast/live announcements | **Preserve API & state keys.** Only extend if adding new non-sensitive UI preferences. |
| `src/hooks/useSpeechSynthesis.ts` | Voice discovery, play/pause/resume/stop, speed clamping (`0.5`–`2.0`), `onboundary` word range tracking | **Do not modify.** |
| `src/utils/fileHelpers.ts` | `validateImageFile`, `validateDocumentFile`, `fileToDataUrl`, `urlToDataUrl`, `copyToClipboard`, `downloadTextFile`, `formatRelativeTime` | **Do not modify.** |
| `src/types.ts` | Shared TypeScript interfaces (`PageId`, `ImageAnalysisResult`, `ActiveImageContext`, `ActiveDocumentContext`, `AssistantMessage`, etc.) | **Preserve all types.** |
| `src/constants.ts` | Generated image paths (`HERO_IMAGE`, `SAMPLE_IMAGES`), `TOOL_META`, `CAPTION_LANGUAGES`, `KEYBOARD_SHORTCUTS`, `SAMPLE_READING_TEXT` | **Preserve image URLs & constants** (`src/assets/images/*` are copied to `dist/src/assets` by `vite.config.ts`). |
| `src/App.tsx` | Hash routing, `#main-content` focus handoff, global keyboard shortcuts (`Alt+1..6`, `Alt+H`, `Alt+D`), `.skip-link` | **Preserve routing, focus-on-navigate, and shortcut handlers.** |

### 2.2 Components Safe for Pure Reskinning / CSS Token Refinement
- `src/index.css`: Keep `@import "tailwindcss";`, `@custom-variant dark (&:where(.dark, .dark *));`, `:root` / `.dark` / `.high-contrast` custom properties, `html[data-font-scale]`, `.dyslexia-font`, `.reduced-motion`, `.enhanced-focus`, `.skip-link`, and `.spoken-word`. You may refine palette hex values inside the CSS variables as long as Light/Dark/High-Contrast contrast ratios remain WCAG AA/AAA compliant.
- `src/components/ToastRegion.tsx`: Safe to restyle card geometry and shadows, provided `role="status"` / `role="alert"` and `<div className="sr-only" aria-live="polite">` remain intact.
- `src/pages/LandingPage.tsx`: Safe to refine spacing, typography, and card styling while retaining `onNavigate(...)` triggers, `SAMPLE_IMAGES` / `HERO_IMAGE` `onError` fallbacks, and mobile menu toggle (`aria-expanded`).
- `src/pages/DashboardPage.tsx`: Safe to restyle cards/grid while keeping `usageCounts`, `activity`, `clearActivity`, `activeImageContext` / `activeDocumentContext` banner, and immediate preference toggles.
- `src/pages/SettingsPage.tsx`: Safe to restyle cards/toggles while keeping `updatePreferences`, `resetPreferences`, `clearActivity`, and `KEYBOARD_SHORTCUTS`.

### 2.3 Components Requiring Careful Logic-First Integration During Visual Restructuring
When applying Stitch HTML/JSX layouts to these four files, **bind Stitch's JSX around existing handlers rather than rewriting state logic**:
1. **`src/components/WorkspaceLayout.tsx`:**
   - Keep `id="main-content" tabIndex={-1}` on `<main>` (targeted by the skip link and `App.tsx` route focus).
   - Keep `aria-current="page"` on active sidebar buttons and `aria-pressed` on the Contrast toggle.
   - *Recommended Improvement During Integration:* Add a focus trap and initial focus transfer to the mobile drawer's close button when `mobileMenuOpen` becomes `true`, and return focus to the menu trigger when closed.
2. **`src/pages/ImageStudioPage.tsx`:**
   - Preserve drag-and-drop (`onDragOver`, `onDragLeave`, `onDrop`), `#image-file-input` validation, `SAMPLE_IMAGES` click handler (`handleSampleClick`), loading skeleton, `role="alert"` error retry block, `useSpeechSynthesis` playback keys (`'full'`, `'short'`, `'detailed'`), and `setActiveImageContext` for Assistant handoff.
   - *Recommended Improvement During Integration:* Replace `<label htmlFor="image-file-input">` trigger styling with a native `<button type="button" onClick={() => fileInputRef.current?.click()}>` while keeping `<input tabIndex={-1} className="sr-only">` so `Space`/`Enter` keyboard activation is uniform across all browsers.
3. **`src/pages/TextReaderPage.tsx`:**
   - Preserve `validateDocumentFile`, local `file.text()` for `.txt`/`.md`, `POST /api/extract-document` for `.pdf`, `useEffect` sync to `setActiveDocumentContext`, `speech.speak`/`pause`/`resume`/`stop`, and the conditional swap between `<textarea>` (`idle`) and the `<mark className="spoken-word">` reading view (`playing`/`paused`).
   - *Recommended Improvement During Integration:* Use a native `<button>` triggering `fileInputRef.current?.click()` for file selection.
4. **`src/pages/LiveCaptionsPage.tsx`:**
   - Preserve `getSpeechRecognitionCtor()` capability check and the `!isSupported` fallback alert. Never hide or fake recognition when `SpeechRecognition` is absent.
   - Preserve `statusRef` auto-restart logic inside `recognition.onend`, `onerror` permission mapping, `language` disabled state while listening, and `scrollIntoView({behavior: preferences.reducedMotion ? 'auto' : 'smooth'})` (respecting `preferences.reducedMotion`).
5. **`src/pages/AssistantPage.tsx`:**
   - Preserve `POST /api/assistant` payload structure (`messages`, `simpleLanguage`, `imageContext`, `documentContext`), `Enter`-to-submit / `Shift+Enter` newline handling, per-message `Listen`/`Stop` and `Copy` buttons, and `useSpeechSynthesis` stop on clear.
   - Respect `preferences.reducedMotion` in `endRef.current?.scrollIntoView`.

---

## 3. API Contracts (Unchanged)

- **`GET /api/health`** → `{ status: 'ok', configured: boolean }`
- **`POST /api/analyze-image`**
  - Request: `{ imageBase64: string, mimeType?: string, fileName?: string }` (PNG/JPEG/WebP, `<= 8 MB`)
  - Response `200`: `{ shortDescription, detailedDescription, objects, surroundings, extractedText, visualContext, altText }`
  - Error `400/403/429/502/503`: `{ error: string }`
- **`POST /api/extract-document`**
  - Request: `{ fileBase64: string, mimeType: 'application/pdf', fileName?: string }` (`<= 10 MB`)
  - Response `200`: `{ text: string }`
  - Error `400/403/422/429/502/503`: `{ error: string }`
- **`POST /api/assistant`**
  - Request: `{ messages: Array<{role: 'user' | 'assistant', content: string}>, simpleLanguage?: boolean, imageContext?: {fileName, mimeType, base64, analysisSummary} | null, documentContext?: {title, text} | null }`
  - Response `200`: `{ reply: string }`
  - Error `400/403/429/502/503`: `{ error: string }`

---

## 4. Accessibility Regression Checklist After Integration

Run through these checks after merging any Stitch UI updates:
1. **Keyboard & Skip Link:** Press `Tab` on initial load → `Skip to main content` becomes visible; pressing `Enter` moves focus into `<main id="main-content">`.
2. **Shortcuts:** Verify `Alt+1` through `Alt+6`, `Alt+H`, and `Alt+D` work on every page.
3. **3-Theme Parity:** Toggle `Light`, `Dark`, and `High Contrast` across all 7 pages and confirm zero dark-text-on-dark-surface or light-text-on-light-surface contrast regressions (especially inside buttons, `<select>`, `<textarea>`, and the Live Caption stage).
4. **Font Scale & Lexend:** Set `Extra Large` + `Dyslexia-friendly font` and inspect `1440px`, `768px`, and `390px` viewports for horizontal overflow or button text clipping.
5. **Live Regions:** Verify `ToastRegion`, Image Studio results, Assistant replies, and Live Caption output announce cleanly without stealing focus.
6. **Build & Type Check:** Run `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`), then verify `/api/health`, `/api/analyze-image`, `/api/extract-document`, and `/api/assistant` end-to-end.
