import {useEffect, useRef, useState} from 'react';
import {
  Copy,
  Download,
  Mic,
  MicOff,
  Pause,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import {StatusBanner} from '../components/GlassUI';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {CAPTION_LANGUAGES} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import {useSpeechRecognition} from '../hooks/useSpeechRecognition';
import type {PageId} from '../types';
import {copyToClipboard, downloadTextFile} from '../utils/fileHelpers';

interface CaptionLine {
  id: string;
  text: string;
  time: string;
}

interface LiveCaptionsPageProps {
  onNavigate: (page: PageId) => void;
}

export function LiveCaptionsPage({onNavigate}: LiveCaptionsPageProps) {
  const {preferences, recordActivity, notify} = useAccessibility();
  const recognition = useSpeechRecognition();

  const [language, setLanguage] = useState('en-US');
  const [captionScale, setCaptionScale] = useState<'normal' | 'large' | 'xl'>('large');
  const [paused, setPaused] = useState(false);
  const [finalLines, setFinalLines] = useState<CaptionLine[]>([]);

  const scrollEndRef = useRef<HTMLDivElement>(null);

  const effectiveStatus: 'idle' | 'listening' | 'paused' =
    recognition.status === 'listening' ? 'listening' : paused ? 'paused' : 'idle';

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({
      behavior: preferences.reducedMotion ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [finalLines, recognition.interimText, preferences.reducedMotion]);

  const startSession = (isResume = false) => {
    setPaused(false);
    recognition.start({
      lang: language,
      continuous: true,
      onFinal: (transcript) => {
        setFinalLines((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${prev.length}-${Math.random().toString(36).slice(2, 6)}`,
            text: transcript,
            time: new Date().toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
          },
        ]);
      },
    });
    if (!isResume) {
      recordActivity('captions', `Live captions (${language})`);
    }
  };

  const pauseSession = () => {
    setPaused(true);
    recognition.stop();
  };

  const stopSession = () => {
    setPaused(false);
    recognition.stop();
  };

  const fullTranscript = finalLines
    .map((line) => `[${line.time}] ${line.text}`)
    .concat(recognition.interimText ? [recognition.interimText] : [])
    .join('\n');

  const handleCopy = async () => {
    const ok = await copyToClipboard(fullTranscript);
    notify(
      ok ? 'Transcript copied to clipboard.' : 'Nothing to copy yet.',
      ok ? 'success' : 'error',
    );
  };

  const handleDownload = () => {
    if (!fullTranscript.trim()) return;
    downloadTextFile(
      `accessify-captions-${new Date().toISOString().slice(0, 10)}.txt`,
      fullTranscript,
    );
    notify('Transcript downloaded.', 'success');
  };

  const handleClear = () => {
    setFinalLines([]);
    recognition.clearError();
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
      shortTitle="Live Captions"
      subtitle="Convert microphone speech into large, high-contrast captions in real time using browser speech recognition."
    >
      {/* Honest Unsupported Browser Fallback */}
      {!recognition.isSupported ? (
        <div className="max-w-3xl space-y-4">
          <StatusBanner
            tone="warning"
            title="Live speech recognition is not supported in this browser"
            action={
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="inline-flex min-h-[44px] items-center rounded-[14px] glass-btn-secondary px-4 py-2 text-xs font-semibold whitespace-nowrap"
              >
                Return to Dashboard
              </button>
            }
          >
            <div className="space-y-3 mt-1">
              <p>
                ACCESSIFY uses the real Web Speech API (
                <code className="font-mono-num">SpeechRecognition</code>) directly inside your
                browser and never simulates fake captions.
              </p>
              <p>
                <strong className="font-semibold">Supported browsers:</strong> Google Chrome
                (desktop &amp; Android), Microsoft Edge, and Safari on macOS / iOS.
              </p>
              <p>
                <strong className="font-semibold">Limitations:</strong> Firefox does not ship
                built-in Web Speech recognition by default, and some browsers send microphone audio
                to their own cloud speech service.
              </p>
            </div>
          </StatusBanner>
          <div className="glass-panel rounded-[24px] p-6 flex items-center gap-4">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--ink-muted)] hc-icon-tile">
              <MicOff className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
              You can still use Image Understanding Studio, Smart Text Reader, and AI Assistant in
              this browser, or reopen Live Captions in Chrome, Edge, or Safari.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Controls Toolbar */}
          <section
            aria-label="Caption controls"
            className="glass-panel rounded-[24px] p-4 md:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex flex-wrap items-center gap-3">
              {effectiveStatus === 'listening' ? (
                <button
                  type="button"
                  onClick={pauseSession}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-5 py-2.5 text-sm font-semibold whitespace-nowrap"
                >
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  <span>Pause</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startSession(effectiveStatus === 'paused')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-5 py-2.5 text-sm font-semibold whitespace-nowrap"
                >
                  {effectiveStatus === 'paused' ? (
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
                disabled={effectiveStatus === 'idle'}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold disabled:opacity-55 whitespace-nowrap"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                <span>Stop</span>
              </button>

              {/* Quiet borderless status dot + text */}
              <span
                role="status"
                className="inline-flex min-h-[44px] items-center gap-2 px-1.5 text-xs font-medium text-[var(--ink-muted)] whitespace-nowrap"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    effectiveStatus === 'listening'
                      ? 'bg-[var(--accent)]'
                      : effectiveStatus === 'paused'
                        ? 'bg-[var(--warning)]'
                        : 'bg-[var(--ink-subtle)]'
                  }`}
                />
                <span>
                  {effectiveStatus === 'listening'
                    ? 'Listening live'
                    : effectiveStatus === 'paused'
                      ? 'Paused'
                      : 'Ready to start'}
                </span>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="caption-lang"
                  className="text-xs font-semibold text-[var(--ink-muted)] whitespace-nowrap"
                >
                  Language
                </label>
                <select
                  id="caption-lang"
                  value={language}
                  disabled={effectiveStatus === 'listening'}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="glass-input min-h-[44px] rounded-[12px] px-3 pr-8 py-1.5 text-sm truncate whitespace-nowrap disabled:opacity-60"
                >
                  {CAPTION_LANGUAGES.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>

              <div
                className="surface-inset flex items-center gap-1 rounded-[14px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] p-1"
                role="group"
                aria-label="Caption text size"
              >
                {(['normal', 'large', 'xl'] as const).map((sz) => {
                  const active = captionScale === sz;
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setCaptionScale(sz)}
                      aria-pressed={active}
                      aria-label={
                        sz === 'normal'
                          ? 'Standard caption size'
                          : sz === 'large'
                            ? 'Large caption size'
                            : 'Extra large caption size'
                      }
                      className={`min-h-[44px] min-w-[44px] rounded-[10px] px-2.5 text-xs font-bold transition-colors ${
                        active
                          ? 'hc-primary bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {sz === 'normal' ? 'A' : sz === 'large' ? 'A+' : 'A++'}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {recognition.error && <StatusBanner tone="error">{recognition.error}</StatusBanner>}

          {/* Dominant Deep Spatial-Navy High-Contrast Caption Stage */}
          <section
            aria-label="Live caption output"
            aria-live="polite"
            aria-atomic="false"
            className="hc-border min-h-[380px] max-h-[560px] overflow-y-auto rounded-[28px] border border-white/10 bg-[var(--navy)] p-6 md:p-8 text-on-navy-stage"
          >
            {finalLines.length === 0 && !recognition.interimText ? (
              <div className="flex min-h-[316px] flex-col items-center justify-center text-center">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-[14px] border border-white/15 bg-white/5 text-blue-300">
                  <Mic className="h-6 w-6" aria-hidden="true" />
                </span>
                <p className="mt-4 font-display text-lg sm:text-xl font-bold text-on-navy-stage">
                  {effectiveStatus === 'listening'
                    ? 'Speak clearly into your microphone…'
                    : 'Captions will appear here'}
                </p>
                <p className="mt-2 max-w-md text-sm text-slate-300 leading-relaxed">
                  Select Start Captions and grant microphone access. Spoken words render in large,
                  high-contrast typography as you talk.
                </p>
              </div>
            ) : (
              <div className="space-y-4 pr-1">
                {finalLines.map((line) => (
                  <p key={line.id} className={`${captionSizeClass} font-medium text-on-navy-stage`}>
                    <span className="mr-3 align-middle font-mono-num text-xs text-slate-300">
                      {line.time}
                    </span>
                    {line.text}
                  </p>
                ))}
                {recognition.interimText && (
                  <p className={`${captionSizeClass} font-normal italic text-blue-200`}>
                    {recognition.interimText}
                  </p>
                )}
                <div ref={scrollEndRef} />
              </div>
            )}
          </section>

          {/* Bottom Export Bar */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopy()}
                disabled={!fullTranscript.trim()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold disabled:opacity-55"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>Copy Transcript</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={!fullTranscript.trim()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold disabled:opacity-55"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download TXT</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={finalLines.length === 0 && !recognition.interimText}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold text-[var(--danger-soft-ink)] disabled:opacity-55"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
            <p className="text-xs text-[var(--ink-subtle)] max-w-md sm:text-right leading-relaxed">
              Recognition accuracy depends on microphone quality, background noise, and your
              browser’s supported speech languages. Transcripts stay in memory only.
            </p>
          </div>
        </div>
      )}
    </WorkspaceLayout>
  );
}
