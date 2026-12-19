import {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Copy,
  Download,
  Mic,
  MicOff,
  Pause,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {CAPTION_LANGUAGES} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import type {PageId} from '../types';
import {copyToClipboard, downloadTextFile} from '../utils/fileHelpers';

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: {transcript: string};
    };
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((e: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

interface CaptionLine {
  id: string;
  text: string;
  time: string;
}

interface LiveCaptionsPageProps {
  onNavigate: (page: PageId) => void;
}

export function LiveCaptionsPage({onNavigate}: LiveCaptionsPageProps) {
  const {recordActivity, notify} = useAccessibility();

  const ctor = getSpeechRecognitionCtor();
  const isSupported = ctor !== null;

  const [language, setLanguage] = useState('en-US');
  const [captionScale, setCaptionScale] = useState<'normal' | 'large' | 'xl'>('large');
  const [status, setStatus] = useState<'idle' | 'listening' | 'paused'>('idle');
  const [finalLines, setFinalLines] = useState<CaptionLine[]>([]);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const statusRef = useRef<'idle' | 'listening' | 'paused'>('idle');
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({behavior: 'smooth', block: 'end'});
  }, [finalLines, interimText]);

  useEffect(() => {
    return () => {
      statusRef.current = 'idle';
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore teardown errors
        }
      }
    };
  }, []);

  const stopSession = () => {
    statusRef.current = 'idle';
    setStatus('idle');
    setInterimText('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
  };

  const pauseSession = () => {
    statusRef.current = 'paused';
    setStatus('paused');
    setInterimText('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
  };

  const startSession = (isResume = false) => {
    const Recognition = getSpeechRecognitionCtor();
    if (!Recognition) {
      setError('Speech recognition is not available in this browser.');
      return;
    }

    setError(null);
    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = language;

    recognition.onstart = () => {
      setStatus('listening');
      statusRef.current = 'listening';
      if (!isResume) {
        recordActivity('captions', `Live captions (${language})`);
      }
    };

    recognition.onresult = (event) => {
      let liveInterim = '';
      const newFinal: CaptionLine[] = [];

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript?.trim();
        if (!transcript) continue;
        if (res.isFinal) {
          newFinal.push({
            id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            text: transcript,
            time: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'}),
          });
        } else {
          liveInterim += (liveInterim ? ' ' : '') + transcript;
        }
      }

      if (newFinal.length > 0) {
        setFinalLines((prev) => [...prev, ...newFinal]);
      }
      setInterimText(liveInterim);
    };

    recognition.onerror = (event) => {
      if (event.error === 'aborted') return;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setError(
          'Microphone permission was denied. Allow microphone access in your browser settings and try again.',
        );
        stopSession();
        return;
      }
      if (event.error === 'no-speech') {
        return;
      }
      if (event.error === 'audio-capture') {
        setError('No working microphone was detected on this device.');
        stopSession();
        return;
      }
      if (event.error === 'network') {
        setError('Speech recognition requires an active network connection in this browser.');
        stopSession();
        return;
      }
      setError(`Speech recognition stopped (${event.error}).`);
      stopSession();
    };

    recognition.onend = () => {
      // Automatically keep listening if user did not explicitly pause or stop.
      if (statusRef.current === 'listening') {
        try {
          recognition.start();
        } catch {
          setStatus('idle');
          statusRef.current = 'idle';
        }
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setError('Could not start microphone recognition. Make sure another tab is not locking the mic.');
      setStatus('idle');
      statusRef.current = 'idle';
    }
  };

  const fullTranscript = finalLines
    .map((line) => `[${line.time}] ${line.text}`)
    .concat(interimText ? [interimText] : [])
    .join('\n');

  const handleCopy = async () => {
    const ok = await copyToClipboard(fullTranscript);
    notify(ok ? 'Transcript copied to clipboard.' : 'Nothing to copy yet.', ok ? 'success' : 'error');
  };

  const handleDownload = () => {
    if (!fullTranscript.trim()) return;
    downloadTextFile(`accessify-captions-${new Date().toISOString().slice(0, 10)}.txt`, fullTranscript);
    notify('Transcript downloaded.', 'success');
  };

  const handleClear = () => {
    setFinalLines([]);
    setInterimText('');
    setError(null);
    notify('Captions cleared.');
  };

  const captionSizeClass =
    captionScale === 'xl'
      ? 'text-2xl sm:text-4xl leading-snug'
      : captionScale === 'large'
        ? 'text-xl sm:text-3xl leading-relaxed'
        : 'text-lg sm:text-xl leading-relaxed';

  return (
    <WorkspaceLayout
      currentPage="captions"
      onNavigate={onNavigate}
      title="Live Caption Studio"
      subtitle="Convert microphone speech into large, high-contrast captions in real time using browser speech recognition."
    >
      {/* Honest Unsupported Browser Fallback */}
      {!isSupported ? (
        <section
          role="alert"
          className="hc-border rounded-xl border border-[var(--warning)] bg-[var(--warning-soft)] p-6 sm:p-8 max-w-3xl"
        >
          <div className="flex items-start gap-4">
            <MicOff className="mt-1 h-7 w-7 shrink-0 text-[var(--warning)]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-xl font-bold text-[var(--ink)]">
                Live speech recognition is not supported in this browser
              </h2>
              <p className="mt-3 text-sm sm:text-base text-[var(--ink)] leading-relaxed">
                ACCESSIFY uses the real Web Speech API (<code className="font-mono-num">SpeechRecognition</code>)
                directly inside your browser and never simulates fake captions.
              </p>
              <div className="mt-5 space-y-2 text-sm text-[var(--ink-muted)]">
                <p>
                  <strong className="text-[var(--ink)]">Supported browsers:</strong> Google Chrome
                  (desktop &amp; Android), Microsoft Edge, and Safari on macOS / iOS.
                </p>
                <p>
                  <strong className="text-[var(--ink)]">Limitations:</strong> Firefox does not ship
                  built-in Web Speech recognition by default, and some browsers send microphone audio
                  to their own cloud speech service.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="mt-6 inline-flex min-h-[42px] items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Controls Toolbar */}
          <section
            aria-label="Caption controls"
            className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex flex-wrap items-center gap-3">
              {status === 'listening' ? (
                <button
                  type="button"
                  onClick={pauseSession}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
                >
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  <span>Pause</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startSession(status === 'paused')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] whitespace-nowrap"
                >
                  {status === 'paused' ? (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Resume Listening</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" aria-hidden="true" />
                      <span>Start Captions</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={stopSession}
                disabled={status === 'idle'}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--border-strong)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 whitespace-nowrap"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                <span>Stop</span>
              </button>

              <span className="text-xs font-medium text-[var(--ink-muted)] pl-1">
                {status === 'listening'
                  ? 'Listening to microphone'
                  : status === 'paused'
                    ? 'Paused'
                    : 'Ready to start'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="caption-lang" className="text-xs font-semibold text-[var(--ink-muted)] whitespace-nowrap">
                  Language
                </label>
                <select
                  id="caption-lang"
                  value={language}
                  disabled={status === 'listening'}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)] disabled:opacity-60"
                >
                  {CAPTION_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-[var(--surface-subtle)] p-1" role="group" aria-label="Caption text size">
                {(['normal', 'large', 'xl'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setCaptionScale(sz)}
                    aria-pressed={captionScale === sz}
                    className={`min-h-[34px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                      captionScale === sz
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {sz === 'normal' ? 'A' : sz === 'large' ? 'A+' : 'A++'}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {error && (
            <div
              role="alert"
              className="hc-border flex items-start gap-3 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--ink)]"
            >
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
              <p>{error}</p>
            </div>
          )}

          {/* Large Readable Caption Display */}
          <section
            aria-label="Live caption output"
            aria-live="polite"
            className="hc-border min-h-[360px] max-h-[540px] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--navy)] p-6 sm:p-10 text-white"
          >
            {finalLines.length === 0 && !interimText ? (
              <div className="flex min-h-[280px] flex-col items-center justify-center text-center text-slate-300">
                <Mic className="h-10 w-10 text-blue-400" aria-hidden="true" />
                <p className="mt-4 font-display text-lg font-semibold text-white">
                  {status === 'listening' ? 'Speak clearly into your microphone…' : 'Captions will appear here'}
                </p>
                <p className="mt-2 max-w-md text-sm text-slate-300">
                  Press Start Captions and grant microphone permission when prompted. Spoken words
                  are rendered in large high-contrast typography as you talk.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {finalLines.map((line) => (
                  <p key={line.id} className={`${captionSizeClass} font-medium text-white`}>
                    <span className="mr-3 align-middle font-mono-num text-xs text-slate-400">
                      {line.time}
                    </span>
                    {line.text}
                  </p>
                ))}
                {interimText && (
                  <p className={`${captionSizeClass} font-normal italic text-blue-200`}>
                    {interimText}
                  </p>
                )}
                <div ref={scrollEndRef} />
              </div>
            )}
          </section>

          {/* Transcript Export & Limitations Note */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={!fullTranscript.trim()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Copy Transcript</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={!fullTranscript.trim()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download TXT</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={finalLines.length === 0 && !interimText}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
            <p className="text-xs text-[var(--ink-subtle)] max-w-md sm:text-right">
              Recognition accuracy depends on microphone quality, background noise, and your browser’s
              supported speech languages. Transcripts stay in memory only.
            </p>
          </div>
        </div>
      )}
    </WorkspaceLayout>
  );
}
