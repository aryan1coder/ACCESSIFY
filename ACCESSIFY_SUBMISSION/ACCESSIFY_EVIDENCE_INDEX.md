# ACCESSIFY — Evidence Index, Verification Ledger & Missing Evidence Report

**Audit Date:** `2026-12-19`  
**Repository:** `https://github.com/aryan1coder/ACCESSIFY` (`main`)  
**Production URL:** `https://accessify-rppo.vercel.app`

---

## 1. Evidence Classification Standard

- **`VERIFIED`**: Directly observed by reading repository source files, calling GitHub REST API, running local tests/builds, probing live production HTTPS endpoints, or rendering live production UI in Playwright Chromium.
- **`TEAM REPORTED`**: Information provided in the ATLAS Hackathon 2026 submission brief (team name, individual non-GitHub role splits, pitch video ownership) that cannot be independently confirmed from Git metadata alone.
- **`NOT VERIFIED` / `BLOCKED`**: Artifacts or behaviors outside the sandbox's access (private Vercel dashboard logs, physical camera/mic/vibration hardware behavior, live assistive screen-reader human testing).

---

## 2. Claim-by-Claim Verification Ledger

| Claim / Project Detail | Status | Verified Proof / Gap |
|---|---|---|
| Project Name (`ACCESSIFY — Accessibility Without Barriers`) & Hackathon (`ATLAS Hackathon 2026`, `TC3`) | `VERIFIED` | Confirmed in `metadata.json`, `index.html`, `dist/manifest.webmanifest`, and `README.md`. |
| Team Name (`Pink Foylds`), Size (`3`), Roles (`Aryan Saxena`, `Dev Chandak`, `Keshav Gupta`) | `TEAM REPORTED` | Provided in project brief. GitHub commit author history confirms `aryan1coder` (`Aryan Saxena`) authored all `15` repository commits; contributions of Dev Chandak (UI/UX & Pitch Video) and Keshav Gupta (Testing & Research) are `TEAM REPORTED`. |
| `15` Git commits between `05:18:08Z` and `10:05:18Z` on `2026-12-19` | `VERIFIED` | GitHub REST API (`5f252f0` through `7953782`). |
| `24,622` total lines across TypeScript/TSX (`server.ts`, `server/`, `api/`, `src/`, `tests/`) | `VERIFIED` | Local `find ... | xargs wc -l` audit on workspace codebase (`22,360` + `2,262` lines in `server.ts`). |
| `40/40` tests pass (`npm test`), `0` TypeScript errors (`npm run lint`), clean `npm run build` (`1.04 s`) | `VERIFIED` | Executed locally on `2026-12-19` across `7` test suites including `modelRouter.test.ts` (`11/11`) & `cameraOptimizer.test.ts` (`3/3`). |
| Live Vercel production `/` + `/api/health` + PWA assets return `HTTP/2 200` | `VERIFIED` | `curl` checks against `https://accessify-rppo.vercel.app` (prior deployed commit). |
| Feature-wise Multi-Model Router (`gemini-3.8-flash` Vision / `gemini-3.5-flash-lite` Text / `gemini-live-1` Live) + live official API probe disqualifying `gemini-4-neon` (429 0 TPM) & `gemini-live-duplex-1` (`1007`) | `VERIFIED` | Live `@google/genai` Interactions & Live WebSocket probes executed `2026-12-19T11:01–11:06Z` + `ACCESSIFY_MULTI_MODEL_ROUTER_REPORT.md`. |
| Live Gemini Vision (`/api/analyze-image`) and Document Explainer (`/api/explain-document`) work end-to-end in production | `VERIFIED` | Executed live via Playwright on production URL (`25,694 ms` image OCR/scene; `2,299 ms` EN/HI document summary). |
| `21` production UI screenshots captured with `0` console errors & `0` page errors | `VERIFIED` | `ACCESSIFY_SCREENSHOTS/01_*.png` through `20_*.png`. |
| Private Vercel build logs, env vars list, and function invocation metrics | `NOT VERIFIED` | No Vercel CLI token or dashboard login available in sandbox. |
| Physical smartphone camera switching, live microphone wake word `"Hello"`, Web Audio RMS alerts, and OS vibration feel | `NOT TESTED` (`BLOCKED`) | Headless Linux Chromium has no physical webcam, microphone input, or vibration actuator (`07_blind_mode_live_camera_hud.png` documents graceful fallback UI). |
| Real user assistive screen-reader validation (TalkBack, NVDA, VoiceOver) & pitch video link | `NOT VERIFIED` | Requires human/device evaluation and external pitch video URL from team. |

---

## 3. Genuine Production Screenshot Manifest (`21` Files)

All files live in `ACCESSIFY_SUBMISSION/ACCESSIFY_SCREENSHOTS/` and were captured directly from `https://accessify-rppo.vercel.app` (`1440x900` desktop, `390x844` mobile):

| # | Filename | Route / State | Notable Evidence |
|---:|---|---|---|
| 1 | `01_landing_and_pwa_popup.png` | `/` (`1440x900`) | Hero animated GIF + floating `Install ACCESSIFY App` popup |
| 2 | `02_pwa_install_modal.png` | `/` (`1440x900`) | Cross-platform PWA installation guide modal |
| 3 | `03_landing_desktop_clean.png` | `/` (`1440x900`) | Clean desktop hero & quick Blind/Deaf switcher |
| 4 | `04_dashboard_command_center.png` | `/#dashboard` | Command Center hero illustration & studio grid |
| 5 | `05_profile_selection.png` | `/#profiles` | Dual accessibility profile cards |
| 6 | `06_blind_mode_dashboard.png` | `/#blind` | 7-tab bar + safety notice + tap-anywhere start surface |
| 7 | `07_blind_mode_live_camera_hud.png` | `/#blind` HUD | Dark HUD gracefully showing `Camera Preview Unavailable` in headless Chromium + `"Hello" ON` + voice buttons |
| 8 | `08_find_my_object.png` | `/#blind` | Find My Object search & voice query interface |
| 9 | `09_saved_objects.png` | `/#blind` | My Saved Objects local IndexedDB store interface |
| 10 | `10_live_camera_interface.png` | `/#image` (`Take Photo`) | Live Camera Capture Panel in Photo Understanding |
| 11 | `10b_live_scene_guide.png` | `/#image` (`Live Scene Guide`) | Continuous scene narration guide tab |
| 12 | `11_ai_scene_description_result.png` | `/#image` (full page) | **Live Gemini response (`25,694 ms`)** on `platform-4-signage.jpg` with OCR, surroundings & WCAG alt text |
| 13 | `12_whats_changed.png` | `/#whats-changed` | Before vs Now frame comparison studio |
| 14 | `13_deaf_mode_live_captions.png` | `/#deaf` | Live Captions view & cleanly wrapped 7-tab navigation |
| 15 | `14_conversation_mode.png` | `/#deaf` | Conversation Memory + typed reply + `Summarize Session` |
| 16 | `15_personal_alert_intelligence.png` | `/#deaf` | Web Audio RMS & acoustic spike alert controls + honest non-ML scope banner |
| 17 | `16_smart_document_explainer.png` | `/#document-explainer` | **Live Gemini response (`2,299 ms`)** showing Simple English + सरल हिंदी + Key Info + Deadlines |
| 18 | `17_settings_accessibility_controls.png` | `/#settings` | Light/Dark/High-Contrast themes, Lexend font, speech rate, Hindi toggle, 14 haptics test, PWA card |
| 19 | `18_mobile_landing_390x844.png` | `/` (`390x844`) | Responsive mobile hero layout |
| 20 | `19_mobile_deaf_mode_390x844.png` | `/#deaf` (`390x844`) | Responsive mobile Deaf Mode 7-tab wrap (zero horizontal clipping) |
| 21 | `20_mobile_blind_mode_390x844.png` | `/#blind` (`390x844`) | Responsive mobile Blind Mode start card & navigation |

---

## 4. Missing Evidence & Team Confirmation Checklist

Before final ATLAS Hackathon 2026 judging submission, Team Pink Foylds should confirm or attach:
1. **Pitch Video & UI/UX Credits:** Attach the pitch video URL (Dev Chandak) and confirm exact feature/test division across Aryan Saxena, Dev Chandak, and Keshav Gupta.
2. **Physical Device Test Log:** Run and log live Android/iOS Safari/Chrome tests for (a) physical camera rear/front switching, (b) `"Hello"` wake-word voice round-trip in Blind Mode, (c) haptic vibration motor feedback, and (d) mobile `Add to Home Screen` standalone PWA launch.
3. **Vercel Dashboard Export:** Optionally capture or export Vercel build & function invocation screenshots if judges require deployment dashboard evidence beyond live HTTP checks.
4. **Screen-Reader Spot Check:** Complete one 5-minute TalkBack / VoiceOver / NVDA smoke test confirming focus order across Blind Mode HUD and Smart Document Explainer.
