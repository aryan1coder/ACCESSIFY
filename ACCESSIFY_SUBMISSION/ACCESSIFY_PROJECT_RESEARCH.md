# ACCESSIFY — Product & Architecture Research Report

**Project:** ACCESSIFY — Accessibility Without Barriers  
**Hackathon:** ATLAS Hackathon 2026 (`TC3 – Accessible Everything`)  
**Team:** Pink Foylds (Aryan Saxena, Dev Chandak, Keshav Gupta)  
**Repository:** `https://github.com/aryan1coder/ACCESSIFY`  
**Live Deployment:** `https://accessify-rppo.vercel.app`  
**Evidence Status:** `VERIFIED` via direct source inspection (`server.ts`, `src/`, `api/`, `tests/`, `vite.config.ts`, `vercel.json`) and live production execution on `2026-12-19`.

---

## 1. Executive Problem & Solution Summary

People with visual impairments, deafness/hard-of-hearing, dyslexia, or cognitive/literacy challenges frequently rely on fragmented single-purpose tools that require cloud accounts, transmit raw media permanently, or fail when switching between visual, auditory, and reading contexts.

**ACCESSIFY** unifies these workflows into a single **privacy-first, bilingual (English & Hindi), installable Progressive Web App (PWA)** backed by a stateless **Express + `@google/genai` (Gemini)** backend deployed on Vercel Serverless Functions.

### Core Architectural Tenets (`VERIFIED`)
1. **Stateless AI Proxy (`store: false`):** No database server or user account system exists in production. Scene frames, PDFs, and prompts are proxied to Gemini via `ai.interactions.create({ store: false })` and discarded after the HTTP response.
2. **Local-First Personal Persistence:** User preferences (`accessify_preferences_v2`), session activity, saved objects (thumbnails + embeddings/labels in `IndexedDB` `accessify_object_memory_db` + `localStorage` fallback), and explicitly saved conversation transcripts stay strictly inside the user's browser.
3. **Dual Focused Profiles + Unified Workspace:** Users can launch directly into specialized **Blind & Low Vision Mode** (`#blind` — full-screen camera + `"Hello"` wake-word loop + auto-greeting + 14 haptic patterns) or **Deaf & Hard of Hearing Mode** (`#deaf` — large live captions + conversation memory + Web Audio acoustic alerts), or navigate the 12-page studio command center.
4. **Honest Safety Guardrails:** Vision and acoustic features explicitly disclose non-medical/non-cane limitations in UI notices (`VisionSafetyNotice`) and never fabricate obstacle safety guarantees.

---

## 2. Verified Codebase Metrics (`VERIFIED`)

| Layer / Directory | Verified Scope | Verified Line Count |
|---|---|---|
| Backend Express App & API | `server.ts`, `api/index.ts` | ~2,107 lines |
| Pages (`src/pages/`) | 11 routed views (`LandingPage`, `DashboardPage`, `BlindModePage`, `DeafModePage`, `ImageStudioPage`, `TextReaderPage`, `LiveCaptionsPage`, `AssistantPage`, `SettingsPage`, `ProfilesPage`, `FeatureToolPage`) | 7,538 lines |
| Smart Feature Panels (`src/components/features/`) | 6 interactive panels (`SavedObjectsPanel`, `FindObjectPanel`, `ConversationMemoryPanel`, `DocumentExplainerPanel`, `WhatsChangedPanel`, `PersonalAlertsPanel`) | 3,934 lines |
| Hooks (`src/hooks/`) | 4 hardware/PWA hooks (`useSpeechSynthesis`, `useSpeechRecognition`, `useHapticFeedback`, `usePWAInstall`) | 1,101 lines |
| Utilities (`src/utils/`) | 8 core engines (`objectMemoryStorage`, `cameraLifecycle`, `visionHelpers`, `voiceStateMachine`, `imageOptimizer`, `fileHelpers`, `conversationStorage`, `imageOptimize`) | 2,059 lines |
| Automated Test Suite (`tests/`) | 5 `tsx --test` suites (26 unit/API tests) | 1,092 lines |
| **Total TS/TSX Codebase** | **`server.ts`, `api/`, `src/`, `tests/`** | **17,608 lines** |

---

## 3. Routing & Application Surface (`VERIFIED`)

Navigation is client-side hash-synchronized (`window.location.hash` <-> `PageId` in `src/App.tsx`), paired with keyboard shortcuts (`Alt+1` through `Alt+6`) in `WorkspaceLayout.tsx`:

| Hash Route | Component | Audience / Function | Backend API Dependency |
|---|---|---|---|
| `#landing` / `/` | `LandingPage` | Hero GIF overview, 3-step onboarding, quick profile switcher (`Blind` / `Deaf` / `Command Center`), contrast/theme toggles | None |
| `#dashboard` | `DashboardPage` | Accessibility Command Center: animated overview banner, carried session context bar, studio cards, quick preference controls | None |
| `#profiles` | `ProfilesPage` | Experience Profile Selector (`Blind Mode`, `Deaf Mode`, `General Workspace`) | None |
| `#blind` | `BlindModePage` (1,954 lines) | 7-tab hands-free experience: `Live Assistance` (full-screen HUD, `"Hello"` wake-word state machine, auto-scene-change detection, `Ask by Voice`, `Describe`, `Repeat`), `Find My Object`, `My Saved Objects`, `What's Changed?`, `Document Explainer`, `Conversation Memory`, `Personal Alerts` | `/api/live-scene`, `/api/vision-question`, `/api/find-object`, `/api/compare-scenes`, `/api/explain-document`, `/api/summarize-conversation` |
| `#deaf` | `DeafModePage` | 7-tab visual-first communication center (`Live Captions`, `Conversation Memory`, `Find My Object`, `My Saved Objects`, `What's Changed?`, `Document Explainer`, `Personal Alerts`) | `/api/summarize-conversation`, `/api/find-object`, `/api/compare-scenes`, `/api/explain-document` |
| `#image` | `ImageStudioPage` (1,498 lines) | Dual-tab **Photo Understanding** (`Upload Image` / `Take Photo` via `LiveCameraPanel`, 4 bundled samples, OCR + WCAG alt text + follow-up Q&A) and **Live Scene Guide** | `/api/analyze-image`, `/api/vision-question`, `/api/live-scene` |
| `#reader` | `TextReaderPage` | Accessible Text Reader (`TXT`/`MD`/`PDF` up to 3 MB, active word highlighting, speed/font/line-spacing controls, bilingual read-aloud) | `/api/extract-document` (for PDFs) |
| `#captions` | `LiveCaptionsPage` | Real-time browser `SpeechRecognition` captions with quick phrases, font scaling, transcript export | None (browser-native) |
| `#assistant` | `AssistantPage` | Context-aware AI Assistant carrying `activeImageContext` and `activeDocumentContext` | `/api/assistant` |
| `#find-object`, `#saved-objects`, `#whats-changed`, `#conversation-memory`, `#document-explainer` | `FeatureToolPage` + panels | Direct standalone workspace routes for all 5 Smart Tools | Respective `/api/*` routes (except `SavedObjectsPanel`, local IndexedDB) |
| `#settings` | `SettingsPage` | Themes (`light`, `dark`, `high-contrast`), Lexend dyslexia font toggle, text scale (`100%–150%`), speech rate (`0.75x–1.5x`), English/Hindi (`en`/`hi`), 14-pattern haptics + test button, PWA Install Guide | None |

---

## 4. Hardware, Sensor & Browser API Integration (`VERIFIED`)

| Capability | Browser / Web API Used | Implementation File | Fallback & Privacy Behavior |
|---|---|---|---|
| **Live Camera Stream & Switching** | `navigator.mediaDevices.getUserMedia` + `enumerateDevices()` | `src/utils/cameraLifecycle.ts` | Explicit user start; rear-camera preference (`facingMode: ideal environment`) with graceful fallback to user camera; 12s timeout guard; full track `.stop()` on unmount/stop. |
| **Client-Side Frame Diff & Optimization** | HTML5 `<canvas>` downscaling (`maxDimension: 800–1280px`), JPEG compression, 4-bin perceptual difference | `src/utils/visionHelpers.ts`, `src/utils/imageOptimizer.ts` | Prevents Vercel 4.5 MB payload errors (`413`) and suppresses redundant API calls when the scene has not changed (`threshold` comparison). |
| **Continuous Voice Wake & Q&A** | `SpeechRecognition` / `webkitSpeechRecognition` | `src/hooks/useSpeechRecognition.ts`, `src/utils/voiceStateMachine.ts` | Finite-state machine (`idle`, `wake_listening`, `command_listening`, `speaking_paused`, `error`, `stopped`); pauses recognition while TTS speaks to prevent acoustic echo loops. |
| **Bilingual Speech Synthesis** | `window.speechSynthesis` | `src/hooks/useSpeechSynthesis.ts` | Chunks text into `<= 240`-character clauses so Chrome/Android TTS does not drop long utterances; prioritizes native `hi-IN` and `en-IN` voices. |
| **Tactile & Audio Haptics** | `navigator.vibrate` + Web Audio `AudioContext` oscillator | `src/hooks/useHapticFeedback.ts` | 14 semantic patterns (`listeningStart`, `listeningStop`, `helloWake`, `analysisComplete`, `speechStart`, `targetFound`, `alertPulse`, `captureCompleted`, etc.) with soft Web Audio tone fallback on iOS/desktop without vibration motors. |
| **Acoustic Threshold Monitor** | Web Audio `AnalyserNode` RMS + spike detector | `src/components/features/PersonalAlertsPanel.tsx` | All microphone PCM audio stays in transient memory (`0%` recorded/uploaded); transparently labeled as RMS/spike threshold alerts rather than ML emergency detection. |
| **Offline App Shell & Installability** | Service Worker (`vite-plugin-pwa` v2.0.0 `generateSW`) + `beforeinstallprompt` | `vite.config.ts`, `src/hooks/usePWAInstall.ts`, `src/components/PWAInstallPrompt.tsx` | Network-first navigation, `15` precached assets (`1044.06 KiB`), custom floating install banner + cross-platform iOS/Desktop/Android modal guide. |

---

## 5. Identified Engineering Risks & Verified Limitations (`VERIFIED`)

1. **Model Configuration Drift Between Local Default & Production Env:** `server.ts` defaults `MODEL_NAME` to `'gemini-helium'`, whereas live production `https://accessify-rppo.vercel.app/api/health` runs `"model": "gemini-3.5-flash-lite"` (via Vercel `GEMINI_MODEL` environment variable) with `"fallbackConfigured": false`.
2. **Browser SpeechRecognition Variability:** `SpeechRecognition` relies on browser vendor engines (primarily Chromium/Chrome); Firefox and Safari desktop have partial or unavailable Web Speech recognition, which the UI detects and surfaces as graceful unsupported/manual text input fallbacks.
3. **Headless / Hardware Test Scope:** Live camera streaming, microphone acoustic monitoring, and OS vibration require physical hardware and interactive user permissions (`NOT TESTED` in headless CI).
