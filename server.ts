import dotenv from 'dotenv';
import crypto from 'crypto';
import express, {type NextFunction, type Request, type Response} from 'express';
import path from 'path';
import fs from 'fs';
import {fileURLToPath} from 'url';
import {GoogleGenAI, type Interactions} from '@google/genai';
import {
  createDefaultModelRegistry,
  FEATURE_ROUTING_CHAINS,
  type ApiEndpointType,
  type FeatureKey,
  type InputModality,
} from './server/ai/modelRegistry.ts';
import {
  AllModelsUnavailableError,
  ModelRouter,
} from './server/ai/modelRouter.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_LIVE_FRAME_BYTES = 2 * 1024 * 1024;
const MAX_PDF_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 8192;
const MAX_QUESTION_LEN = 1000;
const MODEL_NAME = 'gemini-3.8-flash';
const TEXT_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const AI_CLIENT_HEADERS = {'User-Agent': 'aistudio-build'};
const INTERACTION_REQUEST_OPTIONS = {headers: AI_CLIENT_HEADERS};

const VISION_SAFETY_INSTRUCTIONS =
  'Safety rules (mandatory): ' +
  'Describe strictly and honestly based ONLY on what is actually visible in the frame or provided context. ' +
  'Never invent objects, people, text, distances, or environmental details. ' +
  'Never claim certainty about unclear, blurry, obstructed, glare-affected, or dimly lit details; state uncertainty explicitly. ' +
  'You are an assistive visual observation tool ONLY and are NOT a replacement for a white cane, guide dog, or trained human assistance. ' +
  'Never guarantee obstacle detection or claim that a path or route is clear or safe. ' +
  'Never give road-crossing, traffic-crossing, or route-safety instructions or judgments.';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {headers: AI_CLIENT_HEADERS},
  });
}

function redactSensitive(input: string): string {
  let text = input;
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (apiKey && apiKey.length >= 8) {
    text = text.split(apiKey).join('[redacted-key]');
  }
  return text
    .replace(/data:[^;]+;base64,[A-Za-z0-9+/=\s]+/g, '[redacted-data-url]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]')
    .replace(/([?&]key=)[^&\s"'<>)]+/gi, '$1[redacted]')
    .replace(/((?:api[_-]?key|x-goog-api-key)\s*["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[redacted]')
    .replace(/https?:\/\/[^\s"'<>)]+/gi, '[redacted-url]');
}

function getErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') {
    return undefined;
  }
  const e = err as {status?: unknown; statusCode?: unknown; code?: unknown};
  for (const candidate of [e.status, e.statusCode, e.code]) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return candidate;
    }
    if (typeof candidate === 'string' && /^\d{3}$/.test(candidate.trim())) {
      return Number(candidate.trim());
    }
  }
  return undefined;
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 429) {
    return true;
  }
  const raw = err instanceof Error ? err.message : String(err);
  const lower = redactSensitive(raw).toLowerCase();
  return (
    lower.includes('resource_exhausted') ||
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('too many requests')
  );
}

function extractRetryWindow(redactedMessage: string): string | undefined {
  const phraseMatch = redactedMessage.match(
    /(?:retry|try again)\s+in\s+((?:\d+\s*h\s*)?(?:\d+\s*m\s*)?(?:\d+(?:\.\d+)?\s*s))/i,
  );
  if (phraseMatch?.[1]) {
    const normalized = phraseMatch[1]
      .replace(/(\d+)\.\d+(\s*s)/i, '$1$2')
      .replace(/\s+/g, '')
      .toLowerCase();
    // Drop trailing seconds when hours are already present for concise readability (e.g., 1h10m22s -> 1h10m)
    const compact = normalized.match(/^(\d+h\d+m)\d+s$/)?.[1] || normalized;
    if (/^[0-9hms]{1,20}$/.test(compact)) {
      return compact;
    }
  }

  const delayMatch = redactedMessage.match(/retryDelay["']?\s*[:=]\s*["']?(\d+)(?:\.\d+)?s/i);
  if (delayMatch?.[1]) {
    const totalSec = Number(delayMatch[1]);
    if (Number.isFinite(totalSec) && totalSec > 0) {
      const hours = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = totalSec % 60;
      if (hours > 0 && mins > 0) return `${hours}h${mins}m`;
      if (hours > 0) return `${hours}h`;
      if (mins > 0 && secs > 0) return `${mins}m${secs}s`;
      if (mins > 0) return `${mins}m`;
      return `${secs}s`;
    }
  }

  return undefined;
}

function logSafeError(context: string, err: unknown): void {
  if (err && typeof err === 'object') {
    const e = err as {name?: unknown; status?: unknown; code?: unknown; message?: unknown};
    const name = typeof e.name === 'string' ? e.name.slice(0, 60) : 'Error';
    const status =
      typeof e.status === 'number' || typeof e.status === 'string'
        ? String(e.status).slice(0, 20)
        : undefined;
    const code =
      typeof e.code === 'number' || typeof e.code === 'string'
        ? String(e.code).slice(0, 40)
        : undefined;
    const rawMsg = typeof e.message === 'string' ? e.message : '';
    const summary = redactSensitive(rawMsg)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200);
    console.error(`${context}:`, {
      name,
      ...(status ? {status} : {}),
      ...(code ? {code} : {}),
      message: summary || 'Unknown error',
    });
    return;
  }
  console.error(`${context}:`, {
    name: 'UnknownError',
    message: redactSensitive(String(err)).replace(/\s+/g, ' ').trim().slice(0, 200),
  });
}

function estimateBase64Bytes(base64: string): number {
  const cleaned = base64.replace(/\s+/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

function stripDataUrlPrefix(raw: string): {data: string; detectedMime?: string} {
  const match = raw.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return {detectedMime: match[1].toLowerCase(), data: match[2].trim()};
  }
  return {data: raw.trim()};
}

function parseJsonResponse(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const parsed: unknown = JSON.parse(candidate);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Structured response must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

type ImageInspectionResult =
  | {valid: true; width: number; height: number; byteSize: number}
  | {valid: false; error: string};

function inspectPngDimensions(buf: Buffer): {width: number; height: number} | null {
  if (buf.length < 24) return null;
  const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < pngSig.length; i++) {
    if (buf[i] !== pngSig[i]) return null;
  }
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function inspectJpegDimensions(buf: Buffer): {width: number; height: number} | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 1 < buf.length) {
    if (buf[offset] !== 0xff) return null;
    while (offset < buf.length && buf[offset] === 0xff) {
      offset++;
    }
    if (offset >= buf.length) return null;
    const marker = buf[offset++];

    // Standalone markers with no length field
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    // End of image or start of scan without seeing SOF
    if (marker === 0xd9 || marker === 0xda) {
      return null;
    }
    if (offset + 2 > buf.length) return null;
    const segmentLength = buf.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buf.length) return null;

    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (segmentLength < 7 || offset + 7 > buf.length) return null;
      return {
        height: buf.readUInt16BE(offset + 3),
        width: buf.readUInt16BE(offset + 5),
      };
    }

    offset += segmentLength;
  }
  return null;
}

function inspectWebpDimensions(buf: Buffer): {width: number; height: number} | null {
  if (buf.length < 20) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunkType = buf.toString('ascii', 12, 16);

  if (chunkType === 'VP8 ') {
    if (buf.length < 30) return null;
    // Keyframe flag is bit 0 of frame tag (must be 0 for keyframe)
    if ((buf[20] & 0x01) !== 0) return null;
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    };
  }

  if (chunkType === 'VP8L') {
    if (buf.length < 25 || buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }

  if (chunkType === 'VP8X') {
    if (buf.length < 30) return null;
    return {
      width: 1 + buf.readUIntLE(24, 3),
      height: 1 + buf.readUIntLE(27, 3),
    };
  }

  return null;
}

function inspectImageBuffer(
  base64: string,
  declaredMime: string,
  maxBytes: number = MAX_IMAGE_BYTES,
): ImageInspectionResult {
  const mime = declaredMime.toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mime)) {
    return {
      valid: false,
      error: 'Unsupported image format. Please upload a PNG, JPEG, or WebP image.',
    };
  }

  const cleaned = base64.replace(/\s+/g, '');
  if (!cleaned || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Invalid image data encoding. Please provide a valid PNG, JPEG, or WebP image.',
    };
  }

  const estimatedBytes = estimateBase64Bytes(cleaned);
  if (estimatedBytes === 0 || estimatedBytes > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return {
      valid: false,
      error: `Image exceeds the ${maxMb} MB limit or is empty. Please choose a smaller image.`,
    };
  }

  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length === 0 || buf.length > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return {
      valid: false,
      error: `Image exceeds the ${maxMb} MB limit or is empty. Please choose a smaller image.`,
    };
  }

  let dims: {width: number; height: number} | null = null;
  if (mime === 'image/png') {
    dims = inspectPngDimensions(buf);
  } else if (mime === 'image/jpeg') {
    dims = inspectJpegDimensions(buf);
  } else if (mime === 'image/webp') {
    dims = inspectWebpDimensions(buf);
  }

  if (!dims) {
    return {
      valid: false,
      error: 'Image file header is invalid or does not match the declared format (PNG, JPEG, or WebP).',
    };
  }

  if (
    !Number.isInteger(dims.width) ||
    !Number.isInteger(dims.height) ||
    dims.width < 1 ||
    dims.height < 1 ||
    dims.width > MAX_IMAGE_DIMENSION ||
    dims.height > MAX_IMAGE_DIMENSION
  ) {
    return {
      valid: false,
      error: `Image dimensions must be between 1x1 and ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION} pixels.`,
    };
  }

  return {
    valid: true,
    width: dims.width,
    height: dims.height,
    byteSize: buf.length,
  };
}

interface RateLimiterOptions {
  windowMs: number;
  max: number;
  label: string;
}

function createRateLimiter({windowMs, max, label}: RateLimiterOptions) {
  const buckets = new Map<string, number[]>();

  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }, Math.max(windowMs, 30_000));
  cleanupInterval.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (buckets.get(ip) || []).filter((t) => t > cutoff);

    if (recent.length >= max) {
      const oldestInWindow = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests for ${label}. Please wait ${retryAfterSec}s and try again.`,
        code: 'RATE_LIMITED',
        retryAfter: `${retryAfterSec}s`,
      });
      return;
    }

    recent.push(now);
    buckets.set(ip, recent);
    next();
  };
}

interface MappedGeminiError {
  status: number;
  code: string;
  message: string;
  retryAfter?: string;
}

function mapGeminiError(err: unknown, attemptedModel: string = MODEL_NAME): MappedGeminiError {
  const raw = err instanceof Error ? err.message : String(err);
  const redacted = redactSensitive(raw);
  const lower = redacted.toLowerCase();
  const status = getErrorStatus(err);

  const isDailyQuota =
    lower.includes('per day') ||
    lower.includes('perday') ||
    lower.includes('free tier') ||
    lower.includes('free_tier') ||
    lower.includes('daily');
  const isRateOrQuota = isQuotaOrRateLimitError(err);

  if (isRateOrQuota && isDailyQuota) {
    const retryAfter = extractRetryWindow(redacted);
    const retryClause = retryAfter ? ` Try again in about ${retryAfter}.` : '';
    return {
      status: 429,
      code: 'QUOTA_EXHAUSTED',
      ...(retryAfter ? {retryAfter} : {}),
      message:
        `The AI model (${attemptedModel}) has reached its daily API quota.${retryClause} ` +
        'Check your Gemini API quota or billing settings, or configure GEMINI_MODEL to another available model.',
    };
  }

  if (isRateOrQuota) {
    const retryAfter = extractRetryWindow(redacted);
    const retryClause = retryAfter ? ` Please wait about ${retryAfter} and try again.` : ' Please wait a moment and try again.';
    return {
      status: 429,
      code: 'RATE_LIMITED',
      ...(retryAfter ? {retryAfter} : {}),
      message:
        `AI request rate limit reached for ${attemptedModel}.${retryClause} ` +
        'If this persists, check your API quota/billing or configure GEMINI_MODEL.',
    };
  }

  const isExplicitInvalidKey =
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key');

  if (
    !isExplicitInvalidKey &&
    (status === 403 || lower.includes('permission_denied') || lower.includes('403')) &&
    (lower.includes('billing') || lower.includes('project') || lower.includes('suspended'))
  ) {
    return {
      status: 403,
      code: 'BILLING_RESTRICTED',
      message:
        'Your Gemini API project or billing configuration is restricting this request. Check that billing and the Gemini API are enabled for your project.',
    };
  }

  if (
    status === 401 ||
    isExplicitInvalidKey ||
    ((status === 403 || lower.includes('permission_denied') || lower.includes('403')) &&
      (lower.includes('api key') || lower.includes('unauthorized') || lower.includes('permission_denied')))
  ) {
    return {
      status: status === 403 ? 403 : 401,
      code: 'INVALID_API_KEY',
      message:
        'The Gemini API key could not be validated. Verify that GEMINI_API_KEY is set correctly in your server environment.',
    };
  }

  if (
    status === 404 ||
    lower.includes('not_found') ||
    lower.includes('404') ||
    lower.includes('no longer available')
  ) {
    return {
      status: 404,
      code: 'MODEL_UNAVAILABLE',
      message: `The configured AI model (${attemptedModel}) is unavailable or unsupported. Check GEMINI_MODEL in your server environment.`,
    };
  }

  if (status === 400 || lower.includes('invalid_argument') || lower.includes('400')) {
    return {
      status: 400,
      code: 'INVALID_REQUEST',
      message: 'The uploaded content could not be processed. Please verify the file format and try again.',
    };
  }

  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    message: 'Unable to reach the AI service right now. Please check your connection and retry.',
  };
}

function sendMappedError(res: Response, err: unknown, attemptedModel: string = MODEL_NAME): void {
  if (err instanceof AllModelsUnavailableError) {
    if (err.retryAfter) {
      const numericSec = Number.parseInt(err.retryAfter, 10);
      if (Number.isFinite(numericSec) && numericSec > 0) {
        res.setHeader('Retry-After', String(numericSec));
      }
    }
    res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.retryAfter ? {retryAfter: err.retryAfter} : {}),
    });
    return;
  }
  const mapped = mapGeminiError(err, attemptedModel);
  if (mapped.status === 429 && mapped.retryAfter) {
    const numericSec = Number.parseInt(mapped.retryAfter, 10);
    if (Number.isFinite(numericSec) && numericSec > 0) {
      res.setHeader('Retry-After', String(numericSec));
    }
  }
  res.status(mapped.status).json({
    error: mapped.message,
    code: mapped.code,
    ...(mapped.retryAfter ? {retryAfter: mapped.retryAfter} : {}),
  });
}

type ModelInteractionParams = Omit<
  Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming,
  'model' | 'store'
>;
type InteractionResult = {output_text?: string | null};

function computeDedupKey(feature: FeatureKey, parts: Array<string | undefined>): string {
  const hash = crypto.createHash('sha256');
  hash.update(feature);
  for (const part of parts) {
    hash.update('|');
    hash.update(part || '');
  }
  return `${feature}:${hash.digest('hex').slice(0, 24)}`;
}

function estimateApproxTokens(parts: Array<string | undefined>, mediaCount = 0): number {
  const chars = parts.reduce((acc, p) => acc + (p ? p.length : 0), 0);
  return Math.max(10, Math.ceil(chars / 4) + mediaCount * 258);
}

async function executeRoutedInteraction(
  router: ModelRouter,
  ai: GoogleGenAI,
  options: {
    feature: FeatureKey;
    requiredInputModalities: InputModality[];
    dedupKey?: string;
    estimatedInputTokens?: number;
    params: ModelInteractionParams;
    context: string;
    perAttemptTimeoutMs?: number;
  },
): Promise<{interaction: InteractionResult; modelUsed: string; fallbackUsed: boolean; deduplicated: boolean}> {
  const routed = await router.execute<InteractionResult>({
    feature: options.feature,
    requiredEndpointType: 'interactions',
    requiredInputModalities: options.requiredInputModalities,
    requiredOutputModalities: ['text'],
    dedupKey: options.dedupKey,
    estimatedInputTokens: options.estimatedInputTokens,
    invoke: async (modelId) =>
      withTimeout(
        ai.interactions.create(
          {
            ...options.params,
            model: modelId,
            store: false,
          },
          INTERACTION_REQUEST_OPTIONS,
        ),
        options.perAttemptTimeoutMs ?? 30_000,
      ),
  });

  if (routed.fallbackUsed) {
    console.warn(
      `${options.context}: feature "${options.feature}" succeeded via fallback model "${routed.modelUsed}" (attempted: ${routed.attemptedModels.join(' -> ')}).`,
    );
  }

  return {
    interaction: routed.result,
    modelUsed: routed.modelUsed,
    fallbackUsed: routed.fallbackUsed,
    deduplicated: routed.deduplicated,
  };
}

function getAttemptedModel(err: unknown): string {
  if (err instanceof AllModelsUnavailableError) {
    return err.lastAttemptedModel;
  }
  if (err && typeof err === 'object' && '_attemptedModel' in err) {
    const m = (err as {_attemptedModel?: unknown})._attemptedModel;
    if (typeof m === 'string' && m.trim()) {
      return m.trim();
    }
  }
  return MODEL_NAME;
}

const VALID_CONFIDENCE = new Set(['high', 'medium', 'low']);

function normalizeConfidence(value: unknown): 'high' | 'medium' | 'low' {
  if (typeof value === 'string') {
    const lower = value.toLowerCase();
    if (VALID_CONFIDENCE.has(lower)) {
      return lower as 'high' | 'medium' | 'low';
    }
  }
  return 'low';
}

const IMAGE_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    shortDescription: {
      type: 'string',
      description: 'A clear 1 to 2 sentence summary suitable for immediate screen reader playback.',
    },
    detailedDescription: {
      type: 'string',
      description:
        'A rich, natural-language paragraph describing layout, spatial relationships, colors, lighting, and key visual details in plain English.',
    },
    objects: {
      type: 'array',
      items: {type: 'string'},
      description:
        'Distinct objects, people, signs, or UI elements visible in the image with approximate positions (e.g., "Wooden chair (foreground left)", "Exit sign (top center)"), up to 10 concise items.',
    },
    surroundings: {
      type: 'string',
      description: 'Description of the environment, setting, background, and orientation cues.',
    },
    relativePositions: {
      type: 'string',
      description:
        'Explicit spatial relationships between key objects and regions using left, right, above, below, foreground, and background cues.',
    },
    extractedText: {
      type: 'string',
      description:
        'Exact readable text visible inside the image (signs, labels, menus, slides, documents), preserving order. Use an empty string if no readable text is present.',
    },
    visualContext: {
      type: 'string',
      description:
        'Clear, concise practical observations based strictly on what is visible (for example: departure timing, dosage instructions, chart takeaway, or sign meaning). Never give road-crossing or route-safety instructions.',
    },
    accessibilityObservations: {
      type: 'string',
      description:
        'Potential obstacles, steps, narrow paths, glare, low lighting, or accessibility-relevant observations based strictly on what is visible. Never guarantee a path is clear or obstacle-free.',
    },
    uncertainty: {
      type: 'string',
      description:
        'Any unclear details, blur, glare, low light, cropping, or obstructions that limit visual certainty. Use an empty string if visibility is clear.',
    },
    altText: {
      type: 'string',
      description: 'Concise WCAG-friendly alt text under 160 characters for HTML or documents.',
    },
  },
  required: [
    'shortDescription',
    'detailedDescription',
    'objects',
    'surroundings',
    'relativePositions',
    'extractedText',
    'visualContext',
    'accessibilityObservations',
    'uncertainty',
    'altText',
  ],
};

const LIVE_SCENE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description:
        'One concise natural sentence for spoken guidance (or up to two sentences when detailed). Prioritize newly observed objects and meaningful changes compared to prior context. Use "No significant change visible." if unchanged.',
    },
    hasMeaningfulChange: {
      type: 'boolean',
      description:
        'True only if new objects, text, lighting/visibility changes, or notable position changes appear relative to previousSummary and recentObjects.',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'Overall confidence in the scene observations given image clarity and lighting.',
    },
    objects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: {type: 'string'},
          position: {type: 'string'},
          confidence: {type: 'string', enum: ['high', 'medium', 'low']},
        },
        required: ['name', 'position', 'confidence'],
      },
      description: 'Up to 8 clearly visible objects with concise position cues and confidence.',
    },
    newObservations: {
      type: 'array',
      items: {type: 'string'},
      description: 'Up to 6 short observations newly seen compared to prior context.',
    },
    textDetected: {
      type: 'string',
      description: 'Short clearly legible OCR text visible in the frame. Empty string if none.',
    },
    visibilityNote: {
      type: 'string',
      description: 'Note on blur, low light, glare, or camera obstruction. Empty string if clear.',
    },
    shouldSpeak: {
      type: 'boolean',
      description:
        'False if unchanged OR low confidence without a critical visibility warning. True only for meaningful medium/high-confidence changes or important visibility warnings.',
    },
  },
  required: [
    'summary',
    'hasMeaningfulChange',
    'confidence',
    'objects',
    'newObservations',
    'textDetected',
    'visibilityNote',
    'shouldSpeak',
  ],
};

const VISION_QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    answer: {
      type: 'string',
      description:
        'Clear, concise answer grounded strictly in the provided image and/or scene context.',
    },
    uncertainty: {
      type: 'string',
      description:
        'Any missing context, blur, low light, glare, or details that cannot be verified from the provided inputs. Empty string if the answer is fully clear.',
    },
  },
  required: ['answer', 'uncertainty'],
};

const FIND_OBJECT_SCHEMA = {
  type: 'object',
  properties: {
    found: {
      type: 'string',
      enum: ['yes', 'no', 'uncertain'],
      description:
        'Set "yes" ONLY when clearly visible visual traits match the saved reference item; "uncertain" if partially visible or blurry; "no" if not visible.',
    },
    matchedObjectName: {type: 'string'},
    approximatePosition: {
      type: 'string',
      description:
        'Approximate position in the camera frame (e.g., "right side of the table, mid-frame") or empty string if not visible. Never claim exact distance.',
    },
    visualEvidence: {
      type: 'string',
      description: 'Concrete matching visual details (color, shape, label) or why it was not found.',
    },
    confidenceExplanation: {
      type: 'string',
      description: 'Honest explanation of certainty or visual limitations (lighting, angle, occlusion).',
    },
    suggestedNextAction: {
      type: 'string',
      description: 'Helpful next step such as panning slowly left/right or scanning a closer angle.',
    },
    spokenSummary: {
      type: 'string',
      description: 'Concise 1-2 sentence natural response ready for immediate spoken playback.',
    },
  },
  required: [
    'found',
    'matchedObjectName',
    'approximatePosition',
    'visualEvidence',
    'confidenceExplanation',
    'suggestedNextAction',
    'spokenSummary',
  ],
};

const COMPARE_SCENES_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'Concise 1-3 sentence overview comparing the Before and Now frames honestly.',
    },
    overallChangeLevel: {
      type: 'string',
      enum: ['none', 'minor', 'moderate', 'major'],
    },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ['appeared', 'missing', 'moved', 'lighting', 'environment'],
          },
          description: {type: 'string'},
          confidence: {type: 'string', enum: ['high', 'medium', 'low']},
        },
        required: ['kind', 'description', 'confidence'],
      },
    },
    lightingChange: {
      type: 'string',
      description: 'Notable brightness/glare/shadow difference between frames, or empty string if similar.',
    },
    uncertainty: {
      type: 'string',
      description: 'Blur, framing shift, or camera angle difference that limits exact comparison.',
    },
  },
  required: ['summary', 'overallChangeLevel', 'changes', 'lightingChange', 'uncertainty'],
};

const CONVERSATION_SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    summary: {type: 'string'},
    keyPoints: {type: 'array', items: {type: 'string'}},
    actionItems: {type: 'array', items: {type: 'string'}},
    topics: {type: 'array', items: {type: 'string'}},
  },
  required: ['summary', 'keyPoints', 'actionItems', 'topics'],
};

const EXPLAIN_DOCUMENT_SCHEMA = {
  type: 'object',
  properties: {
    extractedText: {
      type: 'string',
      description: 'Accurate readable text extracted in natural reading order.',
    },
    summary: {
      type: 'string',
      description: 'Concise overview in the user preferred language.',
    },
    simpleEnglishExplanation: {
      type: 'string',
      description: 'Plain everyday English explanation easy to understand and read aloud.',
    },
    simpleHindiExplanation: {
      type: 'string',
      description: 'Simple conversational Hindi (Devanagari script) explanation easy to read aloud.',
    },
    keyInformation: {
      type: 'array',
      items: {type: 'string'},
      description: 'Up to 8 important facts, amounts, names, dates, or instructions.',
    },
    warningsOrDeadlines: {
      type: 'array',
      items: {type: 'string'},
      description: 'Important deadlines, warnings, or required actions found in the document.',
    },
  },
  required: [
    'extractedText',
    'summary',
    'simpleEnglishExplanation',
    'simpleHindiExplanation',
    'keyInformation',
    'warningsOrDeadlines',
  ],
};

async function withTimeout<T>(promise: Promise<T>, timeoutMs = 45_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const err = new Error('AI request timed out. Please try again.');
      err.name = 'TimeoutError';
      Object.assign(err, {status: 504});
      reject(err);
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface CreateApiAppOptions {
  router?: ModelRouter;
  aiClientFactory?: () => GoogleGenAI | null;
}

export function createApiApp(options: CreateApiAppOptions = {}): express.Express {
  const app = express();
  app.use(express.json({limit: '14mb'}));

  const router =
    options.router ??
    new ModelRouter({
      registry: createDefaultModelRegistry({
        enableNeonVerified: process.env.GEMINI_ENABLE_NEON_VERIFIED === 'true',
        enableDuplexLiveInteractions: process.env.GEMINI_ENABLE_DUPLEX_LIVE_INTERACTIONS === 'true',
        enableDecisionApi: process.env.GEMINI_ENABLE_DECISION_API === 'true',
      }),
    });
  const resolveAiClient = options.aiClientFactory ?? getAiClient;

  // Return clean JSON for oversized or malformed JSON request bodies
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (!err || typeof err !== 'object') {
      next(err);
      return;
    }
    const e = err as {type?: string; status?: number; statusCode?: number};
    if (e.type === 'entity.too.large' || e.status === 413 || e.statusCode === 413) {
      res.status(413).json({
        error: 'Request payload is too large. Please upload a smaller image or document.',
      });
      return;
    }
    if (e.type === 'entity.parse.failed' || (err instanceof SyntaxError && req.path.startsWith('/api/'))) {
      res.status(400).json({
        error: 'Invalid JSON payload.',
      });
      return;
    }
    next(err);
  });

  const analyzeImageLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    label: 'image analysis',
  });
  const liveSceneLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 45,
    label: 'live scene guidance',
  });
  const visionQuestionLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    label: 'vision questions',
  });
  const assistantLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    label: 'assistant requests',
  });
  const extractDocumentLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 15,
    label: 'document extraction',
  });
  const findObjectLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 25,
    label: 'object search',
  });
  const compareScenesLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    label: 'scene comparison',
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      configured: resolveAiClient() !== null,
      model: MODEL_NAME,
      textModel: TEXT_PRIMARY_MODEL,
      fallbackConfigured: true,
      routing: {
        vision: FEATURE_ROUTING_CHAINS.live_scene,
        text: FEATURE_ROUTING_CHAINS.text_qa,
        liveAudio: FEATURE_ROUTING_CHAINS.live_audio,
      },
      capabilities: {
        photoUnderstanding: true,
        liveSceneGuide: true,
        visionQuestions: true,
        documentExtraction: true,
        findMyObject: true,
        whatsChanged: true,
        conversationSummary: true,
        documentExplainer: true,
        multiModelRouter: true,
      },
    });
  });

  app.get('/api/admin/ai-usage', (req: Request, res: Response) => {
    const adminToken = (process.env.ADMIN_MONITORING_TOKEN || '').trim();
    if (adminToken) {
      const authHeader = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
      const headerToken =
        typeof req.headers['x-admin-token'] === 'string' ? req.headers['x-admin-token'].trim() : '';
      if (authHeader !== adminToken && headerToken !== adminToken) {
        res.status(401).json({error: 'Admin monitoring authorization required.', code: 'UNAUTHORIZED'});
        return;
      }
    }
    res.json(router.getMonitoringSnapshot());
  });

  app.post('/api/live-audio/plan', assistantLimiter, (req: Request, res: Response) => {
    const {preferredEndpointType, requireAudioOutput} = req.body ?? {};
    const validEndpoints = new Set<ApiEndpointType>(['live_connect', 'live_interactions']);
    if (
      preferredEndpointType !== undefined &&
      (typeof preferredEndpointType !== 'string' || !validEndpoints.has(preferredEndpointType as ApiEndpointType))
    ) {
      res.status(400).json({
        error: 'Invalid preferredEndpointType. Expected "live_connect" or "live_interactions".',
        code: 'INVALID_REQUEST',
      });
      return;
    }

    try {
      const plan = router.planLiveAudioRoute({
        preferredEndpointType: preferredEndpointType as ApiEndpointType | undefined,
        requireAudioOutput: requireAudioOutput === true,
      });
      res.json(plan);
    } catch (err) {
      logSafeError('Live audio routing plan failed', err);
      sendMappedError(res, err, 'gemini-live-1');
    }
  });

  app.post('/api/analyze-image', analyzeImageLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {imageBase64, mimeType, fileName, source} = req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.trim().length === 0) {
      res.status(400).json({error: 'Please provide an image file to analyze.'});
      return;
    }

    const {data, detectedMime} = stripDataUrlPrefix(imageBase64);
    const resolvedMime = (typeof mimeType === 'string' && mimeType ? mimeType : detectedMime || '').toLowerCase();

    const inspection = inspectImageBuffer(data, resolvedMime, MAX_IMAGE_BYTES);
    if (!inspection.valid) {
      res.status(400).json({error: inspection.error});
      return;
    }

    try {
      const safeName = typeof fileName === 'string' ? fileName.slice(0, 120) : 'uploaded image';
      const isCamera = source === 'camera';
      const promptText = isCamera
        ? `Analyze this captured live camera frame (${safeName}) for a blind or low-vision user. Provide a short summary, detailed visual description, important objects with approximate positions, surroundings, explicit relativePositions (left/right/above/below/foreground/background), exact visible text via OCR, potential obstacles or accessibility-relevant observations, uncertainty notes for anything unclear, concise visual context based only on what is visible, and WCAG alt text.`
        : `Analyze this image (${safeName}) for someone using a screen reader. Provide a short description, detailed description, key objects with approximate positions, surroundings, explicit relativePositions (left/right/above/below/foreground/background), exact extracted text, accessibility observations, uncertainty notes for anything unclear, practical visual context, and concise WCAG alt text.`;

      const {interaction} = await executeRoutedInteraction(router, ai, {
        feature: 'image_understanding',
        requiredInputModalities: ['image', 'text'],
        dedupKey: computeDedupKey('image_understanding', [data, safeName, String(isCamera)]),
        estimatedInputTokens: estimateApproxTokens([promptText], 1),
        context: 'Image analysis',
        params: {
          system_instruction:
            'You are an accessibility vision specialist helping blind and low-vision users understand images independently. ' +
            'Transcribe every clearly legible word or number on signs, labels, screens, or documents in extractedText. ' +
            'Prioritize spatial orientation (left, right, above, below, center, foreground, background), approximate object positions, relativePositions, and potential accessibility observations. ' +
            VISION_SAFETY_INSTRUCTIONS,
          input: [
            {
              type: 'image',
              mime_type: resolvedMime,
              data,
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: IMAGE_ANALYSIS_SCHEMA,
          },
          generation_config: {thinking_level: 'low'},
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'The AI did not return a description for this image. Please try again.'});
        return;
      }

      const parsed = parseJsonResponse(rawText);
      res.json({
        shortDescription: String(parsed.shortDescription || ''),
        detailedDescription: String(parsed.detailedDescription || ''),
        objects: Array.isArray(parsed.objects) ? parsed.objects.map(String).filter(Boolean).slice(0, 12) : [],
        surroundings: String(parsed.surroundings || ''),
        relativePositions: String(parsed.relativePositions || ''),
        extractedText: String(parsed.extractedText || ''),
        visualContext: String(parsed.visualContext || ''),
        accessibilityObservations: String(parsed.accessibilityObservations || ''),
        uncertainty: String(parsed.uncertainty || ''),
        altText: String(parsed.altText || ''),
      });
    } catch (err) {
      logSafeError('Image analysis failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  app.post('/api/live-scene', liveSceneLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {imageBase64, mimeType, previousSummary, recentObjects, detailLevel, language} =
      req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.trim().length === 0) {
      res.status(400).json({error: 'Please provide a camera frame to inspect.'});
      return;
    }

    const {data, detectedMime} = stripDataUrlPrefix(imageBase64);
    const resolvedMime = (typeof mimeType === 'string' && mimeType ? mimeType : detectedMime || '').toLowerCase();

    const inspection = inspectImageBuffer(data, resolvedMime, MAX_LIVE_FRAME_BYTES);
    if (!inspection.valid) {
      res.status(400).json({error: inspection.error});
      return;
    }

    const safePreviousSummary =
      typeof previousSummary === 'string' ? previousSummary.trim().slice(0, 500) : '';
    const safeRecentObjects = Array.isArray(recentObjects)
      ? recentObjects
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim().slice(0, 60))
          .slice(0, 12)
      : [];
    const safeDetailLevel: 'brief' | 'detailed' = detailLevel === 'detailed' ? 'detailed' : 'brief';
    const isHindi = language === 'hi' || language === 'hi-IN';

    try {
      const contextLines: string[] = [];
      if (safePreviousSummary) {
        contextLines.push(`Previous spoken summary: "${safePreviousSummary}"`);
      }
      if (safeRecentObjects.length > 0) {
        contextLines.push(`Recently noted objects: ${safeRecentObjects.join(', ')}`);
      }
      contextLines.push(
        safeDetailLevel === 'detailed'
          ? 'Detail preference: detailed (up to 2 concise spoken sentences).'
          : 'Detail preference: brief (1 concise natural spoken sentence).',
      );
      if (isHindi) {
        contextLines.push(
          'Language preference: Respond in simple, natural conversational Hindi (Devanagari script) suitable for hi-IN text-to-speech. Keep summary short and clear.',
        );
      }
      contextLines.push(
        isHindi
          ? 'Compare the current frame against the prior context. Focus on newly observed objects, text, or meaningful scene changes. If unchanged, set hasMeaningfulChange to false, shouldSpeak to false, and summary to "कोई बड़ा बदलाव नहीं दिख रहा है।"'
          : 'Compare the current frame against the prior context. Focus on newly observed objects, text, or meaningful scene changes. If unchanged, set hasMeaningfulChange to false, shouldSpeak to false, and summary to "No significant change visible."',
      );

      const promptText = contextLines.join('\n');
      const {interaction} = await executeRoutedInteraction(router, ai, {
        feature: 'live_scene',
        requiredInputModalities: ['image', 'text'],
        dedupKey: computeDedupKey('live_scene', [
          data,
          safePreviousSummary,
          safeDetailLevel,
          isHindi ? 'hi' : 'en',
        ]),
        estimatedInputTokens: estimateApproxTokens([promptText], 1),
        context: 'Live scene analysis',
        perAttemptTimeoutMs: 22_000,
        params: {
          system_instruction:
            'You are a concise, calm Live Scene Guide giving spoken visual observations to a blind or low-vision user from periodic camera frames. ' +
            'Prioritize clarity, spatial position cues (left, right, center, ahead, foreground, background), and meaningful changes over repeating static details. ' +
            'Only set shouldSpeak to true for meaningful medium/high-confidence changes or important visibility warnings (blur, darkness, glare, obstruction). ' +
            VISION_SAFETY_INSTRUCTIONS,
          input: [
            {
              type: 'image',
              mime_type: resolvedMime,
              data,
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: LIVE_SCENE_SCHEMA,
          },
          generation_config: {thinking_level: 'low'},
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'The AI did not return a live scene observation. Please try again.'});
        return;
      }

      const parsed = parseJsonResponse(rawText);
      const confidence = normalizeConfidence(parsed.confidence);
      const hasMeaningfulChange = parsed.hasMeaningfulChange === true;
      const textDetected = typeof parsed.textDetected === 'string' ? parsed.textDetected.trim().slice(0, 500) : '';
      const visibilityNote =
        typeof parsed.visibilityNote === 'string' ? parsed.visibilityNote.trim().slice(0, 300) : '';
      const summaryRaw = typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 600) : '';
      const summary = summaryRaw || (hasMeaningfulChange ? 'Scene updated.' : 'No significant change visible.');

      const objects = Array.isArray(parsed.objects)
        ? parsed.objects
            .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
            .map((item) => ({
              name: typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '',
              position: typeof item.position === 'string' ? item.position.trim().slice(0, 80) : '',
              confidence: normalizeConfidence(item.confidence),
            }))
            .filter((item) => item.name.length > 0)
            .slice(0, 8)
        : [];

      const newObservations = Array.isArray(parsed.newObservations)
        ? parsed.newObservations
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim().slice(0, 140))
            .slice(0, 6)
        : [];

      const modelShouldSpeak = parsed.shouldSpeak === true;
      const hasVisibilityWarning = visibilityNote.length > 0;
      const shouldSpeak =
        modelShouldSpeak &&
        ((hasMeaningfulChange && confidence !== 'low') || hasVisibilityWarning);

      res.json({
        summary,
        hasMeaningfulChange,
        confidence,
        objects,
        newObservations,
        textDetected,
        visibilityNote,
        shouldSpeak,
      });
    } catch (err) {
      logSafeError('Live scene analysis failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  app.post('/api/vision-question', visionQuestionLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {
      question,
      imageBase64,
      mimeType,
      sceneSummary,
      recentObjects,
      extractedText,
      history,
      simpleLanguage,
      language,
    } = req.body ?? {};
    const isHindi = language === 'hi' || language === 'hi-IN';

    if (typeof question !== 'string' || question.trim().length === 0) {
      res.status(400).json({error: 'Please enter a question about the image or scene.'});
      return;
    }

    const trimmedQuestion = question.trim();
    if (trimmedQuestion.length > MAX_QUESTION_LEN) {
      res.status(400).json({
        error: `Question exceeds the ${MAX_QUESTION_LEN}-character limit. Please shorten your question.`,
      });
      return;
    }

    let validImageBlock: {type: 'image'; mime_type: string; data: string} | null = null;
    if (imageBase64 !== undefined && imageBase64 !== null && imageBase64 !== '') {
      if (typeof imageBase64 !== 'string') {
        res.status(400).json({error: 'Invalid image data provided.'});
        return;
      }
      const {data, detectedMime} = stripDataUrlPrefix(imageBase64);
      const resolvedMime = (typeof mimeType === 'string' && mimeType ? mimeType : detectedMime || '').toLowerCase();
      const inspection = inspectImageBuffer(data, resolvedMime, MAX_IMAGE_BYTES);
      if (!inspection.valid) {
        res.status(400).json({error: inspection.error});
        return;
      }
      validImageBlock = {
        type: 'image',
        mime_type: resolvedMime,
        data,
      };
    }

    const safeHistory = Array.isArray(history)
      ? history
          .filter(
            (m: unknown): m is {role: 'user' | 'assistant'; content: string} =>
              typeof m === 'object' &&
              m !== null &&
              ((m as {role?: unknown}).role === 'user' || (m as {role?: unknown}).role === 'assistant') &&
              typeof (m as {content?: unknown}).content === 'string' &&
              (m as {content: string}).content.trim().length > 0,
          )
          .map((m) => ({
            role: m.role,
            content: m.content.trim().slice(0, 1000),
          }))
          .slice(-10)
      : [];

    const safeSceneSummary =
      typeof sceneSummary === 'string' ? sceneSummary.trim().slice(0, 1500) : '';
    const safeRecentObjects = Array.isArray(recentObjects)
      ? recentObjects
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim().slice(0, 80))
          .slice(0, 12)
      : [];
    const safeExtractedText =
      typeof extractedText === 'string' ? extractedText.trim().slice(0, 4000) : '';

    try {
      const styleInstruction = simpleLanguage
        ? 'Use plain, everyday language with short sentences suitable for immediate audio playback.'
        : 'Answer clearly and concisely so the response works smoothly for both reading and speech playback.';
      const languageInstruction = isHindi
        ? ' Respond in simple, clear conversational Hindi (Devanagari script) suitable for Hindi voice playback, unless the user explicitly asks in English.'
        : '';

      const contextParts: string[] = [];
      if (safeSceneSummary) {
        contextParts.push(`Latest scene summary:\n${safeSceneSummary}`);
      }
      if (safeRecentObjects.length > 0) {
        contextParts.push(`Observed objects: ${safeRecentObjects.join(', ')}`);
      }
      if (safeExtractedText) {
        contextParts.push(`Visible extracted text:\n${safeExtractedText}`);
      }
      if (safeHistory.length > 0) {
        const transcript = safeHistory
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
          .join('\n');
        contextParts.push(`Recent conversation:\n${transcript}`);
      }
      contextParts.push(`User question:\n${trimmedQuestion}`);

      const joinedContext = contextParts.join('\n\n');
      const inputBlocks: Array<{type: 'image'; mime_type: string; data: string} | {type: 'text'; text: string}> = [];
      if (validImageBlock) {
        inputBlocks.push(validImageBlock);
      }
      inputBlocks.push({type: 'text', text: joinedContext});

      const routeFeature: FeatureKey = validImageBlock ? 'image_understanding' : 'text_qa';
      const requiredModalities: InputModality[] = validImageBlock ? ['image', 'text'] : ['text'];

      const {interaction} = await executeRoutedInteraction(router, ai, {
        feature: routeFeature,
        requiredInputModalities: requiredModalities,
        dedupKey: computeDedupKey(routeFeature, [
          trimmedQuestion,
          validImageBlock ? validImageBlock.data : '',
          safeSceneSummary,
          isHindi ? 'hi' : 'en',
        ]),
        estimatedInputTokens: estimateApproxTokens([joinedContext], validImageBlock ? 1 : 0),
        context: 'Vision question',
        params: {
          system_instruction:
            'You answer follow-up visual questions for blind and low-vision users strictly from the provided image and/or scene context. ' +
            styleInstruction +
            languageInstruction +
            ' If a detail is not visible or not supported by the provided context, say so honestly and record what is missing in uncertainty. ' +
            VISION_SAFETY_INSTRUCTIONS,
          input: inputBlocks,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: VISION_QUESTION_SCHEMA,
          },
          generation_config: {thinking_level: 'low'},
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'The AI did not return an answer. Please try again.'});
        return;
      }

      const parsed = parseJsonResponse(rawText);
      const answer = typeof parsed.answer === 'string' ? parsed.answer.trim() : '';
      const uncertainty = typeof parsed.uncertainty === 'string' ? parsed.uncertainty.trim() : '';
      if (!answer) {
        res.status(502).json({error: 'The AI returned an empty answer. Please try rephrasing your question.'});
        return;
      }

      res.json({answer, uncertainty});
    } catch (err) {
      logSafeError('Vision question failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  app.post('/api/extract-document', extractDocumentLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {fileBase64, mimeType, fileName} = req.body ?? {};
    if (typeof fileBase64 !== 'string' || fileBase64.trim().length === 0) {
      res.status(400).json({error: 'Please provide a PDF document to extract text from.'});
      return;
    }

    const {data, detectedMime} = stripDataUrlPrefix(fileBase64);
    const resolvedMime = (typeof mimeType === 'string' && mimeType ? mimeType : detectedMime || '').toLowerCase();
    if (resolvedMime !== 'application/pdf') {
      res.status(400).json({error: 'Only PDF documents are processed on the server. Upload TXT or MD files directly.'});
      return;
    }

    const byteSize = estimateBase64Bytes(data);
    if (byteSize === 0 || byteSize > MAX_PDF_BYTES) {
      res.status(400).json({error: 'PDF exceeds the 10 MB limit or is empty. Please choose a smaller document.'});
      return;
    }

    try {
      const safeName = typeof fileName === 'string' ? fileName.slice(0, 120) : 'document.pdf';
      const promptText = `Extract all readable text from "${safeName}" in proper reading order for audio playback.`;
      const {interaction} = await executeRoutedInteraction(router, ai, {
        feature: 'document_explanation',
        requiredInputModalities: ['pdf', 'text'],
        dedupKey: computeDedupKey('document_explanation', [data, safeName]),
        estimatedInputTokens: estimateApproxTokens([promptText], 2),
        context: 'Document extraction',
        params: {
          system_instruction:
            'You are a document accessibility extractor. Transcribe the readable text from the PDF cleanly in natural reading order so a text-to-speech engine can read it smoothly. ' +
            'Use plain paragraphs separated by blank lines. Do not add markdown asterisks, code fences, or commentary before or after the extracted text. ' +
            'Preserve headings as short standalone lines.',
          input: [
            {
              type: 'document',
              mime_type: 'application/pdf',
              data,
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          generation_config: {thinking_level: 'low'},
        },
      });

      const text = interaction.output_text?.trim();
      if (!text) {
        res.status(422).json({error: 'No readable text could be extracted from this PDF.'});
        return;
      }

      res.json({text});
    } catch (err) {
      logSafeError('Document extraction failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  app.post('/api/assistant', assistantLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {messages, imageContext, documentContext, simpleLanguage} = req.body ?? {};
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({error: 'Please enter a question for the assistant.'});
      return;
    }

    const sanitizedMessages = messages
      .filter(
        (m: unknown): m is {role: 'user' | 'assistant'; content: string} =>
          typeof m === 'object' &&
          m !== null &&
          ((m as {role?: string}).role === 'user' || (m as {role?: string}).role === 'assistant') &&
          typeof (m as {content?: string}).content === 'string' &&
          (m as {content: string}).content.trim().length > 0,
      )
      .slice(-16);

    if (sanitizedMessages.length === 0) {
      res.status(400).json({error: 'Message content cannot be empty.'});
      return;
    }

    const lastMessage = sanitizedMessages[sanitizedMessages.length - 1];
    if (lastMessage.role !== 'user') {
      res.status(400).json({error: 'The latest message must come from the user.'});
      return;
    }

    try {
      const styleInstruction = simpleLanguage
        ? 'Use plain, everyday language with short sentences, clear structure, and avoid jargon. Explain any technical term briefly in parentheses.'
        : 'Be clear, concise, structured, and easy to scan or listen to with a screen reader.';

      const systemParts = [
        'You are the ACCESSIFY Accessibility Assistant, helping people with visual, hearing, cognitive, or reading barriers understand digital content independently.',
        styleInstruction,
        'Avoid markdown tables or decorative symbols that read awkwardly on screen readers. Keep paragraphs short and actionable.',
      ];

      let validImageBlock: {type: 'image'; mime_type: string; data: string} | null = null;
      if (
        imageContext &&
        typeof imageContext.base64 === 'string' &&
        typeof imageContext.mimeType === 'string' &&
        ALLOWED_IMAGE_MIMES.has(imageContext.mimeType.toLowerCase())
      ) {
        const {data} = stripDataUrlPrefix(imageContext.base64);
        const inspection = inspectImageBuffer(data, imageContext.mimeType.toLowerCase(), MAX_IMAGE_BYTES);
        if (inspection.valid) {
          validImageBlock = {
            type: 'image',
            mime_type: imageContext.mimeType.toLowerCase(),
            data,
          };
          systemParts.push(
            `The user has attached an image (${String(imageContext.fileName || 'uploaded image').slice(0, 120)}) for contextual Q&A.`,
          );
          if (typeof imageContext.analysisSummary === 'string' && imageContext.analysisSummary.trim()) {
            systemParts.push(`Prior vision summary: ${imageContext.analysisSummary.slice(0, 1500)}`);
          }
        }
      }

      if (documentContext && typeof documentContext.text === 'string' && documentContext.text.trim()) {
        const docTitle = String(documentContext.title || 'active document').slice(0, 120);
        const docExcerpt = documentContext.text.slice(0, 12000);
        systemParts.push(`Active document context ("${docTitle}"):\n${docExcerpt}`);
      }

      const transcriptLines = sanitizedMessages
        .slice(0, -1)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.trim().slice(0, 2500)}`)
        .join('\n\n');

      const finalUserText = transcriptLines
        ? `Previous conversation:\n${transcriptLines}\n\nLatest user question:\n${lastMessage.content.trim().slice(0, 4000)}`
        : lastMessage.content.trim().slice(0, 4000);

      const inputBlocks: Array<{type: 'image'; mime_type: string; data: string} | {type: 'text'; text: string}> = [];
      if (validImageBlock) {
        inputBlocks.push(validImageBlock);
      }
      inputBlocks.push({type: 'text', text: finalUserText});

      const assistantFeature: FeatureKey = validImageBlock ? 'image_understanding' : 'assistant_general';
      const assistantModalities: InputModality[] = validImageBlock ? ['image', 'text'] : ['text'];
      const sysJoined = systemParts.join('\n\n');

      const {interaction} = await executeRoutedInteraction(router, ai, {
        feature: assistantFeature,
        requiredInputModalities: assistantModalities,
        dedupKey: computeDedupKey(assistantFeature, [
          finalUserText,
          validImageBlock ? validImageBlock.data : '',
          simpleLanguage ? 'simple' : 'std',
        ]),
        estimatedInputTokens: estimateApproxTokens([sysJoined, finalUserText], validImageBlock ? 1 : 0),
        context: 'Assistant request',
        params: {
          system_instruction: sysJoined,
          input: inputBlocks,
          generation_config: {thinking_level: 'low'},
        },
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({error: 'The assistant returned an empty response. Please try rephrasing your question.'});
        return;
      }

      res.json({reply});
    } catch (err) {
      logSafeError('Assistant request failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  /* ==================== ACCESSIFY 2.0 ENDPOINTS ==================== */

  app.post('/api/find-object', findObjectLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {
      referenceImageBase64,
      referenceMimeType,
      sceneImageBase64,
      sceneMimeType,
      objectName,
      objectDescription,
      objectCategory,
      language,
    } = req.body ?? {};

    if (typeof objectName !== 'string' || objectName.trim().length === 0) {
      res.status(400).json({error: 'Please provide the saved object name to search for.'});
      return;
    }
    if (typeof referenceImageBase64 !== 'string' || referenceImageBase64.trim().length === 0) {
      res.status(400).json({error: 'Saved reference photo is missing for this object.'});
      return;
    }
    if (typeof sceneImageBase64 !== 'string' || sceneImageBase64.trim().length === 0) {
      res.status(400).json({error: 'Please provide a current camera scene image to search.'});
      return;
    }

    const refParts = stripDataUrlPrefix(referenceImageBase64);
    const sceneParts = stripDataUrlPrefix(sceneImageBase64);
    const resolvedRefMime = (
      typeof referenceMimeType === 'string' && referenceMimeType
        ? referenceMimeType
        : refParts.detectedMime || ''
    ).toLowerCase();
    const resolvedSceneMime = (
      typeof sceneMimeType === 'string' && sceneMimeType
        ? sceneMimeType
        : sceneParts.detectedMime || ''
    ).toLowerCase();

    const refCheck = inspectImageBuffer(refParts.data, resolvedRefMime, MAX_LIVE_FRAME_BYTES);
    if (!refCheck.valid) {
      res.status(400).json({error: `Reference image error: ${refCheck.error}`});
      return;
    }
    const sceneCheck = inspectImageBuffer(sceneParts.data, resolvedSceneMime, MAX_LIVE_FRAME_BYTES);
    if (!sceneCheck.valid) {
      res.status(400).json({error: `Camera scene image error: ${sceneCheck.error}`});
      return;
    }

    const safeName = objectName.trim().slice(0, 80);
    const safeDesc = typeof objectDescription === 'string' ? objectDescription.trim().slice(0, 300) : '';
    const safeCat = typeof objectCategory === 'string' ? objectCategory.trim().slice(0, 60) : '';
    const isHindi = language === 'hi' || language === 'hi-IN';

    try {
      const promptLines = [
        `Target personal object name: "${safeName}"`,
        safeCat ? `Category: ${safeCat}` : '',
        safeDesc ? `User description: ${safeDesc}` : '',
        'Image 1 is the SAVED REFERENCE PHOTO of the user’s personal item.',
        'Image 2 is the CURRENT CAMERA SCENE.',
        'Compare Image 2 against Image 1 carefully. Only set found="yes" if you can see visual features that plausibly match the saved item.',
        'Set found="no" if not visible, and "uncertain" if obscured, blurry, or only partially similar. Never fabricate a match or claim exact distance.',
        isHindi
          ? 'Respond in simple, natural conversational Hindi (Devanagari script) in spokenSummary, visualEvidence, confidenceExplanation, approximatePosition, and suggestedNextAction.'
          : 'Respond in clear, plain English suitable for immediate screen-reader or voice playback.',
      ]
        .filter(Boolean)
        .join('\n');

      const {interaction} = await withTimeout(
        executeRoutedInteraction(router, ai, {
          feature: 'find_object',
          requiredInputModalities: ['image', 'text'],
          dedupKey: computeDedupKey('find_object', [
            safeName,
            refParts.data,
            sceneParts.data,
            isHindi ? 'hi' : 'en',
          ]),
          estimatedInputTokens: estimateApproxTokens([promptLines], 2),
          context: 'Find object search',
          params: {
            system_instruction:
              'You are ACCESSIFY Find My Object assistant helping blind, low-vision, and deaf users locate personal belongings by comparing a saved reference photo against a live camera frame. ' +
              VISION_SAFETY_INSTRUCTIONS,
            input: [
              {type: 'image', mime_type: resolvedRefMime, data: refParts.data},
              {type: 'image', mime_type: resolvedSceneMime, data: sceneParts.data},
              {type: 'text', text: promptLines},
            ],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: FIND_OBJECT_SCHEMA,
            },
            generation_config: {thinking_level: 'low'},
          },
        }),
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'The AI did not return an object search result. Please try again.'});
        return;
      }

      const parsed = parseJsonResponse(rawText);
      const foundRaw = typeof parsed.found === 'string' ? parsed.found.toLowerCase() : 'uncertain';
      const found: 'yes' | 'no' | 'uncertain' =
        foundRaw === 'yes' || foundRaw === 'no' ? foundRaw : 'uncertain';

      res.json({
        found,
        matchedObjectName: String(parsed.matchedObjectName || safeName),
        approximatePosition: String(parsed.approximatePosition || ''),
        visualEvidence: String(parsed.visualEvidence || ''),
        confidenceExplanation: String(parsed.confidenceExplanation || ''),
        suggestedNextAction: String(parsed.suggestedNextAction || ''),
        spokenSummary: String(parsed.spokenSummary || ''),
      });
    } catch (err) {
      logSafeError('Find object failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  app.post('/api/compare-scenes', compareScenesLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {beforeImageBase64, beforeMimeType, afterImageBase64, afterMimeType, language} =
      req.body ?? {};

    if (typeof beforeImageBase64 !== 'string' || beforeImageBase64.trim().length === 0) {
      res.status(400).json({error: 'Please capture or upload the first (Before) snapshot.'});
      return;
    }
    if (typeof afterImageBase64 !== 'string' || afterImageBase64.trim().length === 0) {
      res.status(400).json({error: 'Please capture or upload the second (Now) snapshot.'});
      return;
    }

    const beforeParts = stripDataUrlPrefix(beforeImageBase64);
    const afterParts = stripDataUrlPrefix(afterImageBase64);
    const resolvedBeforeMime = (
      typeof beforeMimeType === 'string' && beforeMimeType
        ? beforeMimeType
        : beforeParts.detectedMime || ''
    ).toLowerCase();
    const resolvedAfterMime = (
      typeof afterMimeType === 'string' && afterMimeType
        ? afterMimeType
        : afterParts.detectedMime || ''
    ).toLowerCase();

    const beforeCheck = inspectImageBuffer(beforeParts.data, resolvedBeforeMime, MAX_LIVE_FRAME_BYTES);
    if (!beforeCheck.valid) {
      res.status(400).json({error: `Before snapshot error: ${beforeCheck.error}`});
      return;
    }
    const afterCheck = inspectImageBuffer(afterParts.data, resolvedAfterMime, MAX_LIVE_FRAME_BYTES);
    if (!afterCheck.valid) {
      res.status(400).json({error: `Now snapshot error: ${afterCheck.error}`});
      return;
    }

    const isHindi = language === 'hi' || language === 'hi-IN';

    try {
      const prompt = [
        'Image 1 is the BEFORE snapshot. Image 2 is the NOW snapshot.',
        'Compare both snapshots honestly and describe only visually supported differences:',
        '- Objects that appeared or are no longer visible',
        '- Objects that appear to have changed position',
        '- Notable lighting changes or overall scene differences',
        'If camera angle shifted between shots, note that in uncertainty instead of claiming exact movement without evidence.',
        isHindi
          ? 'Respond in simple, clear conversational Hindi (Devanagari script) for all text fields.'
          : 'Respond in clear, plain English suitable for both visual cards and spoken playback.',
      ].join('\n');

      const {interaction} = await withTimeout(
        executeRoutedInteraction(router, ai, {
          feature: 'whats_changed',
          requiredInputModalities: ['image', 'text'],
          dedupKey: computeDedupKey('whats_changed', [
            beforeParts.data,
            afterParts.data,
            isHindi ? 'hi' : 'en',
          ]),
          estimatedInputTokens: estimateApproxTokens([prompt], 2),
          context: 'Scene comparison',
          params: {
            system_instruction:
              'You are ACCESSIFY What’s Changed visual comparison assistant. Never invent changes or claim exact metric distance. ' +
              VISION_SAFETY_INSTRUCTIONS,
            input: [
              {type: 'image', mime_type: resolvedBeforeMime, data: beforeParts.data},
              {type: 'image', mime_type: resolvedAfterMime, data: afterParts.data},
              {type: 'text', text: prompt},
            ],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: COMPARE_SCENES_SCHEMA,
            },
            generation_config: {thinking_level: 'low'},
          },
        }),
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'The AI did not return a scene comparison. Please try again.'});
        return;
      }

      const parsed = parseJsonResponse(rawText);
      const levelRaw = typeof parsed.overallChangeLevel === 'string' ? parsed.overallChangeLevel : 'minor';
      const overallChangeLevel =
        levelRaw === 'none' || levelRaw === 'minor' || levelRaw === 'moderate' || levelRaw === 'major'
          ? levelRaw
          : 'minor';
      const validKinds = new Set(['appeared', 'missing', 'moved', 'lighting', 'environment']);
      const changes = Array.isArray(parsed.changes)
        ? parsed.changes
            .filter((c): c is Record<string, unknown> => typeof c === 'object' && c !== null)
            .map((c) => ({
              kind: validKinds.has(String(c.kind))
                ? (String(c.kind) as 'appeared' | 'missing' | 'moved' | 'lighting' | 'environment')
                : 'environment',
              description: typeof c.description === 'string' ? c.description.trim().slice(0, 260) : '',
              confidence: normalizeConfidence(c.confidence),
            }))
            .filter((c) => c.description.length > 0)
            .slice(0, 10)
        : [];

      res.json({
        summary: String(parsed.summary || ''),
        overallChangeLevel,
        changes,
        lightingChange: String(parsed.lightingChange || ''),
        uncertainty: String(parsed.uncertainty || ''),
      });
    } catch (err) {
      logSafeError('Scene comparison failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  app.post('/api/summarize-conversation', assistantLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {transcript, language} = req.body ?? {};
    if (!Array.isArray(transcript) || transcript.length === 0) {
      res.status(400).json({error: 'Please record or enter conversation text before summarizing.'});
      return;
    }

    const lines = transcript
      .filter(
        (t: unknown): t is {speaker?: string; text: string; timestamp?: string} =>
          typeof t === 'object' &&
          t !== null &&
          typeof (t as {text?: unknown}).text === 'string' &&
          (t as {text: string}).text.trim().length > 0,
      )
      .slice(-200)
      .map((t) => {
        const prefix =
          typeof t.speaker === 'string' && t.speaker.trim() ? `${t.speaker.trim()}: ` : '';
        return `${prefix}${t.text.trim().slice(0, 500)}`;
      });

    if (lines.length === 0) {
      res.status(400).json({error: 'Conversation transcript is empty.'});
      return;
    }

    const joined = lines.join('\n').slice(0, 28_000);
    const isHindi = language === 'hi' || language === 'hi-IN';

    try {
      const summaryPrompt = `Summarize this conversation transcript:\n\n${joined}`;
      const {interaction} = await withTimeout(
        executeRoutedInteraction(router, ai, {
          feature: 'conversation_summary',
          requiredInputModalities: ['text'],
          dedupKey: computeDedupKey('conversation_summary', [joined, isHindi ? 'hi' : 'en']),
          estimatedInputTokens: estimateApproxTokens([summaryPrompt], 0),
          context: 'Conversation summary',
          params: {
            system_instruction:
              'You summarize real-time spoken transcripts cleanly for deaf, hard-of-hearing, and blind users. ' +
              'Extract only facts actually stated in the transcript. Never invent speaker identities or action items. ' +
              (isHindi
                ? 'Respond in simple, clear Hindi (Devanagari script).'
                : 'Respond in clear, plain English.'),
            input: summaryPrompt,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: CONVERSATION_SUMMARY_SCHEMA,
            },
            generation_config: {thinking_level: 'low'},
          },
        }),
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'Could not generate conversation summary. Please try again.'});
        return;
      }

      const parsed = parseJsonResponse(rawText);
      const cleanList = (v: unknown) =>
        Array.isArray(v)
          ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 10)
          : [];

      res.json({
        summary: String(parsed.summary || ''),
        keyPoints: cleanList(parsed.keyPoints),
        actionItems: cleanList(parsed.actionItems),
        topics: cleanList(parsed.topics),
      });
    } catch (err) {
      logSafeError('Conversation summary failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  app.post('/api/explain-document', extractDocumentLimiter, async (req: Request, res: Response) => {
    const ai = resolveAiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in your .env file locally or in your deployment environment variables.',
        code: 'API_KEY_MISSING',
      });
      return;
    }

    const {fileBase64, mimeType, fileName, text, title, language} = req.body ?? {};
    const safeName =
      typeof fileName === 'string' && fileName.trim()
        ? fileName.trim().slice(0, 120)
        : typeof title === 'string' && title.trim()
          ? title.trim().slice(0, 120)
          : 'Document';
    const isHindi = language === 'hi' || language === 'hi-IN';

    const inputBlocks: Array<
      | {type: 'image'; mime_type: string; data: string}
      | {type: 'document'; mime_type: string; data: string}
      | {type: 'text'; text: string}
    > = [];

    if (typeof fileBase64 === 'string' && fileBase64.trim().length > 0) {
      const {data, detectedMime} = stripDataUrlPrefix(fileBase64);
      const resolvedMime = (
        typeof mimeType === 'string' && mimeType ? mimeType : detectedMime || ''
      ).toLowerCase();

      if (resolvedMime === 'application/pdf') {
        const byteSize = estimateBase64Bytes(data);
        if (byteSize === 0 || byteSize > MAX_PDF_BYTES) {
          res.status(400).json({
            error: 'PDF exceeds the 3 MB serverless upload limit or is empty. Please choose a smaller PDF.',
          });
          return;
        }
        inputBlocks.push({type: 'document', mime_type: 'application/pdf', data});
      } else if (ALLOWED_IMAGE_MIMES.has(resolvedMime)) {
        const check = inspectImageBuffer(data, resolvedMime, MAX_IMAGE_BYTES);
        if (!check.valid) {
          res.status(400).json({error: check.error});
          return;
        }
        inputBlocks.push({type: 'image', mime_type: resolvedMime, data});
      } else {
        res.status(400).json({
          error: 'Unsupported document format. Upload PNG, JPEG, WebP, PDF (<= 3 MB), TXT, or MD.',
        });
        return;
      }
    } else if (typeof text === 'string' && text.trim().length > 0) {
      inputBlocks.push({type: 'text', text: `Document text ("${safeName}"):\n${text.trim().slice(0, 24_000)}`});
    } else {
      res.status(400).json({error: 'Please capture, upload, or paste document content to explain.'});
      return;
    }

    inputBlocks.push({
      type: 'text',
      text: [
        `Analyze "${safeName}".`,
        '1. Extract all readable text accurately in natural reading order.',
        '2. Provide a concise summary (' + (isHindi ? 'Hindi' : 'English') + ').',
        '3. Provide BOTH a simple everyday English explanation AND a simple conversational Hindi (Devanagari) explanation.',
        '4. Extract key information (amounts, dates, names, steps) and any deadlines/warnings.',
      ].join('\n'),
    });

    const hasPdf = inputBlocks.some((b) => b.type === 'document');
    const hasImage = inputBlocks.some((b) => b.type === 'image');
    const docFeature: FeatureKey = hasPdf || hasImage ? 'document_explanation' : 'bilingual_simplification';
    const docModalities: InputModality[] = hasPdf
      ? ['pdf', 'text']
      : hasImage
        ? ['image', 'text']
        : ['text'];

    try {
      const {interaction} = await withTimeout(
        executeRoutedInteraction(router, ai, {
          feature: docFeature,
          requiredInputModalities: docModalities,
          dedupKey: computeDedupKey(docFeature, [
            safeName,
            typeof text === 'string' ? text : '',
            typeof fileBase64 === 'string' ? fileBase64 : '',
            isHindi ? 'hi' : 'en',
          ]),
          estimatedInputTokens: estimateApproxTokens(
            [typeof text === 'string' ? text : safeName],
            hasPdf ? 2 : hasImage ? 1 : 0,
          ),
          context: 'Document explainer',
          params: {
            system_instruction:
              'You are ACCESSIFY Smart Document Explainer helping blind, low-vision, deaf, and cognitive accessibility users understand forms, bills, notices, prescriptions, and study sheets accurately. Never invent facts not in the document.',
            input: inputBlocks,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: EXPLAIN_DOCUMENT_SCHEMA,
            },
            generation_config: {thinking_level: 'low'},
          },
        }),
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'Could not extract or explain this document. Please try again.'});
        return;
      }

      const parsed = parseJsonResponse(rawText);
      const cleanArr = (v: unknown) =>
        Array.isArray(v)
          ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 10)
          : [];

      res.json({
        extractedText: String(parsed.extractedText || (typeof text === 'string' ? text.trim() : '')),
        summary: String(parsed.summary || ''),
        simpleEnglishExplanation: String(parsed.simpleEnglishExplanation || ''),
        simpleHindiExplanation: String(parsed.simpleHindiExplanation || ''),
        keyInformation: cleanArr(parsed.keyInformation),
        warningsOrDeadlines: cleanArr(parsed.warningsOrDeadlines),
      });
    } catch (err) {
      logSafeError('Document explainer failed', err);
      sendMappedError(res, err, getAttemptedModel(err));
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({error: 'API route not found.'});
  });

  return app;
}

async function startServer() {
  const app = createApiApp();

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({error: 'API route not found.'});
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req: Request, res: Response, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        res.status(404).json({error: 'API route not found.'});
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({'Content-Type': 'text/html'}).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ACCESSIFY server listening on http://localhost:${PORT}`);
  });
}

function isExecutedDirectly(): boolean {
  if (process.env.VERCEL || !process.argv[1]) {
    return false;
  }
  const entry = path.resolve(process.argv[1]);
  const current = path.resolve(__filename);
  if (process.platform === 'win32') {
    return entry.toLowerCase() === current.toLowerCase();
  }
  return entry === current;
}

if (isExecutedDirectly()) {
  startServer().catch((err) => {
    logSafeError('Failed to start ACCESSIFY server', err);
    process.exit(1);
  });
}
