import {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Copy,
  FileText,
  Loader2,
  Pause,
  Play,
  Repeat,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {StatusBanner} from '../GlassUI';
import {useAccessibility} from '../../context/AccessibilityContext';
import {useHapticFeedback} from '../../hooks/useHapticFeedback';
import {useSpeechSynthesis} from '../../hooks/useSpeechSynthesis';
import {
  attachStreamToVideo,
  requestCameraStream,
  stopMediaStream,
} from '../../utils/cameraLifecycle';
import {
  copyToClipboard,
  fileToDataUrl,
  validateDocumentFile,
  validateImageFile,
} from '../../utils/fileHelpers';
import {optimizeImageFile} from '../../utils/imageOptimize';
import {captureCompressedFrame} from '../../utils/visionHelpers';
import type {DocumentExplanationResult} from '../../types';

interface DocumentExplainerPanelProps {
  mode: 'blind' | 'deaf' | 'general';
}

export function DocumentExplainerPanel({mode}: DocumentExplainerPanelProps) {
  const {preferences, notify, announce, recordActivity} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-IN';
  const voiceAllowed = preferences.voiceFeedbackEnabled !== false;

  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);
  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  const [sourceName, setSourceName] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [result, setResult] = useState<DocumentExplanationResult | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraErr, setCameraErr] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const speakFeedback = useCallback(
    (msg: string, langOverride?: string) => {
      announce(msg);
      if (voiceAllowed && tts.supported) {
        tts.speak(msg, {lang: langOverride || speechLang, key: 'doc-explainer'});
      }
    },
    [announce, speechLang, tts, voiceAllowed],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;
      tts.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearDocumentSession = () => {
    abortRef.current?.abort();
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    tts.stop();
    setCameraOpen(false);
    setSourceName('');
    setPreviewUrl(null);
    setPasteText('');
    setResult(null);
    setDocError(null);
  };

  const runExplainRequest = async (payload: {
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
    text?: string;
    title?: string;
  }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsProcessing(true);
    setDocError(null);
    if (mode === 'blind') {
      speakFeedback(
        isHindi
          ? 'दस्तावेज़ पढ़ा और समझाया जा रहा है, कृपया प्रतीक्षा करें…'
          : 'Reading and explaining your document now, please wait…',
      );
    }

    try {
      const res = await fetch('/api/explain-document', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          ...payload,
          language: preferences.language ?? 'en',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<DocumentExplanationResult> & {
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || `Server returned ${res.status}`);
      if (!mountedRef.current || controller.signal.aborted) return;

      const explanation: DocumentExplanationResult = {
        extractedText: data.extractedText || payload.text || '',
        summary: data.summary || '',
        simpleEnglishExplanation: data.simpleEnglishExplanation || '',
        simpleHindiExplanation: data.simpleHindiExplanation || '',
        keyInformation: Array.isArray(data.keyInformation) ? data.keyInformation : [],
        warningsOrDeadlines: Array.isArray(data.warningsOrDeadlines) ? data.warningsOrDeadlines : [],
      };
      setResult(explanation);
      recordActivity('reader', `Document Explainer: ${payload.fileName || payload.title || 'Document'}`);
      haptic.trigger('analysisComplete');

      if (mode === 'blind') {
        const spokenSummary = [
          explanation.summary,
          isHindi ? explanation.simpleHindiExplanation : explanation.simpleEnglishExplanation,
        ]
          .filter(Boolean)
          .join(' ');
        if (spokenSummary) speakFeedback(spokenSummary);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError' || !mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Failed to explain document.';
      setDocError(msg);
      if (mode === 'blind') speakFeedback(msg);
    } finally {
      if (mountedRef.current) setIsProcessing(false);
    }
  };

  const openDocumentCamera = async () => {
    setCameraErr(null);
    setCameraOpen(true);
    setCameraBusy(true);

    const init = await requestCameraStream({preferredFacing: 'environment'});
    if (!mountedRef.current) {
      if (init.ok) stopMediaStream(init.stream);
      return;
    }
    if (!init.ok) {
      setCameraBusy(false);
      setCameraErr(isHindi ? init.messageHi : init.messageEn);
      return;
    }
    streamRef.current = init.stream;
    const attach = await attachStreamToVideo(videoRef.current, init.stream);
    setCameraBusy(false);
    if (!attach.ok) {
      stopMediaStream(init.stream, videoRef.current);
      streamRef.current = null;
      setCameraErr(attach.errorMessage || 'Camera preview failed.');
    }
  };

  const captureDocumentFrame = () => {
    if (!videoRef.current) return;
    const frame = captureCompressedFrame(videoRef.current, {maxDimension: 1200, quality: 0.8});
    if (!frame) {
      setCameraErr('Camera frame not ready yet.');
      return;
    }
    haptic.trigger('captureCompleted');
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setCameraOpen(false);
    setSourceName('Captured Document Photo');
    setPreviewUrl(frame.dataUrl);
    void runExplainRequest({
      fileBase64: frame.dataUrl,
      mimeType: 'image/jpeg',
      fileName: 'camera-document.jpg',
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    const isImage =
      file.type.startsWith('image/') ||
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp');

    if (isImage) {
      const err = validateImageFile(file);
      if (err) {
        setDocError(err);
        return;
      }
      try {
        const opt = await optimizeImageFile(file, {maxDimension: 1200, quality: 0.8});
        setSourceName(file.name);
        setPreviewUrl(opt.dataUrl);
        await runExplainRequest({
          fileBase64: opt.dataUrl,
          mimeType: opt.mimeType,
          fileName: file.name,
        });
      } catch (ex) {
        setDocError(ex instanceof Error ? ex.message : 'Failed to process uploaded document image.');
      }
      return;
    }

    const docCheck = validateDocumentFile(file);
    if (docCheck.error) {
      setDocError(docCheck.error);
      return;
    }

    if (docCheck.kind === 'txt' || docCheck.kind === 'md') {
      const txt = await file.text();
      setSourceName(file.name);
      setPreviewUrl(null);
      setPasteText(txt);
      await runExplainRequest({text: txt, title: file.name});
      return;
    }

    if (docCheck.kind === 'pdf') {
      try {
        const dataUrl = await fileToDataUrl(file);
        setSourceName(file.name);
        setPreviewUrl(null);
        await runExplainRequest({
          fileBase64: dataUrl,
          mimeType: 'application/pdf',
          fileName: file.name,
        });
      } catch (ex) {
        setDocError(ex instanceof Error ? ex.message : 'Failed to read PDF file.');
      }
    }
  };

  return (
    <section className="space-y-5" aria-label={isHindi ? 'स्मार्ट दस्तावेज़ व्याख्या' : 'Smart Document Explainer'}>
      <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--ink)]">
            {isHindi ? 'स्मार्ट दस्तावेज़ व्याख्या (OCR + आसान हिंदी / अंग्रेज़ी)' : 'Smart Document Explainer'}
          </h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            {isHindi
              ? 'फ़ोटो खींचें, इमेज/PDF (अधिकतम 3 MB) या TXT अपलोड करें। दस्तावेज़ आपकी अनुमति के बिना सेव नहीं होते।'
              : 'Capture a page, upload an image, PDF (<= 3 MB), or TXT/MD file. Documents remain temporary in session memory only.'}
          </p>
        </div>
        {(result || previewUrl || pasteText) && (
          <button
            type="button"
            onClick={clearDocumentSession}
            className="hc-border inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-sm font-semibold text-[var(--ink)] shrink-0"
          >
            <Trash2 className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'सत्र साफ़ करें' : 'Clear Document'}</span>
          </button>
        )}
      </div>

      {/* Input Actions */}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => void openDocumentCamera()}
          className="glass-btn-primary hc-primary inline-flex min-h-[48px] items-center gap-2 rounded-[14px] px-4 text-sm font-bold"
        >
          <Camera className="h-4 w-4" aria-hidden={true} />
          <span>{isHindi ? 'कैमरे से दस्तावेज़ लें' : 'Capture Page with Camera'}</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-bold text-[var(--ink)]"
        >
          <Upload className="h-4 w-4 text-[var(--accent)]" aria-hidden={true} />
          <span>{isHindi ? 'इमेज / PDF / TXT अपलोड' : 'Upload Image / PDF / TXT'}</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf,.pdf,.txt,.md"
          onChange={(e) => void handleFileUpload(e)}
          className="sr-only"
          aria-label="Upload document image, PDF, or text file"
        />
      </div>

      {/* Camera Preview Box */}
      <div className={cameraOpen ? 'rounded-[20px] border border-[var(--border)] bg-black p-4 space-y-3' : 'hidden'}>
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label="Document camera capture preview"
          className="w-full max-h-[340px] rounded-[14px] object-cover bg-black"
        />
        {cameraBusy && <p className="text-xs text-slate-300">Starting camera…</p>}
        {cameraErr && <p className="text-sm text-red-300">{cameraErr}</p>}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={cameraBusy || Boolean(cameraErr)}
            onClick={captureDocumentFrame}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-[12px] bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)]"
          >
            <Camera className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'फ़ोटो लें और समझाएँ' : 'Capture & Explain'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopMediaStream(streamRef.current, videoRef.current);
              streamRef.current = null;
              setCameraOpen(false);
            }}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-[12px] border border-white/25 px-4 text-sm font-semibold text-white"
          >
            <CameraOff className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'बंद करें' : 'Close Camera'}</span>
          </button>
        </div>
      </div>

      {/* Paste Document Text */}
      <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <label htmlFor="doc-paste-text" className="block text-xs font-semibold text-[var(--ink-muted)]">
          {isHindi ? 'या दस्तावेज़ का टेक्स्ट यहाँ पेस्ट करें' : 'Or paste document text to simplify & explain'}
        </label>
        <textarea
          id="doc-paste-text"
          rows={3}
          value={pasteText}
          onChange={(e) => setPasteText(e.target.value)}
          placeholder={isHindi ? 'बिल, फॉर्म, नोटिस या लेख यहाँ पेस्ट करें…' : 'Paste notice, bill, form, or article text…'}
          className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-sm text-[var(--ink)]"
        />
        <button
          type="button"
          disabled={!pasteText.trim() || isProcessing}
          onClick={() => void runExplainRequest({text: pasteText, title: 'Pasted Text'})}
          className="glass-btn-primary hc-primary inline-flex min-h-[44px] items-center gap-2 rounded-[12px] px-4 text-sm font-bold disabled:opacity-45"
        >
          {isProcessing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden={true} />
          ) : (
            <FileText className="h-4 w-4" aria-hidden={true} />
          )}
          <span>{isHindi ? 'पेस्ट किए गए टेक्स्ट को समझाएँ' : 'Explain Pasted Text'}</span>
        </button>
      </div>

      {docError && (
        <StatusBanner tone="error" role="alert">
          {docError}
        </StatusBanner>
      )}

      {isProcessing && (
        <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm font-semibold text-[var(--ink)] flex items-center justify-center gap-2.5">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" aria-hidden={true} />
          <span>{isHindi ? 'दस्तावेज़ का विश्लेषण हो रहा है…' : 'Extracting and simplifying document…'}</span>
        </div>
      )}

      {/* Results & TTS Controls */}
      {result && (
        <div className="space-y-4">
          {/* Speech Playback Bar */}
          {tts.supported && (
            <div className="hc-border rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-3.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => speakFeedback(result.extractedText)}
                className="glass-btn-primary hc-primary inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] px-3.5 text-xs font-bold"
              >
                <Volume2 className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'पूरा टेक्स्ट सुनें' : 'Read Extracted Text'}</span>
              </button>

              {tts.status === 'playing' ? (
                <button
                  type="button"
                  onClick={tts.pause}
                  className="hc-border inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--ink)]"
                >
                  <Pause className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>{isHindi ? 'रोकें' : 'Pause'}</span>
                </button>
              ) : tts.status === 'paused' ? (
                <button
                  type="button"
                  onClick={tts.resume}
                  className="hc-border inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--ink)]"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>{isHindi ? 'जारी रखें' : 'Resume'}</span>
                </button>
              ) : null}

              {tts.status !== 'idle' && (
                <button
                  type="button"
                  onClick={tts.stop}
                  className="hc-border inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] border border-[var(--danger)] bg-[var(--danger-soft)] px-3 text-xs font-bold text-[var(--danger-soft-ink)]"
                >
                  <Square className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>{isHindi ? 'बंद करें' : 'Stop'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => tts.repeat('doc-explainer')}
                disabled={!tts.lastSpokenText}
                className="hc-border inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--ink)] disabled:opacity-45"
              >
                <Repeat className="h-3.5 w-3.5" aria-hidden={true} />
                <span>{isHindi ? 'दोहराएँ' : 'Repeat'}</span>
              </button>
            </div>
          )}

          {previewUrl && (
            <div className="hc-border rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-3 flex items-center gap-4">
              <img
                src={previewUrl}
                alt={sourceName || 'Uploaded document'}
                className="h-24 w-24 rounded-[12px] object-cover border border-[var(--border)] shrink-0"
              />
              <div>
                <p className="font-display text-sm font-bold text-[var(--ink)]">{sourceName}</p>
                <p className="text-xs text-[var(--ink-muted)] mt-1">{result.summary}</p>
              </div>
            </div>
          )}

          {/* Simple Explanations (English + Hindi) */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[var(--ink)]">
                  Simple English Explanation
                </h3>
                {tts.supported && (
                  <button
                    type="button"
                    onClick={() => speakFeedback(result.simpleEnglishExplanation, 'en-US')}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-[10px] border border-[var(--border)] px-2.5 text-xs font-bold text-[var(--ink)]"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden={true} />
                    <span>Listen</span>
                  </button>
                )}
              </div>
              <p className="text-sm sm:text-base text-[var(--ink)] leading-relaxed">
                {result.simpleEnglishExplanation}
              </p>
            </div>

            <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[var(--ink)]">
                  सरल हिंदी व्याख्या (Simple Hindi)
                </h3>
                {tts.supported && (
                  <button
                    type="button"
                    onClick={() => speakFeedback(result.simpleHindiExplanation, 'hi-IN')}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-[10px] border border-[var(--border)] px-2.5 text-xs font-bold text-[var(--ink)]"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden={true} />
                    <span>सुनें</span>
                  </button>
                )}
              </div>
              <p className="text-sm sm:text-base text-[var(--ink)] leading-relaxed">
                {result.simpleHindiExplanation}
              </p>
            </div>
          </div>

          {/* Key Information & Warnings */}
          {(result.keyInformation.length > 0 || result.warningsOrDeadlines.length > 0) && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {result.keyInformation.length > 0 && (
                <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-2">
                  <h3 className="font-display text-sm font-bold uppercase tracking-wider text-[var(--accent)]">
                    {isHindi ? 'मुख्य जानकारी' : 'Key Information'}
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-[var(--ink)]">
                    {result.keyInformation.map((info, i) => (
                      <li key={i}>{info}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.warningsOrDeadlines.length > 0 && (
                <div className="hc-border rounded-[20px] border border-[var(--warning)] bg-[var(--warning-soft)] p-5 space-y-2 text-[var(--warning-ink)]">
                  <h3 className="inline-flex items-center gap-1.5 font-display text-sm font-bold uppercase tracking-wider">
                    <AlertTriangle className="h-4 w-4" aria-hidden={true} />
                    <span>{isHindi ? 'अंतिम तिथि / चेतावनी' : 'Important Warnings & Deadlines'}</span>
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm font-medium">
                    {result.warningsOrDeadlines.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Extracted Text with Copy */}
          <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[var(--ink)]">
                {isHindi ? 'निकाला गया टेक्स्ट (OCR)' : 'Extracted Text'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  void copyToClipboard(result.extractedText).then((ok) =>
                    notify(ok ? 'Extracted text copied.' : 'Could not copy text.', ok ? 'success' : 'error'),
                  );
                }}
                className="hc-border inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--ink)]"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden={true} />
                <span>{isHindi ? 'कॉपी करें' : 'Copy Text'}</span>
              </button>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm sm:text-base text-[var(--ink)] leading-relaxed bg-[var(--surface-subtle)] rounded-[14px] p-4 max-h-[300px] overflow-y-auto">
              {result.extractedText}
            </pre>
          </div>
        </div>
      )}
    </section>
  );
}
