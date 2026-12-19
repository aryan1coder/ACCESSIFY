# ACCESSIFY — Stitch Design Specification & Page Structure

This specification defines the exact visual system, responsive grid structure (`1440px` desktop, `768px` tablet, `390px` mobile), content hierarchy, and state rules for recreating ACCESSIFY in Google Stitch without losing any functionality.

---

## 1. Unified Design System Tokens

### 1.1 Aesthetic & Visual Direction
- **Style:** Swiss editorial clarity paired with calm, precision-engineered accessibility SaaS.
- **Default Theme:** Light high-clarity mode (crisp `#FFFFFF` and `#F8FAFC` surfaces, deep navy `#0F172A` text, electric blue `#1D4ED8` primary actions).
- **Theme Variants Required:**
  - **Light (Default):** Canvas `#F8FAFC`, Surface `#FFFFFF`, Subtle Surface `#F1F5F9`, Ink `#0F172A`, Muted Ink `#475569`, Border `#E2E8F0`, Accent `#1D4ED8` (`#FFFFFF` on accent).
  - **Dark (Deep Navy):** Canvas `#060D1A`, Surface `#0D192E`, Subtle Surface `#13233E`, Ink `#F1F5F9`, Muted Ink `#A6B7CE`, Border `#1E2E4A`, Accent `#3B82F6` (`#060D1A` on accent).
  - **High Contrast (AAA):** Canvas `#000000`, Surface `#000000`, Ink `#FFFFFF`, Border `#FFFFFF` (`2px`), Accent & Focus Ring `#FFFF00` (`#000000` on accent).
- **Typography:**
  - Display & UI Headings: `Plus Jakarta Sans` (`600`, `700`, `800`, tight `-0.02em` tracking).
  - Body Copy: `Public Sans` (`400`, `500`, `600`, `1.6` line-height, `65–75ch` reading measure).
  - Dyslexia Alternative: `Lexend` with widened letter/word spacing when toggled.
  - Numerals & Shortcuts: `JetBrains Mono` (`tabular-nums`) strictly for counts, timestamps, playback speeds, and keycap hints.
- **Anti-Slop Constraints:**
  - Single-elevation flat cards with `1px` hairline borders (no nested card-within-card shadows, no thick `border-l-4` accent bars, no decorative gradient blobs or pulsing status dots, no static pill badges—render metadata inline with `·` separators).
  - Every interactive button/control meets `44px` minimum height on mobile (`40px`+ on desktop) and displays a clear `2px` (`3px` in enhanced/HC) `:focus-visible` outline.

---

## 2. Shared Workspace Shell (`Dashboard` + 4 Studios + `Settings`)

- **1440px Desktop:** Persistent `248px`–`256px` left sidebar (Brand `ACCESSIFY`, 6 workspace links with keyboard shortcut hints `⌥1`–`⌥6`, footer `Back to Home` link + memory-only privacy note) + sticky `64px` top bar (`Workspace / {Page Title}` breadcrumb left; `Contrast` button and Light/Dark toggle right) + centered `1152px` (`max-w-6xl`) main column with page `<h1>`, subtitle, and optional primary action slot.
- **768px Tablet:** Sidebar collapses into an accessible slide-over drawer triggered by the top-left menu button; breadcrumb and quick Contrast/Theme controls remain single-row in the `64px` header; multi-column studio grids tighten or stack cleanly.
- **390px Mobile:** Sticky `64px` top bar (menu trigger, truncated page title, Contrast icon/button, Theme toggle), slide-over drawer (`max-w-[85vw]`) with focus management and `Escape` close, single-column stacked content with `16px` horizontal padding.
- **Global Overlay Elements:** `Skip to main content` link at top-left on focus; polite `aria-live="polite"` announcer and bottom-right toast stack (`ToastRegion`).

---

## 3. Page-by-Page Layout Specifications

### 3.1 Landing Page (`/`)
- **Hierarchy:** Proposition → Capabilities → Real-World Proof → Standards & Privacy → Action.
- **1440px Desktop:**
  - `64px` sticky 3-zone top bar: `ACCESSIFY` wordmark (left) — 4 concise single-line links (`Capabilities`, `Real Scenarios`, `Standards`, `Preferences`) (center) — `Open Dashboard` primary CTA (right).
  - Hero split (`12-col`: `6` copy / `6` `16:9`–`4:3` documentary workspace photograph) + 4-column quiet capability summary strip below hairline divider.
  - Asymmetric 3-column Capabilities Bento (`01` Image Studio spanning 2 cols, `02` Text Reader 1 col, `03` Live Captions 1 col, `04` AI Assistant spanning 2 cols).
  - Real-World Scenarios (`2-col` equal cards: `Train station sign` + `Vitamin bottle label`) with `Test these samples live` button.
  - 3-column Standards & Privacy strip + Deep Navy closing CTA banner + quiet 1-row footer.
- **768px Tablet:** Nav links stay single-line (`md:flex`) or collapse cleanly; Hero stacks or tightens padding; Scenarios stay 2 columns; Standards stay 3 columns.
- **390px Mobile:** Top bar shows wordmark, `Open Dashboard`, and hamburger button opening vertical nav drawer; all sections stack 1-column with `48px` primary CTA buttons.

### 3.2 Accessibility Dashboard (`/#dashboard`)
- **Hierarchy:** Session Handoff (if active) → 4 Assistive Tools → Usage Overview & Recent Activity + Quick Accessibility Controls.
- **1440px Desktop:**
  - Page header with `All Accessibility Settings` secondary button.
  - Optional full-width active session banner (`Ready in current session` + `Ask Assistant`).
  - `2x2` Assistive Tools grid (`Image Studio`, `Text Reader`, `Live Captions`, `AI Assistant`) showing icon, shortcut, description, real local session count, and `Open →`.
  - `12-col` lower row: `7-col` left (`Usage Overview` 4-metric strip + `Recent Activity` list/empty state with `Clear log`) + `5-col` right (`Quick Accessibility Controls`: Display Theme 3-up, Text Size 3-up, Lexend & Reduced Motion switches, Settings link).
- **768px Tablet:** `2x2` tool cards remain 2 columns; lower `7/5` split stacks into 1 column (`Usage Overview` + `Recent Activity` above `Quick Controls`).
- **390px Mobile:** Single column throughout; `Usage Overview` metrics render in a `2x2` grid; recent activity titles truncate gracefully alongside relative timestamps.

### 3.3 Image Understanding Studio (`/#image`)
- **Hierarchy:** Upload & Examples (input) → Structured Screen-Reader Output & Audio Actions (output).
- **1440px Desktop (`12-col`: `5` left / `7` right):**
  - Header with conditional `Ask Assistant About This Image` primary button.
  - Left `5-col`: Dashed drag-and-drop upload card (switches to contained preview + filename + `Replace`/`Clear` when loaded) + `Try a real-world example` card (2 clickable sample thumbnails) + conditional `Re-analyze image` button.
  - Right `7-col`: Audio/export bar (`Listen to Full Description`, `Copy All`, `Download Report`) + stacked result cards (`Short Description`, `Detailed Description` with `Surroundings` & `Practical Context` 2-col split, `Text in Image` + `Key Objects` 2-col split, and `Copy-Ready Alt Text`).
- **768px Tablet:** Stacks `Upload & Samples` above `Results`; the two sample cards sit side-by-side (`sm:grid-cols-2`); OCR & Objects remain 2 columns.
- **390px Mobile:** Single column; action bar buttons wrap cleanly with `44px` tap height; preview image capped at `max-h-80`.

### 3.4 Smart Text Reader (`/#reader`)
- **Hierarchy:** Document Upload & Playback Controls (left rail) → Title, Export Bar, and Editable/Highlighted Reading Canvas (main area).
- **1440px Desktop (`12-col`: `4` left / `8` right):**
  - Header with conditional `Simplify with Assistant` primary button.
  - Left `4-col`: Drag-and-drop document card (`TXT`, `MD`, `PDF` + `Choose File` + `Load Sample`) + `Playback Controls` card (`Read Aloud`/`Pause`/`Resume` + `Stop`, `Reading Speed` slider `0.5×`–`2.0×`, `Voice` dropdown, word count & estimated minutes).
  - Right `8-col`: Reading card with title input + `Copy`/`Download`/`Clear` toolbar + tall `min-h-[340px]` editable textarea (when idle) or live word-highlighted reading container (while playing/paused).
- **768px Tablet:** Stacks upload + playback controls above the reading card (`lg:col-span-4` / `lg:col-span-8` collapses below `1024px`).
- **390px Mobile:** Single column; title input and `Copy`/`Download`/`Clear` wrap onto two clean rows; full-width `44px` playback buttons.

### 3.5 Live Caption Studio (`/#captions`)
- **Hierarchy:** Single-column focus — Toolbar → High-Contrast Caption Stage → Export & Limitations Footer (or Honest Unsupported-Browser Card).
- **1440px Desktop:**
  - Full-width horizontal control bar: `Start Captions`/`Pause`/`Resume` + `Stop` + live state text (left); `Language` selector + `A / A+ / A++` caption size switcher (right).
  - Dominant deep-navy (`#0B162C`) high-contrast caption stage (`min-h-[360px] max-h-[540px]`, generous `40px` padding) displaying timestamped final lines (`20px`–`36px`) and italic interim line.
  - Bottom export bar (`Copy Transcript`, `Download TXT`, `Clear`) + honest microphone/language limitations note.
- **768px & 390px Tablet/Mobile:** Toolbar wraps into two clean rows (transport controls on row 1, language & text scale on row 2); caption stage padding reduces to `24px`; export buttons wrap cleanly.

### 3.6 AI Accessibility Assistant (`/#assistant`)
- **Hierarchy:** Attached Context & Plain-Language Controls (left rail) → Conversation Stream & Composer (main panel).
- **1440px Desktop (`12-col`: `4` left / `8` right):**
  - Header with conditional `Clear Chat` button.
  - Left `4-col`: `Active Context` card (image thumbnail/checkbox/remove + document title/checkbox/remove, or quick links to Image Studio / Text Reader) + `Plain language mode` switch + `Suggested Prompts` card (3 contextual buttons).
  - Right `8-col`: Bounded conversation viewport (`min-h-[540px] max-h-[72vh]`) with scrollable message bubbles (`Listen`/`Stop` and `Copy` beneath every assistant reply) + pinned bottom composer (`textarea` + `Send`).
- **768px & 390px Tablet/Mobile:** Context & Suggested Prompts stack above the chat viewport (or can sit in a collapsible context summary above the chat on mobile so the composer stays easy to reach).

### 3.7 Accessibility Settings (`/#settings`)
- **Hierarchy:** Visual & Audio Preferences (left primary column) → Keyboard Shortcuts & Privacy Controls (right reference column).
- **1440px Desktop (`12-col`: `7` left / `5` right):**
  - Header with `Reset Defaults` button.
  - Left `7-col`: `Display Theme` (3 cards: Light, Dark Deep Navy, High Contrast), `Text & Reading` (3 Font Size buttons + 3 accessible switches + Live Preview box), `Default Speech Speed` slider.
  - Right `5-col`: `Keyboard Shortcuts` table (`9` rows with `<kbd>` badges) + `Privacy & Local Data` card with entry count and `Clear Local Activity Log`.
- **768px Tablet:** Display Theme & Font Size stay 3-up; right column stacks below left column.
- **390px Mobile:** Display Theme cards stack 1-column; Font Size remains 3-up compact buttons; shortcut keys stay right-aligned without wrapping.
