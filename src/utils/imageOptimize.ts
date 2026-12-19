import {estimateDataUrlBytes} from './visionHelpers';

export interface OptimizedImageResult {
  dataUrl: string;
  blob: Blob;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  byteSize: number;
}

/**
 * Resizes and compresses an uploaded File or Blob on an offscreen canvas so images
 * remain memory-safe and fit cleanly inside IndexedDB and Vercel API limits.
 */
export async function optimizeImageFile(
  file: Blob,
  options?: {maxDimension?: number; quality?: number},
): Promise<OptimizedImageResult> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('Image optimization requires a browser environment.');
  }

  const maxDimension = Math.max(64, options?.maxDimension ?? 720);
  const quality = Math.min(0.92, Math.max(0.25, options?.quality ?? 0.78));

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Image has invalid zero dimensions.');
    }

    const longest = Math.max(srcW, srcH);
    const scale = longest > maxDimension ? maxDimension / longest : 1;
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize canvas for image optimization.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('Failed to encode optimized JPEG blob.'));
        },
        'image/jpeg',
        quality,
      );
    });

    return {
      dataUrl,
      blob,
      mimeType: 'image/jpeg',
      width,
      height,
      byteSize: blob.size || estimateDataUrlBytes(dataUrl),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read stored image blob.'));
    };
    reader.onerror = () => reject(new Error('Failed to convert image blob.'));
    reader.readAsDataURL(blob);
  });
}
