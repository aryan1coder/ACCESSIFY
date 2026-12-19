/**
 * Browser-side image compression and resizing utility.
 * Keeps payloads well under Vercel's 4.5 MB serverless request body limit
 * (accounting for ~33% base64 encoding overhead) while preserving OCR clarity.
 */

export interface OptimizedImageResult {
  dataUrl: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  originalBytes: number;
  optimizedBytes: number;
}

export interface OptimizeImageOptions {
  maxDimension?: number;
  initialQuality?: number;
  targetMaxBytes?: number;
  hardMaxBytes?: number;
}

const DEFAULT_MAX_DIMENSION = 1600;
const DEFAULT_INITIAL_QUALITY = 0.75;
const DEFAULT_TARGET_MAX_BYTES = 950 * 1024; // ~950 KB binary -> ~1.27 MB base64
const DEFAULT_HARD_MAX_BYTES = 2.5 * 1024 * 1024; // Safe ceiling under Vercel 4.5 MB JSON cap

const QUALITY_STEPS = [0.75, 0.65, 0.55, 0.45, 0.35];
const DIMENSION_STEPS = [1600, 1280, 1024, 800];

export function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = (commaIdx === -1 ? dataUrl : dataUrl.slice(commaIdx + 1)).replace(/\s+/g, '');
  if (!b64) return 0;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode this image file. It may be corrupted or unsupported.'));
    img.src = src;
  });
}

function encodeJpeg(img: HTMLImageElement, maxDim: number, quality: number): {
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
} {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('Image dimensions could not be read.');
  }

  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize image compression canvas.');
  }

  // Paint white backdrop so transparent PNG/WebP images remain legible in JPEG.
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return {
    dataUrl,
    width,
    height,
    bytes: estimateBase64Bytes(dataUrl),
  };
}

/**
 * Optimizes an image File/Blob into a compact JPEG data URL suitable for
 * Vercel serverless uploads. Never returns the raw original if compression fails.
 */
export async function optimizeImageFile(
  file: Blob,
  options?: OptimizeImageOptions,
): Promise<OptimizedImageResult> {
  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const initialQuality = options?.initialQuality ?? DEFAULT_INITIAL_QUALITY;
  const targetMaxBytes = options?.targetMaxBytes ?? DEFAULT_TARGET_MAX_BYTES;
  const hardMaxBytes = options?.hardMaxBytes ?? DEFAULT_HARD_MAX_BYTES;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    return optimizeLoadedImage(img, file.size, maxDimension, initialQuality, targetMaxBytes, hardMaxBytes);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Optimizes an existing image URL or data URL (e.g., built-in sample or camera frame).
 */
export async function optimizeImageUrl(
  url: string,
  options?: OptimizeImageOptions,
): Promise<OptimizedImageResult> {
  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const initialQuality = options?.initialQuality ?? DEFAULT_INITIAL_QUALITY;
  const targetMaxBytes = options?.targetMaxBytes ?? DEFAULT_TARGET_MAX_BYTES;
  const hardMaxBytes = options?.hardMaxBytes ?? DEFAULT_HARD_MAX_BYTES;

  const originalBytes = url.startsWith('data:') ? estimateBase64Bytes(url) : 0;
  const img = await loadHtmlImage(url);
  return optimizeLoadedImage(img, originalBytes, maxDimension, initialQuality, targetMaxBytes, hardMaxBytes);
}

function optimizeLoadedImage(
  img: HTMLImageElement,
  originalBytes: number,
  maxDimension: number,
  initialQuality: number,
  targetMaxBytes: number,
  hardMaxBytes: number,
): OptimizedImageResult {
  const dims = [maxDimension, ...DIMENSION_STEPS.filter((d) => d < maxDimension)];
  const qualities = [initialQuality, ...QUALITY_STEPS.filter((q) => q < initialQuality)];

  let best: {dataUrl: string; width: number; height: number; bytes: number} | null = null;

  for (const dim of dims) {
    for (const q of qualities) {
      const candidate = encodeJpeg(img, dim, q);
      best = candidate;
      if (candidate.bytes > 0 && candidate.bytes <= targetMaxBytes) {
        return {
          dataUrl: candidate.dataUrl,
          mimeType: 'image/jpeg',
          width: candidate.width,
          height: candidate.height,
          originalBytes: originalBytes || candidate.bytes,
          optimizedBytes: candidate.bytes,
        };
      }
    }
  }

  if (!best || best.bytes === 0) {
    throw new Error('Compressed image is empty. Please try another image.');
  }
  if (best.bytes > hardMaxBytes) {
    throw new Error(
      `Image is still too large after compression (${formatBytes(best.bytes)}). Please choose a smaller image.`,
    );
  }

  return {
    dataUrl: best.dataUrl,
    mimeType: 'image/jpeg',
    width: best.width,
    height: best.height,
    originalBytes: originalBytes || best.bytes,
    optimizedBytes: best.bytes,
  };
}
