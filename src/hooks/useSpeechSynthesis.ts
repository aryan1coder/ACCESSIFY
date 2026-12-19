import {useCallback, useEffect, useRef, useState} from 'react';

export interface WordRange {
  start: number;
  end: number;
}

export type SpeechStatus = 'idle' | 'playing' | 'paused';

export interface SpeakOptions {
  key?: string;
  rateOverride?: number;
  onEnd?: () => void;
  onError?: (msg: string) => void;
}

export function useSpeechSynthesis(defaultRate = 1) {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [rate, setRate] = useState<number>(defaultRate);
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [activeRange, setActiveRange] = useState<WordRange | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [boundarySeen, setBoundarySeen] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState<string>('');

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const sourceTextRef = useRef<string>('');
  const lastSpokenTextRef = useRef<string>('');
  const lastSpokenKeyRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    setRate(defaultRate);
  }, [defaultRate]);

  useEffect(() => {
    if (!supported) return;

    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      setVoices(list);
      setSelectedVoiceUri((prev) => {
        if (prev && list.some((v) => v.voiceURI === prev)) return prev;
        const preferred =
          list.find((v) => v.default) || list.find((v) => v.lang.startsWith('en')) || list[0];
        return preferred ? preferred.voiceURI : '';
      });
    };

    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, [supported]);

  const stop = useCallback(() => {
    if (!supported) return;
    utteranceRef.current = null;
    window.speechSynthesis.cancel();
    setStatus('idle');
    setActiveRange(null);
    setActiveKey(null);
  }, [supported]);

  useEffect(() => {
    return () => {
      if (supported) {
        utteranceRef.current = null;
        window.speechSynthesis.cancel();
      }
    };
  }, [supported]);

  const speak = useCallback(
    (text: string, options?: SpeakOptions) => {
      if (!supported) {
        const msg = 'Text-to-speech is not supported by this browser.';
        setError(msg);
        options?.onError?.(msg);
        return;
      }
      const trimmed = text.trim();
      if (!trimmed) return;

      setError(null);
      utteranceRef.current = null;
      window.speechSynthesis.cancel();
      setBoundarySeen(false);
      sourceTextRef.current = text;
      lastSpokenTextRef.current = text;
      lastSpokenKeyRef.current = options?.key;
      setLastSpokenText(text);

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = Math.min(2, Math.max(0.5, options?.rateOverride ?? rate));

      const chosenVoice = voices.find((v) => v.voiceURI === selectedVoiceUri);
      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang;
      }

      utterance.onstart = () => {
        if (utteranceRef.current !== utterance) return;
        setStatus('playing');
        setActiveKey(options?.key ?? null);
      };

      utterance.onpause = () => {
        if (utteranceRef.current !== utterance) return;
        setStatus('paused');
      };

      utterance.onresume = () => {
        if (utteranceRef.current !== utterance) return;
        setStatus('playing');
      };

      utterance.onboundary = (event) => {
        if (utteranceRef.current !== utterance) return;
        if (event.name !== 'word' && event.charIndex === undefined) return;
        setBoundarySeen(true);
        const start = event.charIndex;
        const src = sourceTextRef.current;
        if (typeof event.charLength === 'number' && event.charLength > 0) {
          setActiveRange({start, end: start + event.charLength});
        } else {
          const rest = src.slice(start);
          const match = rest.match(/^\S+/);
          const len = match ? match[0].length : 1;
          setActiveRange({start, end: start + len});
        }
      };

      utterance.onend = () => {
        if (utteranceRef.current !== utterance) return;
        utteranceRef.current = null;
        setStatus('idle');
        setActiveRange(null);
        setActiveKey(null);
        options?.onEnd?.();
      };

      utterance.onerror = (event) => {
        if (utteranceRef.current !== utterance) return;
        if (event.error === 'interrupted' || event.error === 'canceled') {
          return;
        }
        utteranceRef.current = null;
        setStatus('idle');
        setActiveRange(null);
        setActiveKey(null);
        const msg =
          'Unable to play speech with the selected voice. Try another voice or browser.';
        setError(msg);
        options?.onError?.(msg);
      };

      utteranceRef.current = utterance;
      window.speechSynthesis.speak(utterance);
    },
    [rate, selectedVoiceUri, supported, voices],
  );

  const repeat = useCallback(
    (key?: string) => {
      const text = lastSpokenTextRef.current;
      if (!text.trim()) return;
      speak(text, {key: key ?? lastSpokenKeyRef.current});
    },
    [speak],
  );

  const pause = useCallback(() => {
    if (!supported || status !== 'playing') return;
    window.speechSynthesis.pause();
    setStatus('paused');
  }, [status, supported]);

  const resume = useCallback(() => {
    if (!supported || status !== 'paused') return;
    window.speechSynthesis.resume();
    setStatus('playing');
  }, [status, supported]);

  return {
    supported,
    voices,
    selectedVoiceUri,
    setSelectedVoiceUri,
    rate,
    setRate,
    status,
    activeRange,
    activeKey,
    boundarySeen,
    error,
    lastSpokenText,
    speak,
    repeat,
    pause,
    resume,
    stop,
  };
}
