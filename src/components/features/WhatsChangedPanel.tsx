import {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  CameraOff,
  GitCompare,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Repeat,
  Send,
  Trash2,
} from 'lucide-react';
import {StatusBanner, VisionSafetyNotice} from '../GlassUI';
import {useAccessibility} from '../../context/AccessibilityContext';
import {useHapticFeedback} from '../../hooks/useHapticFeedback';
import {useSpeechRecognition} from '../../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../../hooks/useSpeechSynthesis';
import {
  attachStreamToVideo,
  requestCameraStream,
  stopMediaStream,
} from '../../utils/cameraLifecycle';
import {validateImageFile} from '../../utils/fileHelpers';
import {optimizeImageFile} from '../../utils/imageOptimize';
import {captureCompressedFrame, formatSceneTimestamp} from '../../utils/visionHelpers';
import type {SceneComparisonResult} from '../../types';

interface WhatsChangedPanelProps {
  mode: 'blind' | 'deaf' | 'general';
}

interface TempSnapshot {
  dataUrl: string;
  previewUrl: string;
  capturedAt: string;
}

export function WhatsChangedPanel({mode}: WhatsChangedPanelProps) {
  const {preferences, notify, announce, recordActivity} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-IN';
  const voiceAllowed = preferences.voiceFeedbackEnabled !== false;

  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);
  const stt = useSpeechRecognition();
  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  const [beforeSnap, setBeforeSnap] = useState<TempSnapshot | null>(null);
  const [nowSnap, setNowSnap] = useState<TempSnapshot | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraErr, setCameraErr] = useState<string | null>(null);

  const [isComparing, setIsComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<SceneComparisonResult | null>(null);

  const [followUp, setFollowUp] = useState('');
  const [followUpAnswer, setFollowUpAnswer] = useState<string | null>(null);
  const [isAnswering, setIsAnswering] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const beforeUploadRef = useRef<HTMLInputElement | null>(null);
  const nowUploadRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const speakFeedback = useCallback(
    (msg: string) => {
      announce(msg);
      if (mode === 'blind' && voiceAllowed && tts.supported) {
        tts.speak(msg, {lang: speechLang, key: 'whats-changed'});
      }
    },
    [announce, mode, speechLang, tts, voiceAllowed],
  );

  const clearSessionSnapshots = useCallback(() => {
    abortRef.current?.abort();
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setCameraOpen(false);
    setBeforeSnap(null);
    setNowSnap(null);
    setComparison(null);
    setCompareError(null);
    setFollowUpAnswer(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;
      stt.stop();
      tts.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCamera = async () => {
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

  const stopCamera = () => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setCameraOpen(false);
  };

  const captureSlot = (slot: 'before' | 'now') => {
    if (!videoRef.current) return;
    const frame = captureCompressedFrame(videoRef.current, {maxDimension: 640, quality: 0.72});
    if (!frame) {
      setCameraErr('Camera frame not ready yet.');
      return;
    }
    const snap: TempSnapshot = {
      dataUrl: frame.dataUrl,
      previewUrl: frame.dataUrl,
      capturedAt: formatSceneTimestamp(),
    };
    if (slot === 'before') {
      setBeforeSnap(snap);
      speakFeedback(
        isHindi
          ? 'पहली (पहले की) फ़ोटो ली गई। अब दूसरी फ़ोटो लें।'
          : 'First Before snapshot captured. Capture the Now snapshot when ready.',
      );
    } else {
      setNowSnap(snap);
      speakFeedback(
        isHindi
          ? 'दूसरी (अभी की) फ़ोटो ली गई। अब तुलना करें दबाएँ।'
          : 'Second Now snapshot captured. Ready to compare scenes.',
      );
    }
    haptic.trigger('captureCompleted');
  };

  const handleUploadSlot = async (slot: 'before' | 'now', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateImageFile(file);
    if (err) {
      setCompareError(err);
      return;
    }
    try {
      const opt = await optimizeImageFile(file, {maxDimension: 640, quality: 0.75});
      const snap: TempSnapshot = {
        dataUrl: opt.dataUrl,
        previewUrl: opt.dataUrl,
        capturedAt: formatSceneTimestamp(),
      };
      if (slot === 'before') setBeforeSnap(snap);
      else setNowSnap(snap);
      setCompareError(null);
    } catch (ex) {
      setCompareError(ex instanceof Error ? ex.message : 'Failed to process uploaded image.');
    }
  };

  const runComparison = async () => {
    if (!beforeSnap || !nowSnap) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsComparing(true);
    setCompareError(null);
    setFollowUpAnswer(null);
    speakFeedback(isHindi ? 'दोनों दृश्यों की तुलना हो रही है…' : 'Comparing Before and Now scenes…');

    try {
      const res = await fetch('/api/compare-scenes', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          beforeImageBase64: beforeSnap.dataUrl,
          beforeMimeType: 'image/jpeg',
          afterImageBase64: nowSnap.dataUrl,
          afterMimeType: 'image/jpeg',
          language: preferences.language ?? 'en',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<SceneComparisonResult> & {
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || `Server returned ${res.status}`);
      if (!mountedRef.current || controller.signal.aborted) return;

      const result: SceneComparisonResult = {
        summary: data.summary || '',
        overallChangeLevel: data.overallChangeLevel || 'minor',
        changes: Array.isArray(data.changes) ? data.changes : [],
        lightingChange: data.lightingChange || '',
        uncertainty: data.uncertainty || '',
      };
      setComparison(result);
      recordActivity('image', "What's Changed comparison");
      haptic.trigger('analysisComplete');
      speakFeedback(result.summary);
    } catch (err) {
      if ((err as Error).name === 'AbortError' || !mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Scene comparison failed.';
      setCompareError(msg);
      speakFeedback(msg);
    } finally {
      if (mountedRef.current) setIsComparing(false);
    }
  };

  const askFollowUp = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || !nowSnap || !comparison) return;
    setIsAnswering(true);
    try {
      const res = await fetch('/api/vision-question', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          question: q,
          imageBase64: nowSnap.dataUrl,
          mimeType: 'image/jpeg',
          sceneSummary: comparison.summary,
          simpleLanguage: true,
          language: preferences.language ?? 'en',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {answer?: string; error?: string};
      if (!res.ok) throw new Error(data.error || 'Could not answer follow-up question.');
      const ans = data.answer || '';
      setFollowUpAnswer(ans);
      speakFeedback(ans);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Follow-up failed.';
      notify(msg, 'error');
    } finally {
      setIsAnswering(false);
    }
  };

  const handleVoiceFollowUp = () => {
    if (!stt.isSupported) return;
    if (stt.status === 'listening') {
      stt.stop();
      return;
    }
    tts.stop();
    stt.start({
      lang: speechLang,
      continuous: false,
      onFinal: (spoken) => {
        if (!spoken.trim()) return;
        setFollowUp(spoken.trim());
        void askFollowUp(spoken.trim());
      },
    });
  };

  return (
    <section className="space-y-5" aria-label={isHindi ? 'क्या बदला?' : "What's Changed?"}>
      <VisionSafetyNotice compact />

      <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--ink)]">
            {isHindi ? 'क्या बदला? — पहले बनाम अभी' : "What's Changed? — Before vs Now"}
          </h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            {isHindi
              ? 'दो अस्थायी फ़ोटो लें। सत्र बंद होते ही ये अस्थायी फ़ोटो हटा दी जाती हैं।'
              : 'Capture two temporary snapshots. Temporary images stay in memory only and clear automatically when you end the session.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!cameraOpen ? (
            <button
              type="button"
              onClick={() => void openCamera()}
              className="glass-btn-primary hc-primary inline-flex min-h-[46px] items-center gap-2 rounded-[14px] px-4 text-sm font-bold whitespace-nowrap"
            >
              <Camera className="h-4 w-4" aria-hidden={true} />
              <span>{isHindi ? 'कैमरा खोलें' : 'Open Camera'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopCamera}
              className="hc-border inline-flex min-h-[46px] items-center gap-2 rounded-[14px] border border-[var(--danger)] bg-[var(--danger-soft)] px-4 text-sm font-bold text-[var(--danger-soft-ink)] whitespace-nowrap"
            >
              <CameraOff className="h-4 w-4" aria-hidden={true} />
              <span>{isHindi ? 'कैमरा बंद करें' : 'Stop Camera'}</span>
            </button>
          )}

          {(beforeSnap || nowSnap || comparison) && (
            <button
              type="button"
              onClick={clearSessionSnapshots}
              className="hc-border inline-flex min-h-[46px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-sm font-semibold text-[var(--ink)]"
            >
              <Trash2 className="h-4 w-4" aria-hidden={true} />
              <span>{isHindi ? 'अस्थायी डेटा साफ़ करें' : 'Clear Session'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Camera Capture Bar */}
      <div className={cameraOpen ? 'rounded-[20px] border border-[var(--border)] bg-black p-4 space-y-3' : 'hidden'}>
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label="Scene comparison camera preview"
          className="w-full max-h-[320px] rounded-[14px] object-cover bg-black"
        />
        {cameraBusy && <p className="text-xs text-slate-300">Starting camera…</p>}
        {cameraErr && <p className="text-sm text-red-300">{cameraErr}</p>}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={cameraBusy || Boolean(cameraErr)}
            onClick={() => captureSlot('before')}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-[12px] bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)] disabled:opacity-50"
          >
            <Camera className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? '1. पहले की फ़ोटो लें' : '1. Capture Before'}</span>
          </button>
          <button
            type="button"
            disabled={cameraBusy || Boolean(cameraErr)}
            onClick={() => captureSlot('now')}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-[12px] bg-emerald-500 px-4 text-sm font-bold text-slate-950 disabled:opacity-50"
          >
            <Camera className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? '2. अभी की फ़ोटो लें' : '2. Capture Now'}</span>
          </button>
        </div>
      </div>

      {compareError && (
        <StatusBanner tone="error" role="alert">
          {compareError}
        </StatusBanner>
      )}

      {/* Before and Now Image Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {(
          [
            {slot: 'before' as const, label: isHindi ? '1. पहले (Before)' : '1. Before Snapshot', snap: beforeSnap, inputRef: beforeUploadRef},
            {slot: 'now' as const, label: isHindi ? '2. अभी (Now)' : '2. Now Snapshot', snap: nowSnap, inputRef: nowUploadRef},
          ]
        ).map((card) => (
          <div
            key={card.slot}
            className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] overflow-hidden flex flex-col"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <span className="font-display text-sm font-bold text-[var(--ink)]">{card.label}</span>
              {card.snap && (
                <span className="text-xs font-mono-num text-[var(--ink-subtle)]">{card.snap.capturedAt}</span>
              )}
            </div>
            <div className="aspect-[16/10] bg-[var(--surface-subtle)] flex items-center justify-center">
              {card.snap ? (
                <img
                  src={card.snap.previewUrl}
                  alt={card.label}
                  className="h-full w-full object-cover"
                />
              ) : (
                <p className="px-6 text-center text-sm text-[var(--ink-muted)]">
                  {isHindi ? 'अभी फ़ोटो नहीं ली गई।' : 'No snapshot yet. Capture from camera or upload below.'}
                </p>
              )}
            </div>
            <div className="p-3 border-t border-[var(--border)] flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => card.inputRef.current?.click()}
                className="hc-border inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-semibold text-[var(--ink)]"
              >
                <ImagePlus className="h-3.5 w-3.5" aria-hidden={true} />
                <span>{isHindi ? 'फ़ोटो अपलोड' : 'Upload Image'}</span>
              </button>
              <input
                ref={card.inputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleUploadSlot(card.slot, e)}
                className="sr-only"
                aria-label={`Upload ${card.label}`}
              />
            </div>
          </div>
        ))}
      </div>

      {/* Compare Button */}
      <div>
        <button
          type="button"
          disabled={!beforeSnap || !nowSnap || isComparing}
          onClick={() => void runComparison()}
          className="glass-btn-primary hc-primary inline-flex min-h-[52px] w-full sm:w-auto items-center justify-center gap-2 rounded-[16px] px-6 text-base font-bold disabled:opacity-45"
        >
          {isComparing ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden={true} />
          ) : (
            <GitCompare className="h-5 w-5" aria-hidden={true} />
          )}
          <span>
            {isComparing
              ? isHindi
                ? 'अंतर ढूँढे जा रहे हैं…'
                : 'Comparing Both Scenes…'
              : isHindi
                ? 'बदलावों की तुलना करें'
                : 'Compare Scenes'}
          </span>
        </button>
      </div>

      {/* Results */}
      {comparison && (
        <div
          role="status"
          aria-live="polite"
          className="hc-border rounded-[22px] border border-[var(--accent)]/40 bg-[var(--surface)] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[var(--ink)]">
              {isHindi ? 'तुलना परिणाम' : 'Comparison Summary'}
            </h3>
            {tts.supported && (
              <button
                type="button"
                onClick={() => speakFeedback(comparison.summary)}
                className="hc-border inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--ink)]"
              >
                <Repeat className="h-3.5 w-3.5" aria-hidden={true} />
                <span>{isHindi ? 'दोहराएँ' : 'Repeat Summary'}</span>
              </button>
            )}
          </div>

          <p className="text-base font-semibold text-[var(--ink)] leading-relaxed">{comparison.summary}</p>

          {comparison.changes.length > 0 && (
            <ul className="space-y-2">
              {comparison.changes.map((c, idx) => (
                <li
                  key={`${c.kind}-${idx}`}
                  className="rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3 text-sm text-[var(--ink)]"
                >
                  <span className="font-bold uppercase text-xs text-[var(--accent)] mr-2">
                    [{c.kind}]
                  </span>
                  {c.description}
                </li>
              ))}
            </ul>
          )}

          {comparison.lightingChange && (
            <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
              <strong>{isHindi ? 'रोशनी में बदलाव:' : 'Lighting:'}</strong> {comparison.lightingChange}
            </p>
          )}
          {comparison.uncertainty && (
            <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
              <strong>{isHindi ? 'अनिश्चितता:' : 'Visibility note:'}</strong> {comparison.uncertainty}
            </p>
          )}

          {/* Follow-up Question (Voice or Text) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askFollowUp(followUp);
            }}
            className="border-t border-[var(--border)] pt-4 space-y-2"
          >
            <label htmlFor="whats-changed-followup" className="block text-xs font-semibold text-[var(--ink-muted)]">
              {isHindi ? 'इस बदलाव के बारे में पूछें' : 'Ask a follow-up question about what changed'}
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="whats-changed-followup"
                type="text"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
                placeholder={isHindi ? 'प्रश्न लिखें…' : 'e.g., Is my backpack still on the chair?'}
                className="flex-1 min-w-[180px] min-h-[44px] rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-sm text-[var(--ink)]"
              />
              {stt.isSupported && (
                <button
                  type="button"
                  onClick={handleVoiceFollowUp}
                  className="hc-border inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--ink)]"
                >
                  {stt.status === 'listening' ? (
                    <MicOff className="h-4 w-4 text-emerald-500" aria-hidden={true} />
                  ) : (
                    <Mic className="h-4 w-4 text-[var(--accent)]" aria-hidden={true} />
                  )}
                  <span>{isHindi ? 'बोलें' : 'Voice'}</span>
                </button>
              )}
              <button
                type="submit"
                disabled={!followUp.trim() || isAnswering}
                className="glass-btn-primary hc-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-4 text-xs font-bold disabled:opacity-45"
              >
                <Send className="h-3.5 w-3.5" aria-hidden={true} />
                <span>{isAnswering ? '…' : isHindi ? 'पूछें' : 'Ask'}</span>
              </button>
            </div>
            {followUpAnswer && (
              <p className="rounded-[12px] bg-[var(--accent-soft)] p-3 text-sm font-medium text-[var(--ink)]">
                {followUpAnswer}
              </p>
            )}
          </form>
        </div>
      )}
    </section>
  );
}
