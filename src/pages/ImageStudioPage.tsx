import React, {useEffect, useRef, useState} from 'react';
import {
  Camera,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Repeat,
  ScanEye,
  Send,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {StatusBanner, VisionSafetyNotice} from '../components/GlassUI';
import {LiveCameraPanel, type CapturedFrame} from '../components/LiveCameraPanel';
import {LiveSceneGuide} from '../components/LiveSceneGuide';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {SAMPLE_IMAGES} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import {useSpeechRecognition} from '../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../hooks/useSpeechSynthesis';
import type {ImageAnalysisResult, PageId, VisionMode} from '../types';
import {
  copyToClipboard,
  downloadTextFile,
  validateImageFile,
} from '../utils/fileHelpers';
import {formatBytes, optimizeImageFile, optimizeImageUrl} from '../utils/imageOptimizer';

interface ImageStudioPageProps {
  onNavigate: (page: PageId) => void;
}

type InputSubMode = 'upload' | 'camera';

const EXAMPLE_QUESTIONS = [
  'What objects are in front of me?',
  'Describe this room.',
  'Is there any visible text?',
  'What does this sign say?',
  'Describe the surroundings.',
  'What is written on this label?',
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
  const recognition = useSpeechRecognition();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoTabRef = useRef<HTMLButtonElement>(null);
  const liveTabRef = useRef<HTMLButtonElement>(null);
  const analysisInFlightRef = useRef(false);
  const qaInFlightRef = useRef(false);
  const analysisAbortRef = useRef<AbortController | null>(null);
  const qaAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const [visionMode, setVisionMode] = useState<VisionMode>('photo');
  const [inputSubMode, setInputSubMode] = useState<InputSubMode>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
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
  const [selectedSource, setSelectedSource] = useState<InputSubMode>('upload');
  const [result, setResult] = useState<ImageAnalysisResult | null>(
    activeImageContext?.analysis ?? null,
  );

  const [qaQuestion, setQaQuestion] = useState('');
  const [qaLoading, setQaLoading] = useState(false);
  const [qaAnswer, setQaAnswer] = useState<{
    question: string;
    answer: string;
    uncertainty: string;
  } | null>(null);
  const [qaError, setQaError] = useState<string | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState('');

  const abortPendingRequests = () => {
    if (analysisAbortRef.current) {
      analysisAbortRef.current.abort();
      analysisAbortRef.current = null;
    }
    if (qaAbortRef.current) {
      qaAbortRef.current.abort();
      qaAbortRef.current = null;
    }
    analysisInFlightRef.current = false;
    qaInFlightRef.current = false;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortPendingRequests();
      speech.stop();
      recognition.stop();
    };
  }, [recognition.stop, speech.stop]);

  const resetQa = () => {
    if (qaAbortRef.current) {
      qaAbortRef.current.abort();
      qaAbortRef.current = null;
    }
    qaInFlightRef.current = false;
    setQaLoading(false);
    setQaQuestion('');
    setQaAnswer(null);
    setQaError(null);
    recognition.clearError();
  };

  const handleSwitchVisionMode = (nextMode: VisionMode) => {
    if (nextMode === visionMode) return;
    abortPendingRequests();
    setAnalyzing(false);
    setQaLoading(false);
    speech.stop();
    recognition.stop();
    setVisionMode(nextMode);
    if (nextMode === 'live') {
      notify('Live Scene Guide ready. Camera stays off until you select Start Live Assistance.');
    } else {
      notify('Photo Understanding mode selected.');
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, current: VisionMode) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next: VisionMode = current === 'photo' ? 'live' : 'photo';
      handleSwitchVisionMode(next);
      (next === 'photo' ? photoTabRef.current : liveTabRef.current)?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      handleSwitchVisionMode('photo');
      photoTabRef.current?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      handleSwitchVisionMode('live');
      liveTabRef.current?.focus();
    }
  };

  const runAnalysis = async (
    payload: {fileName: string; mimeType: string; dataUrl: string},
    source: InputSubMode = 'upload',
  ) => {
    if (analysisInFlightRef.current) return;
    const controller = new AbortController();
    analysisAbortRef.current = controller;
    analysisInFlightRef.current = true;
    setAnalyzing(true);
    setError(null);
    setStatusAnnouncement('Analyzing photo…');
    speech.stop();

    try {
      const response = await fetch('/api/analyze-image', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: payload.dataUrl,
          mimeType: payload.mimeType,
          fileName: payload.fileName,
          source,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!mountedRef.current || controller.signal.aborted) return;
      if (!response.ok) {
        throw new Error(data.error || 'Image analysis failed. Please try again.');
      }

      const analysis: ImageAnalysisResult = {
        shortDescription: data.shortDescription || '',
        detailedDescription: data.detailedDescription || '',
        objects: Array.isArray(data.objects) ? data.objects : [],
        surroundings: data.surroundings || '',
        relativePositions: data.relativePositions || '',
        extractedText: data.extractedText || '',
        visualContext: data.visualContext || '',
        accessibilityObservations: data.accessibilityObservations || '',
        uncertainty: data.uncertainty || '',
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
        source === 'camera' ? 'Analyzed camera photo' : `Analyzed ${payload.fileName}`,
      );
      const readyMsg =
        source === 'camera'
          ? 'Camera photo analysis ready.'
          : `Description ready for ${payload.fileName}.`;
      setStatusAnnouncement(readyMsg);
      notify(readyMsg, 'success');
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError') ||
        !mountedRef.current
      ) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to analyze this image right now.';
      setError(message);
      setStatusAnnouncement(message);
      notify(message, 'error');
    } finally {
      if (analysisAbortRef.current === controller) {
        analysisAbortRef.current = null;
        analysisInFlightRef.current = false;
      }
      if (mountedRef.current) {
        setAnalyzing(false);
      }
    }
  };

  const handleInputSubModeChange = (nextSubMode: InputSubMode) => {
    if (nextSubMode === inputSubMode || analyzing) return;
    speech.stop();
    recognition.stop();
    setInputSubMode(nextSubMode);
    setSelectedSource(nextSubMode);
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
      const optimized = await optimizeImageFile(file);
      const next = {
        fileName: file.name.replace(/\.[^.]+$/, '') + '.jpg',
        mimeType: optimized.mimeType,
        dataUrl: optimized.dataUrl,
      };
      setSelectedFile(next);
      setSelectedSource('upload');
      setResult(null);
      setError(null);
      resetQa();
      setActiveImageContext({
        fileName: next.fileName,
        mimeType: next.mimeType,
        base64: next.dataUrl,
        previewUrl: next.dataUrl,
        analysis: null,
      });
      notify(
        `Image ready (${formatBytes(optimized.originalBytes)} → ${formatBytes(optimized.optimizedBytes)}). Select Analyze Photo when ready.`,
        'info',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not optimize the selected image.';
      setError(message);
      notify(message, 'error');
    }
  };

  const handleSampleClick = async (sample: (typeof SAMPLE_IMAGES)[number]) => {
    if (loadingSample || analyzing) return;
    setError(null);
    setResult(null);
    resetQa();
    setLoadingSample(true);
    try {
      const optimized = await optimizeImageUrl(sample.url);
      const next = {
        fileName: sample.fileName,
        mimeType: optimized.mimeType,
        dataUrl: optimized.dataUrl,
      };
      setSelectedFile(next);
      setSelectedSource('upload');
      setActiveImageContext({
        fileName: next.fileName,
        mimeType: next.mimeType,
        base64: next.dataUrl,
        previewUrl: next.dataUrl,
        analysis: null,
      });
      notify('Sample loaded and optimized. Select Analyze Photo when ready.', 'info');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load sample image.';
      setError(message);
      notify(message, 'error');
    } finally {
      setLoadingSample(false);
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
    abortPendingRequests();
    setAnalyzing(false);
    speech.stop();
    recognition.stop();
    setSelectedFile(null);
    setCapturedFrame(null);
    setResult(null);
    setError(null);
    setStatusAnnouncement('Image cleared from session.');
    resetQa();
    setActiveImageContext(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    notify('Image cleared from session.');
  };

  const handleCaptureFrame = (frame: CapturedFrame) => {
    speech.stop();
    setCapturedFrame(frame);
    setSelectedFile(frame);
    setSelectedSource('camera');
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

  const handleCaptureFromLiveGuide = (frame: {
    fileName: string;
    mimeType: string;
    dataUrl: string;
  }) => {
    setVisionMode('photo');
    setInputSubMode('upload');
    setSelectedSource('camera');
    setCapturedFrame(null);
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
    notify(
      'Photo captured from Live Scene Guide. Select Analyze Photo when ready for full OCR and description.',
      'success',
    );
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

    const controller = new AbortController();
    qaAbortRef.current = controller;
    qaInFlightRef.current = true;
    setQaLoading(true);
    setQaError(null);
    setQaQuestion(trimmed);
    speech.stop();

    try {
      const response = await fetch('/api/vision-question', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          question: trimmed,
          imageBase64: selectedFile.dataUrl,
          mimeType: selectedFile.mimeType,
          sceneSummary: result.shortDescription,
          recentObjects: result.objects,
          extractedText: result.extractedText,
          history: qaAnswer
            ? [
                {role: 'user', content: qaAnswer.question},
                {role: 'assistant', content: qaAnswer.answer},
              ]
            : [],
          simpleLanguage: true,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!mountedRef.current || controller.signal.aborted) return;
      if (!response.ok) {
        throw new Error(data.error || 'Could not answer your question right now.');
      }

      const answer = String(data.answer || '').trim();
      const uncertainty = String(data.uncertainty || '').trim();
      if (!answer) {
        throw new Error('No response was returned. Please try asking again.');
      }

      setQaAnswer({question: trimmed, answer, uncertainty});
      recordActivity(
        'assistant',
        selectedSource === 'camera'
          ? 'Camera photo visual question'
          : `Question about ${selectedFile.fileName}`,
      );
      notify('Answer ready.', 'success');
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof Error && err.name === 'AbortError') ||
        !mountedRef.current
      ) {
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to answer your question right now.';
      setQaError(message);
      notify(message, 'error');
    } finally {
      if (qaAbortRef.current === controller) {
        qaAbortRef.current = null;
        qaInFlightRef.current = false;
      }
      if (mountedRef.current) {
        setQaLoading(false);
      }
    }
  };

  const handleVoiceQuestionToggle = () => {
    recognition.clearError();
    if (recognition.status === 'listening') {
      recognition.stop();
      return;
    }
    speech.stop();
    recognition.start({
      lang: 'en-US',
      continuous: false,
      onFinal: (transcript) => {
        if (transcript.trim()) {
          void handleAskQuestion(transcript);
        }
      },
    });
  };

  const buildReportText = (res: ImageAnalysisResult, fileName: string) => {
    const lines = [
      `ACCESSIFY Image Accessibility Report`,
      `Source: ${selectedSource === 'camera' ? 'Camera Photo' : fileName}`,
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
      ...(res.relativePositions ? [`RELATIVE OBJECT POSITIONS`, res.relativePositions, ``] : []),
      `VISIBLE OBJECTS`,
      res.objects.length ? res.objects.map((o) => `- ${o}`).join('\n') : 'None listed.',
      ``,
      `EXTRACTED TEXT (OCR)`,
      res.extractedText || 'No readable text detected.',
      ``,
      `PRACTICAL CONTEXT`,
      res.visualContext,
      ``,
      `ACCESSIBILITY & OBSTACLE OBSERVATIONS`,
      res.accessibilityObservations || 'None noted.',
      ``,
      ...(res.uncertainty ? [`UNCERTAINTY & VISIBILITY NOTES`, res.uncertainty, ``] : []),
      `ALT TEXT`,
      res.altText,
    ];
    return lines.join('\n');
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyToClipboard(text);
    notify(
      ok ? `${label} copied to clipboard.` : 'Could not copy to clipboard.',
      ok ? 'success' : 'error',
    );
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
        result.relativePositions ? `Relative positions: ${result.relativePositions}.` : '',
        result.extractedText ? `Visible text reads: ${result.extractedText}.` : '',
        result.accessibilityObservations
          ? `Accessibility observations: ${result.accessibilityObservations}.`
          : '',
        result.uncertainty ? `Visibility note: ${result.uncertainty}.` : '',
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
      shortTitle="Image Studio"
      subtitle="Use Photo Understanding for detailed descriptions, OCR, and alt text, or switch to Live Scene Guide for real-time voice-guided visual assistance."
      actions={
        visionMode === 'photo' &&
        result && (
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold whitespace-nowrap"
          >
            <MessageSquareText className="h-4 w-4" aria-hidden="true" />
            <span>Ask Assistant About This Image</span>
          </button>
        )
      }
    >
      {/* Vision Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Vision assistant mode"
          className="hc-border inline-grid grid-cols-2 w-full sm:w-auto sm:min-w-[380px] gap-1 rounded-[16px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1"
        >
          <button
            ref={photoTabRef}
            id="tab-photo"
            type="button"
            role="tab"
            aria-selected={visionMode === 'photo'}
            aria-controls="panel-photo"
            tabIndex={visionMode === 'photo' ? 0 : -1}
            onClick={() => handleSwitchVisionMode('photo')}
            onKeyDown={(e) => handleTabKeyDown(e, 'photo')}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
              visionMode === 'photo'
                ? 'hc-border bg-[var(--surface)] text-[var(--ink)] shadow-sm border border-[var(--border)]'
                : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Photo</span>
            <span className="hidden sm:inline">Photo Understanding</span>
          </button>

          <button
            ref={liveTabRef}
            id="tab-live"
            type="button"
            role="tab"
            aria-selected={visionMode === 'live'}
            aria-controls="panel-live"
            tabIndex={visionMode === 'live' ? 0 : -1}
            onClick={() => handleSwitchVisionMode('live')}
            onKeyDown={(e) => handleTabKeyDown(e, 'live')}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
              visionMode === 'live'
                ? 'hc-border bg-[var(--surface)] text-[var(--ink)] shadow-sm border border-[var(--border)]'
                : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Live Guide</span>
            <span className="hidden sm:inline">Live Scene Guide</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Photo Understanding */}
      {visionMode === 'photo' && (
        <div
          id="panel-photo"
          role="tabpanel"
          aria-labelledby="tab-photo"
          className="space-y-4"
        >
          <VisionSafetyNotice compact />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left column: Input Sub-Tabs + Upload/Camera + Samples */}
          <section aria-labelledby="upload-heading" className="lg:col-span-5 space-y-5">
            <h2 id="upload-heading" className="sr-only">
              Photo input source
            </h2>

            <div className="glass-panel rounded-[24px] p-5 space-y-5">
              {/* Sub-mode Toggle */}
              <div
                role="group"
                aria-label="Choose photo input method"
                className="hc-border grid grid-cols-2 gap-1 rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1"
              >
                <button
                  type="button"
                  aria-pressed={inputSubMode === 'upload'}
                  disabled={analyzing}
                  onClick={() => handleInputSubModeChange('upload')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[10px] px-3 py-2 text-xs sm:text-sm font-semibold transition-all disabled:opacity-50 ${
                    inputSubMode === 'upload'
                      ? 'hc-border bg-[var(--surface)] text-[var(--ink)] shadow-sm border border-[var(--border)]'
                      : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Upload Image</span>
                </button>

                <button
                  type="button"
                  aria-pressed={inputSubMode === 'camera'}
                  disabled={analyzing}
                  onClick={() => handleInputSubModeChange('camera')}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[10px] px-3 py-2 text-xs sm:text-sm font-semibold transition-all disabled:opacity-50 ${
                    inputSubMode === 'camera'
                      ? 'hc-border bg-[var(--surface)] text-[var(--ink)] shadow-sm border border-[var(--border)]'
                      : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>Take Photo</span>
                </button>
              </div>

              {inputSubMode === 'camera' ? (
                <LiveCameraPanel
                  analyzing={analyzing}
                  capturedFrame={capturedFrame}
                  onCaptureFrame={handleCaptureFrame}
                  onRetake={handleRetake}
                  onAnalyzeCaptured={handleAnalyzeCaptured}
                  onNotify={notify}
                  onSpeak={(text) => speech.speak(text, {key: 'camera-status'})}
                />
              ) : (
                <div className="space-y-4">
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    className={`hc-border rounded-[20px] border-2 border-dashed p-5 text-center transition-colors ${
                      isDragging
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/70'
                        : 'border-[var(--border-strong)] bg-[var(--surface)]/40'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only peer"
                      id="image-file-input"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFile(file);
                      }}
                    />

                    {selectedFile ? (
                      <div className="space-y-4 peer-focus-visible:[&_label[for='image-file-input']]:outline peer-focus-visible:[&_label[for='image-file-input']]:outline-2 peer-focus-visible:[&_label[for='image-file-input']]:outline-offset-2 peer-focus-visible:[&_label[for='image-file-input']]:outline-[var(--focus-ring)]">
                        <div className="hc-border overflow-hidden rounded-[14px] border border-[var(--border)] bg-navy-stage">
                          <img
                            src={selectedFile.dataUrl}
                            alt={result?.altText || `Preview of ${selectedFile.fileName}`}
                            className="max-h-72 w-full object-contain mx-auto"
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-left">
                          <span className="text-sm font-medium text-[var(--ink)] truncate max-w-[200px]">
                            {selectedFile.fileName}
                          </span>
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor="image-file-input"
                              className="glass-btn-secondary cursor-pointer inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold"
                            >
                              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Replace</span>
                            </label>
                            <button
                              type="button"
                              onClick={handleClear}
                              disabled={analyzing}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Clear</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="py-5 peer-focus-visible:[&_label[for='image-file-input']]:outline peer-focus-visible:[&_label[for='image-file-input']]:outline-2 peer-focus-visible:[&_label[for='image-file-input']]:outline-offset-2 peer-focus-visible:[&_label[for='image-file-input']]:outline-[var(--focus-ring)]">
                        <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--accent-soft)] text-[var(--accent)]">
                          <Upload className="h-6 w-6" aria-hidden="true" />
                        </span>
                        <p className="mt-4 font-display text-base font-semibold text-[var(--ink)]">
                          Drop an image here or browse files
                        </p>
                        <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
                          Supports PNG, JPEG, and WebP up to 8 MB.
                        </p>
                        <label
                          htmlFor="image-file-input"
                          className="glass-btn-secondary mt-5 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[14px] px-5 py-2.5 text-sm font-semibold"
                        >
                          <ImageIcon className="h-4 w-4" aria-hidden="true" />
                          <span>Choose Image</span>
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Explicit Analyze Submit Button */}
                  {selectedFile && (
                    <button
                      type="button"
                      disabled={analyzing}
                      onClick={() => void runAnalysis(selectedFile, selectedSource)}
                      className="glass-btn-primary flex w-full min-h-[48px] items-center justify-center gap-2 rounded-[16px] px-4 py-2.5 text-sm font-bold disabled:opacity-50"
                    >
                      {analyzing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          <span>Analyzing Photo…</span>
                        </>
                      ) : result ? (
                        <>
                          <RefreshCw className="h-4 w-4" aria-hidden="true" />
                          <span>Re-analyze Photo</span>
                        </>
                      ) : (
                        <>
                          <ScanEye className="h-4 w-4" aria-hidden="true" />
                          <span>Analyze Photo</span>
                        </>
                      )}
                    </button>
                  )}

                  <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                    Your image is sent to our server for Gemini analysis only when you click
                    Analyze Photo and is never stored.
                  </p>
                </div>
              )}
            </div>

            {/* Real-World Sample Images */}
            <div className="glass-panel rounded-[24px] p-5">
              <h3 className="font-display text-sm font-bold text-[var(--ink)]">
                Real-world examples
              </h3>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">
                Loads a sample photograph into the preview. Select Analyze Photo when ready.
              </p>
              <div className="mt-3 divide-y divide-[var(--border)]">
                {SAMPLE_IMAGES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    disabled={analyzing || loadingSample}
                    onClick={() => {
                      if (inputSubMode !== 'upload') {
                        setInputSubMode('upload');
                        setCapturedFrame(null);
                      }
                      void handleSampleClick(sample);
                    }}
                    className="flex w-full min-h-[48px] items-center gap-3 rounded-[10px] py-2.5 px-1.5 text-left hover:bg-[var(--surface-subtle)]/65 transition-colors disabled:opacity-50"
                  >
                    <img
                      src={sample.url}
                      alt=""
                      aria-hidden="true"
                      referrerPolicy="no-referrer"
                      className="h-14 w-16 shrink-0 rounded-[10px] object-cover bg-[var(--surface-subtle)]"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--ink)] truncate">
                        {sample.label}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--ink-muted)] line-clamp-2">
                        {sample.hint}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Right column: Analysis Results + Ask About This Image */}
          <section aria-labelledby="results-heading" className="lg:col-span-7">
            <h2 id="results-heading" className="sr-only">
              Image analysis results
            </h2>
            <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {statusAnnouncement}
            </div>

            {error && (
              <StatusBanner
                tone="error"
                title="Analysis could not be completed"
                className="mb-5"
                action={
                  selectedFile && (
                    <button
                      type="button"
                      onClick={() => void runAnalysis(selectedFile, selectedSource)}
                      className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Retry</span>
                    </button>
                  )
                }
              >
                {error}
              </StatusBanner>
            )}

            {analyzing && (
              <div aria-busy="true" className="glass-panel rounded-[24px] p-6 space-y-5">
                <div className="flex items-center gap-3 text-sm font-semibold text-[var(--accent)]">
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  <span>
                    {selectedSource === 'camera'
                      ? 'Analyzing captured photo, objects, relative positions, OCR, and accessibility notes…'
                      : 'Analyzing visual details, layout, relative positions, and readable text…'}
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
              <div className="glass-panel flex min-h-[360px] flex-col items-center justify-center rounded-[24px] p-8 text-center">
                {inputSubMode === 'camera' ? (
                  <>
                    <Camera className="h-10 w-10 text-[var(--ink-subtle)]" aria-hidden="true" />
                    <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                      {capturedFrame ? 'Photo ready to analyze' : 'Waiting for a camera photo'}
                    </h3>
                    <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)] leading-relaxed">
                      {capturedFrame
                        ? 'Review your captured photo on the left, then select Analyze Photo to receive a structured description, relative positions, OCR text, and Q&A.'
                        : 'Select Start Camera on the left, take a still photo, and choose Analyze Photo when ready.'}
                    </p>
                  </>
                ) : (
                  <>
                    <ImageIcon className="h-10 w-10 text-[var(--ink-subtle)]" aria-hidden="true" />
                    <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                      {selectedFile ? 'Ready to analyze' : 'Waiting for an image'}
                    </h3>
                    <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)] leading-relaxed">
                      {selectedFile
                        ? 'Your preview is loaded on the left. Select Analyze Photo to send it for Gemini AI description, OCR, and accessibility observations.'
                        : 'Upload an image, choose a real-world example, or switch to Live Scene Guide for real-time spoken observations.'}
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
                    className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[14px] px-3.5 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    {speech.status === 'playing' && speech.activeKey === 'full' ? (
                      <>
                        <Square className="h-4 w-4" aria-hidden="true" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                        <span>Listen Full</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => speech.repeat('full')}
                    disabled={!speech.supported || !speech.lastSpokenText}
                    className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[14px] px-3.5 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    <Repeat className="h-4 w-4" aria-hidden="true" />
                    <span>Repeat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(buildReportText(result, selectedFile.fileName), 'Full report')
                    }
                    className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[14px] px-3.5 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Copy All</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadReport}
                    aria-label="Download full report"
                    className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[14px] px-3.5 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download</span>
                  </button>
                </div>

                {!speech.supported && (
                  <p className="text-xs text-[var(--warning-ink)]">
                    Text-to-speech playback is not supported in this browser.
                  </p>
                )}

                {/* Short Description */}
                <article className="glass-panel rounded-[24px] p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-display text-base font-bold text-[var(--ink)]">
                      Short Description
                    </h3>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleSpeak(result.shortDescription, 'short')}
                        disabled={!speech.supported}
                        className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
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
                        className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold"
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

                {/* Detailed Description + Surroundings + Relative Positions + Practical Context */}
                <article className="glass-panel rounded-[24px] p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-display text-base font-bold text-[var(--ink)]">
                      Detailed Description
                    </h3>
                    <button
                      type="button"
                      onClick={() => handleToggleSpeak(result.detailedDescription, 'detailed')}
                      disabled={!speech.supported}
                      className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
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

                  <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[var(--border)] pt-5 sm:grid-cols-2">
                    <div>
                      <h4 className="text-xs font-semibold text-[var(--ink)]">
                        Surroundings &amp; Setting
                      </h4>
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
                    {result.relativePositions && (
                      <div className="sm:col-span-2 border-t border-[var(--border)] pt-4">
                        <h4 className="text-xs font-semibold text-[var(--ink)]">
                          Relative Object Positions
                        </h4>
                        <p className="mt-1.5 text-sm text-[var(--ink-muted)] leading-relaxed">
                          {result.relativePositions}
                        </p>
                      </div>
                    )}
                  </div>
                </article>

                {/* Accessibility & Obstacle Observations + Uncertainty Notes */}
                {(result.accessibilityObservations || result.uncertainty) && (
                  <article className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-4">
                    {result.accessibilityObservations && (
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2">
                            <ShieldAlert
                              className="h-4 w-4 text-[var(--accent)]"
                              aria-hidden="true"
                            />
                            <h3 className="font-display text-base font-bold text-[var(--ink)]">
                              Accessibility &amp; Obstacle Observations
                            </h3>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleSpeak(
                                  result.accessibilityObservations || '',
                                  'a11y',
                                )
                              }
                              disabled={!speech.supported}
                              className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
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
                                void handleCopy(
                                  result.accessibilityObservations || '',
                                  'Accessibility observations',
                                )
                              }
                              className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold"
                            >
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy</span>
                            </button>
                          </div>
                        </div>
                        <p className="mt-3 text-sm sm:text-base text-[var(--ink-muted)] leading-relaxed">
                          {result.accessibilityObservations}
                        </p>
                      </div>
                    )}

                    {result.uncertainty && (
                      <StatusBanner tone="warning" title="Uncertainty & Visibility Notes">
                        {result.uncertainty}
                      </StatusBanner>
                    )}
                  </article>
                )}

                {/* Text in Image (OCR) & Key Objects */}
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <article className="glass-panel rounded-[24px] p-5 sm:p-6">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-[var(--ink)]">
                        Text in Image (OCR)
                      </h3>
                      {result.extractedText && (
                        <button
                          type="button"
                          onClick={() => void handleCopy(result.extractedText, 'Extracted text')}
                          className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1 rounded-[12px] px-3 py-1.5 text-xs font-semibold"
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Copy</span>
                        </button>
                      )}
                    </div>
                    {result.extractedText ? (
                      <pre className="mt-3 hc-border rounded-[12px] bg-[var(--surface-subtle)]/55 p-3.5 whitespace-pre-wrap text-sm text-[var(--ink)] leading-relaxed font-mono-num overflow-x-auto">
                        {result.extractedText}
                      </pre>
                    ) : (
                      <p className="mt-3 text-sm text-[var(--ink-subtle)]">
                        No clearly legible text was detected.
                      </p>
                    )}
                  </article>

                  <article className="glass-panel rounded-[24px] p-5 sm:p-6">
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
                      <p className="mt-3 text-sm text-[var(--ink-subtle)]">
                        No distinct objects listed.
                      </p>
                    )}
                  </article>
                </div>

                {/* Copy-Ready Alt Text */}
                <article className="glass-panel rounded-[24px] p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-base font-bold text-[var(--ink)]">
                      Copy-Ready Alt Text
                    </h3>
                    <button
                      type="button"
                      onClick={() => void handleCopy(result.altText, 'Alt text')}
                      className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy Alt Text</span>
                    </button>
                  </div>
                  <p className="mt-2.5 text-sm text-[var(--ink-muted)] leading-relaxed">
                    {result.altText}
                  </p>
                </article>

                {/* Ask About This Image */}
                <section
                  aria-labelledby="image-qa-heading"
                  className="glass-panel rounded-[24px] p-5 sm:p-6 space-y-4"
                >
                  <div>
                    <h3
                      id="image-qa-heading"
                      className="font-display text-base font-bold text-[var(--ink)]"
                    >
                      Ask About This Image
                    </h3>
                    <p className="mt-1 text-xs text-[var(--ink-muted)] leading-relaxed">
                      Ask a follow-up question by voice or text. Answers are grounded strictly in
                      this photo and its analysis.
                    </p>
                  </div>

                  {/* Preset Questions */}
                  <div
                    role="group"
                    aria-label="Example questions"
                    className="flex flex-wrap gap-2"
                  >
                    {EXAMPLE_QUESTIONS.map((example) => (
                      <button
                        key={example}
                        type="button"
                        disabled={qaLoading}
                        onClick={() => void handleAskQuestion(example)}
                        className="glass-btn-secondary inline-flex min-h-[44px] items-center rounded-[12px] px-3 py-2 text-left text-xs font-medium disabled:opacity-50"
                      >
                        {example}
                      </button>
                    ))}
                  </div>

                  {/* Voice Question Button */}
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleVoiceQuestionToggle}
                      disabled={!recognition.isSupported || qaLoading}
                      aria-pressed={recognition.status === 'listening'}
                      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
                        recognition.status === 'listening'
                          ? 'hc-border border-2 border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger-soft-ink)]'
                          : 'glass-btn-secondary'
                      }`}
                    >
                      {recognition.status === 'listening' ? (
                        <>
                          <MicOff className="h-4 w-4" aria-hidden="true" />
                          <span>Listening… Tap to stop</span>
                        </>
                      ) : (
                        <>
                          <Mic className="h-4 w-4" aria-hidden="true" />
                          <span>Ask by Voice</span>
                        </>
                      )}
                    </button>

                    {!recognition.isSupported && (
                      <p className="text-xs text-[var(--ink-muted)]">
                        Voice input is not supported in this browser. Type your question below.
                      </p>
                    )}

                    {recognition.interimText && (
                      <p
                        aria-live="polite"
                        className="hc-border rounded-[12px] bg-[var(--surface-subtle)]/55 px-3 py-2 text-xs text-[var(--ink)] italic"
                      >
                        Heard: &ldquo;{recognition.interimText}&rdquo;
                      </p>
                    )}

                    {recognition.error && (
                      <StatusBanner tone="warning" title="Voice input notice">
                        {recognition.error}
                      </StatusBanner>
                    )}
                  </div>

                  {/* Text Question Form */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleAskQuestion(qaQuestion);
                    }}
                    className="flex flex-col gap-2 sm:flex-row sm:items-end"
                  >
                    <div className="flex-1">
                      <label
                        htmlFor="image-question-input"
                        className="block text-xs font-semibold text-[var(--ink)] mb-1.5"
                      >
                        Your question
                      </label>
                      <input
                        id="image-question-input"
                        type="text"
                        value={qaQuestion}
                        onChange={(e) => setQaQuestion(e.target.value)}
                        disabled={qaLoading}
                        placeholder="e.g., What is on the table to the left?"
                        className="glass-input w-full min-h-[44px] rounded-[14px] px-3.5 py-2 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={qaLoading || !qaQuestion.trim()}
                      className="glass-btn-secondary inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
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
                    <StatusBanner tone="error" title="Question could not be answered">
                      {qaError}
                    </StatusBanner>
                  )}

                  {/* Answer Panel */}
                  {qaAnswer && !qaLoading && (
                    <div
                      aria-live="polite"
                      className="border-t border-[var(--border)] pt-4 space-y-3"
                    >
                      <p className="text-xs font-semibold text-[var(--ink-muted)]">
                        Question: {qaAnswer.question}
                      </p>
                      <p className="whitespace-pre-wrap text-sm sm:text-base text-[var(--ink)] leading-relaxed">
                        {qaAnswer.answer}
                      </p>
                      {qaAnswer.uncertainty && (
                        <StatusBanner tone="warning" title="Uncertainty note">
                          {qaAnswer.uncertainty}
                        </StatusBanner>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleSpeak(
                              qaAnswer.uncertainty
                                ? `${qaAnswer.answer} Note: ${qaAnswer.uncertainty}`
                                : qaAnswer.answer,
                              'qa-answer',
                            )
                          }
                          disabled={!speech.supported}
                          className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                        >
                          {speech.status === 'playing' && speech.activeKey === 'qa-answer' ? (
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
                            speech.speak(
                              qaAnswer.uncertainty
                                ? `${qaAnswer.answer} Note: ${qaAnswer.uncertainty}`
                                : qaAnswer.answer,
                              {key: 'qa-answer'},
                            )
                          }
                          disabled={!speech.supported}
                          className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
                        >
                          <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Repeat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopy(qaAnswer.answer, 'Response')}
                          className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3.5 py-2 text-xs font-semibold"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              </div>
            )}
          </section>
          </div>
        </div>
      )}

      {/* Tab 2: Live Scene Guide (unmounts immediately when tab changes or page navigates away) */}
      {visionMode === 'live' && (
        <div id="panel-live" role="tabpanel" aria-labelledby="tab-live">
          <LiveSceneGuide
            onCaptureToPhotoMode={handleCaptureFromLiveGuide}
            onRecordActivity={recordActivity}
            onNotify={notify}
            defaultSpeechRate={preferences.defaultSpeechRate}
          />
        </div>
      )}
    </WorkspaceLayout>
  );
}
