# ACCESSIFY — Feature-Wise Multi-Model AI Router & Quota Verification Report

**Audit & Verification Timestamp:** `2026-12-19` (`11:01Z – 11:20Z` / `03:01 – 03:20 PST`)  
**SDK & Runtime:** `@google/genai` (`^2.4.0`, installed `2.32.0`) · Express (`server.ts`) · Vite + React 19  
**Deployment Status:** Implemented and verified locally (`npm test`, `npm run lint`, `npm run build`). Not pushed to GitHub or deployed to Vercel pending authorization.

---

## 1. Live Official Gemini API Verification Results (`VERIFIED`)

All candidate models were probed directly against the official `@google/genai` Interactions API, Models API (`v1beta`), and Live WebSocket API (`v1beta` & `v1alpha`) using the workspace `GEMINI_API_KEY`:

| Exact Verified Model ID | API Endpoint Type | Modalities Verified | Live Probe Result | Registry Status |
|---|---|---|---|---|
| `gemini-3.8-flash` | `interactions` | `text`, `image`, `pdf` -> `text`, `json` (`1,048,576` in / `65,536` out) | `ai.interactions.create` text + 1×1 PNG vision **SUCCEEDED** | **Enabled** (Vision Primary; Text Fallback 1) |
| `gemini-3.6-flash` | `interactions` | `text`, `image`, `pdf` -> `text`, `json` (`1,048,576` in / `65,536` out) | `ai.interactions.create` text + 1×1 PNG vision **SUCCEEDED** | **Enabled** (Vision Fallback 1) |
| `gemini-3.5-flash-lite` | `interactions` | `text`, `image`, `pdf` -> `text`, `json` (`1,048,576` in / `65,536` out) | `ai.interactions.create` text + 1×1 PNG vision + prod `/api/health` **SUCCEEDED** | **Enabled** (Text Primary; Vision Fallback 2) |
| `gemini-4-neon` | `interactions` | `text` (`1,048,576` in / `65,536` out) | `models.get()` succeeded, **BUT** live `ai.interactions.create` failed with **HTTP 429 (`limit: 0 input tokens per minute on Free Tier`)** | **DISABLED** (`enabled: false` until verified quota > 0) |
| `gemini-live-1` | `live_connect` | `audio_pcm16k`, `video_frames`, `text` -> `audio_pcm24k`, `transcript` (`131,072` in / `65,536` out) | `ai.live.connect(Modality.AUDIO)` on `v1beta` **CONNECTED CLEANLY** | **Enabled** (Live Audio Primary) |
| `gemini-live-duplex-1` | `live_interactions` | Speech-to-speech (`1,048,576` in / `65,536` out) | `ai.live.connect()` (`BidiGenerateContent`) **REJECTED on both `v1beta` & `v1alpha` with close code `1007`: `"This model only supports Interactions API."`** | **DISABLED for `live_connect`** (protocol mismatch guarded) |
| `gemini-transcribe-live-1` | `live_connect` | `audio_pcm16k` -> `transcript` (`32,768` in / `8,192` out) | `ai.live.connect(Modality.TEXT)` on `v1beta` **CONNECTED CLEANLY** | **Enabled** (Live Transcription Fallback; pairs with `client_tts_fallback`) |
| `gemini-decision-2` | `decisions` | `text`, `image`, `pdf` -> `decision` (`262,144` in / `1` out) | `supportedActions: ["createDecision"]`; installed `@google/genai 2.32.0` has `ai.decisions === undefined` | **DISABLED** (Optional helper only; routing uses local deterministic rules) |

### Explicitly Disabled / Excluded Models
- **`gemini-helium`**: Disabled (`enabled: false`) — treated as quota-exhausted on primary workload; removed from `server.ts` default.
- **`lyria-4`**: Disabled — music generation only.
- **`gemini-nano-banana-3`**: Disabled — image generation only.
- **`genie-4`**: Disabled — interactive world stream only.
- **`gemini-transcribe-1`**: Disabled — prerecorded audio only; never selected for live streaming.

---

## 2. Feature-Wise Routing Chains & Supported Endpoints

| Feature Class | Feature Keys (`FeatureKey`) | API Endpoint(s) Mapped | Ordered Routing Chain |
|---|---|---|---|
| **Vision** | `live_scene`, `image_understanding`, `document_explanation`, `find_object`, `whats_changed` | `/api/live-scene`, `/api/analyze-image`, `/api/find-object`, `/api/compare-scenes`, `/api/extract-document`, `/api/vision-question` (when image present), `/api/assistant` (when image present), `/api/explain-document` (when image/PDF present) | `gemini-3.8-flash` -> `gemini-3.6-flash` -> `gemini-3.5-flash-lite` |
| **Text & Simplification** | `text_qa`, `conversation_summary`, `bilingual_simplification`, `assistant_general` | `/api/summarize-conversation`, `/api/vision-question` (text-only), `/api/assistant` (text-only), `/api/explain-document` (text-only) | `gemini-3.5-flash-lite` -> `gemini-3.8-flash` -> *(`gemini-4-neon` disabled)* |
| **Live Audio & Transcription** | `live_audio`, `live_transcription` | `POST /api/live-audio/plan` | `gemini-live-1` (`speech_to_speech`) -> *(`gemini-live-duplex-1` skipped for `live_connect`)* -> `gemini-transcribe-live-1` (`transcription_only` + `preserveSpeechOutput: true` + `client_tts_fallback`) |

---

## 3. Quota Verification, Failover & Camera Optimization Policies

- **Quota Tracking Honesty:** `server/ai/modelRegistry.ts` distinguishes `api_verified` metadata (token windows, Free Tier 0 TPM 429s, protocol rejections) from runtime `observed_estimate` counters (`requestsObserved`, `successesObserved`, `failuresObserved`, `rateLimitsObserved`, `estimatedTokensUsed`). No synthetic RPM/RPD caps are hardcoded.
- **Deterministic Quota-Aware Failover (`server/ai/modelRouter.ts`):**
  - **429 / Quota Exhausted:** Parses `Retry-After` HTTP headers, human phrases, and `retryDelay` fields; places the model in exponential cooldown; fails over immediately to the next compatible model in the feature chain; propagates HTTP `Retry-After` to clients on exhaustion.
  - **503 / 504 Transient:** Exponential backoff + jitter (`computeJitteredDelay`) up to configured retry budget before failing over.
  - **401 / 403 Auth, 400 Invalid Request, Unsupported Modality:** Fails fast with zero cross-model retries.
  - **Concurrency & Deduplication:** SHA-256 `dedupKey` coalesces identical in-flight requests cleanly; per-feature concurrency cap guards upstream saturation.
  - **Cooldown Recovery:** `refreshCooldowns()` automatically restores recovered models when `now >= cooldownUntil`.
- **Camera Request Optimization (`src/utils/cameraRequestOptimizer.ts`):**
  - Integrated into `src/components/LiveSceneGuide.tsx` and `src/pages/BlindModePage.tsx`.
  - Prevents overlapping `/api/live-scene` requests, skips duplicate frames (`frameDiffScore`), enforces minimum request intervals + backend `429` `Retry-After` backoff, cancels stale requests via `AbortController` + epoch counter, and restricts short-lived caching strictly to unchanged-frame + unchanged-context results (invalidated immediately on image change, language/camera switch, TTL expiry, stop, or error — never serving stale descriptions).
- **Privacy-Clean Admin Monitoring (`GET /api/admin/ai-usage`):**
  - Exposes aggregate model/feature counts, 429 counts, fallback transitions, cooldown status, and sanitized last error summaries. Redacts `AIza...` keys, data URLs, and URLs; never logs raw prompts, images, audio, or user transcripts.

---

## 4. Files Changed, Tests Executed & Missing Credentials

- **Files Created:**
  - `server/ai/modelRegistry.ts`
  - `server/ai/modelRouter.ts`
  - `src/utils/cameraRequestOptimizer.ts`
  - `tests/modelRouter.test.ts`
  - `tests/cameraOptimizer.test.ts`
  - `ACCESSIFY_SUBMISSION/ACCESSIFY_MULTI_MODEL_ROUTER_REPORT.md`
- **Files Modified:**
  - `server.ts` (wired `ModelRouter` across all 9 AI `POST` endpoints, updated `/api/health`, added `/api/admin/ai-usage` & `/api/live-audio/plan`, removed `gemini-helium` default)
  - `src/components/LiveSceneGuide.tsx` (wired `CameraSceneRequestManager`)
  - `src/pages/BlindModePage.tsx` (wired `CameraSceneRequestManager`)
  - `ACCESSIFY_SUBMISSION/ACCESSIFY_AI_ARCHITECTURE.md`, `ACCESSIFY_TESTING_REPORT.md`, `ACCESSIFY_EVIDENCE_INDEX.md`
- **Checks Executed (`PASS`):**
  - `npm test` (`tsx --test tests/*.test.ts`): **40 / 40 passed** across **7 suites** (`modelRouter.test.ts` 11/11, `cameraOptimizer.test.ts` 3/3, plus existing 26 tests).
  - `npm run lint` (`tsc --noEmit`): **0 errors**.
  - `npm run build` (`vite build`): **PASS** in `1.04s` (`15` PWA precache entries, `1047.81 KiB`).
- **Unavailable / Missing Credentials or Access:**
  - Gemini Developer API (`GEMINI_API_KEY`) was present and probed live; **`gemini-4-neon` lacks Free Tier TPM quota (0 TPM)**, and **`@google/genai` `2.32.0` omits `ai.decisions`** (requires `>= 3.2.0` or REST).
  - **Vercel Private Dashboard / Production Redeploy:** New router changes are verified locally and have not yet been pushed/deployed to Vercel (`https://accessify-rppo.vercel.app` still runs the earlier commit until push/deploy is authorized).
