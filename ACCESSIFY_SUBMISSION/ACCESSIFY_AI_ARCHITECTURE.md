# ACCESSIFY — AI Architecture, Prompts, Privacy & Engineering Audit

**SDK:** `@google/genai` (`^2.4.0`, installed `2.32.0`) via **Interactions API** (`ai.interactions.create`)  
**Runtime:** Express `createApiApp()` (`server.ts`, exported via `api/index.ts` for Vercel Serverless with `maxDuration: 60`)  
**Evidence Status:** `VERIFIED` via direct inspection of `server.ts` (`2,262` lines), `server/ai/*`, live Gemini model/Live probes, and `40/40` tests (`2026-12-19`).

---

## 1. Feature-Wise Multi-Model AI Router & Stateless Execution (`VERIFIED`)

- **API Pattern:** All backend AI calls execute through `ModelRouter` (`server/ai/modelRouter.ts`) backed by the central registry (`server/ai/modelRegistry.ts`) using `ai.interactions.create({ model, input, system_instruction, response_format, store: false })`.
- **Stateless Privacy Guarantee (`store: false`):** Neither Gemini interaction state nor uploaded media files are persisted on backend servers or databases.
- **Verified Routing Chains (`2026-12-19` live API probe):**
  - **Vision Routing** (`live_scene`, `image_understanding`, `document_explanation`, `find_object`, `whats_changed`): `gemini-3.8-flash` -> `gemini-3.6-flash` -> `gemini-3.5-flash-lite` (all verified for text + vision).
  - **Text Routing** (`text_qa`, `conversation_summary`, `bilingual_simplification`, `assistant_general`): `gemini-3.5-flash-lite` -> `gemini-3.8-flash` (`gemini-4-neon` verified `0 TPM` Free Tier 429 and kept disabled).
  - **Live Audio Routing** (`live_audio`, `live_transcription`): `gemini-live-1` (`live_connect` speech-to-speech) -> `gemini-transcribe-live-1` (`live_connect` transcription + `client_tts_fallback`). `gemini-live-duplex-1` is kept disabled for `live_connect` after live WebSocket close `1007` ("This model only supports Interactions API").
  - **Disabled Models:** `gemini-helium`, `lyria-4`, `gemini-nano-banana-3`, `genie-4`, and `gemini-transcribe-1` are explicitly disabled and never picked as fallbacks.
- **Resilience & Error Guardrails (`server/ai/modelRouter.ts` & `server.ts`):**
  - Quota-aware failover parses `429` `Retry-After` / `retryDelay`, triggers exponential per-model cooldowns, retries `503`/`504` with jittered backoff, and fails fast without cross-model retries on `400`, `401`/`403`, or unsupported modalities.
  - SHA-256 `dedupKey` coalesces concurrent identical requests; per-IP sliding-window limiters and binary header/dimension checks guard every route; `redactSensitiveRouterText()` scrubs keys, data URLs, and URLs.

---

## 2. Complete Backend API & Structured Schema Inventory (`VERIFIED`)

| Endpoint | Purpose | Feature / Caller(s) | Output Schema / Shape |
|---|---|---|---|
| `GET /api/health` | Runtime capability, active primary & routing chains | Diagnostics / Health checks | `{ status, configured, model, textModel, fallbackConfigured, routing, capabilities }` |
| `GET /api/admin/ai-usage` | Privacy-clean operational router & quota telemetry | Admin / Monitoring | `{ generatedAt, routingChains, models[], features{}, recentFallbacks[] }` |
| `POST /api/live-audio/plan` | Deterministic Live Audio / Transcription route negotiation | Live Voice Planning | `{ selectedModel, endpointType, mode, preserveSpeechOutput, speechOutputMode, skippedModels[] }` |
| `POST /api/analyze-image` | Full photo accessibility analysis + OCR + alt text | `image_understanding` (`ImageStudioPage`) | `shortDescription`, `detailedDescription`, `surroundings`, `relativePositions`, `accessibilityObservations`, `extractedText`, `objects[]`, `altText` |
| `POST /api/live-scene` | Concise real-time spoken scene narration + safety cues | `live_scene` (`BlindModePage`, `LiveSceneGuide`) | `summary`, `hasMeaningfulChange`, `confidence`, `objects[]`, `newObservations[]`, `textDetected`, `visibilityNote`, `shouldSpeak` |
| `POST /api/vision-question` | Visual or scene-context Q&A grounded strictly in evidence | `image_understanding` / `text_qa` | `answer`, `uncertainty` |
| `POST /api/extract-document` | PDF text extraction for Text Reader | `document_explanation` (`TextReaderPage`) | `{ text }` (supports PDF up to `3 MB`) |
| `POST /api/assistant` | Accessibility chat assistant aware of active image/doc context | `image_understanding` / `assistant_general` | `{ reply }` |
| `POST /api/find-object` | Compare live camera frame against saved object reference | `find_object` (`FindObjectPanel`) | `found`, `matchedObjectName`, `approximatePosition`, `visualEvidence`, `confidenceExplanation`, `suggestedNextAction`, `spokenSummary` |
| `POST /api/compare-scenes` | Compare `Before` vs `Now` captured images | `whats_changed` (`WhatsChangedPanel`) | `summary`, `overallChangeLevel`, `changes[]`, `lightingChange`, `uncertainty` |
| `POST /api/summarize-conversation` | Summarize live/saved Deaf Mode dialogue | `conversation_summary` (`ConversationMemoryPanel`) | `summary`, `keyPoints[]`, `actionItems[]`, `topics[]` |
| `POST /api/explain-document` | OCR + Plain English + Simple Hindi document simplification | `document_explanation` / `bilingual_simplification` | `extractedText`, `summary`, `simpleEnglishExplanation`, `simpleHindiExplanation`, `keyInformation[]`, `warningsOrDeadlines[]` |

---

## 3. Client-Side Signal Processing vs. Cloud Gemini AI (`VERIFIED`)

ACCESSIFY avoids unnecessary cloud calls by performing deterministic pre-processing and certain features **100% locally in the browser**:

```mermaid
flowchart LR
  subgraph Client["Browser Client (Privacy-First Edge)"]
    CAM["Camera Video Track"] --> DIFF["Canvas Perceptual Frame Diff<br/>(visionHelpers.ts)"]
    IMG["File Upload"] --> OPT["Canvas JPEG Resize <=1200px<br/>(imageOptimizer.ts)"]
    MIC["Microphone Stream"] --> SR["Web SpeechRecognition +<br/>Voice State Machine"]
    MIC --> RMS["Web Audio AnalyserNode<br/>(Personal Alerts - 0% Upload)"]
    MEM["IndexedDB + localStorage<br/>(Saved Objects / Transcripts / Prefs)"]
    TTS["Chunked SpeechSynthesis +<br/>14 Haptic Cues"]
  end

  subgraph Server["Vercel Serverless (/api/index.ts -> server.ts)"]
    VAL["Rate Limit + Base64 Header Check +<br/>Secret Redaction"]
    GEM["@google/genai Interactions API<br/>(store: false, JSON Schema)"]
    VAL --> GEM
  end

  DIFF -->|"Changed frame only"| VAL
  OPT --> VAL
  SR -->|"Text query + compressed frame"| VAL
  GEM -->|"Structured JSON"| TTS
```

---

## 4. Safety, Uncertainty & Prompt Guardrails (`VERIFIED`)

1. **No False Certainty in Vision Guidance:** System instructions across `/api/live-scene`, `/api/vision-question`, `/api/find-object`, and `/api/compare-scenes` explicitly forbid fabricating objects, guessing illegible text, or issuing road-crossing / traffic / step-hazard safety guarantees.
2. **Bilingual Parity (`en` & `hi`):** Blind Mode prompts, Document Explainer schema, `cameraLifecycle` errors, and TTS (`hi-IN` / `en-IN`) dynamically respond in Hindi or English depending on `preferences.language`.
3. **Personal Alert Honesty:** `PersonalAlertsPanel.tsx` runs strictly on local Web Audio RMS + acoustic spike thresholds and warns users that it does not distinguish smoke alarms or doorbells via ML classification.
4. **AI Usage Disclosure:** In the built web application itself, AI models run exclusively on user-initiated media/text actions in the Accessibility Command Center and Studios. All documentation and architecture audits in `ACCESSIFY_SUBMISSION/` were generated using evidence directly verified from the repository and live production deployment.
