import {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Copy,
  Eye,
  HelpCircle,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Send,
  SwitchCamera,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {StatusBanner, VisionSafetyNotice} from './GlassUI';
import {VISION_PRIVACY_NOTE} from '../constants';
import {useSpeechRecognition} from '../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../hooks/useSpeechSynthesis';
import type {
  LiveSceneConfidence,
  LiveSceneHistoryItem,
  LiveSceneObject,
  LiveSceneResult,
  ToolKey,
} from '../types';
import {copyToClipboard} from '../utils/fileHelpers';
import {
  CameraSceneRequestManager,
  parseRetryAfterMsClient,
} from '../utils/cameraRequestOptimizer';
import {
  captureCompressedFrame,
  formatSceneTimestamp,
  isLikelyDuplicateDescription,
} from '../utils/visionHelpers';
import type {FacingMode} from './LiveCameraPanel';

interface LiveSceneGuideProps {
  onCaptureToPhotoMode: (frame: {fileName: string; mimeType: string; dataUrl: string}) => void;
  onRecordActivity: (tool: ToolKey, title: string) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  defaultSpeechRate: number;
}

type LiveStatus = 'idle' | 'starting' | 'active';
type SamplingPhase = 'idle' | 'ready' | 'analyzing' | 'skipped' | 'paused-bg' | 'error-paused';
type DetailLevel = 'brief' | 'detailed';

interface VisionQaTurn {
  question: string;
  answer: string;
  uncertainty: string;
}

const INTERVAL_OPTIONS = [2000, 3000, 5000, 8000] as const;
const MAX_HISTORY_ITEMS = 8;
const MAX_CONSECUTIVE_ERRORS = 3;
const FRAME_DIFF_THRESHOLD = 6;
const MAX_LIVE_FRAME_BYTES = 2 * 1024 * 1024;

function confidenceMeta(confidence: LiveSceneConfidence) {
  if (confidence === 'high') {
    return {
      label: 'High confidence',
      icon: CheckCircle2,
      classes:
        'bg-[var(--success-soft)] text-[var(--success-ink)] border-[var(--success)]/35',
    };
  }
  if (confidence === 'medium') {
    return {
      label: 'Medium confidence',
      icon: Eye,
      classes:
        'bg-[var(--accent-soft)] text-[var(--ink)] border-[var(--accent)]/35',
    };
  }
  return {
    label: 'Low confidence',
    icon: AlertTriangle,
    classes:
      'bg-[var(--warning-soft)] text-[var(--warning-ink)] border-[var(--warning)]/40',
  };
}

export function LiveSceneGuide({
  onCaptureToPhotoMode,
  onRecordActivity,
  onNotify,
  defaultSpeechRate,
}: LiveSceneGuideProps) {
  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;
  const hasMediaDevices =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

  const speech = useSpeechSynthesis(defaultSpeechRate);
  const recognition = useSpeechRecognition();

  const [liveStatus, setLiveStatus] = useState<LiveStatus>('idle');
  const [samplingPhase, setSamplingPhase] = useState<SamplingPhase>('idle');
  const [facingMode, setFacingMode] = useState<FacingMode>('environment');
  const [canSwitchCamera, setCanSwitchCamera] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(pointer: coarse)').matches;
  });
  const [intervalMs, setIntervalMs] = useState<number>(3000);
  const [detailLevel, setDetailLevel] = useState<DetailLevel>('brief');
  const [voicePaused, setVoicePaused] = useState<boolean>(false);
  const [skippedCount, setSkippedCount] = useState<number>(0);
  const [currentScene, setCurrentScene] = useState<LiveSceneResult | null>(null);
  const [history, setHistory] = useState<LiveSceneHistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState<string>('');

  // Vision Q&A state
  const [qaInput, setQaInput] = useState<string>('');
  const [qaLoading, setQaLoading] = useState<boolean>(false);
  const [qaError, setQaError] = useState<string | null>(null);
  const [qaTurns, setQaTurns] = useState<VisionQaTurn[]>([]);
  const [voiceListeningError, setVoiceListeningError] = useState<string | null>(null);

  // Refs for race-free concurrency & instant unmount cleanup
  const mountedRef = useRef<boolean>(true);
  const activeRef = useRef<boolean>(false);
  const startingRef = useRef<boolean>(false);
  const sceneManagerRef = useRef<CameraSceneRequestManager<LiveSceneResult>>(
    new CameraSceneRequestManager<LiveSceneResult>({
      minFrameDiff: FRAME_DIFF_THRESHOLD,
      minIntervalMs: 1200,
      cacheTtlMs: 4000,
    }),
  );
  const qaInFlightRef = useRef<boolean>(false);
  const qaAbortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastSpokenSummaryRef = useRef<string>('');
  const latestFrameRef = useRef<{dataUrl: string; mimeType: string} | null>(null);
  const previousSummaryRef = useRef<string>('');
  const recentObjectsRef = useRef<string[]>([]);
  const extractedTextRef = useRef<string>('');
  const voicePausedRef = useRef<boolean>(false);
  const intervalMsRef = useRef<number>(3000);
  const detailLevelRef = useRef<DetailLevel>('brief');
  const facingModeRef = useRef<FacingMode>('environment');
  const consecutiveErrorsRef = useRef<number>(0);
  const pausedForErrorRef = useRef<boolean>(false);
  const sessionLoggedRef = useRef<boolean>(false);

  // Keep latest callbacks accessible without churning effects
  const speechSpeakRef = useRef(speech.speak);
  const speechStopRef = useRef(speech.stop);
  const recognitionStopRef = useRef(recognition.stop);
  const onNotifyRef = useRef(onNotify);
  const onRecordActivityRef = useRef(onRecordActivity);

  useEffect(() => {
    speechSpeakRef.current = speech.speak;
    speechStopRef.current = speech.stop;
    recognitionStopRef.current = recognition.stop;
    onNotifyRef.current = onNotify;
    onRecordActivityRef.current = onRecordActivity;
  }, [onNotify, onRecordActivity, recognition.stop, speech.speak, speech.stop]);

  useEffect(() => {
    voicePausedRef.current = voicePaused;
  }, [voicePaused]);

  useEffect(() => {
    intervalMsRef.current = intervalMs;
  }, [intervalMs]);

  useEffect(() => {
    detailLevelRef.current = detailLevel;
  }, [detailLevel]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  const clearScheduledTick = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopStreamTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.onended = null;
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!hasMediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      const isTouch =
        typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
      if (mountedRef.current) {
        setCanSwitchCamera(videoInputs.length > 1 || Boolean(isTouch && videoInputs.length > 0));
      }
    } catch {
      // Ignore enumeration errors
    }
  }, [hasMediaDevices]);

  const runTickRef = useRef<
    (options?: {
      force?: boolean;
      detailOverride?: DetailLevel;
      speakOnLowConfidence?: boolean;
    }) => Promise<void>
  >(async () => {});

  const scheduleNextTick = useCallback(
    (delayMs: number) => {
      clearScheduledTick();
      if (
        !mountedRef.current ||
        !activeRef.current ||
        pausedForErrorRef.current ||
        (typeof document !== 'undefined' && document.hidden)
      ) {
        return;
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        void runTickRef.current({force: false});
      }, delayMs);
    },
    [clearScheduledTick],
  );

  const runTick = useCallback(
    async (options?: {
      force?: boolean;
      detailOverride?: DetailLevel;
      speakOnLowConfidence?: boolean;
    }) => {
      const force = options?.force ?? false;
      const detailOverride = options?.detailOverride;
      const speakOnLowConfidence = options?.speakOnLowConfidence ?? force;

      if (!mountedRef.current || !activeRef.current) return;
      if (typeof document !== 'undefined' && document.hidden && !force) {
        setSamplingPhase('paused-bg');
        return;
      }
      if (!force && sceneManagerRef.current.isInFlight()) return;

      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        setSamplingPhase('ready');
        scheduleNextTick(700);
        return;
      }

      const captured = captureCompressedFrame(video, {
        maxDimension: 640,
        quality: 0.65,
      });

      if (!captured || captured.byteSize === 0 || captured.byteSize > MAX_LIVE_FRAME_BYTES) {
        setSamplingPhase('ready');
        scheduleNextTick(intervalMsRef.current);
        return;
      }

      latestFrameRef.current = {
        dataUrl: captured.dataUrl,
        mimeType: 'image/jpeg',
      };

      const targetDetail = detailOverride ?? detailLevelRef.current;
      const contextKey = `${targetDetail}|${facingModeRef.current}|${previousSummaryRef.current.slice(0, 80)}`;
      let nextTickDelay = intervalMsRef.current;

      try {
        const outcome = await sceneManagerRef.current.execute({
          signature: captured.signature,
          contextKey,
          force,
          abortPreviousOnForce: true,
          run: async (signal) => {
            setSamplingPhase('analyzing');
            const response = await fetch('/api/live-scene', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              signal,
              body: JSON.stringify({
                imageBase64: captured.dataUrl,
                mimeType: 'image/jpeg',
                previousSummary: force ? '' : previousSummaryRef.current,
                recentObjects: recentObjectsRef.current,
                detailLevel: targetDetail,
              }),
            });

            const data = await response.json().catch(() => ({}));
            if (response.status === 429) {
              const retryMs = parseRetryAfterMsClient(
                response.headers.get('Retry-After') ||
                  (typeof data.retryAfter === 'string' ? data.retryAfter : undefined),
                12_000,
              );
              sceneManagerRef.current.notifyRateLimited(retryMs);
              nextTickDelay = Math.max(intervalMsRef.current, retryMs);
            }

            if (!response.ok) {
              throw new Error(
                typeof data.error === 'string' && data.error
                  ? data.error
                  : 'Live scene analysis failed. Please try again.',
              );
            }

            const confidence: LiveSceneConfidence =
              data.confidence === 'high' || data.confidence === 'medium' || data.confidence === 'low'
                ? data.confidence
                : 'low';

            const objects: LiveSceneObject[] = Array.isArray(data.objects)
              ? data.objects
                  .filter((o: unknown): o is Record<string, unknown> => typeof o === 'object' && o !== null)
                  .map((o: Record<string, unknown>) => ({
                    name: typeof o.name === 'string' ? o.name : '',
                    position: typeof o.position === 'string' ? o.position : '',
                    confidence:
                      o.confidence === 'high' || o.confidence === 'medium' || o.confidence === 'low'
                        ? o.confidence
                        : 'low',
                  }))
                  .filter((o: LiveSceneObject) => o.name.length > 0)
                  .slice(0, 8)
              : [];

            return {
              summary: typeof data.summary === 'string' ? data.summary : 'No significant change visible.',
              hasMeaningfulChange: data.hasMeaningfulChange === true,
              confidence,
              objects,
              newObservations: Array.isArray(data.newObservations)
                ? data.newObservations.filter((s: unknown): s is string => typeof s === 'string').slice(0, 6)
                : [],
              textDetected: typeof data.textDetected === 'string' ? data.textDetected : '',
              visibilityNote: typeof data.visibilityNote === 'string' ? data.visibilityNote : '',
              shouldSpeak: data.shouldSpeak === true,
            };
          },
        });

        if (!mountedRef.current || !activeRef.current) return;

        if (outcome.status === 'skipped_duplicate_frame') {
          setSkippedCount((prev) => prev + 1);
          setSamplingPhase('skipped');
          return;
        }
        if (outcome.status === 'skipped_throttled') {
          nextTickDelay = Math.max(intervalMsRef.current, outcome.waitMs);
          setSamplingPhase('ready');
          return;
        }
        if (outcome.status === 'skipped_in_flight' || outcome.status === 'aborted') {
          return;
        }

        const sceneResult = outcome.result;
        consecutiveErrorsRef.current = 0;
        pausedForErrorRef.current = false;
        previousSummaryRef.current = sceneResult.summary;
        recentObjectsRef.current = sceneResult.objects
          .map((o) => (o.position ? `${o.name} (${o.position})` : o.name))
          .slice(0, 12);
        extractedTextRef.current = sceneResult.textDetected;

        setError(null);
        setCurrentScene(sceneResult);
        setSamplingPhase('ready');

        if (!outcome.fromCache && (sceneResult.hasMeaningfulChange || force || sceneResult.visibilityNote)) {
          const item: LiveSceneHistoryItem = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: formatSceneTimestamp(),
            summary: sceneResult.summary,
            confidence: sceneResult.confidence,
            newObservations: sceneResult.newObservations,
            visibilityNote: sceneResult.visibilityNote || undefined,
          };
          setHistory((prev) => [item, ...prev].slice(0, MAX_HISTORY_ITEMS));
        }

        const isDuplicate =
          !force && isLikelyDuplicateDescription(lastSpokenSummaryRef.current, sceneResult.summary);

        if (!voicePausedRef.current && !outcome.fromCache) {
          if (force) {
            if (sceneResult.confidence === 'low' && speakOnLowConfidence) {
              const honestMsg = sceneResult.visibilityNote
                ? `I could not identify that clearly. ${sceneResult.visibilityNote}`
                : 'I could not identify that object clearly.';
              speechSpeakRef.current(honestMsg, {key: 'live-scene'});
              setStatusAnnouncement(honestMsg);
            } else {
              const spoken = sceneResult.visibilityNote
                ? `${sceneResult.summary} Note: ${sceneResult.visibilityNote}`
                : sceneResult.summary;
              speechSpeakRef.current(spoken, {key: 'live-scene'});
              lastSpokenSummaryRef.current = sceneResult.summary;
              setStatusAnnouncement(spoken);
            }
          } else if (sceneResult.shouldSpeak && !isDuplicate) {
            if (sceneResult.confidence === 'low') {
              if (sceneResult.visibilityNote) {
                const warningText = `Visibility warning: ${sceneResult.visibilityNote}`;
                speechSpeakRef.current(warningText, {key: 'live-scene'});
                setStatusAnnouncement(warningText);
              }
            } else {
              speechSpeakRef.current(sceneResult.summary, {key: 'live-scene'});
              lastSpokenSummaryRef.current = sceneResult.summary;
              setStatusAnnouncement(sceneResult.summary);
            }
          }
        }
      } catch (err) {
        if ((err instanceof Error && err.name === 'AbortError') || !mountedRef.current || !activeRef.current) {
          return;
        }

        const message =
          err instanceof Error ? err.message : 'Unable to reach the live scene service right now.';
        consecutiveErrorsRef.current += 1;
        setError(message);

        if (consecutiveErrorsRef.current >= MAX_CONSECUTIVE_ERRORS) {
          pausedForErrorRef.current = true;
          clearScheduledTick();
          setSamplingPhase('error-paused');
          const pauseMsg =
            'Live analysis paused after repeated errors. Select Retry Now when ready.';
          onNotifyRef.current(pauseMsg, 'error');
          setStatusAnnouncement(pauseMsg);
          if (!voicePausedRef.current) {
            speechSpeakRef.current(pauseMsg, {key: 'status'});
          }
        } else {
          setSamplingPhase('ready');
          onNotifyRef.current(message, 'error');
        }
      } finally {
        if (
          mountedRef.current &&
          activeRef.current &&
          !pausedForErrorRef.current &&
          !(typeof document !== 'undefined' && document.hidden)
        ) {
          scheduleNextTick(nextTickDelay);
        }
      }
    },
    [clearScheduledTick, scheduleNextTick],
  );

  useEffect(() => {
    runTickRef.current = runTick;
  }, [runTick]);

  const stopAssistance = useCallback(
    (options?: {speak?: boolean; silent?: boolean}) => {
      activeRef.current = false;
      startingRef.current = false;
      pausedForErrorRef.current = false;
      consecutiveErrorsRef.current = 0;
      clearScheduledTick();
      sceneManagerRef.current.reset();

      if (qaAbortRef.current) {
        qaAbortRef.current.abort();
        qaAbortRef.current = null;
      }

      stopStreamTracks();
      recognitionStopRef.current();

      if (mountedRef.current) {
        setLiveStatus('idle');
        setSamplingPhase('idle');
        if (!options?.silent) {
          setStatusAnnouncement('Camera assistance stopped.');
          onNotifyRef.current('Camera assistance stopped.');
        }
        if (options?.speak !== false) {
          speechSpeakRef.current('Camera assistance stopped.', {key: 'status'});
        } else {
          speechStopRef.current();
        }
      } else {
        speechStopRef.current();
      }
    },
    [clearScheduledTick, stopStreamTracks],
  );

  const startAssistance = useCallback(
    async (requestedFacing: FacingMode = facingModeRef.current) => {
      if (!isSecure) {
        const msg = 'Live Scene Guide requires a secure HTTPS or localhost connection.';
        setError(msg);
        onNotifyRef.current(msg, 'error');
        return;
      }
      if (!hasMediaDevices) {
        const msg = 'Camera access is not supported by this browser.';
        setError(msg);
        onNotifyRef.current(msg, 'error');
        return;
      }
      if (startingRef.current) return;

      startingRef.current = true;
      setError(null);
      pausedForErrorRef.current = false;
      consecutiveErrorsRef.current = 0;
      clearScheduledTick();
      sceneManagerRef.current.reset();
      stopStreamTracks();
      setLiveStatus('starting');
      setSamplingPhase('idle');

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: {ideal: requestedFacing},
              width: {ideal: 1280},
              height: {ideal: 720},
            },
            audio: false,
          });
        } catch (firstErr) {
          const name = firstErr instanceof Error ? firstErr.name : '';
          if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({video: true, audio: false});
          } else {
            throw firstErr;
          }
        }

        if (!mountedRef.current) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        for (const track of stream.getVideoTracks()) {
          track.onended = () => {
            if (mountedRef.current && streamRef.current === stream) {
              stopAssistance({speak: false, silent: true});
              const msg = 'Camera disconnected. Live assistance stopped.';
              setStatusAnnouncement(msg);
              onNotifyRef.current(msg, 'info');
              speechSpeakRef.current(msg, {key: 'status'});
            }
          };
        }

        activeRef.current = true;
        sceneManagerRef.current.invalidateCache();
        setLiveStatus('active');
        setSamplingPhase('ready');
        void refreshDevices();

        if (!sessionLoggedRef.current) {
          sessionLoggedRef.current = true;
          onRecordActivityRef.current('image', 'Live scene session started');
        }

        const startMsg = 'Camera started. Analyzing your surroundings.';
        setStatusAnnouncement(startMsg);
        onNotifyRef.current(startMsg, 'success');
        if (!voicePausedRef.current) {
          speechSpeakRef.current(startMsg, {key: 'status'});
        }

        scheduleNextTick(400);
      } catch (err) {
        stopStreamTracks();
        activeRef.current = false;
        setLiveStatus('idle');
        setSamplingPhase('idle');

        const errName = err instanceof Error ? err.name : '';
        let msg = 'Could not access the camera. Check your device settings and try again.';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          msg =
            'Camera permission was denied. Allow camera access in your browser settings and select Start Live Assistance again.';
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          msg = 'No camera was found on this device. Switch to Photo Understanding to upload an image.';
        } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          msg =
            'Your camera is currently in use by another application or tab. Close it and try again.';
        } else if (errName === 'SecurityError') {
          msg = 'Camera access is blocked because this page is not running in a secure context.';
        }

        setError(msg);
        setStatusAnnouncement(msg);
        onNotifyRef.current(msg, 'error');
        if (!voicePausedRef.current) {
          speechSpeakRef.current('Unable to start camera.', {key: 'status'});
        }
      } finally {
        startingRef.current = false;
      }
    },
    [
      clearScheduledTick,
      hasMediaDevices,
      isSecure,
      refreshDevices,
      scheduleNextTick,
      stopAssistance,
      stopStreamTracks,
    ],
  );

  // Sync video element if re-rendered while stream is active
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream || liveStatus !== 'active') return;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }
    void video.play().catch(() => {});
  }, [liveStatus]);

  // Pause API sampling automatically when the tab is hidden; resume when visible again
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!mountedRef.current || !activeRef.current) return;
      if (document.hidden) {
        clearScheduledTick();
        setSamplingPhase('paused-bg');
      } else if (!pausedForErrorRef.current) {
        setSamplingPhase('ready');
        scheduleNextTick(500);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [clearScheduledTick, scheduleNextTick]);

  // Discover devices and guarantee full teardown on unmount
  useEffect(() => {
    mountedRef.current = true;
    void refreshDevices();

    return () => {
      mountedRef.current = false;
      activeRef.current = false;
      sessionLoggedRef.current = false;
      clearScheduledTick();
      sceneManagerRef.current.reset();
      if (qaAbortRef.current) {
        qaAbortRef.current.abort();
        qaAbortRef.current = null;
      }
      stopStreamTracks();
      recognitionStopRef.current();
      speechStopRef.current();
    };
  }, [clearScheduledTick, refreshDevices, stopStreamTracks]);

  const handleToggleVoiceGuidance = () => {
    const nextPaused = !voicePaused;
    setVoicePaused(nextPaused);
    voicePausedRef.current = nextPaused;
    if (nextPaused) {
      const msg = 'Voice guidance paused.';
      speechStopRef.current();
      setStatusAnnouncement(msg);
      onNotifyRef.current(msg);
      speechSpeakRef.current(msg, {key: 'status'});
    } else {
      const msg = 'Voice guidance resumed.';
      setStatusAnnouncement(msg);
      onNotifyRef.current(msg);
      speechSpeakRef.current(msg, {key: 'status'});
    }
  };

  const handleRepeatDescription = () => {
    if (currentScene?.summary) {
      const text = currentScene.visibilityNote
        ? `${currentScene.summary} Note: ${currentScene.visibilityNote}`
        : currentScene.summary;
      speech.speak(text, {key: 'live-scene'});
      setStatusAnnouncement('Repeating latest observation.');
    } else if (speech.lastSpokenText) {
      speech.repeat('live-scene');
    }
  };

  const handleMoreDetails = () => {
    if (!activeRef.current) return;
    setStatusAnnouncement('Fetching a more detailed description of the current view.');
    void runTick({force: true, detailOverride: 'detailed', speakOnLowConfidence: true});
  };

  const handleSwitchCamera = async () => {
    const nextFacing: FacingMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    facingModeRef.current = nextFacing;
    if (activeRef.current) {
      await startAssistance(nextFacing);
    } else {
      const label = nextFacing === 'environment' ? 'rear' : 'front';
      onNotifyRef.current(`Switched preferred camera to ${label}.`);
      speech.speak(`Switched to ${label} camera.`, {key: 'status'});
    }
  };

  const handleRetryNow = () => {
    setError(null);
    consecutiveErrorsRef.current = 0;
    pausedForErrorRef.current = false;
    if (activeRef.current) {
      void runTick({force: true, speakOnLowConfidence: true});
    } else {
      void startAssistance(facingModeRef.current);
    }
  };

  const handleCaptureToPhotoMode = () => {
    const video = videoRef.current;
    if (!video || !activeRef.current || video.readyState < 2 || !video.videoWidth) {
      onNotifyRef.current('Start Live Assistance first to capture a photo.', 'error');
      return;
    }

    const captured = captureCompressedFrame(video, {
      maxDimension: 1600,
      quality: 0.88,
    });
    if (!captured || captured.byteSize === 0) {
      onNotifyRef.current('Could not capture a photo from the video feed. Please try again.', 'error');
      return;
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const frame = {
      fileName: `live-capture-${timestamp}.jpg`,
      mimeType: 'image/jpeg',
      dataUrl: captured.dataUrl,
    };

    onRecordActivityRef.current('image', 'Captured photo from Live Scene Guide');
    stopAssistance({speak: false, silent: true});
    onCaptureToPhotoMode(frame);
  };

  const askVisionQuestion = useCallback(
    async (rawQuestion: string) => {
      const trimmed = rawQuestion.trim();
      if (!trimmed || qaInFlightRef.current) return;

      if (!latestFrameRef.current && !currentScene?.summary) {
        setQaError('Start Live Assistance or capture a scene first before asking a question.');
        return;
      }

      if (qaAbortRef.current) {
        qaAbortRef.current.abort();
      }
      const controller = new AbortController();
      qaAbortRef.current = controller;
      qaInFlightRef.current = true;
      setQaLoading(true);
      setQaError(null);
      setQaInput('');
      speechStopRef.current();

      try {
        // Grab a fresh frame if live camera is active so the answer matches right now
        let framePayload = latestFrameRef.current;
        if (activeRef.current && videoRef.current && videoRef.current.readyState >= 2) {
          const fresh = captureCompressedFrame(videoRef.current, {
            maxDimension: 640,
            quality: 0.7,
          });
          if (fresh && fresh.byteSize > 0 && fresh.byteSize <= MAX_LIVE_FRAME_BYTES) {
            framePayload = {dataUrl: fresh.dataUrl, mimeType: 'image/jpeg'};
            latestFrameRef.current = framePayload;
          }
        }

        const apiHistory = qaTurns.slice(-3).flatMap((turn) => [
          {role: 'user' as const, content: turn.question},
          {role: 'assistant' as const, content: turn.answer},
        ]);

        const response = await fetch('/api/vision-question', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          signal: controller.signal,
          body: JSON.stringify({
            question: trimmed,
            imageBase64: framePayload?.dataUrl,
            mimeType: framePayload?.mimeType,
            sceneSummary: currentScene?.summary || previousSummaryRef.current,
            recentObjects: recentObjectsRef.current,
            extractedText: extractedTextRef.current,
            history: apiHistory,
            simpleLanguage: true,
          }),
        });

        const data = await response.json().catch(() => ({}));
        if (!mountedRef.current || controller.signal.aborted) return;

        if (!response.ok) {
          throw new Error(
            typeof data.error === 'string' && data.error
              ? data.error
              : 'Could not answer your question right now.',
          );
        }

        const answer = typeof data.answer === 'string' ? data.answer.trim() : '';
        const uncertainty = typeof data.uncertainty === 'string' ? data.uncertainty.trim() : '';
        if (!answer) {
          throw new Error('No answer was returned. Please try asking again.');
        }

        const turn: VisionQaTurn = {question: trimmed, answer, uncertainty};
        setQaTurns((prev) => [turn, ...prev].slice(0, 6));
        onRecordActivityRef.current('assistant', 'Live scene voice question');

        if (!voicePausedRef.current) {
          const spoken = uncertainty ? `${answer} Note: ${uncertainty}` : answer;
          speechSpeakRef.current(spoken, {key: 'live-qa'});
        }
        setStatusAnnouncement(`Answer ready: ${answer}`);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        const msg = err instanceof Error ? err.message : 'Unable to answer your question right now.';
        setQaError(msg);
        onNotifyRef.current(msg, 'error');
      } finally {
        if (qaAbortRef.current === controller) {
          qaAbortRef.current = null;
        }
        qaInFlightRef.current = false;
        if (mountedRef.current) {
          setQaLoading(false);
        }
      }
    },
    [currentScene?.summary, qaTurns],
  );

  const handleVoiceQuestionToggle = () => {
    setVoiceListeningError(null);
    recognition.clearError();
    if (recognition.status === 'listening') {
      recognition.stop();
      return;
    }

    if (!latestFrameRef.current && !currentScene?.summary) {
      const msg = 'Start Live Assistance first so I can answer questions about what is visible.';
      setVoiceListeningError(msg);
      onNotifyRef.current(msg, 'error');
      return;
    }

    // Stop speech synthesis so microphone does not pick up app audio
    speech.stop();
    recognition.start({
      lang: 'en-US',
      continuous: false,
      onFinal: (transcript) => {
        if (transcript.trim()) {
          void askVisionQuestion(transcript);
        }
      },
    });
  };

  const handleCopy = async (text: string, label: string) => {
    const ok = await copyToClipboard(text);
    onNotifyRef.current(
      ok ? `${label} copied to clipboard.` : 'Could not copy to clipboard.',
      ok ? 'success' : 'error',
    );
  };

  const phaseLabel =
    samplingPhase === 'analyzing'
      ? 'Analyzing frame…'
      : samplingPhase === 'skipped'
        ? `Skipping unchanged frame (${skippedCount})`
        : samplingPhase === 'paused-bg'
          ? 'Paused while tab is hidden'
          : samplingPhase === 'error-paused'
            ? 'Paused after errors'
            : samplingPhase === 'ready'
              ? 'Ready'
              : 'Idle';

  const canAsk = Boolean(latestFrameRef.current || currentScene?.summary);
  const currentConfidence = currentScene ? confidenceMeta(currentScene.confidence) : null;
  const ConfidenceIcon = currentConfidence?.icon ?? Eye;

  return (
    <div className="space-y-4">
      {/* Screen reader status announcements */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusAnnouncement}
      </div>

      {/* Compact Onboarding Strip & Primary Action (keeps camera above the fold) */}
      <section aria-labelledby="live-onboarding-heading" className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2
              id="live-onboarding-heading"
              className="font-display text-base sm:text-lg font-bold text-[var(--ink)]"
            >
              Real-Time Voice-Guided Assistance
            </h2>
            <p className="mt-0.5 max-w-2xl text-xs sm:text-sm text-[var(--ink-muted)] leading-snug">
              Checks your surroundings using periodic still frames and reads aloud meaningful
              changes. Camera stays off until you start, and frames are never stored.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {liveStatus === 'idle' ? (
              <button
                type="button"
                onClick={() => void startAssistance(facingMode)}
                disabled={!isSecure || !hasMediaDevices}
                aria-pressed={false}
                className="glass-btn-primary inline-flex min-h-[52px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-[16px] px-6 py-2.5 text-sm sm:text-base font-bold disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="h-4.5 w-4.5" aria-hidden="true" />
                <span>Start Live Assistance</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => stopAssistance({speak: true})}
                aria-pressed={true}
                className="hc-border inline-flex min-h-[52px] w-full sm:w-auto items-center justify-center gap-2.5 rounded-[16px] border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-6 py-2.5 text-sm sm:text-base font-bold text-[var(--danger-soft-ink)] hover:brightness-95 transition-all whitespace-nowrap"
              >
                <CameraOff className="h-4.5 w-4.5" aria-hidden="true" />
                <span>Stop Assistance</span>
              </button>
            )}

            {canSwitchCamera && (
              <button
                type="button"
                onClick={() => void handleSwitchCamera()}
                disabled={liveStatus === 'starting'}
                aria-label={`Switch camera (currently ${facingMode === 'environment' ? 'rear' : 'front'})`}
                className="glass-btn-secondary inline-flex min-h-[52px] w-full sm:w-auto items-center justify-center gap-2 rounded-[16px] px-4 py-2.5 text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                <SwitchCamera className="h-4.5 w-4.5" aria-hidden="true" />
                <span>Switch ({facingMode === 'environment' ? 'Rear' : 'Front'})</span>
              </button>
            )}
          </div>
        </div>

        <VisionSafetyNotice compact />

        {/* Context / Support Warnings */}
        {(!isSecure || !hasMediaDevices) && (
          <StatusBanner
            tone="warning"
            title={
              !isSecure
                ? 'Secure connection required for live camera'
                : 'Camera API unavailable in this browser'
            }
          >
            {!isSecure
              ? 'Open ACCESSIFY over HTTPS or localhost to use Live Scene Guide, or switch to Photo Understanding.'
              : 'This browser does not support camera access. Use Chrome, Edge, or Safari, or switch to Photo Understanding.'}
          </StatusBanner>
        )}

        {error && (
          <StatusBanner
            tone="error"
            title={
              samplingPhase === 'error-paused'
                ? 'Live analysis paused due to errors'
                : 'Live scene error'
            }
            action={
              <button
                type="button"
                onClick={handleRetryNow}
                className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Retry Now</span>
              </button>
            }
          >
            {error}
          </StatusBanner>
        )}
      </section>

      {/* Main 12-col Live Workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Camera Stage + Controls + Settings */}
        <div className="lg:col-span-6 space-y-4">
          {/* Live Preview Stage */}
          <div className="space-y-2">
            <div className="hc-border relative overflow-hidden rounded-[22px] border border-white/15 bg-navy-stage aspect-[4/3] w-full flex items-center justify-center shadow-xl">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                aria-label="Live Scene Guide camera feed"
                className={`h-full w-full object-cover ${liveStatus === 'active' ? 'block' : 'hidden'}`}
              />

              {/* Single subtle active status badge */}
              {liveStatus === 'active' && (
                <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
                  <Camera className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Live · {facingMode === 'environment' ? 'Rear' : 'Front'}</span>
                </div>
              )}

              {liveStatus !== 'active' && (
                <div className="flex flex-col items-center justify-center p-6 text-center text-white">
                  {liveStatus === 'starting' ? (
                    <>
                      <Loader2 className="h-10 w-10 animate-spin text-indigo-300" aria-hidden="true" />
                      <p className="mt-3 font-display text-base font-semibold">
                        Requesting camera permission…
                      </p>
                      <p className="mt-1 text-xs text-slate-300 max-w-xs">
                        Allow camera access in your browser prompt to start voice guidance.
                      </p>
                    </>
                  ) : (
                    <>
                      <CameraOff className="h-10 w-10 text-indigo-300" aria-hidden="true" />
                      <p className="mt-3 font-display text-base font-semibold">
                        Live Scene Guide is off
                      </p>
                      <p className="mt-1.5 max-w-xs text-xs text-slate-300 leading-relaxed">
                        Select Start Live Assistance above when you are ready for periodic frame
                        analysis and spoken observations.
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>

            {liveStatus === 'active' && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  {samplingPhase === 'analyzing' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" />
                  )}
                  <span>{phaseLabel}</span>
                </span>
                {voicePaused && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--warning-ink)]">
                    <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Voice paused</span>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Secondary Voice-First Control Grid */}
          <div
            role="group"
            aria-label="Live Scene Guide controls"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
          >
            <button
              type="button"
              onClick={handleCaptureToPhotoMode}
              disabled={liveStatus !== 'active'}
              className="glass-btn-secondary inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold disabled:opacity-45"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Capture Photo</span>
            </button>

            <button
              type="button"
              onClick={handleMoreDetails}
              disabled={liveStatus !== 'active' || samplingPhase === 'analyzing'}
              className="glass-btn-secondary inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold disabled:opacity-45"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span>More Details</span>
            </button>

            <button
              type="button"
              onClick={handleRepeatDescription}
              disabled={!speech.supported || (!currentScene?.summary && !speech.lastSpokenText)}
              className="glass-btn-secondary inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold disabled:opacity-45"
            >
              <Repeat className="h-4 w-4" aria-hidden="true" />
              <span>Repeat Description</span>
            </button>

            <button
              type="button"
              onClick={handleToggleVoiceGuidance}
              aria-pressed={voicePaused}
              disabled={!speech.supported || liveStatus !== 'active'}
              className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold border transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                voicePaused && liveStatus === 'active'
                  ? 'border-[var(--warning)]/50 bg-[var(--warning-soft)] text-[var(--warning-ink)]'
                  : 'glass-btn-secondary'
              }`}
            >
              {voicePaused ? (
                <>
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  <span>Resume Voice Guidance</span>
                </>
              ) : (
                <>
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  <span>Pause Voice Guidance</span>
                </>
              )}
            </button>
          </div>

          {/* Adjustable Settings Card */}
          <section aria-labelledby="live-settings-heading" className="glass-panel rounded-[22px] p-4 sm:p-5 space-y-4">
            <h3
              id="live-settings-heading"
              className="font-display text-sm font-bold text-[var(--ink)]"
            >
              Live Guidance Settings
            </h3>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-muted)]" id="interval-label">
                Sampling interval (checks for meaningful changes)
              </p>
              <div
                role="group"
                aria-labelledby="interval-label"
                className="grid grid-cols-4 gap-1 rounded-[12px] bg-[var(--surface-subtle)] p-1 border border-[var(--border)] hc-border"
              >
                {INTERVAL_OPTIONS.map((ms) => {
                  const selected = intervalMs === ms;
                  return (
                    <button
                      key={ms}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setIntervalMs(ms)}
                      className={`min-h-[40px] rounded-[9px] text-sm font-semibold transition-colors ${
                        selected
                          ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm border border-[var(--border)] hc-border'
                          : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {ms / 1000}s
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-muted)]" id="detail-label">
                Description detail
              </p>
              <div
                role="group"
                aria-labelledby="detail-label"
                className="grid grid-cols-2 gap-1 rounded-[12px] bg-[var(--surface-subtle)] p-1 border border-[var(--border)] hc-border"
              >
                <button
                  type="button"
                  aria-pressed={detailLevel === 'brief'}
                  onClick={() => setDetailLevel('brief')}
                  className={`min-h-[40px] rounded-[9px] px-2 text-xs sm:text-sm font-semibold transition-colors ${
                    detailLevel === 'brief'
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm border border-[var(--border)] hc-border'
                      : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Brief (1 sentence)
                </button>
                <button
                  type="button"
                  aria-pressed={detailLevel === 'detailed'}
                  onClick={() => setDetailLevel('detailed')}
                  className={`min-h-[40px] rounded-[9px] px-2 text-xs sm:text-sm font-semibold transition-colors ${
                    detailLevel === 'detailed'
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm border border-[var(--border)] hc-border'
                      : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Detailed (up to 2)
                </button>
              </div>
            </div>

            <div className="border-t border-[var(--border)] pt-3 text-xs text-[var(--ink-muted)] space-y-1.5">
              <p className="flex items-center gap-2 font-medium text-[var(--ink)]">
                {speech.supported && !voicePaused ? (
                  <Volume2 className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 text-[var(--warning)]" aria-hidden="true" />
                )}
                <span>
                  Voice output:{' '}
                  {!speech.supported
                    ? 'Unsupported in this browser'
                    : voicePaused
                      ? 'Paused (visual summary still updates)'
                      : 'Active (speaks meaningful changes)'}
                </span>
              </p>
              {!speech.supported && (
                <p>
                  This browser does not support SpeechSynthesis. Live observations will appear as
                  text below.
                </p>
              )}
              {!recognition.isSupported && (
                <p>
                  Voice questions via microphone are not supported in this browser. Use the text
                  input to ask questions instead.
                </p>
              )}
              <p className="pt-1 text-[var(--ink-subtle)] leading-relaxed">{VISION_PRIVACY_NOTE}</p>
            </div>
          </section>
        </div>

        {/* Right: Current Summary + Q&A + Recent History */}
        <div className="lg:col-span-6 space-y-4">
          {/* Current Scene Summary */}
          <section
            aria-labelledby="current-scene-heading"
            className="glass-panel rounded-[22px] p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                id="current-scene-heading"
                className="font-display text-base font-bold text-[var(--ink)]"
              >
                Current Scene Summary
              </h3>
              {currentConfidence && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${currentConfidence.classes}`}
                >
                  <ConfidenceIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{currentConfidence.label}</span>
                </span>
              )}
            </div>

            {currentScene ? (
              <div className="space-y-4">
                <p className="text-base sm:text-lg font-medium text-[var(--ink)] leading-relaxed">
                  {currentScene.summary}
                </p>

                {currentScene.visibilityNote && (
                  <StatusBanner tone="warning" title="Visibility note">
                    {currentScene.visibilityNote}
                  </StatusBanner>
                )}

                {currentScene.newObservations.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-[var(--ink-muted)] mb-2">
                      Newly observed
                    </h4>
                    <ul className="space-y-1.5 text-sm text-[var(--ink)] list-disc list-inside">
                      {currentScene.newObservations.map((obs, idx) => (
                        <li key={`${obs}-${idx}`}>{obs}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {currentScene.objects.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-[var(--ink-muted)] mb-2">
                      Detected objects &amp; approximate positions
                    </h4>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {currentScene.objects.map((obj, idx) => (
                        <li
                          key={`${obj.name}-${idx}`}
                          className="hc-border rounded-[12px] bg-[var(--surface-subtle)]/55 px-3 py-2 text-xs text-[var(--ink)]"
                        >
                          <span className="font-semibold">{obj.name}</span>
                          {obj.position && (
                            <span className="text-[var(--ink-muted)]"> — {obj.position}</span>
                          )}
                          <span className="sr-only"> ({obj.confidence} confidence)</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {currentScene.textDetected && (
                  <div>
                    <h4 className="text-xs font-semibold text-[var(--ink-muted)] mb-1.5">
                      Visible text detected (OCR)
                    </h4>
                    <pre className="hc-border rounded-[12px] bg-[var(--surface-subtle)]/55 p-3 text-xs sm:text-sm font-mono-num whitespace-pre-wrap text-[var(--ink)] overflow-x-auto">
                      {currentScene.textDetected}
                    </pre>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleRepeatDescription}
                    disabled={!speech.supported}
                    className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Listen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(currentScene.summary, 'Scene summary')}
                    className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Summary</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-5 text-center space-y-1.5">
                <Eye className="h-7 w-7 mx-auto text-[var(--ink-subtle)]" aria-hidden="true" />
                <p className="text-sm font-semibold text-[var(--ink)]">
                  No observations yet
                </p>
                <p className="mx-auto max-w-sm text-xs text-[var(--ink-muted)] leading-relaxed">
                  Select Start Live Assistance to receive spoken descriptions of your surroundings,
                  objects, and visible text.
                </p>
              </div>
            )}
          </section>

          {/* Ask a Question (Voice or Text) */}
          <section
            aria-labelledby="live-qa-heading"
            className="glass-panel rounded-[22px] p-5 space-y-3.5"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <h3
                  id="live-qa-heading"
                  className="font-display text-base font-bold text-[var(--ink)]"
                >
                  Ask a Question
                </h3>
              </div>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
                Ask by voice or text about visible objects, text, or layout. Your question and
                current frame are sent only when you submit.
              </p>
            </div>

            <div className="space-y-3">
              {recognition.status === 'listening' && (
                <p
                  aria-live="polite"
                  className="text-xs font-semibold text-[var(--danger-soft-ink)] bg-[var(--danger-soft)] border border-[var(--danger)]/40 rounded-[10px] px-3 py-1.5"
                >
                  {recognition.interimText
                    ? `Listening — heard: “${recognition.interimText}”`
                    : 'Listening… Tap microphone to stop.'}
                </p>
              )}

              {recognition.status !== 'listening' && recognition.interimText && (
                <p
                  aria-live="polite"
                  className="hc-border rounded-[10px] bg-[var(--surface-subtle)]/55 px-3 py-1.5 text-xs text-[var(--ink)] italic"
                >
                  Heard: &ldquo;{recognition.interimText}&rdquo;
                </p>
              )}

              {(recognition.error || voiceListeningError) && (
                <StatusBanner tone="warning" title="Voice input notice">
                  {voiceListeningError || recognition.error}
                </StatusBanner>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void askVisionQuestion(qaInput);
                }}
                className="flex items-center gap-2"
              >
                <label htmlFor="live-qa-input" className="sr-only">
                  Ask a question about the current scene
                </label>
                <input
                  id="live-qa-input"
                  type="text"
                  value={qaInput}
                  onChange={(e) => setQaInput(e.target.value)}
                  disabled={qaLoading}
                  placeholder="e.g., What color is the bottle on the left?"
                  className="glass-input flex-1 min-w-0 min-h-[44px] rounded-[14px] px-3.5 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={handleVoiceQuestionToggle}
                  disabled={!recognition.isSupported || qaLoading}
                  aria-pressed={recognition.status === 'listening'}
                  aria-label={
                    recognition.status === 'listening'
                      ? 'Listening… Tap to stop voice question'
                      : 'Ask a question by voice'
                  }
                  title={
                    recognition.status === 'listening'
                      ? 'Listening… Tap to stop'
                      : 'Ask a question by voice'
                  }
                  className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[14px] transition-colors disabled:opacity-45 ${
                    recognition.status === 'listening'
                      ? 'hc-border border-2 border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger-soft-ink)]'
                      : 'glass-btn-secondary'
                  }`}
                >
                  {recognition.status === 'listening' ? (
                    <MicOff className="h-4.5 w-4.5" aria-hidden="true" />
                  ) : (
                    <Mic className="h-4.5 w-4.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="submit"
                  disabled={qaLoading || !qaInput.trim() || !canAsk}
                  className="glass-btn-secondary inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold disabled:opacity-45 whitespace-nowrap"
                >
                  {qaLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span className="hidden sm:inline">Asking…</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span className="hidden sm:inline">Ask</span>
                    </>
                  )}
                </button>
              </form>

              {qaError && (
                <StatusBanner tone="error" title="Question could not be answered">
                  {qaError}
                </StatusBanner>
              )}

              {qaTurns.length > 0 && (
                <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] pt-1" aria-live="polite">
                  {qaTurns.map((turn, idx) => (
                    <article
                      key={`${turn.question}-${idx}`}
                      className="py-3.5 space-y-2.5"
                    >
                      <p className="text-xs font-semibold text-[var(--ink-muted)]">
                        Q: {turn.question}
                      </p>
                      <p className="text-sm text-[var(--ink)] leading-relaxed">{turn.answer}</p>
                      {turn.uncertainty && (
                        <StatusBanner tone="warning" title="Uncertainty note">
                          {turn.uncertainty}
                        </StatusBanner>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!speech.supported}
                          onClick={() =>
                            speech.speak(
                              turn.uncertainty
                                ? `${turn.answer} Note: ${turn.uncertainty}`
                                : turn.answer,
                              {key: `qa-${idx}`},
                            )
                          }
                          className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                        >
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Listen</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            speech.speak(
                              turn.uncertainty
                                ? `${turn.answer} Note: ${turn.uncertainty}`
                                : turn.answer,
                              {key: `qa-${idx}`},
                            )
                          }
                          disabled={!speech.supported}
                          className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                        >
                          <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Repeat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopy(turn.answer, 'Answer')}
                          className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy</span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Recent Scene Observations (in-memory only, zero images stored) */}
          <section
            aria-labelledby="recent-observations-heading"
            className="glass-panel rounded-[22px] p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="recent-observations-heading"
                className="font-display text-base font-bold text-[var(--ink)]"
              >
                Recent Scene Observations
              </h3>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setHistory([]);
                    onNotifyRef.current('Scene observation log cleared.');
                  }}
                  className="glass-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] px-3 py-1.5 text-xs font-semibold"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              )}
            </div>
            <p className="text-xs text-[var(--ink-muted)]">
              Text summaries stay in temporary session memory only. No camera images are saved.
            </p>
            {history.length === 0 ? (
              <p className="text-xs text-[var(--ink-subtle)] py-1">
                Meaningful scene updates will appear here while Live Assistance is running.
              </p>
            ) : (
              <ol className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                {history.map((item) => {
                  const meta = confidenceMeta(item.confidence);
                  return (
                    <li
                      key={item.id}
                      className="py-3 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono-num font-semibold text-[var(--ink-muted)]">
                          {item.timestamp}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.classes}`}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <p className="text-sm text-[var(--ink)] leading-relaxed">{item.summary}</p>
                      {item.visibilityNote && (
                        <p className="text-xs text-[var(--warning-ink)]">
                          Visibility: {item.visibilityNote}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
