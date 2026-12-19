export interface CapturedFrame {
  dataUrl: string;
  width: number;
  height: number;
  byteSize: number;
  signature: Uint8Array;
}

const SIGNATURE_SIZE = 16;

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'has',
  'have',
  'in',
  'is',
  'it',
  'its',
  'of',
  'on',
  'or',
  'that',
  'the',
  'there',
  'these',
  'this',
  'those',
  'to',
  'was',
  'were',
  'with',
]);

/**
 * Estimates the decoded byte length of a data URL.
 */
export function estimateDataUrlBytes(dataUrl: string): number {
  if (!dataUrl) return 0;
  const commaIndex = dataUrl.indexOf(',');
  if (commaIndex === -1) return 0;

  const header = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);

  if (/;base64$/i.test(header)) {
    const clean = payload.replace(/\s+/g, '');
    if (clean.length === 0) return 0;
    const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
  }

  try {
    return new TextEncoder().encode(decodeURIComponent(payload)).length;
  } catch {
    return new TextEncoder().encode(payload).length;
  }
}

/**
 * Captures a resized JPEG frame and a 16x16 grayscale signature from an HTMLVideoElement.
 */
export function captureCompressedFrame(
  video: HTMLVideoElement,
  options?: {maxDimension?: number; quality?: number},
): CapturedFrame | null {
  if (
    typeof document === 'undefined' ||
    !video ||
    video.readyState < 2 ||
    video.videoWidth === 0 ||
    video.videoHeight === 0
  ) {
    return null;
  }

  const maxDimension = Math.max(1, options?.maxDimension ?? 640);
  const quality = Math.min(1, Math.max(0.1, options?.quality ?? 0.68));

  const srcWidth = video.videoWidth;
  const srcHeight = video.videoHeight;
  const longestSide = Math.max(srcWidth, srcHeight);
  const scale = longestSide > maxDimension ? maxDimension / longestSide : 1;

  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);

  // Build 16x16 grayscale signature for lightweight motion/scene change detection
  const sigCanvas = document.createElement('canvas');
  sigCanvas.width = SIGNATURE_SIZE;
  sigCanvas.height = SIGNATURE_SIZE;
  const sigCtx = sigCanvas.getContext('2d', {willReadFrequently: true});
  const signature = new Uint8Array(SIGNATURE_SIZE * SIGNATURE_SIZE);

  if (sigCtx) {
    sigCtx.drawImage(canvas, 0, 0, SIGNATURE_SIZE, SIGNATURE_SIZE);
    const {data} = sigCtx.getImageData(0, 0, SIGNATURE_SIZE, SIGNATURE_SIZE);
    for (let i = 0; i < signature.length; i++) {
      const offset = i * 4;
      signature[i] = Math.round(
        0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2],
      );
    }
  }

  return {
    dataUrl,
    width,
    height,
    byteSize: estimateDataUrlBytes(dataUrl),
    signature,
  };
}

/**
 * Computes the mean absolute difference (0..255) between two grayscale frame signatures.
 */
export function frameDiffScore(a: Uint8Array | null, b: Uint8Array | null): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) {
    return 255;
  }

  let totalDiff = 0;
  for (let i = 0; i < a.length; i++) {
    totalDiff += Math.abs(a[i] - b[i]);
  }
  return totalDiff / a.length;
}

function normalizeDescription(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(normalized: string, stripStopWords: boolean): Set<string> {
  if (!normalized) return new Set();
  const tokens = normalized.split(' ').filter(Boolean);
  const filtered = stripStopWords ? tokens.filter((t) => !STOP_WORDS.has(t)) : tokens;
  return new Set(filtered);
}

/**
 * Checks whether two scene descriptions are likely duplicates via normalization and Jaccard similarity.
 */
export function isLikelyDuplicateDescription(prev: string, next: string): boolean {
  const normPrev = normalizeDescription(prev);
  const normNext = normalizeDescription(next);

  if (!normPrev || !normNext) return false;
  if (normPrev === normNext) return true;

  let setA = tokenize(normPrev, true);
  let setB = tokenize(normNext, true);

  if (setA.size === 0 || setB.size === 0) {
    setA = tokenize(normPrev, false);
    setB = tokenize(normNext, false);
  }

  if (setA.size === 0 || setB.size === 0) return false;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) return false;

  return intersection / union >= 0.78;
}

/**
 * Formats a scene capture timestamp as a concise local time string.
 */
export function formatSceneTimestamp(date: Date = new Date()): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}
