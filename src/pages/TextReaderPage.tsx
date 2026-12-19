import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Copy,
  Download,
  FileText,
  Loader2,
  MessageSquareText,
  Pause,
  Play,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {SAMPLE_READING_TEXT} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import {useSpeechSynthesis} from '../hooks/useSpeechSynthesis';
import type {PageId} from '../types';
import {
  copyToClipboard,
  downloadTextFile,
  fileToDataUrl,
  validateDocumentFile,
} from '../utils/fileHelpers';

interface TextReaderPageProps {
  onNavigate: (page: PageId) => void;
}

export function TextReaderPage({onNavigate}: TextReaderPageProps) {
  const {
    preferences,
    activeDocumentContext,
    setActiveDocumentContext,
    recordActivity,
    notify,
  } = useAccessibility();

  const speech = useSpeechSynthesis(preferences.defaultSpeechRate);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState(activeDocumentContext?.title ?? '');
  const [text, setText] = useState(activeDocumentContext?.text ?? '');
  const [sourceType, setSourceType] = useState<'paste' | 'txt' | 'md' | 'pdf'>(
    activeDocumentContext?.sourceType ?? 'paste',
  );
  const [extracting, setExtracting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (text.trim()) {
      setActiveDocumentContext({
        title: title.trim() || 'Pasted document',
        text,
        sourceType,
      });
    } else {
      setActiveDocumentContext(null);
    }
  }, [text, title, sourceType, setActiveDocumentContext]);

  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
  const estMinutes = wordCount > 0 ? Math.max(1, Math.round(wordCount / (165 * speech.rate))) : 0;

  const handleFile = async (file: File) => {
    const check = validateDocumentFile(file);
    if (check.error || !check.kind) {
      setError(check.error || 'Unsupported file.');
      notify(check.error || 'Unsupported file.', 'error');
      return;
    }

    setError(null);
    speech.stop();

    if (check.kind === 'txt' || check.kind === 'md') {
      try {
        const content = await file.text();
        setTitle(file.name);
        setText(content);
        setSourceType(check.kind);
        recordActivity('reader', `Loaded ${file.name}`);
        notify(`Loaded text from ${file.name}.`, 'success');
      } catch {
        const msg = 'Could not read the uploaded text file.';
        setError(msg);
        notify(msg, 'error');
      }
      return;
    }

    // PDF extraction via transient server endpoint (store: false)
    setExtracting(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      const res = await fetch('/api/extract-document', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          fileBase64: dataUrl,
          mimeType: 'application/pdf',
          fileName: file.name,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'PDF text extraction failed.');
      }
      setTitle(file.name);
      setText(data.text || '');
      setSourceType('pdf');
      recordActivity('reader', `Extracted ${file.name}`);
      notify(`Extracted readable text from ${file.name}.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to extract text from PDF.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handlePlay = () => {
    if (!text.trim()) return;
    if (speech.status === 'paused') {
      speech.resume();
      return;
    }
    speech.speak(text, {key: 'reader'});
    recordActivity('reader', `Listened to ${title.trim() || 'pasted text'}`);
  };

  const handleClear = () => {
    speech.stop();
    setTitle('');
    setText('');
    setSourceType('paste');
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    notify('Reader content cleared.');
  };

  const handleLoadSample = () => {
    speech.stop();
    setTitle('Accessible Content Guide');
    setText(SAMPLE_READING_TEXT);
    setSourceType('paste');
    setError(null);
    notify('Sample passage loaded.');
  };

  const handleCopy = async () => {
    const ok = await copyToClipboard(text);
    notify(ok ? 'Text copied to clipboard.' : 'Could not copy text.', ok ? 'success' : 'error');
  };

  const handleDownload = () => {
    if (!text.trim()) return;
    downloadTextFile(`${title.trim() || 'accessify-reading'}.txt`, text);
    notify('Text downloaded.', 'success');
  };

  const renderHighlightedText = () => {
    const range = speech.activeRange;
    if (!range || speech.status === 'idle' || range.start >= text.length) {
      return text;
    }
    const safeStart = Math.max(0, Math.min(range.start, text.length));
    const safeEnd = Math.max(safeStart, Math.min(range.end, text.length));
    return (
      <>
        {text.slice(0, safeStart)}
        <mark className="spoken-word">{text.slice(safeStart, safeEnd)}</mark>
        {text.slice(safeEnd)}
      </>
    );
  };

  return (
    <WorkspaceLayout
      currentPage="reader"
      onNavigate={onNavigate}
      title="Smart Text Reader"
      subtitle="Paste text or upload TXT, MD, or PDF documents to listen with natural browser speech, adjustable speed, and live word highlighting."
      actions={
        text.trim() && (
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
          >
            <MessageSquareText className="h-4 w-4" aria-hidden="true" />
            <span>Simplify with Assistant</span>
          </button>
        )
      }
    >
      {!speech.supported && (
        <div
          role="alert"
          className="mb-6 hc-border flex items-start gap-3 rounded-xl border border-[var(--warning)] bg-[var(--warning-soft)] p-4 text-sm text-[var(--ink)]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
          <p>
            This browser does not support Speech Synthesis playback. You can still upload, extract,
            read, copy, and download text here, or open ACCESSIFY in Chrome, Edge, or Safari for
            audio reading.
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-6 hc-border flex items-start gap-3 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--ink)]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
          <p>{error}</p>
        </div>
      )}

      {speech.error && (
        <div
          role="alert"
          className="mb-6 hc-border flex items-start gap-3 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--ink)]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
          <p>{speech.error}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Controls & Document Upload */}
        <section aria-labelledby="reader-controls-heading" className="lg:col-span-4 space-y-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFile(file);
            }}
            className={`hc-border rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
              isDragging
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                : 'border-[var(--border-strong)] bg-[var(--surface)]'
            }`}
          >
            <input
              ref={fileInputRef}
              id="doc-file-input"
              type="file"
              accept=".txt,.md,.pdf,text/plain,text/markdown,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />

            {extracting ? (
              <div className="py-4 space-y-2">
                <Loader2 className="mx-auto h-7 w-7 animate-spin text-[var(--accent)]" aria-hidden="true" />
                <p className="text-sm font-semibold text-[var(--ink)]">Extracting PDF text…</p>
                <p className="text-xs text-[var(--ink-subtle)]">Processed transiently with no storage.</p>
              </div>
            ) : (
              <>
                <Upload className="mx-auto h-7 w-7 text-[var(--accent)]" aria-hidden="true" />
                <p className="mt-3 font-display text-sm font-bold text-[var(--ink)]">
                  Upload a document
                </p>
                <p className="mt-1 text-xs text-[var(--ink-subtle)]">
                  TXT, MD (instant local) or PDF (up to 10 MB)
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <label
                    htmlFor="doc-file-input"
                    className="cursor-pointer inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Choose File</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="inline-flex min-h-[40px] items-center rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    Load Sample
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Speech Controls Panel */}
          <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-5">
            <h2 id="reader-controls-heading" className="font-display text-base font-bold text-[var(--ink)]">
              Playback Controls
            </h2>

            <div className="flex flex-wrap gap-2">
              {speech.status === 'playing' ? (
                <button
                  type="button"
                  onClick={speech.pause}
                  disabled={!speech.supported}
                  className="inline-flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  <span>Pause</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePlay}
                  disabled={!speech.supported || !text.trim() || extracting}
                  className="inline-flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>{speech.status === 'paused' ? 'Resume' : 'Read Aloud'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={speech.stop}
                disabled={speech.status === 'idle'}
                aria-label="Stop reading"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                <span>Stop</span>
              </button>
            </div>

            {/* Speed slider */}
            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="speech-rate" className="font-semibold text-[var(--ink-muted)]">
                  Reading Speed
                </label>
                <span className="font-mono-num font-semibold text-[var(--ink)]">
                  {speech.rate.toFixed(1)}×
                </span>
              </div>
              <input
                id="speech-rate"
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={speech.rate}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  speech.setRate(val);
                  if (speech.status === 'playing') {
                    speech.speak(text, {key: 'reader', rateOverride: val});
                  }
                }}
                className="w-full accent-[var(--accent)]"
              />
              <div className="mt-1 flex justify-between text-[11px] text-[var(--ink-subtle)] font-mono-num">
                <span>0.5× Slower</span>
                <span>1.0×</span>
                <span>2.0× Faster</span>
              </div>
            </div>

            {/* Voice selection */}
            <div>
              <label htmlFor="voice-select" className="block text-xs font-semibold text-[var(--ink-muted)] mb-2">
                Voice
              </label>
              <select
                id="voice-select"
                value={speech.selectedVoiceUri}
                onChange={(e) => {
                  speech.setSelectedVoiceUri(e.target.value);
                  if (speech.status === 'playing') speech.stop();
                }}
                disabled={!speech.supported || speech.voices.length === 0}
                className="w-full min-h-[42px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--ink)] disabled:opacity-50"
              >
                {speech.voices.length === 0 ? (
                  <option value="">System default voice</option>
                ) : (
                  speech.voices.map((voice) => (
                    <option key={voice.voiceURI} value={voice.voiceURI}>
                      {voice.name} ({voice.lang})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="border-t border-[var(--border)] pt-4 flex items-center justify-between text-xs text-[var(--ink-subtle)]">
              <span className="tabular-nums">{wordCount} words</span>
              <span className="tabular-nums">{estMinutes > 0 ? `~${estMinutes} min read` : 'Ready'}</span>
            </div>
          </div>
        </section>

        {/* Text Editor + Highlighted Reading View */}
        <section aria-labelledby="reader-content-heading" className="lg:col-span-8 space-y-5">
          <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex-1 min-w-[180px]">
                <label htmlFor="doc-title-input" className="sr-only">
                  Document title
                </label>
                <input
                  id="doc-title-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Optional title (e.g., Lecture Notes)"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--canvas)] px-3 py-2 text-sm font-medium text-[var(--ink)] placeholder:text-[var(--ink-subtle)]"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  disabled={!text.trim()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={!text.trim()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={!text.trim() && !title.trim()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            <h2 id="reader-content-heading" className="sr-only">
              Reading text area
            </h2>

            {speech.status !== 'idle' ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                  <span>
                    {speech.status === 'playing' ? 'Reading aloud now' : 'Playback paused'}
                  </span>
                  <span>
                    {speech.boundarySeen
                      ? 'Word highlighting active'
                      : 'Word highlighting depends on the selected browser voice'}
                  </span>
                </div>
                <div
                  className="min-h-[340px] max-h-[540px] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-5 text-base leading-[1.85] text-[var(--ink)] whitespace-pre-wrap"
                  aria-label="Live highlighted reading view"
                >
                  {renderHighlightedText()}
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="reader-textarea" className="sr-only">
                  Paste or edit text to read aloud
                </label>
                <textarea
                  id="reader-textarea"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (sourceType !== 'paste') setSourceType('paste');
                  }}
                  placeholder="Paste any article, notes, email, or upload a TXT, MD, or PDF document on the left..."
                  rows={14}
                  className="w-full min-h-[340px] resize-y rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-4 text-base leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-subtle)]"
                />
              </div>
            )}
          </div>
        </section>
      </div>
    </WorkspaceLayout>
  );
}
