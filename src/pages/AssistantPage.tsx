import React, {useEffect, useRef, useState} from 'react';
import {
  BookOpen,
  Copy,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Mic,
  MicOff,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {StatusBanner, ToggleSwitch} from '../components/GlassUI';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {useAccessibility} from '../context/AccessibilityContext';
import {useSpeechRecognition} from '../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../hooks/useSpeechSynthesis';
import type {AssistantMessage, PageId} from '../types';
import {copyToClipboard} from '../utils/fileHelpers';

interface AssistantPageProps {
  onNavigate: (page: PageId) => void;
}

export function AssistantPage({onNavigate}: AssistantPageProps) {
  const {
    preferences,
    activeImageContext,
    setActiveImageContext,
    activeDocumentContext,
    setActiveDocumentContext,
    recordActivity,
    notify,
  } = useAccessibility();

  const speech = useSpeechSynthesis(preferences.defaultSpeechRate);
  const recognition = useSpeechRecognition();

  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [simpleLanguage, setSimpleLanguage] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [includeImage, setIncludeImage] = useState(true);
  const [includeDoc, setIncludeDoc] = useState(true);

  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({
      behavior: preferences.reducedMotion ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [messages, loading, preferences.reducedMotion]);

  const hasAttachedImage = Boolean(activeImageContext && includeImage);
  const hasAttachedDoc = Boolean(activeDocumentContext && includeDoc);

  const starterActions = [
    {
      label: 'Explain Simply',
      prompt: hasAttachedImage
        ? 'Explain this image simply in plain everyday language.'
        : hasAttachedDoc
          ? 'Explain this document simply in plain everyday language.'
          : 'Explain digital accessibility simply in a few short sentences.',
    },
    {
      label: 'Summarize',
      prompt: hasAttachedImage
        ? 'Summarize the most important details visible in this image.'
        : hasAttachedDoc
          ? 'Summarize this document in 3 concise sentences.'
          : 'Summarize the core principles of WCAG 2.2 AA accessibility.',
    },
    {
      label: 'Key Points',
      prompt: hasAttachedImage
        ? 'List the key text, objects, and safety cues visible in this image as bullet points.'
        : hasAttachedDoc
          ? 'List the key points, dates, and action items from this document.'
          : 'List the top 5 ways to make a web page easier to navigate by keyboard.',
    },
  ];

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

    if (recognition.status === 'listening') {
      recognition.stop();
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const response = await fetch('/api/assistant', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          messages: nextHistory
            .slice(-12)
            .map((m) => ({role: m.role, content: m.content.slice(0, 2000)})),
          simpleLanguage,
          imageContext:
            hasAttachedImage && activeImageContext
              ? {
                  fileName: activeImageContext.fileName,
                  mimeType: activeImageContext.mimeType,
                  ...(activeImageContext.base64.length <= 3_400_000
                    ? {base64: activeImageContext.base64}
                    : {}),
                  analysisSummary: activeImageContext.analysis?.shortDescription ?? '',
                }
              : null,
          documentContext:
            hasAttachedDoc && activeDocumentContext
              ? {
                  title: activeDocumentContext.title,
                  text: activeDocumentContext.text.slice(0, 12000),
                }
              : null,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'The assistant could not respond right now.');
      }

      if (controller.signal.aborted) return;

      const replyMsg: AssistantMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'No response text was returned.',
        timestamp: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
      };

      setMessages((prev) => [...prev, replyMsg]);
      recordActivity('assistant', 'Asked Accessibility Assistant');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Unable to reach the assistant.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleVoiceToggle = () => {
    if (recognition.status === 'listening') {
      recognition.stop();
      return;
    }
    recognition.start({
      lang: 'en-US',
      continuous: false,
      onFinal: (chunk) => {
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${chunk}` : chunk));
      },
    });
  };

  const handleCopy = async (content: string) => {
    const ok = await copyToClipboard(content);
    notify(
      ok ? 'Answer copied to clipboard.' : 'Could not copy answer.',
      ok ? 'success' : 'error',
    );
  };

  const handleSpeakToggle = (msg: AssistantMessage) => {
    if (speech.status === 'playing' && speech.activeKey === msg.id) {
      speech.stop();
    } else {
      speech.speak(msg.content, {key: msg.id});
    }
  };

  const handleClearChat = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
    speech.stop();
    if (recognition.status === 'listening') recognition.stop();
    setMessages([]);
    setError(null);
    notify('Conversation cleared.');
  };

  return (
    <WorkspaceLayout
      currentPage="assistant"
      onNavigate={onNavigate}
      title="Accessibility Assistant"
      shortTitle="AI Assistant"
      subtitle="Ask questions about your active image or document and turn complicated text into clear, easy-to-read explanations."
      actions={
        messages.length > 0 ? (
          <button
            type="button"
            onClick={handleClearChat}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold whitespace-nowrap"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Clear Chat</span>
          </button>
        ) : undefined
      }
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Context Aside */}
        <aside className="lg:col-span-4" aria-label="Conversation context and options">
          <div className="glass-panel rounded-[24px] p-6 space-y-5">
            <div>
              <h2 className="font-display text-base font-bold text-[var(--ink)]">Active Context</h2>
              <p className="mt-1 text-xs text-[var(--ink-subtle)]">
                Attach session media from Image Studio or Text Reader for grounded answers.
              </p>
            </div>

            {!activeImageContext && !activeDocumentContext ? (
              <div className="space-y-3 border-t border-[var(--border)]/80 pt-4 text-sm text-[var(--ink-muted)]">
                <p>No image or document is attached right now.</p>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('image')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] glass-btn-secondary px-3 py-2 text-xs font-semibold"
                  >
                    <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    <span>Analyze an Image</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('reader')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] glass-btn-secondary px-3 py-2 text-xs font-semibold"
                  >
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                    <span>Load a Document</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="border-t border-[var(--border)]/80 divide-y divide-[var(--border)]">
                {activeImageContext && (
                  <div className="py-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)] cursor-pointer min-h-[36px]">
                        <input
                          type="checkbox"
                          checked={includeImage}
                          onChange={(e) => setIncludeImage(e.target.checked)}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                        <span>Use image in replies</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setActiveImageContext(null)}
                        aria-label="Remove image context"
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[10px] text-[var(--ink-subtle)] hover:bg-[var(--surface-subtle)] hover:text-[var(--danger-soft-ink)]"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex items-center gap-3">
                      <img
                        src={activeImageContext.previewUrl}
                        alt=""
                        aria-hidden="true"
                        className="h-12 w-12 rounded-[10px] object-cover bg-[var(--surface-subtle)] shrink-0"
                      />
                      <span className="text-xs font-medium text-[var(--ink-muted)] truncate">
                        {activeImageContext.fileName}
                      </span>
                    </div>
                  </div>
                )}

                {activeDocumentContext && (
                  <div className="py-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)] cursor-pointer min-h-[36px]">
                        <input
                          type="checkbox"
                          checked={includeDoc}
                          onChange={(e) => setIncludeDoc(e.target.checked)}
                          className="h-4 w-4 accent-[var(--accent)]"
                        />
                        <span>Use document in replies</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setActiveDocumentContext(null)}
                        aria-label="Remove document context"
                        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[10px] text-[var(--ink-subtle)] hover:bg-[var(--surface-subtle)] hover:text-[var(--danger-soft-ink)]"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="text-xs font-semibold text-[var(--ink)] truncate">
                      {activeDocumentContext.title}
                    </p>
                    <p className="text-[11px] text-[var(--ink-subtle)] tabular-nums">
                      {activeDocumentContext.text.trim().split(/\s+/).length} words loaded in session
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-[var(--border)]/80 pt-5">
              <ToggleSwitch
                checked={simpleLanguage}
                onChange={setSimpleLanguage}
                label="Plain language mode"
                description="Short sentences and everyday words instead of jargon."
              />
            </div>

            <p className="border-t border-[var(--border)]/80 pt-4 text-xs text-[var(--ink-subtle)] leading-relaxed">
              Conversations stay in memory only and are never saved to browser storage.
            </p>
          </div>
        </aside>

        {/* Right Conversation Viewport */}
        <section
          aria-label="Assistant conversation"
          className="lg:col-span-8 glass-panel flex flex-col rounded-[28px] min-h-[540px] max-h-[72vh] overflow-hidden"
        >
          <div
            className={`min-h-0 flex-1 ${
              messages.length > 0 || loading ? 'overflow-y-auto' : 'overflow-y-hidden'
            } px-5 py-5 sm:px-6 pr-3 mr-1 space-y-5`}
            aria-live="polite"
          >
            {messages.length === 0 && !loading && (
              <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center px-3">
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent)] hc-icon-tile">
                  <MessageSquareText className="h-6 w-6" aria-hidden="true" />
                </span>
                <h2 className="mt-4 font-display text-lg sm:text-xl font-bold text-[var(--ink)]">
                  Ask anything about your content
                </h2>
                <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)] leading-relaxed">
                  {hasAttachedImage || hasAttachedDoc
                    ? 'Your session context is attached. Choose a starter action below or ask your own question.'
                    : 'Paste complex text to simplify it, ask accessibility questions, or attach media from another studio.'}
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                  {starterActions.map((action) => (
                    <button
                      key={action.label}
                      type="button"
                      disabled={loading}
                      onClick={() => void sendMessage(action.prompt)}
                      className="inline-flex min-h-[44px] items-center rounded-[14px] glass-btn-secondary px-4 py-2 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isSpeaking = speech.status === 'playing' && speech.activeKey === msg.id;
              return (
                <article
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="mb-1.5 flex items-center gap-2 text-xs text-[var(--ink-subtle)] px-1">
                    <span className="font-semibold text-[var(--ink-muted)]">
                      {isUser ? 'You' : 'ACCESSIFY Assistant'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{msg.timestamp}</span>
                  </div>
                  <div
                    className={`max-w-[88%] px-4 py-3 text-sm sm:text-base leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'hc-primary rounded-[20px] rounded-tr-[6px] bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'surface-inset rounded-[20px] rounded-tl-[6px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] text-[var(--ink)]'
                    }`}
                  >
                    {msg.content}
                  </div>
                  {!isUser && (
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSpeakToggle(msg)}
                        disabled={!speech.supported}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[12px] glass-btn-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                      >
                        {isSpeaking ? (
                          <>
                            <Square className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopy(msg.content)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[12px] glass-btn-secondary px-3 py-1.5 text-xs font-semibold"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}

            {loading && (
              <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--accent)]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Preparing a clear response…</span>
              </div>
            )}

            {error && <StatusBanner tone="error">{error}</StatusBanner>}

            {recognition.error && <StatusBanner tone="error">{recognition.error}</StatusBanner>}

            <div ref={endRef} />
          </div>

          <div className="border-t border-[var(--border)]/80 bg-[var(--surface)]/55 p-4 space-y-2.5">
            {messages.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                {starterActions.map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    disabled={loading}
                    onClick={() => void sendMessage(action.prompt)}
                    className="inline-flex min-h-[36px] shrink-0 items-center rounded-[12px] glass-btn-secondary px-3 py-1.5 text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    {action.label}
                  </button>
                ))}
              </div>
            )}

            {recognition.status === 'listening' && (
              <p className="text-xs font-medium text-[var(--accent)] px-1" aria-live="polite">
                {recognition.interimText
                  ? `Hearing: “${recognition.interimText}”`
                  : 'Listening for your question…'}
              </p>
            )}

            <form onSubmit={handleSubmit} className="flex items-end gap-2.5">
              <label htmlFor="assistant-input" className="sr-only">
                Type your question for the Accessibility Assistant
              </label>
              <textarea
                id="assistant-input"
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(input);
                  }
                }}
                placeholder="Ask a question or paste confusing text to simplify…"
                className="glass-input flex-1 resize-none rounded-[12px] px-4 py-2.5 text-sm sm:text-base"
              />

              {recognition.isSupported && (
                <button
                  type="button"
                  onClick={handleVoiceToggle}
                  disabled={loading}
                  aria-pressed={recognition.status === 'listening'}
                  aria-label={
                    recognition.status === 'listening'
                      ? 'Stop voice input'
                      : 'Dictate question with microphone'
                  }
                  title={
                    recognition.status === 'listening'
                      ? 'Stop voice input'
                      : 'Voice input'
                  }
                  className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[14px] transition-colors disabled:opacity-50 ${
                    recognition.status === 'listening'
                      ? 'glass-btn-primary hc-primary'
                      : 'glass-btn-secondary'
                  }`}
                >
                  {recognition.status === 'listening' ? (
                    <MicOff className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Mic className="h-5 w-5" aria-hidden="true" />
                  )}
                </button>
              )}

              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-5 py-2.5 text-sm font-semibold disabled:bg-[var(--surface-subtle)] disabled:bg-none disabled:border-[var(--border)] disabled:text-[var(--ink-subtle)] disabled:shadow-none disabled:opacity-100"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </section>
      </div>
    </WorkspaceLayout>
  );
}
