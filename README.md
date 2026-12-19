# ACCESSIFY

An AI-powered web accessibility companion built with React, Vite, Express, and the Gemini Interactions API (`@google/genai`).

## Overview

ACCESSIFY provides 7 focused pages plus an integrated Vision Assistant:

1. **Landing** — Product overview and entry points.
2. **Dashboard** — Quick access to tools and active workspace status.
3. **Live Captions** — Real-time captioning interface for spoken audio.
4. **Image Studio (Vision Assistant)** — Photo understanding (summaries, spatial positions, OCR, WCAG alt text), periodic Live Scene Guide, and visual follow-up Q&A.
5. **Text Reader** — Document reading with PDF text extraction via Gemini and text-to-speech support.
6. **Assistant** — Accessible Q&A assistant supporting optional image and document context, plus plain-language mode.
7. **Settings** — Accessibility and workspace preferences.

## Local Setup

**Prerequisites:** Node.js (v20+ recommended) and a Gemini API key.

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set your `GEMINI_API_KEY`:
   ```bash
   cp .env.example .env
   ```
3. Start the development server (Express API + Vite middleware):
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000`.

Check server status anytime at `GET /api/health`. It reports `{ status, configured, model, fallbackConfigured, capabilities }` without ever exposing secret values.

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `GEMINI_API_KEY` | Yes | — | Server-side Gemini API key. Never exposed to the browser. |
| `GEMINI_MODEL` | No | `gemini-helium` | Overrides the primary Gemini model used across all AI endpoints. |
| `GEMINI_FALLBACK_MODEL` | No | unset | Optional secondary model retried **once** only when the primary model returns a `429` quota or rate-limit error. |
| `APP_URL` | No | — | Optional canonical URL where ACCESSIFY is hosted. |
| `PORT` | No | `3000` | Port for local standalone Express server execution. |

## Model & Quota Notes

- **Default model:** `gemini-helium`.
- **Verified fast alternative:** `gemini-3.5-flash-lite` (set via `GEMINI_MODEL` or `GEMINI_FALLBACK_MODEL`).
- Daily quota (`429`) errors fail fast without retrying the same model in a loop and return structured diagnostics (`QUOTA_EXHAUSTED`, `RATE_LIMITED`, `BILLING_RESTRICTED`, `INVALID_API_KEY`, `MODEL_UNAVAILABLE`, `INVALID_REQUEST`, or `UPSTREAM_ERROR`).
- If `GEMINI_FALLBACK_MODEL` is explicitly configured and differs from `GEMINI_MODEL`, ACCESSIFY retries once against the fallback model on a `429` error and logs only the model names and status code.

## Vercel Deployment

ACCESSIFY includes a serverless Express entry at `api/index.ts` and routing configuration in `vercel.json` (`maxDuration: 60` for AI routes).

1. Push the repository to GitHub/GitLab/Bitbucket and import it into Vercel.
2. In **Project Settings → Environment Variables**, configure:
   - `GEMINI_API_KEY` (required)
   - `GEMINI_MODEL` (optional, defaults to `gemini-helium`)
   - `GEMINI_FALLBACK_MODEL` (optional, e.g., `gemini-3.5-flash-lite`)
   - `APP_URL` (optional)
3. Deploy. Vercel runs `npm run build`, serves the SPA from `dist/`, and routes `/api/*` requests to `api/index.ts`.

## Privacy & Safety

- **No media persistence:** Uploaded images, live camera frames, and PDFs are processed in memory per request and are not saved to disk or a database.
- **Stateless AI calls:** All Gemini `interactions.create(...)` requests set `store: false`.
- **Secret & log hygiene:** `GEMINI_API_KEY` stays strictly on the server. Error logs and API diagnostics redact API keys, data URLs, and URLs.
- **Assistive tool disclaimer:** ACCESSIFY is an assistive visual observation tool only. It is **not** a replacement for a white cane, guide dog, or trained human assistance. It does not guarantee obstacle detection, does not declare paths clear or safe, and never provides road-crossing or traffic instructions. Unclear, blurry, or poorly lit details are flagged as uncertain.

## Available Scripts

| Script | Description |
| :--- | :--- |
| `npm run dev` | Run Express + Vite dev server via `tsx server.ts`. |
| `npm run start` | Run the server directly with `node server.ts`. |
| `npm run build` | Build the frontend bundle into `dist/` via Vite. |
| `npm run preview` | Preview the production Vite build locally. |
| `npm run lint` | Type-check the codebase with `tsc --noEmit`. |
| `npm run clean` | Remove build artifacts (`dist` and `server.js`). |
