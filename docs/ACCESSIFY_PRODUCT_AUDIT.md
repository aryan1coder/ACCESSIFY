# ACCESSIFY — Existing Product Forensic Audit

**Product:** ACCESSIFY – Accessibility Without Barriers  
**Competition Context:** ATLAS Hackathon 2026 — Problem Statement `TC3 – Accessible Everything`  
**Audit Scope:** Full forensic inspection of `index.html`, `metadata.json`, `package.json`, `server.ts`, and `src/**` as currently implemented.  
**Important Note:** No `README.md` file exists in the repository root; every finding below is verified directly from source code.

---

## 1. Architecture & Routing Overview

### 1.1 Application Entry & Routing Mechanism
- **Framework:** React 19 SPA (`src/main.tsx` -> `src/App.tsx`) bundled by Vite 8 and served by an Express 4 server (`server.ts`, port `3000`).
- **Routing Strategy:** Custom hash-based client routing in `src/App.tsx` (`AccessifyShell`), **not** `react-router-dom`.
  - Reads `window.location.hash.replace('#', '')` against `VALID_PAGES`: `'landing' | 'dashboard' | 'image' | 'reader' | 'captions' | 'assistant' | 'settings'`.
  - Navigates via `navigate(next: PageId)` using `window.history.pushState(null, '', targetHash || window.location.pathname)`, scrolls to `0,0`, and moves programmatic keyboard focus to `#main-content` (`document.getElementById('main-content')?.focus({preventScroll: true})`).
  - Listens to `window` `popstate` events for browser back/forward navigation.
- **Route Table:**

| Route / Hash | `PageId` | Responsible Component | Layout Wrapper |
| :--- | :--- | :--- | :--- |
| `/` (empty hash or unrecognized hash) | `landing` | `src/pages/LandingPage.tsx` | Standalone editorial shell |
| `/#dashboard` | `dashboard` | `src/pages/DashboardPage.tsx` | `WorkspaceLayout` |
| `/#image` | `image` | `src/pages/ImageStudioPage.tsx` | `WorkspaceLayout` |
| `/#reader` | `reader` | `src/pages/TextReaderPage.tsx` | `WorkspaceLayout` |
| `/#captions` | `captions` | `src/pages/LiveCaptionsPage.tsx` | `WorkspaceLayout` |
| `/#assistant` | `assistant` | `src/pages/AssistantPage.tsx` | `WorkspaceLayout` |
| `/#settings` | `settings` | `src/pages/SettingsPage.tsx` | `WorkspaceLayout` |

### 1.2 Global Shell, Keyboard Shortcuts & Theme Engine
- **Provider:** `AccessibilityProvider` (`src/context/AccessibilityContext.tsx`) wraps `AccessifyShell`.
- **Skip Link:** First focusable DOM element in `src/App.tsx`: `<a href="#main-content" className="skip-link">Skip to main content</a>`, visually off-screen (`translateY(-200%)`) until focused.
- **Global Keyboard Shortcuts** (`src/App.tsx`, `keydown` listener on `window` ignoring `ctrlKey`/`metaKey`):
  - `Alt + 1` → Dashboard
  - `Alt + 2` → Image Studio
  - `Alt + 3` → Smart Text Reader
  - `Alt + 4` → Live Caption Studio
  - `Alt + 5` → AI Accessibility Assistant
  - `Alt + 6` → Accessibility Settings
  - `Alt + H` → Toggle `high-contrast` vs `light` theme + announce toast
  - `Alt + D` → Toggle `dark` vs `light` theme + announce toast
- **Theme & Display Application** (`src/index.css` + `AccessibilityContext.tsx`):
  - Default theme: `'light'`.
  - Applies `.dark` or `.high-contrast` class on `document.documentElement`.
  - Sets `data-font-scale="normal" | "large" | "xl"` on `<html>` (`16px`, `18px`, `20px`).
  - Toggles `.dyslexia-font` (switches `--font-display` and `--font-body` to `"Lexend"` with `letter-spacing: 0.02em`, `word-spacing: 0.06em`, `line-height: 1.75`).
  - Toggles `.reduced-motion` and `.enhanced-focus` (`3px` outline with `3px` offset).

---

## 2. Shared Components & Utilities

### 2.1 `WorkspaceLayout` (`src/components/WorkspaceLayout.tsx`)
Used by all 6 workspace pages (`dashboard`, `image`, `reader`, `captions`, `assistant`, `settings`).
- **Desktop Sidebar (`lg:flex lg:w-64`, sticky `h-screen`):**
  - Top brand button (`ACCESSIFY`) → navigates to `landing`.
  - Navigation list (`NAV_ITEMS`): `Dashboard` (`⌥1`), `Image Studio` (`⌥2`), `Text Reader` (`⌥3`), `Live Captions` (`⌥4`), `AI Assistant` (`⌥5`), `Settings` (`⌥6`) with `aria-current="page"`.
  - Footer area: `Back to Home` button (`landing`) + privacy note (`"Uploads stay in memory and are never saved to browser storage."`).
- **Mobile Drawer (`lg:hidden`):**
  - Triggered by hamburger button in top header (`aria-label="Open navigation menu"`).
  - Renders `role="dialog" aria-modal="true" aria-label="Navigation menu"`, backdrop button, slide-over `w-72 max-w-[85vw]` sidebar with `X` close button, and closes on `Escape`.
- **Workspace Top Header (`h-16 sticky top-0 z-30`):**
  - Left: Mobile menu button + breadcrumb (`Workspace / {title}`).
  - Right: `Contrast` toggle button (`aria-pressed`, `Alt + H`) + Light/Dark icon toggle button (`Sun`/`Moon`, `Alt + D`).
- **Main Content Header (`#main-content`, `tabIndex={-1}`, `max-w-6xl`):**
  - Page `<h1>` (`{title}`), optional `{subtitle}`, and optional `{actions}` slot on the right.

### 2.2 `ToastRegion` (`src/components/ToastRegion.tsx`)
- Hidden polite live region (`<div className="sr-only" role="status" aria-live="polite" aria-atomic="true">`) fed by `liveMessage`.
- Bottom-right toast stack (`fixed bottom-4 right-4 z-50`, max 3 visible toasts).
- Each toast has tone icon (`success`, `error`, `info`), `role="alert"` for errors or `role="status"` otherwise, auto-dismiss (`3500ms` info/success, `5500ms` error), and manual dismiss button (`X`).

### 2.3 Reusable Hooks & Helpers
- `src/hooks/useSpeechSynthesis.ts`: Wraps `window.speechSynthesis` with voice loading (`voiceschanged`), default English/default voice auto-selection, rate clamping (`0.5`–`2.0`), `speak`, `pause`, `resume`, `stop`, `onboundary` character range tracking (`activeRange`, `boundarySeen`), `activeKey`, and error state.
- `src/utils/fileHelpers.ts`: `validateImageFile`, `validateDocumentFile`, `fileToDataUrl`, `urlToDataUrl`, `copyToClipboard` (with `execCommand` fallback), `downloadTextFile`, and `formatRelativeTime`.

---

## 3. Page-by-Page Forensic Audit

### Page 1: Landing Page (`landing`)
- **Route / File:** `/` · `src/pages/LandingPage.tsx`
- **Purpose:** Public introduction to ACCESSIFY's mission, capabilities, real-world examples, and accessibility standards, funneling users into the workspace.
- **Header & Navigation:**
  - Sticky `h-16` 3-zone header: `ACCESSIFY` anchor (`#top`), desktop `<nav>` links (`Capabilities`, `Real Scenarios`, `Standards`, `Preferences` button → `settings`), primary CTA (`Open Dashboard` → `dashboard`), and mobile menu toggle (`md:hidden`) opening a vertical dropdown nav.
- **Visible Sections:**
  1. **Hero Split (`#top`):** Kicker (`TC3 · Accessible Everything`), display `<h1>` (`"Making Digital Experiences Accessible to Everyone."`), mission copy, primary CTA (`Open Workspace` → `dashboard`), secondary CTA (`Analyze an Image` → `image`), unboxed metadata line, right-column hero photo (`HERO_IMAGE`) with styled icon/text fallback on load error (`heroError`), and 4-column quiet capability summary strip below.
  2. **Asymmetric Capabilities Bento (`#capabilities`):** 4 numbered cards (`01` wide `lg:col-span-2` AI Image Understanding Studio, `02` Smart Text Reader, `03` Live Caption Studio, `04` wide `lg:col-span-2` Smart Accessibility Assistant), each with direct navigation button.
  3. **Real-World Scenarios (`#examples`):** Header with `Test these samples live` button → `image`, plus 2 scenario cards (`Public Transit · Navigation & OCR` and `Daily Living · Small Print & Context`) displaying the generated sample photos (`SAMPLE_IMAGES`) with error fallbacks.
  4. **Standards & Privacy (`#standards`):** 3-column summary (`Full Keyboard Navigation`, `Screen-Reader & Low-Vision Ready`, `Minimal Local Storage`) + deep navy closing CTA banner (`Open Dashboard`).
  5. **Footer:** Brand mark, tagline, and 5 text navigation buttons (`Image Studio`, `Text Reader`, `Live Captions`, `AI Assistant`, `Settings`).
- **Forms / Uploads:** None.
- **States:** Image load-error fallback containers for all 3 images (`heroError`, `transitError`, `labelError`); mobile nav open/closed state.
- **Responsive & Keyboard:** Single-column stack on mobile (`390px`), 2-col grids on tablet (`768px`), 12-col hero + 3-col bento on desktop (`1440px`). All links/buttons keyboard focusable; header brand click scrolls smoothly (`window.scrollTo({behavior: 'smooth'})`).

---

### Page 2: Accessibility Dashboard (`dashboard`)
- **Route / File:** `/#dashboard` · `src/pages/DashboardPage.tsx`
- **Purpose:** Workspace home giving one-click access to all four tools, live local usage statistics, recent activity titles, active session handoff banner, and immediate display toggles.
- **Header Actions:** `All Accessibility Settings` button → `settings`.
- **Visible Sections:**
  1. **Active Session Context Banner (conditional):** Appears only when `activeImageContext` or `activeDocumentContext` is populated in session memory; shows active filename/title and `Ask Assistant` CTA → `assistant`.
  2. **Assistive Tools Grid (`#tools-heading`):** 2x2 grid (`sm:grid-cols-2`) of full-card `<button>`s for Image Studio, Text Reader, Live Captions, and AI Assistant showing icon, keyboard shortcut (`Alt + 2`–`Alt + 5`), description, and real per-tool local session count (`Not used yet` or `{n} sessions recorded`).
  3. **Usage Overview (`#usage-heading`, `lg:col-span-7`):** 4 tabular numeric counters (`Images analyzed`, `Texts read`, `Caption sessions`, `Questions asked`) read from `localStorage` (`accessify_usage_counts_v1`).
  4. **Recent Activity (`lg:col-span-7`):** Shows up to 8 recent metadata entries (`title`, tool label, relative time, `Open` button) from `accessify_activity_meta_v1`, plus `Clear log` button and total action count footer. Empty state displays dashed box with `Start with Image Studio` button.
  5. **Quick Accessibility Controls (`#shortcuts-heading`, `lg:col-span-5`):** 3-button Display Theme group (`Light`, `Dark`, `Contrast`), 3-button Text Size group (`Standard`, `Large`, `Extra Large`), checkboxes for `Dyslexia-friendly font (Lexend)` and `Reduced motion`, and `View keyboard shortcuts & full settings` button → `settings`.
- **Forms / Uploads:** Theme/font-scale toggle buttons and two checkboxes; no file uploads.
- **States:** Conditional active-context banner, populated vs empty recent activity state.

---

### Page 3: Image Understanding Studio (`image`)
- **Route / File:** `/#image` · `src/pages/ImageStudioPage.tsx`
- **Purpose:** Upload or select sample images for real Gemini Vision accessibility analysis with structured output, audio playback, export, and assistant handoff.
- **Header Actions:** `Ask Assistant About This Image` button → `assistant` (visible when `result` exists).
- **Visible Sections (12-column grid: `lg:col-span-5` left / `lg:col-span-7` right):**
  1. **Drag-and-Drop Upload Card (left):** Hidden `<input id="image-file-input" type="file" accept="image/png,image/jpeg,image/webp">` + drag/drop handlers (`onDragOver`, `onDragLeave`, `onDrop`).
     - Empty upload state: Upload icon, instructions (`PNG, JPEG, and WebP up to 8 MB`), `Choose Image` label button.
     - Selected file state: Image preview (`max-h-80 object-contain`), filename, `Replace` label, `Clear` button (disabled while analyzing).
  2. **Try a Real-World Example Card (left):** Two interactive sample buttons (`Train station sign`, `Vitamin bottle label`) that fetch the local generated JPGs, convert to base64, and invoke live `/api/analyze-image`.
  3. **Re-analyze Button (left, conditional):** Shown when `selectedFile && !analyzing`.
  4. **Results Panel (right, `aria-live="polite"`):**
     - **Error State (`role="alert"`):** Error banner with `Retry analysis` button.
     - **Loading State:** Spinner + `"Analyzing visual details, layout, and readable text…"` + 6-bar pulse skeleton.
     - **Empty State:** Icon + `"Waiting for an image"` instructions.
     - **Success State:**
       - Top action bar: `Listen to Full Description` / `Stop Listening` toggle, `Copy All`, `Download Report` (`.txt`), plus browser-unsupported warning if `!speech.supported`.
       - `Short Description` card: `Listen`/`Stop` button, `Copy` button, summary paragraph.
       - `Detailed Description` card: `Listen`/`Stop` button, detailed paragraph, 2-col sub-grid for `Surroundings & Setting` and `Practical Context`.
       - 2-col row: `Text in Image` (OCR text in monospace + `Copy` button, or `"No clearly legible text was detected"`) and `Key Objects` (bulleted list).
       - `Copy-Ready Alt Text` card: `Copy Alt Text` button + concise alt text.
- **Accepted Files & Validation:** Client (`validateImageFile`) and server (`/api/analyze-image`) both enforce `image/png`, `image/jpeg`, `image/webp` and `> 0 && <= 8 MB`.

---

### Page 4: Smart Text Reader (`reader`)
- **Route / File:** `/#reader` · `src/pages/TextReaderPage.tsx`
- **Purpose:** Paste text or upload `.txt`, `.md`, or `.pdf` documents to read aloud via Speech Synthesis with speed control, voice selection, and live word highlighting.
- **Header Actions:** `Simplify with Assistant` button → `assistant` (visible when `text.trim()` is non-empty).
- **Top Alerts (conditional):** Browser SpeechSynthesis unsupported warning (`role="alert"`), document/upload error alert, and `speech.error` alert.
- **Visible Sections (12-column grid: `lg:col-span-4` left / `lg:col-span-8` right):**
  1. **Document Upload Dropzone (left):** Drag-and-drop + `<input id="doc-file-input" accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf">`. Displays `Choose File` label + `Load Sample` button (`SAMPLE_READING_TEXT`). Shows spinner (`Extracting PDF text…`) while calling `/api/extract-document`.
  2. **Playback Controls Card (left):**
     - `Read Aloud` / `Pause` / `Resume` button + `Stop` button.
     - `Reading Speed` range slider (`0.5`–`2.0`, step `0.1`, default from `preferences.defaultSpeechRate`).
     - `Voice` `<select>` populated from `window.speechSynthesis.getVoices()`.
     - Footer metrics: `{wordCount} words` and `~{estMinutes} min read` (`Ready` when empty).
  3. **Text Editor / Highlighted Reading Surface (right):**
     - Top bar: Optional title `<input id="doc-title-input">` + `Copy`, `Download` (`.txt`), `Clear` buttons.
     - When `speech.status === 'idle'`: Editable `<textarea id="reader-textarea" rows={14}>`.
     - When `speech.status !== 'idle'`: Swaps to read-only scrollable `<div>` (`aria-label="Live highlighted reading view"`) displaying status (`Reading aloud now` / `Playback paused`), boundary support note, and `<mark className="spoken-word">` around the active word range.
- **Accepted Files & Validation:** `.txt`, `.md`, `.pdf` up to `10 MB`; `.txt`/`.md` read locally via `File.text()`, `.pdf` extracted transiently via `POST /api/extract-document`.

---

### Page 5: Live Caption Studio (`captions`)
- **Route / File:** `/#captions` · `src/pages/LiveCaptionsPage.tsx`
- **Purpose:** Real-time microphone speech-to-text captions rendered in large high-contrast typography using the browser Web Speech API.
- **Browser Capability Branching:**
  - **Unsupported State (`!isSupported`):** Renders a single warning panel (`role="alert"`) explaining that `SpeechRecognition` is unavailable, listing compatible browsers (Chrome, Edge, Safari) and Firefox limitations, with a `Return to Dashboard` button. Never renders fake captions.
  - **Supported State:**
    1. **Controls Toolbar:** `Start Captions` / `Pause` / `Resume Listening` button, `Stop` button, live status text (`Ready to start`, `Listening to microphone`, `Paused`), `Language` `<select>` (9 languages from `CAPTION_LANGUAGES`, disabled while listening), and caption text-size segmented group (`A`, `A+`, `A++`).
    2. **Error Alert (conditional):** Handles `not-allowed`, `service-not-allowed`, `audio-capture`, `network`, and generic recognition errors.
    3. **Live Caption Output (`bg-[var(--navy)] text-white`, `aria-live="polite"`):** Empty state with mic icon & prompt, or timestamped `finalLines` + italic `interimText` with auto-scroll anchor.
    4. **Export Bar:** `Copy Transcript`, `Download TXT`, `Clear`, plus privacy/accuracy limitation note.

---

### Page 6: AI Accessibility Assistant (`assistant`)
- **Route / File:** `/#assistant` · `src/pages/AssistantPage.tsx`
- **Purpose:** Conversational Q&A and plain-language simplification powered by Gemini, optionally grounded in the active session image and/or document.
- **Header Actions:** `Clear Chat` button (visible when `messages.length > 0`).
- **Visible Sections (12-column grid: `lg:col-span-4` left / `lg:col-span-8` right):**
  1. **Active Context & Options Card (left `<aside>`):**
     - Empty context state: Two quick buttons (`Analyze an Image` → `image`, `Load a Document` → `reader`).
     - Active image card (when `activeImageContext` exists): Thumbnail, filename, `Use image in replies` checkbox (`includeImage`), remove `X` button.
     - Active document card (when `activeDocumentContext` exists): Title, word count, `Use document in replies` checkbox (`includeDoc`), remove `X` button.
     - `Plain language mode` checkbox (`simpleLanguage`, default `true`).
  2. **Suggested Prompts Card (left `<aside>`):** 3 context-aware prompt buttons dynamically tailored to image context, document context, or general accessibility.
  3. **Conversation Container (right `<section>`, `min-h-[540px] max-h-[72vh]`):**
     - Scrollable message log (`aria-live="polite"`): Empty welcome state, user & assistant bubbles with timestamps, per-assistant-message `Listen`/`Stop` and `Copy` buttons, loading indicator (`Preparing a clear response…`), and inline error alert.
     - Bottom input form: `<textarea id="assistant-input" rows={2}>` (`Enter` submits, `Shift+Enter` inserts newline) + `Send` button.

---

### Page 7: Accessibility Settings (`settings`)
- **Route / File:** `/#settings` · `src/pages/SettingsPage.tsx`
- **Purpose:** Persistent customization of visual theme, font scale, dyslexia typography, motion, focus rings, default speech rate, shortcut reference, and local privacy cleanup.
- **Header Actions:** `Reset Defaults` button.
- **Visible Sections (12-column grid: `lg:col-span-7` left / `lg:col-span-5` right):**
  1. **Display Theme (left):** 3 selector cards (`Light (Default)`, `Dark Deep Navy`, `High Contrast`) with `aria-pressed`.
  2. **Text & Reading (left):** 3 Font Size buttons (`Standard 100% (16px)`, `Large 112% (18px)`, `Extra Large 125% (20px)`), 3 toggle checkboxes (`Dyslexia-friendly font (Lexend)`, `Reduced motion`, `Enhanced keyboard focus indicators`), and a `Live Preview` box.
  3. **Default Speech Speed (left):** Range slider (`0.5×`–`2.0×`, step `0.1`).
  4. **Keyboard Shortcuts (right):** 9-row table of global shortcuts (`KEYBOARD_SHORTCUTS`).
  5. **Privacy & Local Data (right):** Explanation of non-retention policy, recorded entry count (`activity.length`), and `Clear Local Activity Log` button.

---

## 4. Explicitly Flagged Gaps, Edge Cases & Technical Nuances

1. **Mobile Drawer Focus Management (`WorkspaceLayout.tsx`):** Opening the mobile sidebar drawer renders `role="dialog" aria-modal="true"` and closes on `Escape`, but does **not** automatically move focus into the drawer or trap `Tab` focus inside it.
2. **Smooth Scroll vs. Reduced Motion:** `LiveCaptionsPage.tsx` (line 89), `AssistantPage.tsx` (line 48), and `LandingPage.tsx` (line 36) pass `{behavior: 'smooth'}` directly to `scrollIntoView` / `window.scrollTo` in JavaScript; CSS `scroll-behavior: auto !important` inside `.reduced-motion` does not always override programmatic JS `behavior: 'smooth'` in all browsers.
3. **File Picker `<label>` Keyboard Activation (`ImageStudioPage.tsx`, `TextReaderPage.tsx`):** Both upload dropzones hide `<input type="file" className="sr-only">` and use styled `<label htmlFor="...">` elements as the visible trigger rather than a `<button>` calling `fileInputRef.current?.click()`. Across browsers/screen readers, `<label>` activation via `Space`/`Enter` is less consistent than native `<button>` + hidden `<input tabIndex={-1}>`.
4. **Speed Slider Mid-Playback (`TextReaderPage.tsx`):** Adjusting the speed slider while playing calls `speech.speak(text, {key: 'reader', rateOverride: val})`, which restarts narration from character 0 because Web Speech API does not support live rate mutation without re-queuing.
5. **Assistant Chat Persistence (`AssistantPage.tsx`):** Chat `messages` live strictly in component-local `useState`; navigating away to another page and returning clears the chat transcript (while `activeImageContext` and `activeDocumentContext` persist in `AccessibilityContext` memory).
6. **Image Context Checkbox Reset (`AssistantPage.tsx`):** `includeImage` and `includeDoc` are local booleans defaulting to `true`; if a user unchecks one, clears or swaps the image in Image Studio, and returns, `includeImage` remains `false` if the component stayed unmounted/remounted (remount resets to `true`, same session stays `true`).
7. **No Automated Test Suite:** `package.json` includes `lint` (`tsc --noEmit`) and `build` (`vite build`), with no unit/E2E test runner (`vitest`/`playwright`) configured.
8. **Production `start` Script (`package.json`):** `"start": "node server.ts"` relies on Node 22.18+ native TypeScript type stripping (or running via `tsx server.ts` on older Node runtimes / platforms like Vercel).
