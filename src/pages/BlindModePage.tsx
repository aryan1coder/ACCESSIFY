import {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  Camera,
  CameraOff,
  Globe,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Settings,
  VolumeX,
} from 'lucide-react';
import {StatusBanner, VisionSafetyNotice} from '../components/GlassUI';
import {useAccessibility} from '../context/AccessibilityContext';
import {useHapticFeedback} from '../hooks/useHapticFeedback';
import {useSpeechRecognition} from '../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../hooks/useSpeechSynthesis';
import {
  captureCompressedFrame,
  formatSceneTimestamp,
  frameDiffScore,
  isLikelyDuplicateDescription,
} from '../utils/visionHelpers';
import type {LiveSceneResult, PageId} from '../types';

interface BlindModePageProps {
  onNavigate: (page: PageId) => void;
}

const SAMPLE_INTERVAL_MS = 4000;
const MIN_FRAME_DIFF = 6;
const HOLD_TO_CAPTURE_MS = 5000;
const HOLD_TICK_MS = 50;

const OBSTACLE_KEYWORDS =
  /\b(obstacle|stairs|step|curb|pole|chair|table|box|door|wall|barrier|blocking|blocked|hazard|vehicle|car|bike|सीढ़ी|खंबा|कुर्सी|मेज़|बाधा|दीवार|वाहन|गाड़ी)\b/i;

const WAKE_WORD_RE = /\b(hello|hey accessify)\b|हैलो|हेलो/i;
const CAPTURE_COMMAND_RE =
  /\b(capture|take a picture|describe this|kya dikh raha hai)\b|क्या दिख रहा है/i;

export function BlindModePage({onNavigate}: BlindModePageProps) {
  const {preferences, updatePreferences} = useAccessibility();
  const lang = preferences.language ?? 'hi';
  const isHindi = lang === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-IN';

  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);
  const stt = useSpeechRecognition();

  const [isActive, setIsActive] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isAskingQuestion, setIsAskingQuestion] = useState(false);
  const [isHolding, setIsHolding] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const [wakeWordEnabled, setWakeWordEnabled] = useState(false);
  const [speechBlocked, setSpeechBlocked] = useState(false);
  const [statusText, setStatusText] = useState<string>(
    isHindi
      ? 'ACCESSIFY mein aapka swagat hai. Live assistance shuru karne ke liye screen par kahin bhi touch karein ya Hello bolein.'
      : 'Welcome to ACCESSIFY. Touch anywhere on the screen or say Hello to start live assistance.',
  );
  const [errorText, setErrorText] = useState<string | null>(null);
  const [lastDescription, setLastDescription] = useState<string>('');
  const [lastTimestamp, setLastTimestamp] = useState<string>('');
  const [lastQuestion, setLastQuestion] = useState<string>('');
  const [lastAnswer, setLastAnswer] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdTickRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);
  const lastSignatureRef = useRef<Uint8Array | null>(null);
  const lastSpokenSummaryRef = useRef<string>('');
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const isPausedRef = useRef(false);
  const isActiveRef = useRef(false);
  const greetedRef = useRef(false);
  const wakeWordEnabledRef = useRef(false);
  const voicePhaseRef = useRef<'idle' | 'wake' | 'question'>('idle');
  const commandCooldownRef = useRef<number>(0);
  const resumeWakeRef = useRef<() => void>(() => {});

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(() => {
    isActiveRef.current = isActive;
  }, [isActive]);

  useEffect(() => {
    wakeWordEnabledRef.current = wakeWordEnabled;
  }, [wakeWordEnabled]);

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

  // Automatic voice onboarding once on mount
  useEffect(() => {
    if (greetedRef.current) return;
    greetedRef.current = true;
    const greeting = isHindi
      ? 'ACCESSIFY mein aapka swagat hai. Live assistance shuru karne ke liye screen par kahin bhi touch karein ya Hello bolein.'
      : 'Welcome to ACCESSIFY. Touch anywhere on the screen or say Hello to start live assistance.';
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
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    inFlightRef.current = false;
    voicePhaseRef.current = 'idle';
    wakeWordEnabledRef.current = false;

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    lastSignatureRef.current = null;
    stt.stop();
    tts.stop();
    haptic.stop();

    if (mountedRef.current) {
      setIsActive(false);
      setIsPaused(false);
      setIsAnalyzing(false);
      setIsCapturing(false);
      setIsAskingQuestion(false);
      setWakeWordEnabled(false);
      setStatusText(
        isHindi
          ? 'कैमरा बंद है। दोबारा शुरू करने के लिए स्क्रीन पर कहीं भी टैप करें।'
          : 'Camera stopped. Tap anywhere on the screen to begin again.',
      );
    }
  }, [clearHoldTimers, haptic, isHindi, stt, tts]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
      if (holdTickRef.current !== null) {
        window.clearInterval(holdTickRef.current);
      }
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
      }
      if (abortRef.current) {
        abortRef.current.abort();
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
      stt.stop();
      tts.stop();
      haptic.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const analyzeFrame = useCallback(
    async (force = false) => {
      if (!videoRef.current || inFlightRef.current) return;
      if (!force && isPausedRef.current) return;

      const frame = captureCompressedFrame(videoRef.current, {
        maxDimension: 640,
        quality: 0.65,
      });
      if (!frame) return;

      const diff = frameDiffScore(lastSignatureRef.current, frame.signature);
      if (!force && lastSignatureRef.current !== null && diff < MIN_FRAME_DIFF) {
        return;
      }

      lastSignatureRef.current = frame.signature;
      inFlightRef.current = true;
      setIsAnalyzing(true);
      setErrorText(null);
      setStatusText(
        isHindi ? 'आस-पास के दृश्य का विश्लेषण हो रहा है...' : 'Analyzing what is in front of you...',
      );

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const commaIndex = frame.dataUrl.indexOf(',');
        const imageBase64 = commaIndex !== -1 ? frame.dataUrl.slice(commaIndex + 1) : frame.dataUrl;

        const response = await fetch('/api/live-scene', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          signal: controller.signal,
          body: JSON.stringify({
            imageBase64,
            mimeType: 'image/jpeg',
            previousSummary: lastSpokenSummaryRef.current || undefined,
            language: lang,
          }),
        });

        if (!response.ok) {
          throw new Error(`Server returned status ${response.status}`);
        }

        const data = (await response.json()) as LiveSceneResult;
        if (!mountedRef.current || controller.signal.aborted) return;

        const summary = (data.summary || '').trim();
        const isDuplicate =
          !force &&
          Boolean(lastSpokenSummaryRef.current) &&
          isLikelyDuplicateDescription(lastSpokenSummaryRef.current, summary);

        if (summary && (force || !isDuplicate)) {
          lastSpokenSummaryRef.current = summary;
          setLastDescription(summary);
          setLastTimestamp(formatSceneTimestamp());
          setStatusText(summary);

          if (OBSTACLE_KEYWORDS.test(summary)) {
            haptic.trigger('obstacleDetected');
          } else if (data.objects && data.objects.length > 0) {
            haptic.trigger('objectDetected');
          } else {
            haptic.trigger('analysisComplete');
          }

          if (data.shouldSpeak !== false || force) {
            tts.speak(summary, {lang: speechLang, key: 'blind-scene'});
          }
        } else {
          setStatusText(
            isHindi ? 'कोई बड़ा बदलाव नहीं दिखा।' : 'No significant change detected.',
          );
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (!mountedRef.current) return;
        haptic.trigger('error');
        const msg = isHindi
          ? 'दृश्य का विश्लेषण नहीं हो सका। कृपया पुनः प्रयास करें।'
          : 'Could not analyze the scene right now. Please try again.';
        setErrorText(msg);
        setStatusText(msg);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        inFlightRef.current = false;
        if (mountedRef.current) {
          setIsAnalyzing(false);
        }
      }
    },
    [haptic, isHindi, lang, speechLang, tts],
  );

  const captureAndAnalyzePhoto = useCallback(async () => {
    if (!videoRef.current || inFlightRef.current || !isActiveRef.current) return;

    haptic.trigger('captureCompleted');
    const frame = captureCompressedFrame(videoRef.current, {
      maxDimension: 1280,
      quality: 0.78,
    });
    if (!frame) return;

    inFlightRef.current = true;
    setIsCapturing(true);
    setErrorText(null);
    setStatusText(
      isHindi ? 'फोटो का विस्तार से विश्लेषण हो रहा है...' : 'Analyzing captured photo in detail...',
    );

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const commaIndex = frame.dataUrl.indexOf(',');
      const imageBase64 = commaIndex !== -1 ? frame.dataUrl.slice(commaIndex + 1) : frame.dataUrl;

      const response = await fetch('/api/analyze-image', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          language: lang,
        }),
      });

      if (!response.ok) {
        throw new Error(`Server returned status ${response.status}`);
      }

      const data = (await response.json()) as {
        shortDescription?: string;
        extractedText?: string;
      };
      if (!mountedRef.current || controller.signal.aborted) return;

      const desc = (data.shortDescription || '').trim();
      const text = (data.extractedText || '').trim();
      const spoken = [
        desc,
        text ? (isHindi ? `लिखा हुआ टेक्स्ट: ${text}` : `Visible text: ${text}`) : '',
      ]
        .filter(Boolean)
        .join(' ');

      if (spoken) {
        lastSpokenSummaryRef.current = spoken;
        setLastDescription(spoken);
        setLastTimestamp(formatSceneTimestamp());
        setStatusText(spoken);
        haptic.trigger('aiResponseReady');
        tts.speak(spoken, {
          lang: speechLang,
          key: 'blind-capture',
          onEnd: () => {
            if (wakeWordEnabledRef.current && mountedRef.current) {
              resumeWakeRef.current();
            }
          },
        });
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      if (!mountedRef.current) return;
      haptic.trigger('error');
      const msg = isHindi
        ? 'फोटो का विश्लेषण नहीं हो सका। कृपया पुनः प्रयास करें।'
        : 'Could not analyze the captured photo. Please try again.';
      setErrorText(msg);
      setStatusText(msg);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      inFlightRef.current = false;
      if (mountedRef.current) {
        setIsCapturing(false);
      }
    }
  }, [haptic, isHindi, lang, speechLang, tts]);

  const handleViewportPointerDown = useCallback(() => {
    if (!isActive || isCapturing) return;
    clearHoldTimers();

    haptic.trigger('captureStarted');
    tts.speak(
      isHindi ? 'Capture ke liye taiyaar ho raha hai.' : 'Getting ready to capture.',
      {lang: speechLang, key: 'blind-hold-start'},
    );

    holdStartRef.current = Date.now();
    setIsHolding(true);
    setHoldProgress(0);

    holdTickRef.current = window.setInterval(() => {
      const elapsed = Date.now() - holdStartRef.current;
      const pct = Math.min(100, Math.round((elapsed / HOLD_TO_CAPTURE_MS) * 100));
      setHoldProgress(pct);
    }, HOLD_TICK_MS);

    holdTimerRef.current = window.setTimeout(() => {
      clearHoldTimers();
      void captureAndAnalyzePhoto();
    }, HOLD_TO_CAPTURE_MS);
  }, [captureAndAnalyzePhoto, clearHoldTimers, haptic, isActive, isCapturing, isHindi, speechLang, tts]);

  const handleViewportPointerEnd = useCallback(() => {
    if (holdTimerRef.current !== null || holdTickRef.current !== null) {
      clearHoldTimers();
    }
  }, [clearHoldTimers]);

  const askVisionQuestion = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || !videoRef.current) return;

      const frame = captureCompressedFrame(videoRef.current, {
        maxDimension: 640,
        quality: 0.7,
      });
      if (!frame) return;

      setLastQuestion(trimmed);
      setIsAskingQuestion(true);
      setErrorText(null);
      setStatusText(
        isHindi ? 'आपके प्रश्न का उत्तर तैयार हो रहा है...' : 'Answering your question...',
      );

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const commaIndex = frame.dataUrl.indexOf(',');
        const imageBase64 = commaIndex !== -1 ? frame.dataUrl.slice(commaIndex + 1) : frame.dataUrl;

        const response = await fetch('/api/vision-question', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          signal: controller.signal,
          body: JSON.stringify({
            imageBase64,
            mimeType: 'image/jpeg',
            question: trimmed,
            language: lang,
          }),
        });

        if (!response.ok) {
          throw new Error(`Server returned status ${response.status}`);
        }

        const data = (await response.json()) as {answer?: string; reply?: string};
        if (!mountedRef.current || controller.signal.aborted) return;

        const answer = (data.answer || data.reply || '').trim();
        if (answer) {
          setLastAnswer(answer);
          setStatusText(answer);
          haptic.trigger('aiResponseReady');
          tts.speak(answer, {
            lang: speechLang,
            key: 'blind-answer',
            onEnd: () => {
              if (wakeWordEnabledRef.current && mountedRef.current) {
                resumeWakeRef.current();
              }
            },
          });
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        if (!mountedRef.current) return;
        haptic.trigger('error');
        const msg = isHindi
          ? 'आपके प्रश्न का उत्तर नहीं मिल सका।'
          : 'Could not answer your question right now. Please try again.';
        setErrorText(msg);
        setStatusText(msg);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (mountedRef.current) {
          setIsAskingQuestion(false);
        }
      }
    },
    [haptic, isHindi, lang, speechLang, tts],
  );

  const startWakeListener = useCallback(() => {
    if (!stt.isSupported || !wakeWordEnabledRef.current || !isActiveRef.current) return;
    voicePhaseRef.current = 'wake';
    stt.start({
      lang: speechLang,
      continuous: true,
      onFinal: (spoken) => {
        const now = Date.now();
        if (now - commandCooldownRef.current < 1500) return;

        if (CAPTURE_COMMAND_RE.test(spoken)) {
          commandCooldownRef.current = now;
          stt.stop();
          voicePhaseRef.current = 'idle';
          void captureAndAnalyzePhoto();
          return;
        }

        if (WAKE_WORD_RE.test(spoken)) {
          commandCooldownRef.current = now;
          stt.stop();
          voicePhaseRef.current = 'question';
          haptic.trigger('wakeWordDetected');
          const prompt = isHindi ? 'Ji, boliye. Main sun raha hoon.' : 'Yes, I am listening.';
          setStatusText(prompt);
          tts.speak(prompt, {
            lang: speechLang,
            key: 'blind-wake-reply',
            onEnd: () => {
              if (!mountedRef.current || !isActiveRef.current) return;
              stt.start({
                lang: speechLang,
                continuous: false,
                onFinal: (question) => {
                  voicePhaseRef.current = 'idle';
                  if (question.trim()) {
                    void askVisionQuestion(question);
                  } else if (wakeWordEnabledRef.current) {
                    resumeWakeRef.current();
                  }
                },
              });
            },
          });
        }
      },
    });
  }, [askVisionQuestion, captureAndAnalyzePhoto, haptic, isHindi, speechLang, stt, tts]);

  useEffect(() => {
    resumeWakeRef.current = startWakeListener;
  }, [startWakeListener]);

  const handleToggleWakeWord = () => {
    if (!stt.isSupported || !isActive) return;
    const next = !wakeWordEnabled;
    setWakeWordEnabled(next);
    wakeWordEnabledRef.current = next;
    haptic.trigger('confirm');

    if (next) {
      setStatusText(
        isHindi
          ? 'हैंड्स-फ्री "Hello" सुनना चालू है।'
          : 'Hands-free "Hello" listening is enabled.',
      );
      startWakeListener();
    } else {
      voicePhaseRef.current = 'idle';
      stt.stop();
      setStatusText(
        isHindi ? 'हैंड्स-फ्री सुनना बंद किया गया।' : 'Hands-free listening turned off.',
      );
    }
  };

  const handleStart = async () => {
    setErrorText(null);
    setSpeechBlocked(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      haptic.trigger('error');
      const msg = isHindi
        ? 'इस ब्राउज़र में कैमरा उपलब्ध नहीं है।'
        : 'Camera access is not supported in this browser.';
      setErrorText(msg);
      setStatusText(msg);
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: 'environment'}},
          audio: false,
        });
      } catch (innerErr) {
        if ((innerErr as DOMException)?.name === 'OverconstrainedError') {
          stream = await navigator.mediaDevices.getUserMedia({video: true, audio: false});
        } else {
          throw innerErr;
        }
      }

      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      lastSignatureRef.current = null;
      lastSpokenSummaryRef.current = '';
      setIsActive(true);
      setIsPaused(false);
      haptic.trigger('cameraStarted');

      const onboarding = isHindi
        ? 'कैमरा शुरू हो गया है। अपने कैमरे को आगे की ओर रखें। फोटो के लिए स्क्रीन को 5 सेकंड तक दबाकर रखें।'
        : 'Camera started. Point your camera forward. Hold anywhere on the screen for 5 seconds to capture a photo.';
      setStatusText(onboarding);
      tts.speak(onboarding, {lang: speechLang, key: 'blind-onboard'});

      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
      }
      intervalRef.current = window.setInterval(() => {
        void analyzeFrame(false);
      }, SAMPLE_INTERVAL_MS);
    } catch (err) {
      haptic.trigger('error');
      const msg =
        (err as DOMException)?.name === 'NotAllowedError'
          ? isHindi
            ? 'कैमरा अनुमति अस्वीकार की गई। कृपया ब्राउज़र सेटिंग्स में कैमरा अनुमति दें।'
            : 'Camera permission was denied. Allow camera access in your browser settings.'
          : isHindi
            ? 'कैमरा शुरू नहीं हो सका।'
            : 'Unable to start the camera. Please check your device and try again.';
      setErrorText(msg);
      setStatusText(msg);
    }
  };

  const handleTogglePause = () => {
    setIsPaused((prev) => {
      const next = !prev;
      haptic.trigger('confirm');
      setStatusText(
        next
          ? isHindi
            ? 'लाइव वर्णन रोका गया है।'
            : 'Live description paused.'
          : isHindi
            ? 'लाइव वर्णन फिर से शुरू किया गया है।'
            : 'Live description resumed.',
      );
      return next;
    });
  };

  const handleRepeatLast = () => {
    if (!lastDescription) return;
    haptic.trigger('confirm');
    tts.speak(lastDescription, {lang: speechLang, key: 'blind-repeat'});
  };

  const handleAskByVoice = () => {
    if (stt.status === 'listening' && voicePhaseRef.current === 'question') {
      voicePhaseRef.current = 'idle';
      stt.stop();
      return;
    }
    if (!isActive) return;

    haptic.trigger('voiceStarted');
    tts.stop();
    voicePhaseRef.current = 'question';
    setStatusText(isHindi ? 'सुन रहा हूँ... अपना प्रश्न पूछें।' : 'Listening... Ask your question.');

    stt.start({
      lang: speechLang,
      continuous: false,
      onFinal: (spoken) => {
        voicePhaseRef.current = 'idle';
        if (spoken.trim()) {
          void askVisionQuestion(spoken);
        } else if (wakeWordEnabledRef.current) {
          resumeWakeRef.current();
        }
      },
    });
  };

  const toggleLanguage = () => {
    const next = isHindi ? 'en' : 'hi';
    updatePreferences({language: next});
    haptic.trigger('confirm');
  };

  return (
    <div className="ambient-bg min-h-screen text-[var(--ink)] flex flex-col">
      {/* Clean Top Bar */}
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

      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
        <VisionSafetyNotice compact />

        {speechBlocked && !isActive && (
          <StatusBanner tone="info" role="status">
            {isHindi
              ? 'ब्राउज़र ने ऑटो-स्पीच रोक दी है। ऑडियो और लाइव असिस्टेंस शुरू करने के लिए नीचे कहीं भी टैप करें।'
              : 'Auto-speech was blocked by your browser. Tap anywhere below to unlock audio and start live assistance.'}
          </StatusBanner>
        )}

        {/* Live Status & Spoken Summary */}
        <section
          aria-live="polite"
          aria-atomic="true"
          className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
            <span>
              {isActive
                ? isPaused
                  ? isHindi
                    ? 'स्थिति: रुका हुआ'
                    : 'Status: Paused'
                  : isCapturing
                    ? isHindi
                      ? 'स्थिति: फोटो विश्लेषण'
                      : 'Status: Analyzing Photo'
                    : isAnalyzing
                      ? isHindi
                        ? 'स्थिति: विश्लेषण हो रहा है'
                        : 'Status: Analyzing'
                      : isAskingQuestion
                        ? isHindi
                          ? 'स्थिति: प्रश्न का उत्तर'
                          : 'Status: Answering Question'
                        : stt.status === 'listening'
                          ? isHindi
                            ? 'स्थिति: सुन रहा है'
                            : 'Status: Listening'
                          : isHindi
                            ? 'स्थिति: सक्रिय'
                            : 'Status: Active'
                : isHindi
                  ? 'स्थिति: बंद'
                  : 'Status: Stopped'}
            </span>
            {lastTimestamp && <span>{lastTimestamp}</span>}
          </div>

          <p className="text-lg sm:text-xl font-semibold leading-relaxed text-[var(--ink)]">
            {statusText}
          </p>

          {lastQuestion && (
            <p className="text-sm text-[var(--ink-muted)]">
              <strong className="font-semibold text-[var(--ink)]">
                {isHindi ? 'आपने पूछा:' : 'You asked:'}
              </strong>{' '}
              {lastQuestion}
            </p>
          )}
          {lastAnswer && (
            <p className="text-sm text-[var(--ink-muted)]">
              <strong className="font-semibold text-[var(--ink)]">
                {isHindi ? 'उत्तर:' : 'Answer:'}
              </strong>{' '}
              {lastAnswer}
            </p>
          )}
        </section>

        {errorText && (
          <StatusBanner tone="error" role="alert">
            {errorText}
          </StatusBanner>
        )}

        {stt.error && (
          <StatusBanner tone="warning" role="alert">
            {stt.error}
          </StatusBanner>
        )}

        {!isActive ? (
          /* Universal Full-Screen Start Surface */
          <button
            type="button"
            onClick={() => void handleStart()}
            className="glass-btn-primary hc-primary flex min-h-[55vh] w-full flex-1 flex-col items-center justify-center gap-5 rounded-[28px] p-8 text-center shadow-xl focus:outline-none focus:ring-4 focus:ring-[var(--accent)]"
          >
            <Camera className="h-16 w-16" aria-hidden={true} />
            <span className="text-2xl sm:text-3xl font-bold">
              {isHindi ? 'शुरू करने के लिए कहीं भी टच करें' : 'Tap Anywhere to Start'}
            </span>
            <span className="max-w-md text-base sm:text-lg opacity-90">
              {isHindi
                ? 'लाइव कैमरा और वॉइस गाइड शुरू होगा। आपकी अनुमति के बिना कुछ रिकॉर्ड नहीं होगा।'
                : 'Starts live camera and voice guidance. Nothing records without your permission.'}
            </span>
          </button>
        ) : (
          <>
            {/* Camera Viewport with 5-Second Hold to Capture */}
            <div
              onPointerDown={handleViewportPointerDown}
              onPointerUp={handleViewportPointerEnd}
              onPointerCancel={handleViewportPointerEnd}
              onPointerLeave={handleViewportPointerEnd}
              role="region"
              aria-label={
                isHindi
                  ? 'कैमरा व्यू। फोटो कैप्चर करने के लिए 5 सेकंड तक दबाकर रखें।'
                  : 'Camera view. Hold for 5 seconds to capture a photo.'
              }
              className="relative overflow-hidden rounded-[24px] border border-[var(--border)] bg-black/90 aspect-video max-h-[360px] w-full flex items-center justify-center select-none touch-none"
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-cover opacity-100 pointer-events-none"
              />
              {isHolding && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/70 p-3">
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/30">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-75"
                      style={{width: `${holdProgress}%`}}
                    />
                  </div>
                  <p className="mt-1.5 text-center text-xs font-semibold text-white">
                    {isHindi
                      ? `फोटो कैप्चर के लिए दबाकर रखें... ${holdProgress}%`
                      : `Keep holding to capture... ${holdProgress}%`}
                  </p>
                </div>
              )}
            </div>

            {/* Active Controls */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <button
                type="button"
                onClick={stopEverything}
                className="hc-border flex min-h-[56px] items-center justify-center gap-2.5 rounded-[16px] border border-[var(--danger)] bg-[var(--danger-soft)] px-4 text-base font-bold text-[var(--danger-soft-ink)]"
              >
                <CameraOff className="h-5 w-5" aria-hidden={true} />
                <span>{isHindi ? 'कैमरा बंद करें' : 'Stop Camera'}</span>
              </button>

              <button
                type="button"
                onClick={() => void captureAndAnalyzePhoto()}
                disabled={isCapturing}
                className="glass-btn-primary hc-primary flex min-h-[56px] items-center justify-center gap-2.5 rounded-[16px] px-4 text-base font-bold disabled:opacity-50"
              >
                <Camera className="h-5 w-5" aria-hidden={true} />
                <span>{isHindi ? 'फोटो कैप्चर करें' : 'Capture Photo'}</span>
              </button>

              <button
                type="button"
                onClick={() => void analyzeFrame(true)}
                disabled={isAnalyzing}
                className="hc-border flex min-h-[56px] items-center justify-center gap-2.5 rounded-[16px] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50"
              >
                <RefreshCw className="h-5 w-5" aria-hidden={true} />
                <span>{isHindi ? 'फिर से वर्णन करें' : 'Describe Again'}</span>
              </button>

              <button
                type="button"
                onClick={handleRepeatLast}
                disabled={!lastDescription}
                className="hc-border flex min-h-[56px] items-center justify-center gap-2.5 rounded-[16px] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50"
              >
                <Repeat className="h-5 w-5" aria-hidden={true} />
                <span>{isHindi ? 'अंतिम विवरण दोहराएँ' : 'Repeat Last Description'}</span>
              </button>

              <button
                type="button"
                onClick={handleAskByVoice}
                disabled={!stt.isSupported || isAskingQuestion}
                className={`hc-border flex min-h-[56px] items-center justify-center gap-2.5 rounded-[16px] border px-4 text-base font-semibold transition-colors disabled:opacity-50 ${
                  stt.status === 'listening' && voicePhaseRef.current === 'question'
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)]'
                }`}
              >
                {stt.status === 'listening' && voicePhaseRef.current === 'question' ? (
                  <MicOff className="h-5 w-5" aria-hidden={true} />
                ) : (
                  <Mic className="h-5 w-5" aria-hidden={true} />
                )}
                <span>
                  {stt.status === 'listening' && voicePhaseRef.current === 'question'
                    ? isHindi
                      ? 'सुनना बंद करें'
                      : 'Stop Listening'
                    : isHindi
                      ? 'आवाज़ से पूछें'
                      : 'Ask by Voice'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleWakeWord}
                disabled={!stt.isSupported}
                aria-pressed={wakeWordEnabled}
                className={`hc-border flex min-h-[52px] items-center justify-center gap-2.5 rounded-[16px] border px-4 text-base font-semibold transition-colors disabled:opacity-50 ${
                  wakeWordEnabled
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)]'
                }`}
              >
                <Mic className="h-5 w-5" aria-hidden={true} />
                <span>
                  {wakeWordEnabled
                    ? isHindi
                      ? 'हैंड्स-फ्री "Hello": चालू'
                      : 'Hands-Free "Hello": ON'
                    : isHindi
                      ? 'हैंड्स-फ्री "Hello": बंद'
                      : 'Hands-Free "Hello": OFF'}
                </span>
              </button>

              <button
                type="button"
                onClick={tts.stop}
                className="hc-border flex min-h-[56px] items-center justify-center gap-2.5 rounded-[16px] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <VolumeX className="h-5 w-5" aria-hidden={true} />
                <span>{isHindi ? 'बोलना बंद करें' : 'Stop Speaking'}</span>
              </button>

              <button
                type="button"
                onClick={handleTogglePause}
                className="hc-border flex min-h-[56px] items-center justify-center gap-2.5 rounded-[16px] border border-[var(--border)] bg-[var(--surface)] px-4 text-base font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
              >
                {isPaused ? (
                  <Play className="h-5 w-5" aria-hidden={true} />
                ) : (
                  <Pause className="h-5 w-5" aria-hidden={true} />
                )}
                <span>
                  {isPaused
                    ? isHindi
                      ? 'फिर शुरू करें'
                      : 'Resume'
                    : isHindi
                      ? 'रोकें'
                      : 'Pause'}
                </span>
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
