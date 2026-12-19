const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_SIZE = 12 * 1024 * 1024;
const MAX_DOC_SIZE = 3 * 1024 * 1024;

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type.toLowerCase())) {
    return 'Unsupported file format. Please upload a PNG, JPEG, or WebP image.';
  }
  if (file.size === 0) {
    return 'This image file appears to be empty.';
  }
  if (file.size > MAX_IMAGE_SIZE) {
    return 'Image size exceeds 12 MB. Please select a smaller image.';
  }
  return null;
}

export function validateDocumentFile(file: File): {error: string | null; kind: 'txt' | 'md' | 'pdf' | null} {
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
  const isMd = file.type === 'text/markdown' || lowerName.endsWith('.md');
  const isTxt = file.type === 'text/plain' || lowerName.endsWith('.txt');

  if (!isPdf && !isMd && !isTxt) {
    return {
      error: 'Unsupported document type. Please upload a TXT, MD, or PDF file.',
      kind: null,
    };
  }
  if (file.size === 0) {
    return {error: 'This document file appears to be empty.', kind: null};
  }
  if (file.size > MAX_DOC_SIZE) {
    return {error: 'Document size exceeds 3 MB (Vercel serverless upload limit). Please choose a smaller file.', kind: null};
  }

  return {error: null, kind: isPdf ? 'pdf' : isMd ? 'md' : 'txt'};
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file contents.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export async function urlToDataUrl(url: string): Promise<{dataUrl: string; mimeType: string}> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Could not load the sample image.');
  }
  const blob = await res.blob();
  const mimeType = blob.type || 'image/jpeg';
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to encode sample image.'));
    };
    reader.onerror = () => reject(new Error('Failed to encode sample image.'));
    reader.readAsDataURL(blob);
  });
  return {dataUrl, mimeType};
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function downloadTextFile(filename: string, content: string): void {
  const safeName = filename.endsWith('.txt') ? filename : `${filename}.txt`;
  const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  const now = Date.now();
  const diffSeconds = Math.max(0, Math.floor((now - date.getTime()) / 1000));
  if (diffSeconds < 60) return 'Just now';
  if (diffSeconds < 3600) {
    const mins = Math.floor(diffSeconds / 60);
    return `${mins} min ago`;
  }
  if (diffSeconds < 86400) {
    const hrs = Math.floor(diffSeconds / 3600);
    return `${hrs} hr ago`;
  }
  return date.toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}
