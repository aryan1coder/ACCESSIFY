import {useCallback, useEffect, useRef, useState} from 'react';

export type RecognitionStatus = 'idle' | 'initializing' | 'listening';

export interface StartRecognitionOptions {
  lang?: string;
  continuous?: boolean;
  maxRestarts?: number;
  onStart?: () => void;
  onFinal?: (text: string) => void;
  onInterim?: (text: string) => void;
  onError?: (code: string, message: string | null) => void;
  onEnd?: (willRestart: boolean) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const FATAL_ERRORS = new Set([
  'not-allowed',
  'service-not-allowed',
  'audio-capture',
  'bad-grammar',
  'language-not-supported',
]);

function formatRecognitionError(code: string): string | null {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was denied. Allow microphone permissions in your browser settings to use voice input.';
    case 'audio-capture':
      return 'No working microphone was detected. Connect a microphone and try again.';
    case 'network':
      return 'Speech recognition lost its network connection. Check your connection and try again.';
    case 'no-speech':
      return 'No speech was detected. Try speaking closer to your microphone.';
    case 'language-not-supported':
      return 'Selected speech language is not supported in this browser. Switching or trying English may help.';
    case 'aborted':
      return null;
    default:
      return 'Voice recognition encountered an error. Please try again.';
  }
}

export function useSpeechRecognition() {
  const isSupported = getSpeechRecognitionConstructor() !== null;
  const [status, setStatus] = useState<RecognitionStatus>('idle');
  const [interimText, setInterimText] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef<boolean>(true);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const manualStopRef = useRef<boolean>(false);
  const continuousRef = useRef<boolean>(false);
  const shouldRestartRef = useRef<boolean>(false);
  const statusRef = useRef<RecognitionStatus>('idle');
  const restartTimerRef = useRef<number | null>(null);
  const startDelayTimerRef = useRef<number | null>(null);
  const consecutiveRestartsRef = useRef<number>(0);
  const maxRestartsRef = useRef<number>(4);
  const sessionTokenRef = useRef<number>(0);

  const callbacksRef = useRef<{
    onStart?: () => void;
    onFinal?: (text: string) => void;
    onInterim?: (text: string) => void;
    onError?: (code: string, message: string | null) => void;
    onEnd?: (willRestart: boolean) => void;
  }>({});

  const clearTimers = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (startDelayTimerRef.current !== null) {
      window.clearTimeout(startDelayTimerRef.current);
      startDelayTimerRef.current = null;
    }
  }, []);

  const teardownInstance = useCallback((instance: SpeechRecognitionInstance | null) => {
    if (!instance) return;
    instance.onstart = null;
    instance.onresult = null;
    instance.onerror = null;
    instance.onend = null;
    try {
      instance.abort();
    } catch {
      // Ignore abort errors when recognition is already inactive
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const stop = useCallback(() => {
    sessionTokenRef.current += 1;
    manualStopRef.current = true;
    shouldRestartRef.current = false;
    consecutiveRestartsRef.current = 0;
    clearTimers();

    const instance = recognitionRef.current;
    recognitionRef.current = null;
    if (instance) {
      instance.onend = null;
      instance.onerror = null;
      instance.onresult = null;
      instance.onstart = null;
      try {
        instance.stop();
      } catch {
        try {
          instance.abort();
        } catch {
          // Ignore stop/abort errors if recognition already ended
        }
      }
    }

    statusRef.current = 'idle';
    if (mountedRef.current) {
      setStatus('idle');
      setInterimText('');
    }
  }, [clearTimers]);

  const start = useCallback(
    (options?: StartRecognitionOptions) => {
      const Ctor = getSpeechRecognitionConstructor();
      if (!Ctor) {
        const msg = 'Voice recognition is not supported in this browser.';
        setError(msg);
        options?.onError?.('unsupported', msg);
        return;
      }

      const myToken = sessionTokenRef.current + 1;
      sessionTokenRef.current = myToken;
      clearTimers();

      const hadActiveInstance = recognitionRef.current !== null;
      if (recognitionRef.current) {
        teardownInstance(recognitionRef.current);
        recognitionRef.current = null;
      }

      const continuous = options?.continuous ?? false;
      continuousRef.current = continuous;
      maxRestartsRef.current = Math.max(0, options?.maxRestarts ?? 4);
      consecutiveRestartsRef.current = 0;
      manualStopRef.current = false;
      shouldRestartRef.current = continuous;
      callbacksRef.current = {
        onStart: options?.onStart,
        onFinal: options?.onFinal,
        onInterim: options?.onInterim,
        onError: options?.onError,
        onEnd: options?.onEnd,
      };

      setError(null);
      setInterimText('');
      statusRef.current = 'initializing';
      setStatus('initializing');

      const launchInstance = () => {
        if (!mountedRef.current || sessionTokenRef.current !== myToken || manualStopRef.current) {
          return;
        }

        const instance = new Ctor();
        instance.lang = options?.lang || 'en-US';
        instance.continuous = continuous;
        instance.interimResults = true;
        instance.maxAlternatives = 1;

        instance.onstart = () => {
          if (!mountedRef.current || recognitionRef.current !== instance) return;
          statusRef.current = 'listening';
          setStatus('listening');
          callbacksRef.current.onStart?.();
        };

        instance.onresult = (event) => {
          if (!mountedRef.current || recognitionRef.current !== instance) return;
          consecutiveRestartsRef.current = 0;
          let interim = '';
          let finalChunk = '';

          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            const transcript = result[0]?.transcript ?? '';
            if (result.isFinal) {
              finalChunk += transcript;
            } else {
              interim += transcript;
            }
          }

          const trimmedInterim = interim.trim();
          setInterimText(trimmedInterim);
          if (trimmedInterim) {
            callbacksRef.current.onInterim?.(trimmedInterim);
          }

          const trimmedFinal = finalChunk.trim();
          if (trimmedFinal) {
            callbacksRef.current.onFinal?.(trimmedFinal);
            setInterimText('');
          }
        };

        instance.onerror = (event) => {
          if (!mountedRef.current || recognitionRef.current !== instance) return;
          const message = formatRecognitionError(event.error);

          if (FATAL_ERRORS.has(event.error)) {
            shouldRestartRef.current = false;
            manualStopRef.current = true;
            if (message) setError(message);
            statusRef.current = 'idle';
            setStatus('idle');
            setInterimText('');
            callbacksRef.current.onError?.(event.error, message);
            return;
          }

          if (event.error === 'no-speech') {
            if (!continuousRef.current && message) {
              setError(message);
            }
            callbacksRef.current.onError?.(event.error, message);
            return;
          }

          if (event.error === 'network') {
            shouldRestartRef.current = false;
            if (message) setError(message);
            callbacksRef.current.onError?.(event.error, message);
            return;
          }

          if (message) {
            setError(message);
          }
          callbacksRef.current.onError?.(event.error, message);
        };

        instance.onend = () => {
          if (!mountedRef.current || recognitionRef.current !== instance) return;

          const canAutoRestart =
            !manualStopRef.current &&
            continuousRef.current &&
            shouldRestartRef.current &&
            consecutiveRestartsRef.current < maxRestartsRef.current;

          if (canAutoRestart) {
            consecutiveRestartsRef.current += 1;
            callbacksRef.current.onEnd?.(true);
            statusRef.current = 'initializing';
            setStatus('initializing');
            restartTimerRef.current = window.setTimeout(() => {
              if (
                !mountedRef.current ||
                manualStopRef.current ||
                !shouldRestartRef.current ||
                recognitionRef.current !== instance ||
                sessionTokenRef.current !== myToken
              ) {
                return;
              }
              try {
                instance.start();
              } catch {
                recognitionRef.current = null;
                statusRef.current = 'idle';
                if (mountedRef.current) {
                  setStatus('idle');
                  setInterimText('');
                  callbacksRef.current.onEnd?.(false);
                }
              }
            }, 220);
            return;
          }

          recognitionRef.current = null;
          statusRef.current = 'idle';
          setStatus('idle');
          setInterimText('');
          callbacksRef.current.onEnd?.(false);
        };

        recognitionRef.current = instance;
        try {
          // Wait for instance.onstart before marking status as 'listening'
          instance.start();
        } catch {
          recognitionRef.current = null;
          statusRef.current = 'idle';
          setStatus('idle');
          const msg = 'Unable to start voice recognition. Please try again.';
          setError(msg);
          callbacksRef.current.onError?.('start-failed', msg);
        }
      };

      if (hadActiveInstance) {
        // Brief audio-session release window prevents Chromium abort/not-allowed race conditions
        startDelayTimerRef.current = window.setTimeout(launchInstance, 90);
      } else {
        launchInstance();
      }
    },
    [clearTimers, teardownInstance],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionTokenRef.current += 1;
      manualStopRef.current = true;
      shouldRestartRef.current = false;
      clearTimers();
      teardownInstance(recognitionRef.current);
      recognitionRef.current = null;
    };
  }, [clearTimers, teardownInstance]);

  return {
    isSupported,
    status,
    interimText,
    error,
    clearError,
    start,
    stop,
  };
}
