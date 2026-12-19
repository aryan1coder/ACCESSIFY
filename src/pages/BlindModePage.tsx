import {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Camera,
  CameraOff,
  FileText,
  GitCompare,
  Globe,
  LayoutGrid,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Package,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Search,
  Send,
  Settings,
  SwitchCamera,
  VolumeX,
} from 'lucide-react';
import {StatusBanner, VisionSafetyNotice} from '../components/GlassUI';
import {ConversationMemoryPanel} from '../components/features/ConversationMemoryPanel';
import {DocumentExplainerPanel} from '../components/features/DocumentExplainerPanel';
import {FindObjectPanel} from '../components/features/FindObjectPanel';
import {PersonalAlertsPanel} from '../components/features/PersonalAlertsPanel';
import {SavedObjectsPanel} from '../components/features/SavedObjectsPanel';
import {WhatsChangedPanel} from '../components/features/WhatsChangedPanel';
import {useAccessibility} from '../context/AccessibilityContext';
import {useHapticFeedback} from '../hooks/useHapticFeedback';
import {useSpeechRecognition} from '../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../hooks/useSpeechSynthesis';
import {
  attachStreamToVideo,
  detectMultipleCameras,
  queryCameraPermission,
  requestCameraStream,
  stopMediaStream,
  type CameraFacingMode,
  type CameraPermissionState,
} from '../utils/cameraLifecycle';
import {
  CameraSceneRequestManager,
  parseRetryAfterMsClient,
} from '../utils/cameraRequestOptimizer';
import {
  captureCompressedFrame,
  formatSceneTimestamp,
  isLikelyDuplicateDescription,
} from '../utils/visionHelpers';
import {
  createInitialVoiceSnapshot,
  extractCommandAfterWakeWord,
  getWakeConfirmationText,
  isCaptureCommandMatch,
  isWakeWordMatch,
  transitionVoiceMachine,
  type ListeningMode,
  type VoiceMachineSnapshot,
} from '../utils/voiceStateMachine';
import type {LiveSceneResult, PageId} from '../types';

interface BlindModePageProps {
  onNavigate: (page: PageId) => void;
}

type BlindTab =
  | 'live'
  | 'find-object'
  | 'saved-objects'
  | 'whats-changed'
  | 'document-explainer'
  | 'conversation-memory'
  | 'alerts';

interface ConversationTurn {
  id: string;
  speaker: 'user' | 'assistant' | 'scene';
  text: string;
  timestamp: string;
}

const SAMPLE_INTERVAL_MS = 4500;
const MIN_FRAME_DIFF = 7;
const HOLD_TO_CAPTURE_MS = 3500;
const HOLD_TICK_MS = 50;
const MAX_TRANSCRIPT_TURNS = 12;

const OBSTACLE_KEYWORDS =
  /\b(obstacle|stairs|step|curb|pole|chair|table|box|door|wall|barrier|blocking|blocked|hazard|vehicle|car|bike|सीढ़ी|खंबा|कुर्सी|मेज़|बाधा|दीवार|वाहन|गाड़ी)\b/i;

export function BlindModePage({onNavigate}: BlindModePageProps) {
  const {preferences, updatePreferences, announce} = useAccessibility();
  const lang = preferences.language ?? 'en';
  const isHindi = lang === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-IN';

  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);
  const stt = useSpeechRecognition();

  // Blind Mode section switcher
  const [blindTab, setBlindTab] = useState<BlindTab>('live');
  const [searchObjectId, setSearchObjectId] = useState<string | null>(null);

  // Camera state
  const [isActive, setIsActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [permissionState, setPermissionState] = useState<CameraPermissionState>('prompt');
  const [facingMode, setFacingMode] = useState<CameraFacingMode>('environment');
  const [canSwitchCamera, setCanSwitchCamera] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(pointer: coarse)').matches;
  });
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Auto-narration & capture state
  const [isAutoNarrationPaused, setIsAutoNarrationPaused] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);

  // Voice conversation state machine
  const [voiceMachine, setVoiceMachine] = useState<VoiceMachineSnapshot>(createInitialVoiceSnapshot);
  const [handsFreeEnabled, setHandsFreeEnabled] = useState(true);
  const [speechBlocked, setSpeechBlocked] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  // Conversation transcript & typed fallback
  const [transcript, setTranscript] = useState<ConversationTurn[]>([]);
  const [typedQuestion, setTypedQuestion] = useState('');
  const [lastSpokenText, setLastSpokenText] = useState('');
  const [statusText, setStatusText] = useState<string>(() =>
    isHindi
      ? 'ACCESSIFY ब्लाइंड मोड तैयार है। लाइव कैमरा और "Hello" वॉइस सहायता शुरू करने के लिए नीचे टैप करें।'
      : 'ACCESSIFY Blind Mode is ready. Tap below to start full-screen camera and "Hello" voice assistance.',
  );

  // Refs for race-free async orchestration & clean teardown
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraStartingRef = useRef(false);
  const facingModeRef = useRef<CameraFacingMode>('environment');
  const isActiveRef = useRef(false);
  const isPausedRef = useRef(false);
  const mountedRef = useRef(true);

  const intervalRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdTickRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);
  const qaAbortRef = useRef<AbortController | null>(null);
  const ttsFallbackTimerRef = useRef<number | null>(null);
  const wakeInterimTimerRef = useRef<number | null>(null);
  const resumeListenTimerRef = useRef<number | null>(null);

  const sceneManagerRef = useRef<CameraSceneRequestManager<LiveSceneResult>>(
    new CameraSceneRequestManager<LiveSceneResult>({
      minFrameDiff: MIN_FRAME_DIFF,
      minIntervalMs: 2500,
      cacheTtlMs: 5000,
    }),
  );
  const lastSpokenSummaryRef = useRef<string>('');
  const recentObjectsRef = useRef<string[]>([]);
  const extractedTextRef = useRef<string>('');
  const inFlightQaRef = useRef(false);
  const handsFreeRef = useRef(true);
  const greetedRef = useRef(false);
  const wakeCooldownRef = useRef(0);
  const voiceMachineRef = useRef<VoiceMachineSnapshot>(createInitialVoiceSnapshot());

  // Latest function refs so async callbacks never read stale closures
  const startVoiceSessionRef = useRef<(mode: ListeningMode) => void>(() => {});
  const askVisionQuestionRef = useRef<(q: string) => Promise<void>>(async () => {});
  const captureAndAnalyzeRef = useRef<() => Promise<void>>(async () => {});
  const analyzeFrameRef = useRef<(force?: boolean) => Promise<void>>(async () => {});

  const updateVoiceMachine = useCallback(
    (event: Parameters<typeof transitionVoiceMachine>[1]) => {
      const next = transitionVoiceMachine(voiceMachineRef.current, event);
      voiceMachineRef.current = next;
      if (mountedRef.current) {
        setVoiceMachine(next);
      }
      return next;
    },
    [],
  );

  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  useEffect(() => {
    isPausedRef.current = isAutoNarrationPaused;
  }, [isAutoNarrationPaused]);

  useEffect(() => {
    handsFreeRef.current = handsFreeEnabled;
  }, [handsFreeEnabled]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  const appendTurn = useCallback((speaker: ConversationTurn['speaker'], text: string) => {
    const cleaned = text.trim();
    if (!cleaned || !mountedRef.current) return;
    setTranscript((prev) =>
      [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          speaker,
          text: cleaned,
          timestamp: formatSceneTimestamp(),
        },
      ].slice(-MAX_TRANSCRIPT_TURNS),
    );
  }, []);

  const clearHoldTimers = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdTickRef.current !== null) {
      window.clearInterval(holdTickRef.current);
      holdTickRef.current = null;
    }
    if (mountedRef.current) {
      setIsHolding(false);
      setHoldProgress(0);
    }
  }, []);

  const clearVoiceTimers = useCallback(() => {
    if (ttsFallbackTimerRef.current !== null) {
      window.clearTimeout(ttsFallbackTimerRef.current);
      ttsFallbackTimerRef.current = null;
    }
    if (wakeInterimTimerRef.current !== null) {
      window.clearTimeout(wakeInterimTimerRef.current);
      wakeInterimTimerRef.current = null;
    }
    if (resumeListenTimerRef.current !== null) {
      window.clearTimeout(resumeListenTimerRef.current);
      resumeListenTimerRef.current = null;
    }
  }, []);

  // Speak safely while preventing STT/TTS feedback loops and guarding against dropped onEnd events
  const speakSafely = useCallback(
    (
      text: string,
      options?: {
        key?: string;
        afterSpeak?: 'resume-wake' | 'listen-command' | 'none';
        recordInTranscript?: boolean;
      },
    ) => {
      const cleaned = text.trim();
      if (!cleaned) return;

      clearVoiceTimers();
      // Always stop recognition before speaking so the microphone never picks up TTS output
      stt.stop();
      updateVoiceMachine({type: 'BEGIN_SPEAKING'});

      setLastSpokenText(cleaned);
      setStatusText(cleaned);
      announce(cleaned);

      if (options?.recordInTranscript) {
        appendTurn('assistant', cleaned);
      }

      const afterSpeak = options?.afterSpeak ?? 'resume-wake';
      let completed = false;

      const handleSpeechComplete = () => {
        if (completed) return;
        completed = true;
        if (ttsFallbackTimerRef.current !== null) {
          window.clearTimeout(ttsFallbackTimerRef.current);
          ttsFallbackTimerRef.current = null;
        }
        if (!mountedRef.current) return;

        const shouldResume =
          afterSpeak === 'listen-command' ||
          (afterSpeak === 'resume-wake' && handsFreeRef.current && stt.isSupported);
        const nextMode: ListeningMode = afterSpeak === 'listen-command' ? 'command' : 'wake';

        updateVoiceMachine({
          type: 'SPEAKING_ENDED',
          resumeListening: shouldResume && isActiveRef.current,
          nextMode,
        });

        if (shouldResume && (isActiveRef.current || afterSpeak === 'listen-command')) {
          // Short echo-drain pause before reopening the microphone
          resumeListenTimerRef.current = window.setTimeout(() => {
            if (!mountedRef.current) return;
            if (afterSpeak === 'listen-command' || (handsFreeRef.current && isActiveRef.current)) {
              startVoiceSessionRef.current(nextMode);
            }
          }, 260);
        }
      };

      if (!tts.supported) {
        handleSpeechComplete();
        return;
      }

      // Safety timer in case Chromium drops SpeechSynthesisUtterance.onend
      const maxWaitMs = Math.min(20000, Math.max(3500, cleaned.length * 100 + 2000));
      ttsFallbackTimerRef.current = window.setTimeout(handleSpeechComplete, maxWaitMs);

      tts.speak(cleaned, {
        lang: speechLang,
        key: options?.key ?? 'blind-voice',
        onEnd: handleSpeechComplete,
        onError: (errMsg) => {
          if (errMsg.toLowerCase().includes('autoplay') || errMsg.toLowerCase().includes('blocked')) {
            setSpeechBlocked(true);
          }
          handleSpeechComplete();
        },
      });
    },
    [announce, appendTurn, clearVoiceTimers, speechLang, stt, tts, updateVoiceMachine],
  );

  // Passive permission & camera enumeration check (does not open camera on mount)
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    void (async () => {
      const perm = await queryCameraPermission(
        typeof navigator !== 'undefined' ? navigator.permissions : undefined,
      );
      if (!cancelled && mountedRef.current) {
        setPermissionState(perm);
      }
      const isCoarse =
        typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
      const multi = await detectMultipleCameras(
        typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined,
        isCoarse,
      );
      if (!cancelled && mountedRef.current) {
        setCanSwitchCamera(multi);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Gentle one-time welcome announcement (gracefully handles browser autoplay block)
  useEffect(() => {
    if (greetedRef.current || preferences.voiceFeedbackEnabled === false) return;
    greetedRef.current = true;
    const greeting = isHindi
      ? 'ACCESSIFY ब्लाइंड मोड में आपका स्वागत है। लाइव कैमरा और वॉइस सहायता शुरू करने के लिए स्क्रीन पर टैप करें।'
      : 'Welcome to ACCESSIFY Blind Mode. Tap the screen to start full-screen camera and voice assistance.';
    tts.speak(greeting, {
      lang: speechLang,
      key: 'blind-welcome',
      onError: () => {
        if (mountedRef.current) {
          setSpeechBlocked(true);
        }
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopEverything = useCallback(() => {
    clearHoldTimers();
    clearVoiceTimers();
    cameraStartingRef.current = false;
    isActiveRef.current = false;

    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    sceneManagerRef.current.reset();
    if (qaAbortRef.current) {
      qaAbortRef.current.abort();
      qaAbortRef.current = null;
    }

    inFlightQaRef.current = false;
    lastSpokenSummaryRef.current = '';

    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;

    stt.stop();
    tts.stop();
    haptic.stop();
    updateVoiceMachine({type: 'STOP'});

    if (mountedRef.current) {
      setIsActive(false);
      setCameraStatus('idle');
      setCameraError(null);
      setVoiceError(null);
      setIsAutoNarrationPaused(false);
      setIsAnalyzing(false);
      setIsCapturing(false);
      setStatusText(
        isHindi
          ? 'लाइव कैमरा बंद है। दोबारा शुरू करने के लिए नीचे टैप करें।'
          : 'Live camera stopped. Tap below to begin again.',
      );
    }
  }, [clearHoldTimers, clearVoiceTimers, haptic, isHindi, stt, tts, updateVoiceMachine]);

  // Guaranteed full hardware/listener teardown on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      isActiveRef.current = false;
      clearHoldTimers();
      clearVoiceTimers();
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      sceneManagerRef.current.reset();
      if (qaAbortRef.current) {
        qaAbortRef.current.abort();
        qaAbortRef.current = null;
      }
      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;
      stt.stop();
      tts.stop();
      haptic.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-attach stream cleanly if video element remounts or state switches to active
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream || !isActive || cameraStatus !== 'active') return;
    if (video.srcObject !== stream || video.paused) {
      void attachStreamToVideo(video, stream).then((res) => {
        if (!res.ok && mountedRef.current && streamRef.current === stream) {
          setCameraStatus('error');
          setCameraError(
            isHindi
              ? 'कैमरा प्रीव्यू दिखाई नहीं दे रहा है। कृपया Retry Camera दबाएँ।'
              : res.errorMessage || 'Camera preview failed to start. Tap Retry Camera.',
          );
        }
      });
    }
  }, [cameraStatus, isActive, isHindi]);

  // Start / manage SpeechRecognition strictly via the explicit state machine
  const startVoiceSession = useCallback(
    (mode: ListeningMode) => {
      if (!stt.isSupported) {
        setVoiceError(
          isHindi
            ? 'इस ब्राउज़र में वॉइस पहचान उपलब्ध नहीं है। आप नीचे टाइप करके प्रश्न पूछ सकते हैं।'
            : 'Voice recognition is not supported in this browser. You can type your question below instead.',
        );
        updateVoiceMachine({type: 'STOP'});
        return;
      }

      const currentState = voiceMachineRef.current.state;
      if (currentState === 'PROCESSING' || currentState === 'SPEAKING') {
        return;
      }
      if (
        (currentState === 'INITIALIZING' || currentState === 'LISTENING') &&
        voiceMachineRef.current.listeningMode === mode
      ) {
        // Avoid duplicate concurrent recognition sessions for the same mode
        return;
      }

      clearVoiceTimers();
      setVoiceError(null);
      updateVoiceMachine({type: 'REQUEST_START', mode});

      const handleWakeTriggered = (rawTranscript: string) => {
        const now = Date.now();
        if (now - wakeCooldownRef.current < 1400) return;
        wakeCooldownRef.current = now;

        if (wakeInterimTimerRef.current !== null) {
          window.clearTimeout(wakeInterimTimerRef.current);
          wakeInterimTimerRef.current = null;
        }

        haptic.trigger('wakeWordDetected');
        const inlineQuestion = extractCommandAfterWakeWord(rawTranscript);

        if (inlineQuestion) {
          stt.stop();
          updateVoiceMachine({type: 'TRANSCRIPT_CAPTURED'});
          appendTurn('user', rawTranscript);
          void askVisionQuestionRef.current(inlineQuestion);
          return;
        }

        // Standalone "Hello" -> confirm aloud, then open command listening
        const confirmation = getWakeConfirmationText(lang);
        appendTurn('user', rawTranscript);
        speakSafely(confirmation, {
          key: 'blind-wake-confirm',
          afterSpeak: 'listen-command',
          recordInTranscript: true,
        });
      };

      stt.start({
        lang: speechLang,
        continuous: mode === 'wake',
        maxRestarts: mode === 'wake' ? 4 : 0,
        onStart: () => {
          if (!mountedRef.current) return;
          updateVoiceMachine({type: 'RECOGNITION_STARTED'});
          setStatusText(
            mode === 'command'
              ? isHindi
                ? 'सुन रहा हूँ… अपना प्रश्न पूछें।'
                : 'Listening… Ask your question now.'
              : isHindi
                ? '"Hello" या "Hey ACCESSIFY" बोलें…'
                : 'Listening for "Hello" or "Hey ACCESSIFY"…',
          );
        },
        onInterim: (interim) => {
          if (!mountedRef.current || mode !== 'wake') return;
          if (isCaptureCommandMatch(interim)) {
            if (wakeInterimTimerRef.current !== null) {
              window.clearTimeout(wakeInterimTimerRef.current);
            }
            wakeInterimTimerRef.current = window.setTimeout(() => {
              stt.stop();
              updateVoiceMachine({type: 'TRANSCRIPT_CAPTURED'});
              appendTurn('user', interim);
              void captureAndAnalyzeRef.current();
            }, 350);
            return;
          }

          if (isWakeWordMatch(interim)) {
            // Brief 420ms settle lets user finish "Hello, mere saamne kya hai?" if continuing in one breath
            if (wakeInterimTimerRef.current !== null) {
              window.clearTimeout(wakeInterimTimerRef.current);
            }
            wakeInterimTimerRef.current = window.setTimeout(() => {
              if (voiceMachineRef.current.state === 'LISTENING' && voiceMachineRef.current.listeningMode === 'wake') {
                handleWakeTriggered(interim);
              }
            }, 420);
          }
        },
        onFinal: (spoken) => {
          if (!mountedRef.current) return;
          if (wakeInterimTimerRef.current !== null) {
            window.clearTimeout(wakeInterimTimerRef.current);
            wakeInterimTimerRef.current = null;
          }

          if (mode === 'wake') {
            if (isCaptureCommandMatch(spoken)) {
              const now = Date.now();
              if (now - wakeCooldownRef.current < 1400) return;
              wakeCooldownRef.current = now;
              stt.stop();
              updateVoiceMachine({type: 'TRANSCRIPT_CAPTURED'});
              appendTurn('user', spoken);
              void captureAndAnalyzeRef.current();
              return;
            }
            if (isWakeWordMatch(spoken)) {
              handleWakeTriggered(spoken);
            }
            return;
          }

          // Command mode: captured user question
          stt.stop();
          const trimmed = spoken.trim();
          if (trimmed) {
            updateVoiceMachine({type: 'TRANSCRIPT_CAPTURED'});
            appendTurn('user', trimmed);
            void askVisionQuestionRef.current(trimmed);
          } else if (handsFreeRef.current && isActiveRef.current) {
            startVoiceSessionRef.current('wake');
          } else {
            updateVoiceMachine({type: 'STOP'});
          }
        },
        onError: (code, message) => {
          if (!mountedRef.current) return;
          const isFatal =
            code === 'not-allowed' ||
            code === 'service-not-allowed' ||
            code === 'audio-capture' ||
            code === 'bad-grammar' ||
            code === 'language-not-supported' ||
            code === 'start-failed';

          if (isFatal) {
            updateVoiceMachine({type: 'RECOGNITION_ERROR', fatal: true});
            setHandsFreeEnabled(false);
            handsFreeRef.current = false;
            const errMsg =
              message ||
              (isHindi
                ? 'माइक्रोफ़ोन एक्सेस नहीं मिल सका। कृपया ब्राउज़र सेटिंग्स जाँचें।'
                : 'Microphone access failed. Check browser permissions and try again.');
            setVoiceError(errMsg);
            setStatusText(errMsg);
            return;
          }

          if (code === 'network') {
            updateVoiceMachine({type: 'RECOGNITION_ERROR', fatal: true});
            setHandsFreeEnabled(false);
            handsFreeRef.current = false;
            setVoiceError(
              message ||
                (isHindi
                  ? 'वॉइस सेवा के लिए नेटवर्क उपलब्ध नहीं है।'
                  : 'Voice recognition network error. Tap Mic to retry.'),
            );
          }
        },
        onEnd: (willRestart) => {
          if (!mountedRef.current) return;
          const stateBefore = voiceMachineRef.current.state;
          if (stateBefore === 'PROCESSING' || stateBefore === 'SPEAKING' || stateBefore === 'IDLE') {
            return;
          }

          if (mode === 'command') {
            // Single-shot command ended without a final transcript -> return smoothly to wake mode if enabled
            if (handsFreeRef.current && isActiveRef.current) {
              updateVoiceMachine({type: 'STOP'});
              resumeListenTimerRef.current = window.setTimeout(() => {
                if (mountedRef.current && handsFreeRef.current && isActiveRef.current) {
                  startVoiceSessionRef.current('wake');
                }
              }, 250);
            } else {
              updateVoiceMachine({type: 'STOP'});
            }
            return;
          }

          const nextSnap = updateVoiceMachine({type: 'RECOGNITION_ENDED', canRestart: willRestart});
          if (nextSnap.state === 'IDLE' && handsFreeRef.current) {
            setStatusText(
              isHindi
                ? 'लंबे समय तक आवाज़ न मिलने से सुनना रुका है। फिर से "Hello" चालू करने के लिए Mic दबाएँ।'
                : 'Voice listening paused after silence. Tap Ask by Voice or Hands-Free to resume.',
            );
          }
        },
      });
    },
    [
      appendTurn,
      clearVoiceTimers,
      haptic,
      isHindi,
      lang,
      speakSafely,
      speechLang,
      stt,
      updateVoiceMachine,
    ],
  );

  useEffect(() => {
    startVoiceSessionRef.current = startVoiceSession;
  }, [startVoiceSession]);

  // Periodic live scene narration (skips automatically during active voice Q&A / speaking)
  const analyzeFrame = useCallback(
    async (force = false) => {
      const video = videoRef.current;
      if (
        !video ||
        !isActiveRef.current ||
        (!force && sceneManagerRef.current.isInFlight()) ||
        inFlightQaRef.current
      ) {
        return;
      }
      const vState = voiceMachineRef.current.state;
      if (
        !force &&
        (isPausedRef.current ||
          vState === 'PROCESSING' ||
          vState === 'SPEAKING' ||
          (vState === 'LISTENING' && voiceMachineRef.current.listeningMode === 'command'))
      ) {
        return;
      }

      const frame = captureCompressedFrame(video, {
        maxDimension: 640,
        quality: 0.65,
      });
      if (!frame || frame.byteSize === 0) return;

      const contextKey = `${force ? 'detailed' : 'brief'}|${lang}|${facingModeRef.current}`;

      try {
        const outcome = await sceneManagerRef.current.execute({
          signature: frame.signature,
          contextKey,
          force,
          abortPreviousOnForce: true,
          run: async (signal) => {
            setIsAnalyzing(true);
            const response = await fetch('/api/live-scene', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              signal,
              body: JSON.stringify({
                imageBase64: frame.dataUrl,
                mimeType: 'image/jpeg',
                previousSummary: force ? '' : lastSpokenSummaryRef.current || undefined,
                recentObjects: recentObjectsRef.current,
                detailLevel: force ? 'detailed' : 'brief',
                language: lang,
              }),
            });

            if (response.status === 429) {
              const errBody = (await response.json().catch(() => ({}))) as {retryAfter?: string};
              const retryMs = parseRetryAfterMsClient(
                response.headers.get('Retry-After') || errBody.retryAfter,
                12_000,
              );
              sceneManagerRef.current.notifyRateLimited(retryMs);
              throw new Error(`Server returned status 429`);
            }

            if (!response.ok) {
              throw new Error(`Server returned status ${response.status}`);
            }

            return (await response.json()) as LiveSceneResult;
          },
        });

        if (!mountedRef.current || !isActiveRef.current) return;
        if (
          outcome.status === 'skipped_in_flight' ||
          outcome.status === 'skipped_duplicate_frame' ||
          outcome.status === 'skipped_throttled' ||
          outcome.status === 'aborted'
        ) {
          return;
        }

        const data = outcome.result;
        recentObjectsRef.current = Array.isArray(data.objects)
          ? data.objects.map((o) => (o.position ? `${o.name} (${o.position})` : o.name)).slice(0, 10)
          : [];
        if (typeof data.textDetected === 'string') {
          extractedTextRef.current = data.textDetected;
        }

        const summary = (data.summary || '').trim();
        const isDuplicate =
          !force &&
          Boolean(lastSpokenSummaryRef.current) &&
          isLikelyDuplicateDescription(lastSpokenSummaryRef.current, summary);

        // Do not interrupt if user started asking a voice question while request was in flight
        if (
          voiceMachineRef.current.state === 'PROCESSING' ||
          voiceMachineRef.current.state === 'SPEAKING' ||
          inFlightQaRef.current
        ) {
          return;
        }

        if (summary && !outcome.fromCache && (force || (data.shouldSpeak && !isDuplicate))) {
          lastSpokenSummaryRef.current = summary;
          appendTurn('scene', summary);

          if (OBSTACLE_KEYWORDS.test(summary)) {
            haptic.trigger('obstacleDetected');
          } else if (data.objects && data.objects.length > 0) {
            haptic.trigger('objectDetected');
          } else {
            haptic.trigger('analysisComplete');
          }

          speakSafely(summary, {
            key: 'blind-scene',
            afterSpeak: 'resume-wake',
          });
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError' || !mountedRef.current) return;
        if (force) {
          haptic.trigger('error');
          const msg = isHindi
            ? 'दृश्य का विश्लेषण नहीं हो सका। कृपया पुनः प्रयास करें।'
            : 'Could not analyze the scene right now. Please try again.';
          speakSafely(msg, {key: 'blind-scene-err', afterSpeak: 'resume-wake', recordInTranscript: true});
        }
      } finally {
        if (mountedRef.current) {
          setIsAnalyzing(false);
        }
      }
    },
    [appendTurn, haptic, isHindi, lang, speakSafely],
  );

  useEffect(() => {
    analyzeFrameRef.current = analyzeFrame;
  }, [analyzeFrame]);

  // Capture high-detail photo from live camera & describe via /api/analyze-image
  const captureAndAnalyzePhoto = useCallback(async () => {
    if (!videoRef.current || inFlightQaRef.current || !isActiveRef.current) return;

    const frame = captureCompressedFrame(videoRef.current, {
      maxDimension: 1280,
      quality: 0.78,
    });
    if (!frame || frame.byteSize === 0) {
      const msg = isHindi
        ? 'कैमरा फ़्रेम अभी तैयार नहीं है। कृपया एक सेकंड प्रतीक्षा करें।'
        : 'Camera frame is not ready yet. Please wait a moment and try again.';
      speakSafely(msg, {key: 'blind-cap-wait', afterSpeak: 'resume-wake', recordInTranscript: true});
      return;
    }

    haptic.trigger('captureCompleted');
    stt.stop();
    updateVoiceMachine({type: 'TRANSCRIPT_CAPTURED'});
    inFlightQaRef.current = true;
    setIsCapturing(true);
    setStatusText(
      isHindi ? 'फोटो का विस्तार से विश्लेषण हो रहा है…' : 'Analyzing captured frame in detail…',
    );

    const controller = new AbortController();
    qaAbortRef.current = controller;

    try {
      const response = await fetch('/api/analyze-image', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: frame.dataUrl,
          mimeType: 'image/jpeg',
          fileName: 'blind-mode-capture.jpg',
          source: 'camera',
          language: lang,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Server returned status ${response.status}`);
      }
      if (!mountedRef.current || controller.signal.aborted) return;

      const desc = String(data.shortDescription || '').trim();
      const text = String(data.extractedText || '').trim();
      const obs = String(data.accessibilityObservations || '').trim();

      if (text) extractedTextRef.current = text;

      const spoken = [
        desc,
        text ? (isHindi ? `दिखाई दे रहा टेक्स्ट: ${text}.` : `Visible text: ${text}.`) : '',
        obs,
      ]
        .filter(Boolean)
        .join(' ');

      if (spoken) {
        lastSpokenSummaryRef.current = spoken;
        haptic.trigger('aiResponseReady');
        speakSafely(spoken, {
          key: 'blind-capture',
          afterSpeak: 'resume-wake',
          recordInTranscript: true,
        });
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError' || !mountedRef.current) return;
      haptic.trigger('error');
      const msg = isHindi
        ? 'फोटो का विश्लेषण नहीं हो सका। कृपया फिर से प्रयास करें।'
        : 'Could not analyze the captured frame right now. Please try again.';
      speakSafely(msg, {key: 'blind-cap-err', afterSpeak: 'resume-wake', recordInTranscript: true});
    } finally {
      if (qaAbortRef.current === controller) {
        qaAbortRef.current = null;
      }
      inFlightQaRef.current = false;
      if (mountedRef.current) {
        setIsCapturing(false);
      }
    }
  }, [haptic, isHindi, lang, speakSafely, stt, updateVoiceMachine]);

  useEffect(() => {
    captureAndAnalyzeRef.current = captureAndAnalyzePhoto;
  }, [captureAndAnalyzePhoto]);

  // Live conversational Q&A grounded in fresh camera frame
  const askVisionQuestion = useCallback(
    async (rawQuestion: string) => {
      const trimmed = rawQuestion.trim();
      if (!trimmed) return;

      sceneManagerRef.current.cancelAll();
      if (qaAbortRef.current) {
        qaAbortRef.current.abort();
      }
      const controller = new AbortController();
      qaAbortRef.current = controller;
      inFlightQaRef.current = true;

      updateVoiceMachine({type: 'TRANSCRIPT_CAPTURED'});
      setStatusText(
        isHindi ? 'कैमरे के दृश्य के आधार पर उत्तर तैयार हो रहा है…' : 'Analyzing camera view to answer…',
      );

      let frameDataUrl: string | undefined;
      if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
        const fresh = captureCompressedFrame(videoRef.current, {
          maxDimension: 800,
          quality: 0.72,
        });
        if (fresh && fresh.byteSize > 0 && fresh.byteSize <= 2 * 1024 * 1024) {
          frameDataUrl = fresh.dataUrl;
        }
      }

      if (!frameDataUrl && !lastSpokenSummaryRef.current) {
        inFlightQaRef.current = false;
        const needCamMsg = isHindi
          ? 'कृपया पहले कैमरा शुरू करें ताकि मैं देख सकूँ कि आपके सामने क्या है।'
          : 'Please start the camera first so I can see what is in front of you.';
        speakSafely(needCamMsg, {
          key: 'blind-need-cam',
          afterSpeak: 'none',
          recordInTranscript: true,
        });
        return;
      }

      const historyTurns = transcript
        .filter((t) => t.speaker === 'user' || t.speaker === 'assistant')
        .slice(-4)
        .map((t) => ({
          role: (t.speaker === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
          content: t.text,
        }));

      try {
        const response = await fetch('/api/vision-question', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          signal: controller.signal,
          body: JSON.stringify({
            question: trimmed,
            imageBase64: frameDataUrl,
            mimeType: frameDataUrl ? 'image/jpeg' : undefined,
            sceneSummary: lastSpokenSummaryRef.current || undefined,
            recentObjects: recentObjectsRef.current,
            extractedText: extractedTextRef.current,
            history: historyTurns,
            simpleLanguage: true,
            language: lang,
          }),
        });

        const data = (await response.json().catch(() => ({}))) as {
          answer?: string;
          uncertainty?: string;
          error?: string;
        };

        if (!response.ok) {
          throw new Error(data.error || `Server returned status ${response.status}`);
        }
        if (!mountedRef.current || controller.signal.aborted) return;

        const answer = String(data.answer || '').trim();
        const uncertainty = String(data.uncertainty || '').trim();
        const spoken = uncertainty ? `${answer} ${uncertainty}` : answer;

        if (!spoken) {
          throw new Error('Empty answer returned');
        }

        haptic.trigger('aiResponseReady');
        speakSafely(spoken, {
          key: 'blind-qa-answer',
          afterSpeak: 'resume-wake',
          recordInTranscript: true,
        });
      } catch (err) {
        if ((err as Error).name === 'AbortError' || !mountedRef.current) return;
        haptic.trigger('error');
        const msg = isHindi
          ? 'क्षमा करें, अभी आपके प्रश्न का उत्तर नहीं मिल सका। कृपया फिर से पूछें।'
          : 'Sorry, I could not answer that question right now. Please ask again.';
        speakSafely(msg, {
          key: 'blind-qa-error',
          afterSpeak: 'resume-wake',
          recordInTranscript: true,
        });
      } finally {
        if (qaAbortRef.current === controller) {
          qaAbortRef.current = null;
        }
        inFlightQaRef.current = false;
      }
    },
    [haptic, isHindi, lang, speakSafely, transcript, updateVoiceMachine],
  );

  useEffect(() => {
    askVisionQuestionRef.current = askVisionQuestion;
  }, [askVisionQuestion]);

  // Camera initialization + full-screen playback validation
  const startCamera = useCallback(
    async (requestedFacing: CameraFacingMode = facingModeRef.current) => {
      if (cameraStartingRef.current) return;
      cameraStartingRef.current = true;
      setSpeechBlocked(false);
      setCameraError(null);
      setCameraStatus('starting');
      setIsActive(true);
      isActiveRef.current = true;

      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }

      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;

      const initResult = await requestCameraStream({
        preferredFacing: requestedFacing,
      });

      if (!mountedRef.current) {
        if (initResult.ok) stopMediaStream(initResult.stream);
        cameraStartingRef.current = false;
        return;
      }

      if (!initResult.ok) {
        cameraStartingRef.current = false;
        setCameraStatus('error');
        if (initResult.code === 'PERMISSION_DENIED') {
          setPermissionState('denied');
        } else if (initResult.code === 'INSECURE_CONTEXT') {
          setPermissionState('insecure');
        } else if (initResult.code === 'UNSUPPORTED') {
          setPermissionState('unsupported');
        }
        const msg = isHindi ? initResult.messageHi : initResult.messageEn;
        setCameraError(msg);
        haptic.trigger('error');
        speakSafely(msg, {key: 'blind-cam-err', afterSpeak: 'none', recordInTranscript: true});
        return;
      }

      const stream = initResult.stream;
      streamRef.current = stream;
      setPermissionState('granted');

      for (const track of stream.getVideoTracks()) {
        track.onended = () => {
          if (mountedRef.current && streamRef.current === stream) {
            setCameraStatus('error');
            const discMsg = isHindi
              ? 'कैमरा कनेक्शन टूट गया है। कृपया Retry Camera दबाएँ।'
              : 'Camera feed disconnected. Tap Retry Camera to reconnect.';
            setCameraError(discMsg);
            speakSafely(discMsg, {key: 'blind-cam-disc', afterSpeak: 'none', recordInTranscript: true});
          }
        };
      }

      // Attach to always-mounted <video> element and verify live frames (prevents black screen)
      const attachResult = await attachStreamToVideo(videoRef.current, stream);
      cameraStartingRef.current = false;

      if (!mountedRef.current) {
        stopMediaStream(stream, videoRef.current);
        return;
      }

      if (!attachResult.ok) {
        stopMediaStream(stream, videoRef.current);
        streamRef.current = null;
        setCameraStatus('error');
        const msg = isHindi
          ? 'कैमरा प्रीव्यू काला दिखाई दे रहा है। कृपया Retry Camera दबाएँ।'
          : attachResult.errorMessage ||
            'Camera connected but preview failed to render. Tap Retry Camera.';
        setCameraError(msg);
        haptic.trigger('error');
        speakSafely(msg, {key: 'blind-black-err', afterSpeak: 'none', recordInTranscript: true});
        return;
      }

      sceneManagerRef.current.reset();
      lastSpokenSummaryRef.current = '';
      setCameraStatus('active');
      setIsAutoNarrationPaused(false);
      haptic.trigger('cameraStarted');

      // Refresh camera list now that permission has been granted (reveals rear/front labels)
      const isCoarse =
        typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
      void detectMultipleCameras(navigator.mediaDevices, isCoarse).then((multi) => {
        if (mountedRef.current) setCanSwitchCamera(multi);
      });

      const onboardMsg = isHindi
        ? stt.isSupported
          ? 'फुल-स्क्रीन कैमरा शुरू हो गया है। बात करने के लिए Hello बोलें या माइक्रोफ़ोन दबाएँ।'
          : 'फुल-स्क्रीन कैमरा शुरू हो गया है। आस-पास के दृश्य का वर्णन किया जा रहा है।'
        : stt.isSupported
          ? 'Full-screen camera active. Say Hello anytime or tap Ask by Voice to talk.'
          : 'Full-screen camera active. Periodic scene description is running.';

      speakSafely(onboardMsg, {
        key: 'blind-onboard',
        afterSpeak: stt.isSupported && handsFreeRef.current ? 'resume-wake' : 'none',
        recordInTranscript: true,
      });

      intervalRef.current = window.setInterval(() => {
        void analyzeFrameRef.current(false);
      }, SAMPLE_INTERVAL_MS);
    },
    [haptic, isHindi, speakSafely, stt.isSupported],
  );

  const handleSwitchCamera = async () => {
    const nextFacing: CameraFacingMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    facingModeRef.current = nextFacing;
    haptic.trigger('confirm');
    if (isActiveRef.current) {
      await startCamera(nextFacing);
    }
  };

  const handleManualVoiceButton = () => {
    if (!stt.isSupported) {
      const msg = isHindi
        ? 'इस ब्राउज़र में माइक्रोफ़ोन स्पीच पहचान उपलब्ध नहीं है। नीचे टाइप करके पूछें।'
        : 'Speech recognition is unavailable in this browser. Type your question below.';
      setVoiceError(msg);
      return;
    }

    if (voiceMachine.state === 'LISTENING' && voiceMachine.listeningMode === 'command') {
      stt.stop();
      if (handsFreeEnabled && isActive) {
        startVoiceSession('wake');
      } else {
        updateVoiceMachine({type: 'STOP'});
      }
      return;
    }

    haptic.trigger('voiceStarted');
    tts.stop();
    clearVoiceTimers();
    startVoiceSession('command');
  };

  const handleToggleHandsFree = () => {
    if (!stt.isSupported) return;
    const next = !handsFreeEnabled;
    setHandsFreeEnabled(next);
    handsFreeRef.current = next;
    haptic.trigger('confirm');

    if (next) {
      if (isActive && voiceMachine.state === 'IDLE') {
        startVoiceSession('wake');
      }
      announce(isHindi ? 'Hello सुनना चालू है।' : 'Hands-free Hello listening enabled.');
    } else {
      clearVoiceTimers();
      stt.stop();
      updateVoiceMachine({type: 'STOP'});
      announce(isHindi ? 'Hello सुनना बंद है।' : 'Hands-free Hello listening turned off.');
    }
  };

  const handleTogglePauseScene = () => {
    setIsAutoNarrationPaused((prev) => {
      const next = !prev;
      haptic.trigger('confirm');
      announce(
        next
          ? isHindi
            ? 'ऑटो दृश्य वर्णन रोका गया।'
            : 'Automatic scene narration paused.'
          : isHindi
            ? 'ऑटो दृश्य वर्णन चालू किया गया।'
            : 'Automatic scene narration resumed.',
      );
      return next;
    });
  };

  const handleRepeatLast = () => {
    if (!lastSpokenText) return;
    haptic.trigger('confirm');
    speakSafely(lastSpokenText, {key: 'blind-repeat', afterSpeak: 'resume-wake'});
  };

  const handleStopSpeaking = () => {
    clearVoiceTimers();
    tts.stop();
    const shouldResume = isActiveRef.current && handsFreeRef.current && stt.isSupported;
    updateVoiceMachine({
      type: 'SPEAKING_ENDED',
      resumeListening: shouldResume,
      nextMode: 'wake',
    });
    if (shouldResume) {
      resumeListenTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current && isActiveRef.current && handsFreeRef.current) {
          startVoiceSessionRef.current('wake');
        }
      }, 220);
    }
  };

  const toggleLanguage = () => {
    const nextLang = isHindi ? 'en' : 'hi';
    updatePreferences({language: nextLang});
    haptic.trigger('confirm');
    announce(nextLang === 'hi' ? 'भाषा हिन्दी में बदली गई।' : 'Language switched to English.');
  };

  // Keep speech recognition language synced if user toggles EN <-> HI while listening
  useEffect(() => {
    if (
      isActiveRef.current &&
      handsFreeRef.current &&
      voiceMachineRef.current.state === 'LISTENING'
    ) {
      const currentMode = voiceMachineRef.current.listeningMode;
      stt.stop();
      updateVoiceMachine({type: 'STOP'});
      const t = window.setTimeout(() => {
        if (mountedRef.current && isActiveRef.current && handsFreeRef.current) {
          startVoiceSessionRef.current(currentMode);
        }
      }, 180);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speechLang]);

  const handleViewportPointerDown = () => {
    if (!isActive || cameraStatus !== 'active' || isCapturing) return;
    clearHoldTimers();
    holdStartRef.current = Date.now();
    setIsHolding(true);
    setHoldProgress(0);
    holdTickRef.current = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - holdStartRef.current) / HOLD_TO_CAPTURE_MS) * 100));
      setHoldProgress(pct);
    }, HOLD_TICK_MS);
    holdTimerRef.current = window.setTimeout(() => {
      clearHoldTimers();
      void captureAndAnalyzePhoto();
    }, HOLD_TO_CAPTURE_MS);
  };

  const handleViewportPointerEnd = () => {
    if (holdTimerRef.current !== null || holdTickRef.current !== null) {
      clearHoldTimers();
    }
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = typedQuestion.trim();
    if (!q || inFlightQaRef.current) return;
    setTypedQuestion('');
    appendTurn('user', q);
    void askVisionQuestion(q);
  };

  const voiceLabel =
    voiceMachine.state === 'INITIALIZING'
      ? isHindi
        ? 'माइक्रोफ़ोन शुरू हो रहा है…'
        : 'Initializing mic…'
      : voiceMachine.state === 'LISTENING'
        ? voiceMachine.listeningMode === 'command'
          ? isHindi
            ? 'प्रश्न सुन रहा हूँ…'
            : 'Listening for question…'
          : isHindi
            ? '"Hello" सुन रहा हूँ…'
            : 'Listening for "Hello"…'
        : voiceMachine.state === 'PROCESSING'
          ? isHindi
            ? 'सोच रहा हूँ…'
            : 'Processing…'
          : voiceMachine.state === 'SPEAKING'
            ? isHindi
              ? 'बोल रहा हूँ…'
              : 'Speaking…'
            : isHindi
              ? 'वॉइस निष्क्रिय'
              : 'Voice idle';

  const cameraStatusLabel =
    cameraStatus === 'active'
      ? isHindi
        ? `कैमरा लाइव · ${facingMode === 'environment' ? 'पीछे' : 'आगे'}`
        : `Camera Live · ${facingMode === 'environment' ? 'Rear' : 'Front'}`
      : cameraStatus === 'starting'
        ? isHindi
          ? 'कैमरा शुरू हो रहा है…'
          : 'Starting Camera…'
        : cameraStatus === 'error'
          ? isHindi
            ? 'कैमरा त्रुटि'
            : 'Camera Error'
          : isHindi
            ? 'कैमरा बंद'
            : 'Camera Off';

  return (
    <div
      className={
        isActive
          ? 'fixed inset-0 z-30 h-[100dvh] w-full overflow-hidden bg-black text-white flex flex-col justify-between select-none'
          : 'ambient-bg min-h-[100dvh] text-[var(--ink)] flex flex-col'
      }
    >
      {/* Always-mounted full-screen video element so videoRef.current is never null when getUserMedia resolves */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        aria-label={isHindi ? 'ब्लाइंड मोड लाइव कैमरा दृश्य' : 'Blind Mode live camera preview'}
        onPointerDown={isActive ? handleViewportPointerDown : undefined}
        onPointerUp={isActive ? handleViewportPointerEnd : undefined}
        onPointerCancel={isActive ? handleViewportPointerEnd : undefined}
        className={
          isActive
            ? cameraStatus === 'active'
              ? 'absolute inset-0 z-0 h-full w-full object-cover opacity-100 touch-none'
              : 'pointer-events-none absolute inset-0 z-0 h-full w-full object-cover opacity-0'
            : 'pointer-events-none fixed inset-0 -z-10 h-px w-px opacity-0'
        }
      />

      {/* Screen-reader live region */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {statusText}
      </div>

      {!isActive ? (
        <>
          {/* Launch Screen Top Bar */}
          <header className="glass-nav sticky top-0 z-30 border-b border-[var(--border)] px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                stopEverything();
                onNavigate('profiles');
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] px-3 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden={true} />
              <span>{isHindi ? 'वापस' : 'Back'}</span>
            </button>

            <h1 className="font-display text-base sm:text-lg font-bold text-[var(--ink)] truncate">
              {isHindi ? 'ब्लाइंड मोड' : 'Blind Mode'}
            </h1>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleLanguage}
                aria-label={isHindi ? 'Switch language to English' : 'भाषा हिन्दी में बदलें'}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs sm:text-sm font-semibold text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
              >
                <Globe className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'EN' : 'हिन्दी'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  stopEverything();
                  onNavigate('settings');
                }}
                aria-label={isHindi ? 'सेटिंग्स' : 'Settings'}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
              >
                <Settings className="h-5 w-5" aria-hidden={true} />
              </button>
            </div>
          </header>

          {/* Launch Screen Main Content */}
          <main id="main-content" tabIndex={-1} className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-5 sm:px-6 focus:outline-none">
            {/* 7-Section Accessible Blind Mode Switcher */}
            <nav
              aria-label={isHindi ? 'ब्लाइंड मोड उपकरण' : 'Blind Mode sections'}
              className="flex flex-wrap gap-2 rounded-[18px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1.5"
            >
              {(
                [
                  {id: 'live' as const, label: isHindi ? 'लाइव सहायता' : 'Live Assistance', icon: Camera},
                  {id: 'find-object' as const, label: isHindi ? 'मेरी वस्तु खोजें' : 'Find My Object', icon: Search},
                  {id: 'saved-objects' as const, label: isHindi ? 'मेरी सहेजी गई वस्तुएँ' : 'My Saved Objects', icon: Package},
                  {id: 'whats-changed' as const, label: isHindi ? 'क्या बदला है?' : "What's Changed?", icon: GitCompare},
                  {id: 'document-explainer' as const, label: isHindi ? 'दस्तावेज़ व्याख्या' : 'Document Explainer', icon: FileText},
                  {id: 'conversation-memory' as const, label: isHindi ? 'संवाद स्मृति' : 'Conversation Memory', icon: MessageSquare},
                  {id: 'alerts' as const, label: isHindi ? 'व्यक्तिगत अलर्ट' : 'Personal Alerts', icon: Bell},
                ]
              ).map((tab) => {
                const Icon = tab.icon;
                const selected = blindTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-current={selected ? 'page' : undefined}
                    onClick={() => {
                      if (isActiveRef.current) stopEverything();
                      haptic.trigger('confirm');
                      setBlindTab(tab.id);
                      announce(tab.label);
                    }}
                    className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] px-3.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                      selected
                        ? 'hc-primary bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {blindTab === 'live' && (
              <>
                <VisionSafetyNotice compact />

                {speechBlocked && (
                  <StatusBanner tone="info" role="status">
                    {isHindi
                      ? 'ब्राउज़र ने ऑटो-ऑडियो रोका है। नीचे स्टार्ट बटन पर टैप करते ही आवाज़ और कैमरा दोनों शुरू हो जाएंगे।'
                      : 'Browser autoplay paused spoken greeting. Tap Start below to enable voice playback and live camera.'}
                  </StatusBanner>
                )}

                {!stt.isSupported && (
                  <StatusBanner tone="warning" role="status">
                    {isHindi
                      ? 'इस ब्राउज़र में "Hello" वॉइस पहचान उपलब्ध नहीं है। आप कैमरा शुरू करके लिखकर प्रश्न पूछ सकते हैं।'
                      : 'Built-in browser speech recognition is unavailable here. You can still use the full-screen camera and type questions.'}
                  </StatusBanner>
                )}

                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="glass-btn-primary hc-primary flex min-h-[50vh] w-full flex-1 flex-col items-center justify-center gap-5 rounded-[28px] p-8 text-center shadow-xl"
                >
                  <Camera className="h-16 w-16" aria-hidden={true} />
                  <span className="font-display text-2xl sm:text-3xl font-bold text-balance">
                    {isHindi
                      ? 'फुल-स्क्रीन कैमरा और वॉइस शुरू करें'
                      : 'Tap Anywhere to Start Camera & Voice'}
                  </span>
                  <span className="max-w-md text-base sm:text-lg opacity-95 leading-relaxed">
                    {isHindi
                      ? 'शुरू होते ही लाइव कैमरा दिखेगा और "Hello" या "Hey ACCESSIFY" बोलकर आप अपने सामने के दृश्य के बारे में पूछ सकेंगे।'
                      : 'Opens full-screen live camera and listens for "Hello" or "Hey ACCESSIFY" so you can talk naturally about what is ahead.'}
                  </span>
                  {permissionState === 'denied' && (
                    <span className="mt-2 rounded-[12px] bg-black/25 px-4 py-2 text-sm font-medium">
                      {isHindi
                        ? 'कैमरा अनुमति ब्लॉक है — ब्राउज़र सेटिंग्स में Allow करें।'
                        : 'Camera permission is currently blocked — allow access in browser settings.'}
                    </span>
                  )}
                </button>
              </>
            )}

            {blindTab === 'find-object' && (
              <FindObjectPanel
                mode="blind"
                initialObjectId={searchObjectId}
                onOpenSavedObjects={() => setBlindTab('saved-objects')}
              />
            )}

            {blindTab === 'saved-objects' && (
              <SavedObjectsPanel
                mode="blind"
                onSearchObject={(id) => {
                  setSearchObjectId(id);
                  setBlindTab('find-object');
                }}
              />
            )}

            {blindTab === 'whats-changed' && <WhatsChangedPanel mode="blind" />}

            {blindTab === 'document-explainer' && <DocumentExplainerPanel mode="blind" />}

            {blindTab === 'conversation-memory' && <ConversationMemoryPanel mode="blind" />}

            {blindTab === 'alerts' && <PersonalAlertsPanel mode="blind" />}
          </main>
        </>
      ) : (
        /* ================= FULL-SCREEN LIVE CAMERA HUD ================= */
        <>
          {/* Top Translucent Status & Action Bar */}
          <header
            className="relative z-20 bg-gradient-to-b from-black/85 via-black/55 to-transparent pt-[max(0.75rem,env(safe-area-inset-top))] pb-5 px-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    stopEverything();
                    onNavigate('profiles');
                  }}
                  aria-label={isHindi ? 'बंद करें और वापस जाएँ' : 'Exit camera and go back'}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-white/20 bg-black/55 px-3 text-sm font-semibold text-white backdrop-blur-md hover:bg-black/75 transition-colors shrink-0"
                >
                  <ArrowLeft className="h-4.5 w-4.5" aria-hidden={true} />
                  <span className="hidden sm:inline">{isHindi ? 'वापस' : 'Exit'}</span>
                </button>

                <div className="min-w-0 rounded-[12px] border border-white/20 bg-black/55 px-3 py-2 backdrop-blur-md">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-white truncate">
                    {cameraStatus === 'active' ? (
                      <Camera className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden={true} />
                    ) : cameraStatus === 'starting' ? (
                      <Loader2 className="h-4 w-4 animate-spin text-blue-300 shrink-0" aria-hidden={true} />
                    ) : (
                      <CameraOff className="h-4 w-4 text-red-400 shrink-0" aria-hidden={true} />
                    )}
                    <span className="truncate">{cameraStatusLabel}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {canSwitchCamera && (
                  <button
                    type="button"
                    onClick={() => void handleSwitchCamera()}
                    disabled={cameraStatus === 'starting'}
                    aria-label={
                      isHindi
                        ? `कैमरा बदलें (अभी ${facingMode === 'environment' ? 'पीछे का' : 'आगे का'})`
                        : `Switch camera (currently ${facingMode === 'environment' ? 'rear' : 'front'})`
                    }
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-white/20 bg-black/55 px-3 text-xs sm:text-sm font-semibold text-white backdrop-blur-md hover:bg-black/75 disabled:opacity-50"
                  >
                    <SwitchCamera className="h-4.5 w-4.5" aria-hidden={true} />
                    <span className="hidden sm:inline">
                      {facingMode === 'environment' ? (isHindi ? 'फ्रंट' : 'Front') : isHindi ? 'रियर' : 'Rear'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    stopEverything();
                    setBlindTab('find-object');
                  }}
                  aria-label={isHindi ? 'वस्तु खोजें और अन्य उपकरण खोलें' : 'Open Blind Mode tools'}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-white/20 bg-black/55 px-3 text-xs sm:text-sm font-semibold text-white backdrop-blur-md hover:bg-black/75 whitespace-nowrap"
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden={true} />
                  <span className="hidden sm:inline">{isHindi ? 'उपकरण' : 'Tools'}</span>
                </button>

                <button
                  type="button"
                  onClick={toggleLanguage}
                  aria-label={isHindi ? 'Switch language to English' : 'भाषा हिन्दी में बदलें'}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-white/20 bg-black/55 px-3 text-xs sm:text-sm font-semibold text-white backdrop-blur-md hover:bg-black/75"
                >
                  <Globe className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'EN' : 'हिन्दी'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopEverything();
                    onNavigate('settings');
                  }}
                  aria-label={isHindi ? 'सेटिंग्स' : 'Settings'}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-white/20 bg-black/55 text-white backdrop-blur-md hover:bg-black/75"
                >
                  <Settings className="h-4.5 w-4.5" aria-hidden={true} />
                </button>
              </div>
            </div>

            <p className="text-[11px] sm:text-xs text-slate-200/90 leading-snug max-w-2xl">
              {isHindi
                ? 'सुरक्षा सूचना: यह सहायक दृश्य टूल है, सफेद छड़ी या गाइड का विकल्प नहीं।'
                : 'Safety: Assistive visual guide only — not a replacement for a cane, guide dog, or human aid.'}
            </p>
          </header>

          {/* Center Area: Loading / Camera Error Overlay OR Hold Progress (never obscures live video) */}
          <main
            id="main-content"
            tabIndex={-1}
            className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 pointer-events-none focus:outline-none"
          >
            {cameraStatus === 'starting' && (
              <div className="pointer-events-auto rounded-[20px] border border-white/20 bg-black/80 px-6 py-5 text-center backdrop-blur-md max-w-sm">
                <Loader2 className="mx-auto h-9 w-9 animate-spin text-blue-400" aria-hidden={true} />
                <p className="mt-3 font-display text-base font-bold text-white">
                  {isHindi ? 'कैमरा शुरू हो रहा है…' : 'Starting live camera…'}
                </p>
                <p className="mt-1 text-xs text-slate-300">
                  {isHindi
                    ? 'ब्राउज़र द्वारा पूछे जाने पर कैमरा अनुमति स्वीकार करें।'
                    : 'Accept your browser camera prompt when asked.'}
                </p>
              </div>
            )}

            {cameraStatus === 'error' && cameraError && (
              <div
                role="alert"
                className="pointer-events-auto rounded-[22px] border border-red-400/50 bg-black/85 p-5 text-center backdrop-blur-md max-w-md space-y-4"
              >
                <AlertCircle className="mx-auto h-9 w-9 text-red-400" aria-hidden={true} />
                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-bold text-white">
                    {isHindi ? 'कैमरा उपलब्ध नहीं हो सका' : 'Camera Preview Unavailable'}
                  </h2>
                  <p className="text-sm text-slate-200 leading-relaxed">{cameraError}</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void startCamera(facingMode)}
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-[14px] bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-[var(--accent-ink)]"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden={true} />
                    <span>{isHindi ? 'कैमरा फिर से चलाएँ' : 'Retry Camera'}</span>
                  </button>
                  {canSwitchCamera && (
                    <button
                      type="button"
                      onClick={() => void handleSwitchCamera()}
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-[14px] border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white"
                    >
                      <SwitchCamera className="h-4 w-4" aria-hidden={true} />
                      <span>{isHindi ? 'कैमरा बदलें' : 'Switch Camera'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {isHolding && cameraStatus === 'active' && (
              <div className="pointer-events-none w-full max-w-sm rounded-[16px] border border-white/20 bg-black/80 p-3.5 backdrop-blur-md">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/25">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-75"
                    style={{width: `${holdProgress}%`}}
                  />
                </div>
                <p className="mt-2 text-center text-xs font-semibold text-white">
                  {isHindi
                    ? `फोटो विश्लेषण के लिए दबाकर रखें… ${holdProgress}%`
                    : `Hold to capture & describe… ${holdProgress}%`}
                </p>
              </div>
            )}
          </main>

          {/* Bottom Translucent AI Conversation Overlay + Accessible Controls */}
          <section
            aria-label={isHindi ? 'वॉइस संवाद और कैमरा नियंत्रण' : 'Live conversation and controls'}
            className="relative z-20 bg-gradient-to-t from-black/95 via-black/80 to-transparent pt-6 pb-[max(1rem,env(safe-area-inset-bottom))] px-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] space-y-3"
          >
            {/* Live Conversation Transcript Overlay */}
            <div className="mx-auto max-w-3xl rounded-[20px] border border-white/15 bg-black/70 p-3.5 backdrop-blur-md space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-200 border-b border-white/10 pb-2">
                <span className="inline-flex items-center gap-1.5">
                  {voiceMachine.state === 'LISTENING' ? (
                    <Mic className="h-3.5 w-3.5 text-emerald-400" aria-hidden={true} />
                  ) : voiceMachine.state === 'PROCESSING' || isAnalyzing || isCapturing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-300" aria-hidden={true} />
                  ) : (
                    <MicOff className="h-3.5 w-3.5 text-slate-400" aria-hidden={true} />
                  )}
                  <span>{voiceLabel}</span>
                </span>
                <span className="text-[11px] text-slate-300">
                  {stt.isSupported
                    ? isHindi
                      ? '"Hello" बोलें या माइक दबाएँ'
                      : 'Say "Hello" or tap Ask by Voice'
                    : isHindi
                      ? 'स्पीच पहचान उपलब्ध नहीं'
                      : 'Speech recognition unavailable'}
                </span>
              </div>

              {voiceError && (
                <p role="alert" className="text-xs font-medium text-amber-300">
                  {voiceError}
                </p>
              )}

              {stt.interimText && (
                <p className="text-sm font-medium text-blue-200 italic">
                  {isHindi ? 'सुन रहा हूँ:' : 'Hearing:'} &ldquo;{stt.interimText}&rdquo;
                </p>
              )}

              <div className="max-h-[20dvh] overflow-y-auto space-y-1.5 pr-1">
                {transcript.length === 0 ? (
                  <p className="text-sm text-slate-200 leading-relaxed">{statusText}</p>
                ) : (
                  transcript.slice(-5).map((turn) => (
                    <div key={turn.id} className="text-sm leading-snug">
                      <span
                        className={
                          turn.speaker === 'user'
                            ? 'font-bold text-blue-300'
                            : turn.speaker === 'assistant'
                              ? 'font-bold text-emerald-300'
                              : 'font-bold text-slate-300'
                        }
                      >
                        {turn.speaker === 'user'
                          ? isHindi
                            ? 'आप: '
                            : 'You: '
                          : turn.speaker === 'assistant'
                            ? 'ACCESSIFY: '
                            : isHindi
                              ? 'दृश्य: '
                              : 'Scene: '}
                      </span>
                      <span className="text-white">{turn.text}</span>
                    </div>
                  ))
                )}
              </div>

              {/* Typed Fallback Input when SpeechRecognition is unavailable or user prefers typing */}
              {(!stt.isSupported || voiceError) && (
                <form onSubmit={handleTypedSubmit} className="flex items-center gap-2 pt-1">
                  <label htmlFor="blind-typed-question" className="sr-only">
                    {isHindi ? 'अपना प्रश्न लिखें' : 'Type a question about what the camera sees'}
                  </label>
                  <input
                    id="blind-typed-question"
                    type="text"
                    value={typedQuestion}
                    onChange={(e) => setTypedQuestion(e.target.value)}
                    placeholder={
                      isHindi ? 'कैमरे के बारे में प्रश्न लिखें…' : 'Type a question about the view…'
                    }
                    className="flex-1 min-h-[44px] rounded-[12px] border border-white/25 bg-black/60 px-3 text-sm text-white placeholder:text-slate-400"
                  />
                  <button
                    type="submit"
                    disabled={!typedQuestion.trim() || voiceMachine.state === 'PROCESSING'}
                    aria-label={isHindi ? 'प्रश्न भेजें' : 'Send question'}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] bg-[var(--accent)] px-3.5 text-sm font-bold text-[var(--accent-ink)] disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" aria-hidden={true} />
                  </button>
                </form>
              )}
            </div>

            {/* Primary Accessible Thumb-Zone Controls */}
            <div className="mx-auto max-w-3xl grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={handleManualVoiceButton}
                disabled={!stt.isSupported || voiceMachine.state === 'PROCESSING'}
                className={`flex min-h-[54px] items-center justify-center gap-2 rounded-[16px] px-3 text-sm sm:text-base font-bold transition-colors disabled:opacity-45 whitespace-nowrap ${
                  voiceMachine.state === 'LISTENING' && voiceMachine.listeningMode === 'command'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                }`}
              >
                {voiceMachine.state === 'LISTENING' && voiceMachine.listeningMode === 'command' ? (
                  <MicOff className="h-5 w-5 shrink-0" aria-hidden={true} />
                ) : (
                  <Mic className="h-5 w-5 shrink-0" aria-hidden={true} />
                )}
                <span className="truncate">
                  {voiceMachine.state === 'LISTENING' && voiceMachine.listeningMode === 'command'
                    ? isHindi
                      ? 'सुनना रोकें'
                      : 'Stop Mic'
                    : isHindi
                      ? 'बोलकर पूछें'
                      : 'Ask by Voice'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void captureAndAnalyzePhoto()}
                disabled={cameraStatus !== 'active' || isCapturing}
                className="flex min-h-[54px] items-center justify-center gap-2 rounded-[16px] border border-white/25 bg-white/15 px-3 text-sm sm:text-base font-bold text-white backdrop-blur-md hover:bg-white/25 disabled:opacity-45 whitespace-nowrap"
              >
                {isCapturing ? (
                  <Loader2 className="h-5 w-5 animate-spin shrink-0" aria-hidden={true} />
                ) : (
                  <Camera className="h-5 w-5 shrink-0" aria-hidden={true} />
                )}
                <span className="truncate">{isHindi ? 'वर्णन करें' : 'Describe'}</span>
              </button>

              <button
                type="button"
                onClick={stopEverything}
                className="flex min-h-[54px] items-center justify-center gap-2 rounded-[16px] bg-red-600 px-3 text-sm sm:text-base font-bold text-white hover:bg-red-500 transition-colors whitespace-nowrap"
              >
                <CameraOff className="h-5 w-5 shrink-0" aria-hidden={true} />
                <span className="truncate">{isHindi ? 'रोकें' : 'Stop'}</span>
              </button>
            </div>

            {/* Compact Secondary Controls Row */}
            <div className="mx-auto max-w-3xl flex flex-wrap items-center justify-center gap-2">
              {stt.isSupported && (
                <button
                  type="button"
                  onClick={handleToggleHandsFree}
                  aria-pressed={handsFreeEnabled}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    handsFreeEnabled
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                      : 'border-white/20 bg-black/50 text-slate-200 hover:bg-black/75'
                  }`}
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>
                    {handsFreeEnabled
                      ? isHindi
                        ? '"Hello" चालू'
                        : '"Hello" ON'
                      : isHindi
                        ? '"Hello" बंद'
                        : '"Hello" OFF'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handleTogglePauseScene}
                aria-pressed={isAutoNarrationPaused}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-white/20 bg-black/50 px-3 text-xs font-semibold text-white hover:bg-black/75 whitespace-nowrap"
              >
                {isAutoNarrationPaused ? (
                  <Play className="h-3.5 w-3.5" aria-hidden={true} />
                ) : (
                  <Pause className="h-3.5 w-3.5" aria-hidden={true} />
                )}
                <span>
                  {isAutoNarrationPaused
                    ? isHindi
                      ? 'ऑटो-दृश्य चालू करें'
                      : 'Resume Auto'
                    : isHindi
                      ? 'ऑटो-दृश्य रोकें'
                      : 'Pause Auto'}
                </span>
              </button>

              {tts.status === 'playing' ? (
                <button
                  type="button"
                  onClick={handleStopSpeaking}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-amber-400/50 bg-amber-500/25 px-3 text-xs font-semibold text-amber-100 whitespace-nowrap"
                >
                  <VolumeX className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>{isHindi ? 'बोलना रोकें' : 'Stop Speaking'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRepeatLast}
                  disabled={!lastSpokenText}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-white/20 bg-black/50 px-3 text-xs font-semibold text-white hover:bg-black/75 disabled:opacity-40 whitespace-nowrap"
                >
                  <Repeat className="h-3.5 w-3.5" aria-hidden={true} />
                  <span>{isHindi ? 'दोहराएँ' : 'Repeat'}</span>
                </button>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
