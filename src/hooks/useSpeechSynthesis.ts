import {useCallback, useEffect, useRef, useState} from 'react';

export interface WordRange {
  start: number;
  end: number;
}

export type SpeechStatus = 'idle' | 'playing' | 'paused';

export interface SpeakOptions {
  key?: string;
  rateOverride?: number;
  volumeOverride?: number;
  lang?: string;
  onEnd?: () => void;
  onError?: (msg: string) => void;
}

const DEVANAGARI_RE = /[\u0900-\u097F]/;

function detectTextLang(text: string, fallback = 'en-US'): string {
  if (DEVANAGARI_RE.test(text)) return 'hi-IN';
  return fallback;
}

function scoreVoiceQuality(voice: SpeechSynthesisVoice): number {
  let score = 0;
  const name = voice.name.toLowerCase();
  if (name.includes('natural') || name.includes('neural') || name.includes('enhanced') || name.includes('premium')) {
    score += 4;
  }
  if (name.includes('google')) score += 3;
  if (voice.localService) score += 2;
  if (voice.default) score += 1;
  return score;
}

function selectBestVoice(
  list: SpeechSynthesisVoice[],
  targetLang: string,
  preferredUri: string,
  isHindiText: boolean,
): SpeechSynthesisVoice | undefined {
  if (!list.length) return undefined;

  const langLower = targetLang.toLowerCase();
  const baseLang = langLower.split('-')[0];
  const pickBest = (candidates: SpeechSynthesisVoice[]) =>
    candidates.length
      ? [...candidates].sort((a, b) => scoreVoiceQuality(b) - scoreVoiceQuality(a))[0]
      : undefined;

  // For Hindi Devanagari text, NEVER fall back to an English voice if a Hindi voice exists.
  if (isHindiText) {
    const manual = list.find((v) => v.voiceURI === preferredUri);
    if (manual && manual.lang.toLowerCase().startsWith('hi')) {
      return manual;
    }
    return (
      pickBest(list.filter((v) => v.lang.toLowerCase() === 'hi-in')) ||
      pickBest(list.filter((v) => v.lang.toLowerCase().startsWith('hi'))) ||
      manual ||
      pickBest(list.filter((v) => v.default)) ||
      list[0]
    );
  }

  const manual = list.find((v) => v.voiceURI === preferredUri);
  if (manual && manual.lang.toLowerCase().startsWith(baseLang)) return manual;

  // Prefer en-IN -> en-US for English when no matching manual voice is set.
  if (baseLang === 'en') {
    return (
      pickBest(list.filter((v) => v.lang.toLowerCase() === 'en-in')) ||
      pickBest(list.filter((v) => v.lang.toLowerCase() === 'en-us')) ||
      pickBest(list.filter((v) => v.lang.toLowerCase().startsWith('en'))) ||
      manual ||
      pickBest(list.filter((v) => v.default)) ||
      list[0]
    );
  }

  return (
    pickBest(list.filter((v) => v.lang.toLowerCase() === langLower)) ||
    pickBest(list.filter((v) => v.lang.toLowerCase().startsWith(baseLang))) ||
    manual ||
    pickBest(list.filter((v) => v.default)) ||
    list[0]
  );
}

/**
 * Splits long text into <= maxLen sentence chunks to prevent Chrome/Edge's
 * 15-second silent cutoff on long single SpeechSynthesisUtterance instances.
 */
function splitIntoChunks(text: string, maxLen = 240): Array<{text: string; offset: number}> {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxLen) return [{text, offset: 0}];

  const chunks: Array<{text: string; offset: number}> = [];
  const sentenceRe = /[^.!?\u0964\n]+[.!?\u0964\n]*/g;
  let match: RegExpExecArray | null;
  let current = '';
  let currentOffset = 0;

  while ((match = sentenceRe.exec(text)) !== null) {
    const part = match[0];
    if (!part.trim()) continue;

    if (current && current.length + part.length > maxLen) {
      chunks.push({text: current, offset: currentOffset});
      current = part;
      currentOffset = match.index;
    } else if (!current) {
      current = part;
      currentOffset = match.index;
    } else {
      current += part;
    }

    // Hard-split any single sentence still exceeding maxLen at whitespace.
    while (current.length > maxLen) {
      let splitAt = current.lastIndexOf(' ', maxLen);
      if (splitAt <= 0) splitAt = maxLen;
      chunks.push({text: current.slice(0, splitAt), offset: currentOffset});
      const rest = current.slice(splitAt);
      const leadingWs = rest.length - rest.trimStart().length;
      current = rest.trimStart();
      currentOffset += splitAt + leadingWs;
    }
  }

  if (current.trim()) {
    chunks.push({text: current, offset: currentOffset});
  }

  return chunks.length ? chunks : [{text, offset: 0}];
}

export function useSpeechSynthesis(defaultRate = 1, defaultVolume = 1) {
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');
  const [rate, setRate] = useState<number>(defaultRate);
  const [volume, setVolume] = useState<number>(Math.min(1, Math.max(0, defaultVolume)));
  const [status, setStatus] = useState<SpeechStatus>('idle');
  const [activeRange, setActiveRange] = useState<WordRange | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [boundarySeen, setBoundarySeen] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSpokenText, setLastSpokenText] = useState<string>('');

  const sessionIdRef = useRef<number>(0);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const sourceTextRef = useRef<string>('');
  const lastSpokenTextRef = useRef<string>('');
  const lastSpokenKeyRef = useRef<string | undefined>(undefined);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    setRate(defaultRate);
  }, [defaultRate]);

  useEffect(() => {
    setVolume(Math.min(1, Math.max(0, defaultVolume)));
  }, [defaultVolume]);

  useEffect(() => {
    if (!supported) return;

    const loadVoices = () => {
      const list = window.speechSynthesis.getVoices();
      voicesRef.current = list;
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
    sessionIdRef.current += 1;
    utteranceRef.current = null;
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending || window.speechSynthesis.paused) {
      window.speechSynthesis.cancel();
    }
    setStatus('idle');
    setActiveRange(null);
    setActiveKey(null);
  }, [supported]);

  useEffect(() => {
    return () => {
      if (supported) {
        sessionIdRef.current += 1;
        utteranceRef.current = null;
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending || window.speechSynthesis.paused) {
          window.speechSynthesis.cancel();
        }
      }
    };
  }, [supported]);

  const speak = useCallback(
    (text: string, options?: SpeakOptions) => {
      if (!supported) {
        const msg = 'Text-to-speech is not supported by this browser. Try Chrome, Edge, or Safari.';
        setError(msg);
        options?.onError?.(msg);
        return;
      }

      const trimmed = text.trim();
      if (!trimmed) {
        const msg = 'There is no text available to read aloud.';
        setError(msg);
        options?.onError?.(msg);
        return;
      }

      setError(null);
      const mySession = sessionIdRef.current + 1;
      sessionIdRef.current = mySession;
      utteranceRef.current = null;

      // Only cancel when the engine is actually speaking or queued; calling cancel()
      // unconditionally before speak() causes silent dropped audio in Chromium.
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
      // Recover from Chromium's stuck-paused state.
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }

      setBoundarySeen(false);
      sourceTextRef.current = text;
      lastSpokenTextRef.current = text;
      lastSpokenKeyRef.current = options?.key;
      setLastSpokenText(text);
      setStatus('playing');
      setActiveKey(options?.key ?? null);

      // Read fresh voices synchronously in case state has not hydrated yet.
      const availableVoices = window.speechSynthesis.getVoices();
      if (availableVoices.length > 0 && availableVoices.length !== voicesRef.current.length) {
        voicesRef.current = availableVoices;
        setVoices(availableVoices);
      }

      const isHindi = DEVANAGARI_RE.test(text);
      const targetLang = options?.lang || detectTextLang(text, 'en-US');
      const chosenVoice = selectBestVoice(
        availableVoices.length ? availableVoices : voicesRef.current,
        targetLang,
        selectedVoiceUri,
        isHindi,
      );
      const safeRate = Math.min(2, Math.max(0.5, options?.rateOverride ?? rate));
      const safeVolume = Math.min(1, Math.max(0, options?.volumeOverride ?? volume));
      const chunks = splitIntoChunks(text);

      const speakChunk = (index: number) => {
        if (sessionIdRef.current !== mySession) return;
        const chunk = chunks[index];
        if (!chunk) {
          utteranceRef.current = null;
          setStatus('idle');
          setActiveRange(null);
          setActiveKey(null);
          options?.onEnd?.();
          return;
        }

        const utterance = new SpeechSynthesisUtterance(chunk.text);
        utterance.rate = safeRate;
        utterance.pitch = 1;
        utterance.volume = safeVolume;
        utterance.lang = chosenVoice ? chosenVoice.lang : targetLang;
        if (chosenVoice) {
          utterance.voice = chosenVoice;
        }

        utterance.onstart = () => {
          if (sessionIdRef.current !== mySession) return;
          setStatus('playing');
          setActiveKey(options?.key ?? null);
        };

        utterance.onpause = () => {
          if (sessionIdRef.current !== mySession) return;
          setStatus('paused');
        };

        utterance.onresume = () => {
          if (sessionIdRef.current !== mySession) return;
          setStatus('playing');
        };

        utterance.onboundary = (event) => {
          if (sessionIdRef.current !== mySession) return;
          if (event.name !== 'word' && event.charIndex === undefined) return;
          setBoundarySeen(true);
          const localStart = event.charIndex;
          const globalStart = chunk.offset + localStart;
          if (typeof event.charLength === 'number' && event.charLength > 0) {
            setActiveRange({start: globalStart, end: globalStart + event.charLength});
          } else {
            const rest = chunk.text.slice(localStart);
            const match = rest.match(/^\S+/);
            const len = match ? match[0].length : 1;
            setActiveRange({start: globalStart, end: globalStart + len});
          }
        };

        utterance.onend = () => {
          if (sessionIdRef.current !== mySession) return;
          if (index + 1 < chunks.length) {
            speakChunk(index + 1);
          } else {
            utteranceRef.current = null;
            setStatus('idle');
            setActiveRange(null);
            setActiveKey(null);
            options?.onEnd?.();
          }
        };

        utterance.onerror = (event) => {
          if (sessionIdRef.current !== mySession) return;
          if (event.error === 'interrupted' || event.error === 'canceled') {
            return;
          }
          utteranceRef.current = null;
          setStatus('idle');
          setActiveRange(null);
          setActiveKey(null);
          const msg =
            event.error === 'not-allowed'
              ? 'Speech playback was blocked by browser autoplay settings. Click Listen again to play.'
              : event.error === 'audio-busy'
                ? 'Audio output is busy. Please wait a moment and try again.'
                : 'Unable to play speech with the selected voice. Try another voice or browser.';
          setError(msg);
          options?.onError?.(msg);
        };

        utteranceRef.current = utterance;
        window.speechSynthesis.speak(utterance);
      };

      speakChunk(0);
    },
    [rate, selectedVoiceUri, supported, volume],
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

  const selectedVoiceName =
    voices.find((v) => v.voiceURI === selectedVoiceUri)?.name || '';

  return {
    supported,
    voices,
    selectedVoiceUri,
    selectedVoiceName,
    setSelectedVoiceUri,
    rate,
    setRate,
    volume,
    setVolume,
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
