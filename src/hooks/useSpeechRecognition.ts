import {useCallback, useEffect, useRef, useState} from 'react';

export type RecognitionStatus = 'idle' | 'listening';

export interface StartRecognitionOptions {
  lang?: string;
  continuous?: boolean;
  onFinal?: (text: string) => void;
  onInterim?: (text: string) => void;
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

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const FATAL_ERRORS = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'bad-grammar']);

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
  const callbacksRef = useRef<{
    onFinal?: (text: string) => void;
    onInterim?: (text: string) => void;
  }>({});

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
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
    manualStopRef.current = true;
    shouldRestartRef.current = false;
    clearRestartTimer();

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
        // Ignore stop errors if recognition was already ended
      }
    }

    statusRef.current = 'idle';
    if (mountedRef.current) {
      setStatus('idle');
      setInterimText('');
    }
  }, [clearRestartTimer]);

  const start = useCallback(
    (options?: StartRecognitionOptions) => {
      const Ctor = getSpeechRecognitionConstructor();
      if (!Ctor) {
        setError('Voice recognition is not supported in this browser.');
        return;
      }

      clearRestartTimer();
      if (recognitionRef.current) {
        teardownInstance(recognitionRef.current);
        recognitionRef.current = null;
      }

      const continuous = options?.continuous ?? false;
      continuousRef.current = continuous;
      manualStopRef.current = false;
      shouldRestartRef.current = continuous;
      callbacksRef.current = {
        onFinal: options?.onFinal,
        onInterim: options?.onInterim,
      };

      setError(null);
      setInterimText('');

      const instance = new Ctor();
      instance.lang = options?.lang || 'en-US';
      instance.continuous = continuous;
      instance.interimResults = true;
      instance.maxAlternatives = 1;

      instance.onstart = () => {
        if (!mountedRef.current || recognitionRef.current !== instance) return;
        statusRef.current = 'listening';
        setStatus('listening');
      };

      instance.onresult = (event) => {
        if (!mountedRef.current || recognitionRef.current !== instance) return;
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
        callbacksRef.current.onInterim?.(trimmedInterim);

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
          return;
        }

        if (event.error === 'no-speech') {
          if (!continuousRef.current && message) {
            setError(message);
          }
          return;
        }

        if (event.error === 'network' && message) {
          shouldRestartRef.current = false;
          setError(message);
          return;
        }

        if (message) {
          setError(message);
        }
      };

      instance.onend = () => {
        if (!mountedRef.current || recognitionRef.current !== instance) return;

        if (
          !manualStopRef.current &&
          continuousRef.current &&
          shouldRestartRef.current &&
          statusRef.current === 'listening'
        ) {
          clearRestartTimer();
          restartTimerRef.current = window.setTimeout(() => {
            if (
              !mountedRef.current ||
              manualStopRef.current ||
              !shouldRestartRef.current ||
              recognitionRef.current !== instance
            ) {
              return;
            }
            try {
              instance.start();
            } catch {
              statusRef.current = 'idle';
              if (mountedRef.current) {
                setStatus('idle');
                setInterimText('');
              }
            }
          }, 150);
          return;
        }

        recognitionRef.current = null;
        statusRef.current = 'idle';
        setStatus('idle');
        setInterimText('');
      };

      recognitionRef.current = instance;
      try {
        instance.start();
        statusRef.current = 'listening';
        setStatus('listening');
      } catch {
        recognitionRef.current = null;
        statusRef.current = 'idle';
        setStatus('idle');
        setError('Unable to start voice recognition. Please try again.');
      }
    },
    [clearRestartTimer, teardownInstance],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      manualStopRef.current = true;
      shouldRestartRef.current = false;
      clearRestartTimer();
      teardownInstance(recognitionRef.current);
      recognitionRef.current = null;
    };
  }, [clearRestartTimer, teardownInstance]);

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
