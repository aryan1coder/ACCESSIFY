import React, {useRef, useState} from 'react';
import {
  AlertCircle,
  Camera,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {LiveCameraPanel, type CapturedFrame} from '../components/LiveCameraPanel';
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

type InputMode = 'upload' | 'camera';

const CAMERA_EXAMPLE_QUESTIONS = [
  'What objects are in front of me?',
  'Describe this room.',
  'Is there any visible text?',
  'What does this sign say?',
  'Describe the surroundings.',
  'What is written on this board?',
] as const;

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
  const analysisInFlightRef = useRef(false);
  const qaInFlightRef = useRef(false);

  const [inputMode, setInputMode] = useState<InputMode>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capturedFrame, setCapturedFrame] = useState<CapturedFrame | null>(null);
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

  const [qaQuestion, setQaQuestion] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaAnswer, setQaAnswer] = useState<{question: string; answer: string} | null>(null);
  const [qaError, setQaError] = useState<string | null>(null);

  const resetQa = () => {
    setQaQuestion('');
    setQaAnswer(null);
    setQaError(null);
  };

  const runAnalysis = async (
    payload: {fileName: string; mimeType: string; dataUrl: string},
    source: InputMode = 'upload',
  ) => {
    if (analysisInFlightRef.current) return;
    analysisInFlightRef.current = true;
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
          source,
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
        accessibilityObservations: data.accessibilityObservations || '',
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
      // Metadata-only activity logging: never save raw camera frames or image bytes.
      recordActivity(
        'image',
        source === 'camera' ? 'Analyzed live camera frame' : `Analyzed ${payload.fileName}`,
      );
      notify(
        source === 'camera'
          ? 'Camera frame analysis ready.'
          : `Description ready for ${payload.fileName}.`,
        'success',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to analyze this image right now.';
      setError(message);
      notify(message, 'error');
    } finally {
      analysisInFlightRef.current = false;
      setAnalyzing(false);
    }
  };

  const handleModeChange = (nextMode: InputMode) => {
    if (nextMode === inputMode || analyzing) return;
    speech.stop();
    setInputMode(nextMode);
    setError(null);
    setCapturedFrame(null);
    setSelectedFile(null);
    setResult(null);
    setActiveImageContext(null);
    resetQa();
    if (fileInputRef.current) fileInputRef.current.value = '';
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
      resetQa();
      setActiveImageContext({
        fileName: next.fileName,
        mimeType: next.mimeType,
        base64: next.dataUrl,
        previewUrl: next.dataUrl,
        analysis: null,
      });
      await runAnalysis(next, 'upload');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not read the selected image.';
      setError(message);
      notify(message, 'error');
    }
  };

  const handleSampleClick = async (sample: (typeof SAMPLE_IMAGES)[number]) => {
    setError(null);
    setResult(null);
    resetQa();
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
      await runAnalysis(next, 'upload');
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
    setCapturedFrame(null);
    setResult(null);
    setError(null);
    resetQa();
    setActiveImageContext(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    notify('Image cleared from session.');
  };

  const handleCaptureFrame = (frame: CapturedFrame) => {
    speech.stop();
    setCapturedFrame(frame);
    setSelectedFile(frame);
    setResult(null);
    setError(null);
    resetQa();
    setActiveImageContext({
      fileName: frame.fileName,
      mimeType: frame.mimeType,
      base64: frame.dataUrl,
      previewUrl: frame.dataUrl,
      analysis: null,
    });
  };

  const handleRetake = () => {
    speech.stop();
    setCapturedFrame(null);
    setSelectedFile(null);
    setResult(null);
    setError(null);
    resetQa();
    setActiveImageContext(null);
  };

  const handleAnalyzeCaptured = () => {
    if (!capturedFrame || analyzing) return;
    void runAnalysis(capturedFrame, 'camera');
  };

  const handleAskQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed || !selectedFile || !result || qaLoading || qaInFlightRef.current) return;

    qaInFlightRef.current = true;
    setQaLoading(true);
    setQaError(null);
    setQaQuestion(trimmed);
    speech.stop();

    try {
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          messages: [{role: 'user', content: trimmed}],
          simpleLanguage: true,
          imageContext: {
            fileName: selectedFile.fileName,
            mimeType: selectedFile.mimeType,
            base64: selectedFile.dataUrl,
            analysisSummary: result.shortDescription,
          },
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Could not answer your question right now.');
      }

      const answer = String(data.reply || '').trim();
      if (!answer) {
        throw new Error('No response was returned. Please try asking again.');
      }

      setQaAnswer({question: trimmed, answer});
      recordActivity(
        'assistant',
        inputMode === 'camera' ? 'Camera visual question' : `Question about ${selectedFile.fileName}`,
      );
      notify('Answer ready.', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to answer your question right now.';
      setQaError(message);
      notify(message, 'error');
    } finally {
      qaInFlightRef.current = false;
      setQaLoading(false);
    }
  };

  const buildReportText = (res: ImageAnalysisResult, fileName: string) => {
    const lines = [
      `ACCESSIFY Image Accessibility Report`,
      `Source: ${inputMode === 'camera' ? 'Live Camera Frame' : fileName}`,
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
      `VISUAL CONTEXT & GUIDANCE`,
      res.visualContext,
      ``,
      `ACCESSIBILITY & OBSTACLE OBSERVATIONS`,
      res.accessibilityObservations || 'None noted.',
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

  const fullAudioText = result
    ? [
        result.shortDescription,
        result.detailedDescription,
        result.extractedText ? `Visible text reads: ${result.extractedText}.` : '',
        result.accessibilityObservations
          ? `Accessibility observations: ${result.accessibilityObservations}.`
          : '',
        result.visualContext,
      ]
        .filter(Boolean)
        .join(' ')
    : '';

  return (
    <WorkspaceLayout
      currentPage="image"
      onNavigate={onNavigate}
      title="Image Understanding Studio"
      subtitle="Upload an image or use your live camera to get screen-reader descriptions, object positions, readable text, accessibility observations, and spoken Q&A."
      actions={
        result && (
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
          >
            <MessageSquareText className="h-4 w-4" aria-hidden="true" />
            <span>Open Full Assistant</span>
          </button>
        )
      }
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left column: Input Mode Switch + Upload or Live Camera */}
        <section aria-labelledby="upload-heading" className="lg:col-span-5 space-y-6">
          <h2 id="upload-heading" className="sr-only">
            Visual input source
          </h2>

          {/* Mode Toggle */}
          <div
            role="group"
            aria-label="Choose visual input mode"
            className="hc-border grid grid-cols-2 gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5"
          >
            <button
              type="button"
              aria-pressed={inputMode === 'upload'}
              disabled={analyzing}
              onClick={() => handleModeChange('upload')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
                inputMode === 'upload'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Upload Image</span>
            </button>

            <button
              type="button"
              aria-pressed={inputMode === 'camera'}
              disabled={analyzing}
              onClick={() => handleModeChange('camera')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
                inputMode === 'camera'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Live Camera</span>
            </button>
          </div>

          {inputMode === 'camera' ? (
            <LiveCameraPanel
              analyzing={analyzing}
              capturedFrame={capturedFrame}
              onCaptureFrame={handleCaptureFrame}
              onRetake={handleRetake}
              onAnalyzeCaptured={handleAnalyzeCaptured}
              onNotify={notify}
            />
          ) : (
            <>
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
                          className="cursor-pointer inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                        >
                          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Replace</span>
                        </label>
                        <button
                          type="button"
                          onClick={handleClear}
                          disabled={analyzing}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-50"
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
                      className="flex min-h-[44px] items-center gap-3 rounded-lg border border-[var(--border)] p-2.5 text-left hover:border-[var(--accent)] hover:bg-[var(--surface-subtle)] transition-colors disabled:opacity-50"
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
                  onClick={() => void runAnalysis(selectedFile, 'upload')}
                  className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Re-analyze image</span>
                </button>
              )}
            </>
          )}
        </section>

        {/* Right column: Analysis Results + Ask About What the Camera Sees */}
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
                    onClick={() => void runAnalysis(selectedFile, inputMode)}
                    className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--danger)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface)]"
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
                <span>
                  {inputMode === 'camera'
                    ? 'Analyzing captured camera frame, objects, readable text, and obstacles…'
                    : 'Analyzing visual details, layout, and readable text…'}
                </span>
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
              {inputMode === 'camera' ? (
                <>
                  <Camera className="h-10 w-10 text-[var(--ink-subtle)]" aria-hidden="true" />
                  <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                    {capturedFrame ? 'Frame ready to analyze' : 'Waiting for a camera frame'}
                  </h3>
                  <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)] leading-relaxed">
                    {capturedFrame
                      ? 'Review your captured photo on the left, then select Analyze Frame to receive a visual description, object positions, visible text, obstacle observations, and Q&A.'
                      : 'Select Start Camera on the left, point your camera at a room, sign, or object, then choose Capture Frame to inspect it with AI.'}
                  </p>
                </>
              ) : (
                <>
                  <ImageIcon className="h-10 w-10 text-[var(--ink-subtle)]" aria-hidden="true" />
                  <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                    Waiting for an image
                  </h3>
                  <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)] leading-relaxed">
                    Upload any image on the left, pick a real-world example, or switch to Live
                    Camera. You will get a short summary, detailed description, extracted text,
                    object positions, accessibility observations, and audio playback.
                  </p>
                </>
              )}
            </div>
          )}

          {!analyzing && result && selectedFile && (
            <div className="space-y-5">
              {/* Action bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleSpeak(fullAudioText, 'full')}
                  disabled={!speech.supported}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50"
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
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copy All</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadReport}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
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
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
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
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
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

              {/* Detailed Description + Surroundings + Guidance */}
              <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-display text-base font-bold text-[var(--ink)]">
                    Detailed Description
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleToggleSpeak(result.detailedDescription, 'detailed')}
                    disabled={!speech.supported}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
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
                    <h4 className="text-xs font-semibold text-[var(--ink)]">Practical Guidance</h4>
                    <p className="mt-1.5 text-sm text-[var(--ink-muted)] leading-relaxed">
                      {result.visualContext}
                    </p>
                  </div>
                </div>
              </article>

              {/* Accessibility & Obstacle Observations */}
              {result.accessibilityObservations && (
                <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                      <h3 className="font-display text-base font-bold text-[var(--ink)]">
                        Accessibility &amp; Obstacle Observations
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleSpeak(result.accessibilityObservations || '', 'a11y')}
                        disabled={!speech.supported}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-50"
                      >
                        {speech.status === 'playing' && speech.activeKey === 'a11y' ? (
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
                        onClick={() =>
                          void handleCopy(result.accessibilityObservations || '', 'Accessibility observations')
                        }
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </button>
                    </div>
                  </div>
                  <p className="mt-3 text-sm sm:text-base text-[var(--ink-muted)] leading-relaxed">
                    {result.accessibilityObservations}
                  </p>
                </article>
              )}

              {/* Visible Text (OCR) & Objects */}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-[var(--ink)]">Text in Image</h3>
                    {result.extractedText && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(result.extractedText, 'Extracted text')}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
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
                      No clearly legible text was detected.
                    </p>
                  )}
                </article>

                <article className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
                  <h3 className="font-display text-base font-bold text-[var(--ink)]">
                    Key Objects &amp; Positions
                  </h3>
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
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Alt Text</span>
                  </button>
                </div>
                <p className="mt-2.5 text-sm text-[var(--ink-muted)] leading-relaxed">
                  {result.altText}
                </p>
              </article>

              {/* Ask About What the Camera Sees */}
              <section
                aria-labelledby="camera-qa-heading"
                className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4"
              >
                <div>
                  <h3 id="camera-qa-heading" className="font-display text-base font-bold text-[var(--ink)]">
                    {inputMode === 'camera'
                      ? 'Ask About What the Camera Sees'
                      : 'Ask About This Image'}
                  </h3>
                  <p className="mt-1 text-xs text-[var(--ink-muted)] leading-relaxed">
                    Ask a follow-up question about visible objects, signs, layout, or readable text.
                    Answers are based strictly on the {inputMode === 'camera' ? 'captured frame' : 'image'}.
                  </p>
                </div>

                {/* Preset Example Questions */}
                <div
                  role="group"
                  aria-label="Example questions"
                  className="flex flex-wrap gap-2"
                >
                  {CAMERA_EXAMPLE_QUESTIONS.map((example) => (
                    <button
                      key={example}
                      type="button"
                      disabled={qaLoading}
                      onClick={() => void handleAskQuestion(example)}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] px-3 py-2 text-left text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors disabled:opacity-50"
                    >
                      {example}
                    </button>
                  ))}
                </div>

                {/* Question Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleAskQuestion(qaQuestion);
                  }}
                  className="flex flex-col gap-2 sm:flex-row sm:items-end"
                >
                  <div className="flex-1">
                    <label
                      htmlFor="camera-question-input"
                      className="block text-xs font-semibold text-[var(--ink)] mb-1.5"
                    >
                      Your question
                    </label>
                    <input
                      id="camera-question-input"
                      type="text"
                      value={qaQuestion}
                      onChange={(e) => setQaQuestion(e.target.value)}
                      disabled={qaLoading}
                      placeholder="e.g., What is on the table to the left?"
                      className="w-full min-h-[44px] rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] px-3.5 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={qaLoading || !qaQuestion.trim()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {qaLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Asking…</span>
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" aria-hidden="true" />
                        <span>Ask Question</span>
                      </>
                    )}
                  </button>
                </form>

                {/* Q&A Error */}
                {qaError && (
                  <div
                    role="alert"
                    className="hc-border flex items-start gap-2.5 rounded-lg border border-[var(--danger)] bg-[var(--danger-soft)] p-3.5 text-sm text-[var(--ink)]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                    <p>{qaError}</p>
                  </div>
                )}

                {/* Readable Response Panel */}
                {qaAnswer && !qaLoading && (
                  <div
                    aria-live="polite"
                    className="hc-border rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-4 space-y-3"
                  >
                    <p className="text-xs font-semibold text-[var(--ink-muted)]">
                      Question: {qaAnswer.question}
                    </p>
                    <p className="whitespace-pre-wrap text-sm sm:text-base text-[var(--ink)] leading-relaxed">
                      {qaAnswer.answer}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleToggleSpeak(qaAnswer.answer, 'qa-answer')}
                        disabled={!speech.supported}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50"
                      >
                        {speech.status === 'playing' && speech.activeKey === 'qa-answer' ? (
                          <>
                            <Square className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Stop Speaking</span>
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
                        onClick={() => void handleCopy(qaAnswer.answer, 'Response')}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy Response</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}
        </section>
      </div>
    </WorkspaceLayout>
  );
}
