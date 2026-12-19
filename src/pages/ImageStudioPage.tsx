import React, {useRef, useState} from 'react';
import {
  AlertCircle,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {SAMPLE_IMAGES} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import {useSpeechSynthesis} from '../hooks/useSpeechSynthesis';
import type {ImageAnalysisResult, PageId} from '../types';
import {
  copyToClipboard,
  downloadTextFile,
  fileToDataUrl,
  urlToDataUrl,
  validateImageFile,
} from '../utils/fileHelpers';

interface ImageStudioPageProps {
  onNavigate: (page: PageId) => void;
}

export function ImageStudioPage({onNavigate}: ImageStudioPageProps) {
  const {
    preferences,
    activeImageContext,
    setActiveImageContext,
    recordActivity,
    notify,
  } = useAccessibility();

  const speech = useSpeechSynthesis(preferences.defaultSpeechRate);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<{
    fileName: string;
    mimeType: string;
    dataUrl: string;
  } | null>(
    activeImageContext
      ? {
          fileName: activeImageContext.fileName,
          mimeType: activeImageContext.mimeType,
          dataUrl: activeImageContext.previewUrl,
        }
      : null,
  );
  const [result, setResult] = useState<ImageAnalysisResult | null>(activeImageContext?.analysis ?? null);

  const runAnalysis = async (payload: {fileName: string; mimeType: string; dataUrl: string}) => {
    setAnalyzing(true);
    setError(null);
    speech.stop();

    try {
      const response = await fetch('/api/analyze-image', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          imageBase64: payload.dataUrl,
          mimeType: payload.mimeType,
          fileName: payload.fileName,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Image analysis failed. Please try again.');
      }

      const analysis: ImageAnalysisResult = {
        shortDescription: data.shortDescription || '',
        detailedDescription: data.detailedDescription || '',
        objects: Array.isArray(data.objects) ? data.objects : [],
        surroundings: data.surroundings || '',
        extractedText: data.extractedText || '',
        visualContext: data.visualContext || '',
        altText: data.altText || '',
      };

      setResult(analysis);
      setActiveImageContext({
        fileName: payload.fileName,
        mimeType: payload.mimeType,
        base64: payload.dataUrl,
        previewUrl: payload.dataUrl,
        analysis,
      });
      recordActivity('image', `Analyzed ${payload.fileName}`);
      notify(`Description ready for ${payload.fileName}.`, 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to analyze this image right now.';
      setError(message);
      notify(message, 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleFile = async (file: File) => {
    const validationError = validateImageFile(file);
    if (validationError) {
      setError(validationError);
      notify(validationError, 'error');
      return;
    }

    try {
      const dataUrl = await fileToDataUrl(file);
      const next = {fileName: file.name, mimeType: file.type, dataUrl};
      setSelectedFile(next);
      setResult(null);
      setActiveImageContext({
        fileName: next.fileName,
        mimeType: next.mimeType,
        base64: next.dataUrl,
        previewUrl: next.dataUrl,
        analysis: null,
      });
      await runAnalysis(next);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not read the selected image.';
      setError(message);
      notify(message, 'error');
    }
  };

  const handleSampleClick = async (sample: (typeof SAMPLE_IMAGES)[number]) => {
    setError(null);
    setResult(null);
    setAnalyzing(true);
    try {
      const {dataUrl, mimeType} = await urlToDataUrl(sample.url);
      const next = {fileName: sample.fileName, mimeType, dataUrl};
      setSelectedFile(next);
      setActiveImageContext({
        fileName: next.fileName,
        mimeType: next.mimeType,
        base64: next.dataUrl,
        previewUrl: next.dataUrl,
        analysis: null,
      });
      await runAnalysis(next);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load sample image.';
      setError(message);
      setAnalyzing(false);
      notify(message, 'error');
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleClear = () => {
    speech.stop();
    setSelectedFile(null);
    setResult(null);
    setError(null);
    setActiveImageContext(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    notify('Image cleared from session.');
  };

  const buildReportText = (res: ImageAnalysisResult, fileName: string) => {
    const lines = [
      `ACCESSIFY Image Accessibility Report`,
      `File: ${fileName}`,
      ``,
      `SHORT DESCRIPTION`,
      res.shortDescription,
      ``,
      `DETAILED DESCRIPTION`,
      res.detailedDescription,
      ``,
      `SURROUNDINGS`,
      res.surroundings,
      ``,
      `VISIBLE OBJECTS`,
      res.objects.length ? res.objects.map((o) => `- ${o}`).join('\n') : 'None listed.',
      ``,
      `EXTRACTED TEXT`,
      res.extractedText || 'No readable text detected.',
      ``,
      `VISUAL CONTEXT`,
      res.visualContext,
      ``,
      `ALT TEXT`,
      res.altText,
    ];
    return lines.join('\n');
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyToClipboard(text);
    notify(ok ? `${label} copied to clipboard.` : 'Could not copy to clipboard.', ok ? 'success' : 'error');
  };

  const handleDownloadReport = () => {
    if (!result || !selectedFile) return;
    const report = buildReportText(result, selectedFile.fileName);
    downloadTextFile(`${selectedFile.fileName}-description.txt`, report);
    notify('Accessibility report downloaded.', 'success');
  };

  const handleToggleSpeak = (text: string, key: string) => {
    if (speech.status === 'playing' && speech.activeKey === key) {
      speech.stop();
    } else {
      speech.speak(text, {key});
    }
  };

  return (
    <WorkspaceLayout
      currentPage="image"
      onNavigate={onNavigate}
      title="Image Understanding Studio"
      subtitle="Upload a photo, sign, document, or label to generate screen-reader descriptions, extracted text, visual context, and audio playback."
      actions={
        result && (
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
          >
            <MessageSquareText className="h-4 w-4" aria-hidden="true" />
            <span>Ask Assistant About This Image</span>
          </button>
        )
      }
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left column: Upload & Preview */}
        <section aria-labelledby="upload-heading" className="lg:col-span-5 space-y-6">
          <h2 id="upload-heading" className="sr-only">
            Upload image
          </h2>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`hc-border rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                : 'border-[var(--border-strong)] bg-[var(--surface)]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              id="image-file-input"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />

            {selectedFile ? (
              <div className="space-y-4">
                <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)]">
                  <img
                    src={selectedFile.dataUrl}
                    alt={result?.altText || `Preview of ${selectedFile.fileName}`}
                    className="max-h-80 w-full object-contain mx-auto"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-left">
                  <span className="text-sm font-medium text-[var(--ink)] truncate max-w-[240px]">
                    {selectedFile.fileName}
                  </span>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="image-file-input"
                      className="cursor-pointer inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Replace</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleClear}
                      disabled={analyzing}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-6">
                <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Upload className="h-6 w-6" aria-hidden="true" />
                </span>
                <p className="mt-4 font-display text-base font-semibold text-[var(--ink)]">
                  Drop an image here or browse files
                </p>
                <p className="mt-1.5 text-xs text-[var(--ink-subtle)]">
                  Supports PNG, JPEG, and WebP up to 8 MB. Processed privately and not saved.
                </p>
                <label
                  htmlFor="image-file-input"
                  className="mt-5 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors"
                >
                  <ImageIcon className="h-4 w-4" aria-hidden="true" />
                  <span>Choose Image</span>
                </label>
              </div>
            )}
          </div>

          {/* Try Real Sample Images */}
          <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <h3 className="font-display text-sm font-bold text-[var(--ink)]">
              Try a real-world example
            </h3>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Runs live Gemini Vision analysis on built-in photographs.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {SAMPLE_IMAGES.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  disabled={analyzing}
                  onClick={() => void handleSampleClick(sample)}
                  className="flex items-center gap-3 rounded-lg border border-[var(--border)] p-2.5 text-left hover:border-[var(--accent)] hover:bg-[var(--surface-subtle)] transition-colors disabled:opacity-50"
                >
                  <img
                    src={sample.url}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="h-14 w-16 shrink-0 rounded-md object-cover bg-[var(--surface-subtle)]"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--ink)] truncate">{sample.label}</p>
                    <p className="mt-0.5 text-xs text-[var(--ink-muted)] line-clamp-2">{sample.hint}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Retry / Re-analyze */}
          {selectedFile && !analyzing && (
            <button
              type="button"
              onClick={() => void runAnalysis(selectedFile)}
              className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Re-analyze image</span>
            </button>
          )}
        </section>

        {/* Right column: Analysis Results */}
        <section aria-labelledby="results-heading" className="lg:col-span-7" aria-live="polite">
          <h2 id="results-heading" className="sr-only">
            Image analysis results
          </h2>

          {error && (
            <div
              role="alert"
              className="mb-6 hc-border flex items-start gap-3 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-5 text-sm text-[var(--ink)]"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
              <div className="flex-1">
                <p className="font-semibold text-[var(--danger)]">Analysis could not be completed</p>
                <p className="mt-1">{error}</p>
                {selectedFile && (
                  <button
                    type="button"
                    onClick={() => void runAnalysis(selectedFile)}
                    className="mt-3 inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[var(--danger)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry analysis</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {analyzing && (
            <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-5">
              <div className="flex items-center gap-3 text-sm font-semibold text-[var(--accent)]">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                <span>Analyzing visual details, layout, and readable text…</span>
              </div>
              <div className="space-y-3 animate-pulse">
                <div className="h-4 w-1/3 rounded bg-[var(--surface-subtle)]" />
                <div className="h-16 w-full rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-1/4 rounded bg-[var(--surface-subtle)]" />
                <div className="h-28 w-full rounded bg-[var(--surface-subtle)]" />
                <div className="h-4 w-1/3 rounded bg-[var(--surface-subtle)]" />
                <div className="h-20 w-full rounded bg-[var(--surface-subtle)]" />
              </div>
            </div>
          )}

          {!analyzing && !result && !error && (
            <div className="hc-border flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
              <ImageIcon className="h-10 w-10 text-[var(--ink-subtle)]" aria-hidden="true" />
              <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                Waiting for an image
              </h3>
              <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)] leading-relaxed">
                Upload any image on the left or pick one of the real-world examples. You will get a
                short summary, detailed description, extracted text, key objects, visual context, and
                audio playback.
              </p>
            </div>
          )}

          {!analyzing && result && selectedFile && (
            <div className="space-y-5">
              {/* Action bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    handleToggleSpeak(
                      `${result.shortDescription} ${result.detailedDescription} ${
                        result.extractedText ? `Visible text reads: ${result.extractedText}.` : ''
                      } ${result.visualContext}`,
                      'full',
                    )
                  }
                  disabled={!speech.supported}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50"
                >
                  {speech.status === 'playing' && speech.activeKey === 'full' ? (
                    <>
                      <Square className="h-4 w-4" aria-hidden="true" />
                      <span>Stop Listening</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                      <span>Listen to Full Description</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(buildReportText(result, selectedFile.fileName), 'Full report')}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copy All</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadReport}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Download Report</span>
                </button>
              </div>

              {!speech.supported && (
                <p className="text-xs text-[var(--warning)]">
                  Text-to-speech playback is not supported in this browser.
                </p>
              )}

              {/* Short Description */}
              <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-display text-base font-bold text-[var(--ink)]">
                    Short Description
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleToggleSpeak(result.shortDescription, 'short')}
                      disabled={!speech.supported}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
                    >
                      {speech.status === 'playing' && speech.activeKey === 'short' ? (
                        <>
                          <Square className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Listen</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy(result.shortDescription, 'Short description')}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
                <p className="mt-3 text-base font-medium text-[var(--ink)] leading-relaxed">
                  {result.shortDescription}
                </p>
              </article>

              {/* Detailed Description */}
              <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-display text-base font-bold text-[var(--ink)]">
                    Detailed Description
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleToggleSpeak(result.detailedDescription, 'detailed')}
                    disabled={!speech.supported}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
                  >
                    {speech.status === 'playing' && speech.activeKey === 'detailed' ? (
                      <>
                        <Square className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Listen</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="mt-3 text-sm sm:text-base text-[var(--ink-muted)] leading-relaxed">
                  {result.detailedDescription}
                </p>

                <div className="mt-5 grid grid-cols-1 gap-5 border-t border-[var(--border)] pt-5 sm:grid-cols-2">
                  <div>
                    <h4 className="text-xs font-semibold text-[var(--ink)]">Surroundings &amp; Setting</h4>
                    <p className="mt-1.5 text-sm text-[var(--ink-muted)] leading-relaxed">
                      {result.surroundings}
                    </p>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-[var(--ink)]">Practical Context</h4>
                    <p className="mt-1.5 text-sm text-[var(--ink-muted)] leading-relaxed">
                      {result.visualContext}
                    </p>
                  </div>
                </div>
              </article>

              {/* Visible Text (OCR) & Objects */}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-[var(--ink)]">Text in Image</h3>
                    {result.extractedText && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(result.extractedText, 'Extracted text')}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Copy</span>
                      </button>
                    )}
                  </div>
                  {result.extractedText ? (
                    <p className="mt-3 whitespace-pre-wrap text-sm text-[var(--ink)] leading-relaxed font-mono-num">
                      {result.extractedText}
                    </p>
                  ) : (
                    <p className="mt-3 text-sm text-[var(--ink-subtle)]">
                      No clearly legible text was detected in this image.
                    </p>
                  )}
                </article>

                <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                  <h3 className="font-display text-base font-bold text-[var(--ink)]">Key Objects</h3>
                  {result.objects.length > 0 ? (
                    <ul className="mt-3 list-disc list-inside space-y-1.5 text-sm text-[var(--ink-muted)]">
                      {result.objects.map((item, idx) => (
                        <li key={`${item}-${idx}`}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm text-[var(--ink-subtle)]">No distinct objects listed.</p>
                  )}
                </article>
              </div>

              {/* WCAG Alt Text */}
              <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-[var(--ink)]">
                    Copy-Ready Alt Text
                  </h3>
                  <button
                    type="button"
                    onClick={() => void handleCopy(result.altText, 'Alt text')}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Alt Text</span>
                  </button>
                </div>
                <p className="mt-2.5 text-sm text-[var(--ink-muted)] leading-relaxed">
                  {result.altText}
                </p>
              </article>
            </div>
          )}
        </section>
      </div>
    </WorkspaceLayout>
  );
}
