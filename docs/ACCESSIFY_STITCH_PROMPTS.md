# ACCESSIFY — Google Stitch Ready-to-Paste Prompts

Use these seven prompts in order inside Google Stitch. All prompts share one cohesive Swiss-editorial, accessibility-first design language so every screen belongs to a single unified product.

**Shared Design System Preamble (Referenced Across All Prompts):**
- Product: **ACCESSIFY – Accessibility Without Barriers** (Tagline: *"Making Digital Experiences Accessible to Everyone."*)
- Aesthetic: High-clarity Swiss editorial + calm assistive SaaS. Default Light theme (`#F8FAFC` cool slate canvas, `#FFFFFF` flat surface cards, `1px solid #E2E8F0` hairline borders, `#0F172A` deep navy headings, `#475569` muted body text, `#1D4ED8` electric blue primary actions). Also supports Dark deep-navy (`#060D1A`) and AAA High Contrast (`#000000` / `#FFFFFF` / `#FFFF00`).
- Typography: `Plus Jakarta Sans` headings, `Public Sans` body (`1.6` line-height), `JetBrains Mono` (`tabular-nums`) for counts, timestamps, speeds, and keyboard shortcut badges.
- Strict Rules: No decorative neon glows, no pill badge sandwiches on cards, no pulsing green status dots, no thick colored left accent borders, no nested cards inside cards, no fake analytics or simulated AI data. Every interactive control must have `44px+` mobile tap height and crisp `:focus-visible` outlines.

---

## Prompt 1: ACCESSIFY Landing Page

```text
Design the public Landing Page for ACCESSIFY — Accessibility Without Barriers ("Making Digital Experiences Accessible to Everyone."), an AI-powered accessibility platform for people with visual impairments, hearing impairments, dyslexia, and cognitive accessibility needs (ATLAS Hackathon 2026 — TC3 Accessible Everything).

VISUAL SYSTEM:
- Light high-clarity default theme: cool slate canvas (#F8FAFC), crisp white surfaces (#FFFFFF), subtle 1px borders (#E2E8F0), deep navy ink (#0F172A), muted slate body (#475569), electric blue primary CTAs (#1D4ED8).
- Typography: Plus Jakarta Sans for display headings (tight tracking, balanced wrapping), Public Sans for body copy, JetBrains Mono tabular numerals for numbered indices.
- Swiss editorial restraint: generous whitespace, single-elevation flat cards, zero pill badge sandwiches, zero pulsing dots, zero decorative blobs.

LAYOUT & SECTIONS (1440px desktop, 768px tablet, 390px mobile):
1. Top Navigation Bar (64px sticky, exact 3-zone row):
   - Left: "ACCESSIFY" bold wordmark only.
   - Center: 4 single-line text links ("Capabilities", "Real Scenarios", "Standards", "Preferences").
   - Right: 1 primary electric-blue button ("Open Dashboard") + mobile hamburger button below 768px.
2. Hero Split Section (white surface, 12-column grid):
   - Left (6 cols): Quiet kicker "TC3 · Accessible Everything", display H1 "Making Digital Experiences Accessible to Everyone.", concise value paragraph, primary CTA "Open Workspace", secondary outlined CTA "Analyze an Image", and quiet inline metadata ("Real Gemini Vision analysis · Browser-native speech · Zero cloud file retention").
   - Right (6 cols): Clean rounded documentary photograph of a blind woman wearing headphones working independently with a laptop and braille display at a sunlit desk.
   - Below Hero Split (border-top divider, 4-column summary row): "Four Integrated Studios", "Light, Dark & High Contrast", "Honest Browser APIs", "Private by Default".
3. Asymmetric Capabilities Bento Grid ("Platform Capabilities"):
   - Card 01 (2 columns wide): "AI Image Understanding Studio" with description, file-support metadata ("PNG, JPEG, WebP · Up to 8 MB · Instant listen"), and "Open Image Studio →" link.
   - Card 02 (1 column): "Smart Text Reader" (TXT, MD, PDF, speed control, word highlighting) with "Open Text Reader →".
   - Card 03 (1 column): "Live Caption Studio" (real-time microphone captions, language selection, transcript export) with "Open Live Captions →".
   - Card 04 (2 columns wide): "Smart Accessibility Assistant" (contextual Q&A, plain-language mode, audio playback) with "Open AI Assistant →".
4. Real-World Scenarios Section ("Built for everyday moments that matter", white surface):
   - Section header with "Test these samples live →" outlined button.
   - 2 equal photo cards: "Public Transit · Navigation & OCR" (train station Platform 4 overhead sign) and "Daily Living · Small Print & Context" (Daily Vitamin D3 bottle label).
5. Accessibility Standards & Closing CTA:
   - 3-column grid: "Full Keyboard Navigation" (Alt+1–6, Alt+H, Alt+D), "Screen-Reader & Low-Vision Ready", "Minimal Local Storage".
   - Deep navy (#0B162C) closing banner with white text ("Ready to explore digital content without barriers?") and electric blue "Open Dashboard →" button.
   - Quiet 1-row footer with wordmark, tagline, and 5 studio links.

ACCESSIBILITY:
- Skip-to-main-content link, strong focus outlines, WCAG AA+ contrast everywhere, responsive 1-column mobile stack at 390px.
```

---

## Prompt 2: Accessibility Dashboard

```text
Design the Accessibility Dashboard inside the unified ACCESSIFY workspace shell, matching the Swiss-editorial light-default visual system (#F8FAFC canvas, #FFFFFF surfaces, #0F172A deep navy ink, #1D4ED8 electric blue accent, Plus Jakarta Sans + Public Sans + JetBrains Mono).

SHARED WORKSPACE SHELL (include cleanly):
- Left Sidebar (256px on desktop, collapsible slide-over drawer on tablet/mobile): "ACCESSIFY" top link, 6 navigation items ("Dashboard" active, "Image Studio", "Text Reader", "Live Captions", "AI Assistant", "Settings") with subtle keyboard shortcut hints (⌥1–⌥6), and bottom "Back to Home" link + note: "Uploads stay in memory and are never saved to browser storage."
- Sticky 64px Top Header: Mobile menu button + "Workspace / Accessibility Dashboard" breadcrumb on left; "Contrast" toggle button and Light/Dark theme icon button on right.

PAGE HEADER:
- H1: "Accessibility Dashboard", concise welcome subtitle, and right-aligned secondary button "All Accessibility Settings".

CONTENT HIERARCHY (max-w-6xl):
1. Conditional Active Session Context Banner (soft blue #EFF6FF surface):
   - Shows currently loaded in-memory Image filename and/or Document title with an "Ask Assistant →" primary button.
2. Assistive Tools Grid (2x2 grid on desktop/tablet, 1 column on mobile):
   - 4 interactive full-card buttons: "Image Understanding Studio" (Alt + 2), "Smart Text Reader" (Alt + 3), "Live Caption Studio" (Alt + 4), "Accessibility Assistant" (Alt + 5).
   - Each card shows top icon + monospace shortcut hint, title, 2-line description, bottom hairline divider with real local count ("Not used yet" or "N sessions recorded") and "Open →".
3. Lower 12-Column Split (7 cols left / 5 cols right):
   - Left Column — Card A "Usage Overview": Subtitle "Local counts only · No files stored" and 4 tabular metric counters ("Images analyzed", "Texts read", "Caption sessions", "Questions asked").
   - Left Column — Card B "Recent Activity": Header with "Clear log" button; clean divided list of up to 8 recent entries (title, tool label, relative timestamp, "Open" link) plus an honest dashed empty state ("No activity recorded yet" + "Start with Image Studio →" button).
   - Right Column — "Quick Accessibility Controls": 3-up Display Theme buttons ("Light", "Dark", "Contrast"), 3-up Text Size buttons ("Standard", "Large", "Extra Large"), toggle switches for "Dyslexia-friendly font (Lexend)" and "Reduced motion", and bottom button "View keyboard shortcuts & full settings".

ACCESSIBILITY:
- Zero fake analytics, zero decorative pills, 44px minimum control height on mobile, clear focus rings.
```

---

## Prompt 3: Image Understanding Studio

```text
Design the Image Understanding Studio page for ACCESSIFY inside the same unified Workspace Shell (256px left sidebar with "Image Studio" active, 64px top bar with Contrast and Theme toggles).

PAGE HEADER:
- H1: "Image Understanding Studio"
- Subtitle: "Upload a photo, sign, document, or label to generate screen-reader descriptions, extracted text, visual context, and audio playback."
- Right action (shown when results exist): primary electric blue button "Ask Assistant About This Image".

MAIN 12-COLUMN WORKSPACE (5 cols left / 7 cols right on 1440px desktop; stacked cleanly on 768px and 390px):
1. Left Column (Input & Examples):
   - Dashed Drag-and-Drop Upload Card (accepts PNG, JPEG, WebP up to 8 MB):
     * Empty state: centered upload icon, "Drop an image here or browse files", size/privacy note, primary "Choose Image" button.
     * Loaded state: clean contained image preview, filename, "Replace" and "Clear" buttons.
   - "Try a real-world example" Card: 2 clickable sample rows with thumbnails ("Train station sign" and "Vitamin bottle label") that run real Gemini Vision analysis.
   - Secondary full-width "Re-analyze image" button when an image is loaded.
2. Right Column (Analysis Output with aria-live="polite"):
   - Top Action Bar (when results are ready): primary "Listen to Full Description" / "Stop Listening" toggle, "Copy All", and "Download Report" (.txt).
   - Stacked Result Cards (flat white cards, 1px borders, no nested boxes):
     * "Short Description": Listen + Copy buttons in header, 1–2 sentence clear screen-reader summary.
     * "Detailed Description": Listen button in header, natural-language spatial description, and 2-column sub-grid separated by a top hairline border for "Surroundings & Setting" and "Practical Context".
     * 2-Column Row: "Text in Image" (monospace OCR block + Copy button, or honest empty notice) next to "Key Objects" (clean bulleted list).
     * "Copy-Ready Alt Text": Copy Alt Text button + concise WCAG alt text.
   - Also design clear Loading (spinner + calm skeleton placeholders), Empty ("Waiting for an image"), and Error (alert banner with "Retry analysis" button) states.

VISUAL STYLE:
- Crisp light Swiss editorial (#F8FAFC canvas, #FFFFFF cards, #1D4ED8 primary listen/handoff actions, #0F172A headings, 44px mobile touch targets).
```

---

## Prompt 4: Smart Text Reader

```text
Design the Smart Text Reader page for ACCESSIFY inside the unified Workspace Shell (256px left sidebar with "Text Reader" active, 64px top bar with Contrast and Theme toggles).

PAGE HEADER:
- H1: "Smart Text Reader"
- Subtitle: "Paste text or upload TXT, MD, or PDF documents to listen with natural browser speech, adjustable speed, and live word highlighting."
- Right action (when text is present): primary electric blue button "Simplify with Assistant".

MAIN 12-COLUMN WORKSPACE (4 cols left / 8 cols right on 1440px desktop; stacked on 768px and 390px):
1. Left Column (Document Input & Playback Controls):
   - Drag-and-Drop Document Card: accepts TXT, MD (instant local), and PDF (up to 10 MB); includes primary "Choose File" button and outlined "Load Sample" button; shows loading spinner "Extracting PDF text… Processed transiently with no storage" during PDF extraction.
   - "Playback Controls" Card:
     * Transport row: primary "Read Aloud" / "Pause" / "Resume" button + outlined "Stop" button.
     * "Reading Speed" range slider (0.5× to 2.0×, step 0.1) with JetBrains Mono tabular readout (e.g., "1.0×") and scale labels.
     * "Voice" dropdown selector populated from system Speech Synthesis voices.
     * Bottom hairline summary row: "{N} words" on left, "~{N} min read" on right.
2. Right Column (Reading Surface Card):
   - Top bar: Optional title input ("Optional title (e.g., Lecture Notes)") on left + "Copy", "Download", and "Clear" buttons on right.
   - Main Text Area (min-height 340px):
     * Idle state: clean, generous editable textarea for pasting or editing text.
     * Active/Paused playback state: switches to a calm, comfortable high-legibility reading surface showing playback status ("Reading aloud now"), word-highlighting availability note, and an active high-contrast highlight mark behind the currently spoken word.
- Include honest top alert states for unsupported browser Speech Synthesis, file validation errors, or speech playback errors.

VISUAL STYLE:
- High-legibility reading ergonomics: comfortable 1.85 line-height in active reading view, subtle highlight mark (#DBEAFE / #0F172A in light mode), zero visual clutter.
```

---

## Prompt 5: Live Caption Studio

```text
Design the Live Caption Studio page for ACCESSIFY inside the unified Workspace Shell (256px left sidebar with "Live Captions" active, 64px top bar with Contrast and Theme toggles).

PAGE HEADER:
- H1: "Live Caption Studio"
- Subtitle: "Convert microphone speech into large, high-contrast captions in real time using browser speech recognition."

MAIN SINGLE-COLUMN WORKSPACE (max-w-6xl):
1. Top Controls Toolbar Card (horizontal bar on desktop, 2 clean rows on mobile/tablet):
   - Left group: Primary "Start Captions" / "Pause" / "Resume Listening" button, outlined "Stop" button, and plain-text status indicator ("Ready to start", "Listening to microphone", or "Paused" — no pulsing fake dots).
   - Right group: "Language" dropdown (9 locales including en-US, en-GB, hi-IN, es-ES, fr-FR, de-DE, ja-JP, pt-BR, zh-CN) + segmented Caption Text Size selector ("A", "A+", "A++").
2. Dominant Live Caption Display Stage (deep navy #0B162C surface with crisp white typography, min-height 360px, max-height 540px, generous padding):
   - Empty state: microphone icon, "Captions will appear here" (or "Speak clearly into your microphone…"), and permission guidance.
   - Active state: timestamped final caption lines in large scalable typography (20px–36px) with subtle monospace timestamps, plus italic light-blue interim spoken text at the bottom.
3. Bottom Export & Limitations Bar:
   - Left: "Copy Transcript", "Download TXT", and "Clear" buttons.
   - Right: Quiet note explaining microphone/noise/browser-language accuracy dependencies and memory-only privacy.
4. Also provide the Unsupported-Browser Fallback View:
   - Calm amber warning card explaining that ACCESSIFY uses real Web Speech Recognition without simulating fake captions, listing supported browsers (Chrome, Edge, Safari) and a "Return to Dashboard" button.

ACCESSIBILITY:
- aria-live="polite" caption stage, maximum foreground/background contrast on the caption surface, 44px touch targets.
```

---

## Prompt 6: AI Accessibility Assistant

```text
Design the AI Accessibility Assistant page for ACCESSIFY inside the unified Workspace Shell (256px left sidebar with "AI Assistant" active, 64px top bar with Contrast and Theme toggles).

PAGE HEADER:
- H1: "Accessibility Assistant"
- Subtitle: "Ask questions about your active image or document and turn complicated text into clear, easy-to-read explanations."
- Right action (when conversation has messages): outlined "Clear Chat" button.

MAIN 12-COLUMN WORKSPACE (4 cols left context rail / 8 cols right conversation viewport):
1. Left Column (Context & Guidance):
   - "Active Context" Card:
     * When empty: message "No image or document is attached right now." + two quick buttons ("Analyze an Image", "Load a Document").
     * When an image or document is active in session: clean attached-context sub-card with thumbnail/filename or document title/word count, "Use image/document in replies" checkbox, and remove (X) button.
     * Separated by a hairline divider: "Plain language mode" toggle switch with helper text ("Short sentences and everyday words instead of jargon.").
   - "Suggested Prompts" Card: 3 full-width clickable prompt buttons tailored to the active image, document, or general accessibility.
2. Right Column (Conversation Container, min-height 540px, max-height 72vh):
   - Scrollable message area (aria-live="polite"):
     * Empty welcome state: chat icon, "Ask anything about your content", concise guidance.
     * User messages: right-aligned electric-blue bubbles (#1D4ED8) with "You · HH:MM" meta line above.
     * Assistant messages: left-aligned crisp cool-slate bordered bubbles (#F8FAFC) with "ACCESSIFY Assistant · HH:MM" meta line above, plus compact "Listen" / "Stop" and "Copy" action buttons directly beneath each reply.
     * Loading state ("Preparing a clear response…") and inline error alert when API calls fail.
   - Pinned Bottom Composer: 2-row textarea ("Ask a question or paste confusing text to simplify…") paired with a 48px primary "Send" button.

ACCESSIBILITY:
- Clean linear reading order for screen readers, zero markdown-table clutter, instant TTS listening on every AI reply.
```

---

## Prompt 7: Accessibility Settings

```text
Design the Accessibility Settings page for ACCESSIFY inside the unified Workspace Shell (256px left sidebar with "Settings" active, 64px top bar with Contrast and Theme toggles).

PAGE HEADER:
- H1: "Accessibility Settings"
- Subtitle: "Customize theme contrast, text scaling, reading typeface, focus outlines, motion, and default speech speed. Changes apply immediately."
- Right action: outlined "Reset Defaults" button.

MAIN 12-COLUMN WORKSPACE (7 cols left / 5 cols right on 1440px desktop; stacked on 768px and 390px):
1. Left Column (Live Controls):
   - Card 1 — "Display Theme": 3 interactive option cards ("Light (Default)", "Dark Deep Navy", "High Contrast") with icon, title, short description, and clear active electric-blue border/soft tint.
   - Card 2 — "Text & Reading":
     * "Font Size" 3-button segmented grid: "Standard (100% / 16px)", "Large (112% / 18px)", "Extra Large (125% / 20px)".
     * Divided toggle rows: "Dyslexia-friendly font (Lexend)" (wider letter spacing & 1.75 line height), "Reduced motion", and "Enhanced keyboard focus indicators".
     * Embedded "Live Preview" box demonstrating the chosen font, size, and contrast immediately.
   - Card 3 — "Default Speech Speed": Title, helper copy, JetBrains Mono tabular readout (e.g., "1.0×"), and range slider (0.5×–2.0×).
2. Right Column (Reference & Privacy):
   - Card 4 — "Keyboard Shortcuts": Clean divided list of 9 shortcuts (Alt+1 through Alt+6, Alt+H, Alt+D, Tab/Shift+Tab) with crisp monospace <kbd> keycaps.
   - Card 5 — "Privacy & Local Data": Clear explanation that uploaded images, PDFs, and voice transcripts are never stored, tabular count of "Recorded activity entries", and full-width outlined danger button "Clear Local Activity Log".

ACCESSIBILITY:
- Every setting updates the interface immediately, adheres to WCAG AA/AAA contrast across all 3 theme modes, and maintains clean 44px mobile touch targets.
```
