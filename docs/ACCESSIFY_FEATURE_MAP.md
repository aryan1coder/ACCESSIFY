# ACCESSIFY — Complete Functionality & Dependency Map

This inventory maps every implemented user-facing capability in ACCESSIFY to its source component, trigger interaction, API/browser dependency, cross-component data flow, and verification status.

---

## 1. Image Understanding Studio (`src/pages/ImageStudioPage.tsx`)

| Feature | Trigger / User Interaction | Expected Result | API / Browser API | Backend Dependency | Cross-Component Data | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Drag-and-drop & File Picker Upload | Drop file onto dropzone or select via `#image-file-input` | Reads file as Data URL, previews image (`max-h-80`), triggers analysis | `FileReader.readAsDataURL` (`fileHelpers.ts`) | None for validation/preview | Writes `activeImageContext` in `AccessibilityContext` | Implemented |
| File Type & Size Validation | Upload invalid MIME or `> 8 MB` or `0 B` file | Rejects upload, sets inline error alert, fires error toast | `validateImageFile` (client) + server MIME/size check | Double-checked in `/api/analyze-image` | `notify(..., 'error')` | Implemented |
| Real-World Sample Images | Click `Train station sign` or `Vitamin bottle label` | Fetches local JPG asset, converts to Data URL, displays preview, calls Gemini Vision | `fetch` + `FileReader` (`urlToDataUrl`) | Calls `POST /api/analyze-image` | Updates `activeImageContext` & `recordActivity('image', ...)` | Implemented |
| Gemini Vision Analysis | Automatic after upload/sample, or click `Re-analyze image` / `Retry analysis` | Returns structured JSON: `shortDescription`, `detailedDescription`, `objects[]`, `surroundings`, `extractedText`, `visualContext`, `altText` | `POST /api/analyze-image` | Express → `@google/genai` (`ai.interactions.create`, `model: 'gemini-helium'`, `store: false`, JSON schema) | Stores `analysis` inside `activeImageContext` | Implemented |
| Short & Detailed Descriptions | View cards after analysis completes | Displays 1–2 sentence screen-reader summary + detailed spatial paragraph + surroundings & practical context | React state (`result`) | None | None | Implemented |
| Object Identification & OCR Text | View `Key Objects` and `Text in Image` cards | Renders bulleted object list and monospace visible text (or honest empty-text notice) | React state (`result.objects`, `result.extractedText`) | Returned from `/api/analyze-image` | None | Implemented |
| WCAG Alt Text & Report Export | Click `Copy`, `Copy Alt Text`, `Copy All`, or `Download Report` | Copies requested text or downloads `<fileName>-description.txt` + shows toast | `navigator.clipboard.writeText` (with `execCommand` fallback) + `Blob` / `URL.createObjectURL` | None | `notify(..., 'success')` | Implemented |
| Text-to-Speech Playback | Click `Listen to Full Description`, `Short Description > Listen`, or `Detailed Description > Listen` | Reads aloud at `preferences.defaultSpeechRate`; clicking `Stop` cancels playback | `window.speechSynthesis` (`useSpeechSynthesis`) | None | Reads `preferences.defaultSpeechRate` | Implemented |
| Clear Image Session | Click `Clear` | Stops speech, clears preview/results, resets `<input>`, clears `activeImageContext` | Browser DOM & React state | None | Clears `activeImageContext` across Dashboard & Assistant | Implemented |
| Assistant Handoff | Click `Ask Assistant About This Image` | Navigates to `#assistant` with `activeImageContext` already attached | `onNavigate('assistant')` | None | Passes `activeImageContext` (`base64`, `mimeType`, `fileName`, `analysis.shortDescription`) | Implemented |

---

## 2. Smart Text Reader (`src/pages/TextReaderPage.tsx`)

| Feature | Trigger / User Interaction | Expected Result | API / Browser API | Backend Dependency | Cross-Component Data | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Pasted Text & Optional Title | Type or paste into `#reader-textarea` and `#doc-title-input` | Updates word count, estimated read time, and active session document context | React state + `useEffect` | None | Syncs `activeDocumentContext` in `AccessibilityContext` | Implemented |
| Sample Passage Loader | Click `Load Sample` | Populates `Accessible Content Guide` title and `SAMPLE_READING_TEXT` | React state | None | Updates `activeDocumentContext` | Implemented |
| Local TXT / MD Upload | Drop or pick `.txt` or `.md` file (`<= 10 MB`) | Reads file text directly in browser without server call | `File.text()` | None | Sets `activeDocumentContext`, calls `recordActivity('reader', ...)` | Implemented |
| PDF Upload & Extraction | Drop or pick `.pdf` file (`<= 10 MB`) | Validates PDF, sends base64 payload, extracts clean reading-order plain text | `FileReader` + `POST /api/extract-document` | Express → `@google/genai` (`type: 'document'`, `mime_type: 'application/pdf'`, `store: false`) | Sets `activeDocumentContext`, calls `recordActivity('reader', ...)` | Implemented |
| Speech Voice Selection | Choose installed voice in `#voice-select` | Switches `SpeechSynthesisUtterance.voice`; stops active speech if playing | `window.speechSynthesis.getVoices()` + `voiceschanged` | None | Local hook state | Implemented |
| Play / Pause / Resume / Stop | Click `Read Aloud`, `Pause`, `Resume`, or `Stop` | Controls browser Speech Synthesis playback and swaps editor to live reading view | `window.speechSynthesis.speak / pause / resume / cancel` | None | Calls `recordActivity('reader', ...)` on start | Implemented |
| Adjustable Reading Speed | Drag `#speech-rate` (`0.5×`–`2.0×`) | Updates rate label & estimate; if currently playing, restarts speech at new rate | `SpeechSynthesisUtterance.rate` | None | Initialized from `preferences.defaultSpeechRate` | Implemented (restarts from start on live change) |
| Live Word Highlighting | Active during speech when voice emits boundary events | Highlights currently spoken word with `<mark className="spoken-word">`; notes browser dependency if silent | `SpeechSynthesisUtterance.onboundary` | None | Local hook state (`activeRange`, `boundarySeen`) | Implemented (voice/browser-dependent) |
| Copy, Download & Clear | Click `Copy`, `Download`, or `Clear` | Copies text, downloads `.txt`, or clears text/title/`activeDocumentContext` | Clipboard API + `Blob` download | None | Clears `activeDocumentContext` | Implemented |
| Assistant Handoff | Click `Simplify with Assistant` | Navigates to `#assistant` with extracted/pasted text attached | `onNavigate('assistant')` | None | Passes `activeDocumentContext` (`title`, `text`, `sourceType`) | Implemented |

---

## 3. Live Caption Studio (`src/pages/LiveCaptionsPage.tsx`)

| Feature | Trigger / User Interaction | Expected Result | API / Browser API | Backend Dependency | Cross-Component Data | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Browser Capability Detection | Page mount | Checks `window.SpeechRecognition \|\| window.webkitSpeechRecognition` | Web Speech API (`SpeechRecognition`) | None | None | Implemented |
| Unsupported-Browser Fallback | Open `#captions` on unsupported browser (e.g., Firefox) | Displays clear warning explaining real API usage, compatible browsers, and Dashboard button; never fakes captions | Conditional render on `!isSupported` | None | `onNavigate('dashboard')` | Implemented |
| Microphone Permission & Errors | Click `Start Captions` | Requests browser mic permission; maps `not-allowed`, `audio-capture`, `network` errors to clear alerts | `SpeechRecognition.start()` + `onerror` | Browser vendor speech engine | None | Implemented |
| Start / Pause / Resume / Stop | Click toolbar controls | Starts continuous interim+final recognition, auto-restarts on `onend` while `listening`, pauses/stops cleanly | `SpeechRecognition` (`continuous: true`, `interimResults: true`) | None | Calls `recordActivity('captions', ...)` on initial start | Implemented |
| Interim & Final Captions | Speak into microphone | Appends timestamped `finalLines` + italic `interimText`, auto-scrolls to bottom | `onresult` event parsing | None | Memory-only component state | Implemented |
| Language & Size Controls | Select `#caption-lang` (9 locales) or click `A` / `A+` / `A++` | Sets `recognition.lang` (disabled while listening) and scales caption text size | React state + `recognition.lang` | None | None | Implemented |
| Copy, Download & Clear | Click `Copy Transcript`, `Download TXT`, or `Clear` | Copies timestamped lines, downloads `accessify-captions-YYYY-MM-DD.txt`, or resets feed | Clipboard API + `Blob` download | None | `notify(...)` | Implemented |

---

## 4. AI Accessibility Assistant (`src/pages/AssistantPage.tsx`)

| Feature | Trigger / User Interaction | Expected Result | API / Browser API | Backend Dependency | Cross-Component Data | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Contextual Chat Interface | Type in `#assistant-input` and press `Enter` or click `Send` | Appends user message, posts up to 16 recent turns, displays assistant reply with timestamp | `POST /api/assistant` | Express → `@google/genai` (`ai.interactions.create`, `store: false`, stateless transcript replay) | Calls `recordActivity('assistant', ...)` | Implemented |
| Image Context Grounding | `activeImageContext` present & `Use image in replies` checked | Displays thumbnail/filename card; attaches base64 image + `analysisSummary` to Gemini request | `POST /api/assistant` (`imageContext`) | Server validates MIME/size and passes image block | Reads/clears `activeImageContext` | Implemented |
| Document Context Grounding | `activeDocumentContext` present & `Use document in replies` checked | Displays title/word count card; injects up to 12,000 chars into `system_instruction` | `POST /api/assistant` (`documentContext`) | Server injects excerpt into `system_instruction` | Reads/clears `activeDocumentContext` | Implemented |
| Plain-Language Toggle & Presets | Toggle `Plain language mode` or click 1 of 3 suggested prompts | Adjusts server system prompt for short everyday sentences; sends preset immediately | `POST /api/assistant` (`simpleLanguage`) | Server switches `styleInstruction` | None | Implemented |
| Response Copy & Speech Output | Click `Copy` or `Listen`/`Stop` below an assistant message | Copies reply text or reads reply aloud at `preferences.defaultSpeechRate` | Clipboard API + `window.speechSynthesis` | None | Reads `preferences.defaultSpeechRate` | Implemented |
| Clear Chat | Click `Clear Chat` | Stops speech, clears `messages` and `error` | React state | None | Leaves `activeImageContext`/`activeDocumentContext` intact | Implemented |

---

## 5. Dashboard, Settings & Global Platform Features

| Feature | Page / Component | User Interaction | Result / Persistence | Dependencies | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Light / Dark / High Contrast | `SettingsPage`, `DashboardPage`, `WorkspaceLayout`, `App.tsx` (`Alt+H`, `Alt+D`) | Click theme button or press shortcut | Updates `<html>` class (`.dark` / `.high-contrast`) and persists in `localStorage` (`accessify_preferences_v1`) | CSS custom properties (`src/index.css`) + `AccessibilityContext` | Implemented |
| Font Scaling (`100%`/`112%`/`125%`) | `SettingsPage`, `DashboardPage` | Click `Standard`, `Large`, or `Extra Large` | Sets `data-font-scale` on `<html>` (`16px` / `18px` / `20px`), persisted locally | `AccessibilityContext` | Implemented |
| Lexend Dyslexia Typography | `SettingsPage`, `DashboardPage` | Toggle checkbox | Toggles `.dyslexia-font` on `<html>` (Lexend + wider spacing + `1.75` line height) | Google Fonts (`Lexend`) + `AccessibilityContext` | Implemented |
| Reduced Motion & Enhanced Focus | `SettingsPage`, `DashboardPage` (reduced motion) | Toggle checkboxes | Toggles `.reduced-motion` and `.enhanced-focus` on `<html>` | `src/index.css` + `AccessibilityContext` | Implemented (JS smooth-scroll calls noted in Audit §4) |
| Default Speech Speed | `SettingsPage` | Adjust slider (`0.5×`–`2.0×`) | Saves `defaultSpeechRate` used as initial speed in Image, Reader, and Assistant | `AccessibilityContext` | Implemented |
| Privacy-Safe Activity & Counts | `DashboardPage`, `SettingsPage` | Automatic on tool actions; `Clear log` / `Clear Local Activity Log` | Saves only `{id, tool, title, timestamp}` (max 20) & integer counts in `localStorage`; zero file/text storage | `localStorage` (`accessify_activity_meta_v1`, `accessify_usage_counts_v1`) | Implemented |
| Global Keyboard Navigation & Shortcuts | `App.tsx`, `SettingsPage` | `Alt+1..6`, `Alt+H`, `Alt+D`, Skip link | Switches pages, moves focus to `#main-content`, toggles contrast/theme | `AccessifyShell` | Implemented |
| Server Health Check | `server.ts` | `GET /api/health` | Returns `{status: 'ok', configured: boolean}` | Express + `process.env.GEMINI_API_KEY` | Implemented (backend probe endpoint) |
