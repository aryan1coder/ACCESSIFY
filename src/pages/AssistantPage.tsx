import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  BookOpen,
  Copy,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {useAccessibility} from '../context/AccessibilityContext';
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
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState('');
  const [simpleLanguage, setSimpleLanguage] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [includeImage, setIncludeImage] = useState(true);
  const [includeDoc, setIncludeDoc] = useState(true);

  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({behavior: 'smooth', block: 'end'});
  }, [messages, loading]);

  const hasAttachedImage = Boolean(activeImageContext && includeImage);
  const hasAttachedDoc = Boolean(activeDocumentContext && includeDoc);

  const quickPrompts = hasAttachedImage
    ? [
        'Explain this image simply.',
        'What is the most important text visible here?',
        'What action or safety cues should I notice?',
      ]
    : hasAttachedDoc
      ? [
          'Summarize this document in 3 short points.',
          'Explain the complicated terms in plain language.',
          'List any action items or key dates.',
        ]
      : [
          'Explain how screen readers navigate web pages.',
          'How can I write clearer alt text for a chart?',
          'Simplify the phrase "asynchronous multimodal transcription pipeline".',
        ];

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || loading) return;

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
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({role: m.role, content: m.content})),
          simpleLanguage,
          imageContext: hasAttachedImage && activeImageContext
            ? {
                fileName: activeImageContext.fileName,
                mimeType: activeImageContext.mimeType,
                base64: activeImageContext.base64,
                analysisSummary: activeImageContext.analysis?.shortDescription ?? '',
              }
            : null,
          documentContext: hasAttachedDoc && activeDocumentContext
            ? {
                title: activeDocumentContext.title,
                text: activeDocumentContext.text,
              }
            : null,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'The assistant could not respond right now.');
      }

      const replyMsg: AssistantMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.reply || 'No response text was returned.',
        timestamp: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
      };

      setMessages((prev) => [...prev, replyMsg]);
      recordActivity('assistant', trimmed.slice(0, 60));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach the assistant.';
      setError(msg);
      notify(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleCopy = async (content: string) => {
    const ok = await copyToClipboard(content);
    notify(ok ? 'Answer copied to clipboard.' : 'Could not copy answer.', ok ? 'success' : 'error');
  };

  const handleSpeakToggle = (msg: AssistantMessage) => {
    if (speech.status === 'playing' && speech.activeKey === msg.id) {
      speech.stop();
    } else {
      speech.speak(msg.content, {key: msg.id});
    }
  };

  const handleClearChat = () => {
    speech.stop();
    setMessages([]);
    setError(null);
    notify('Conversation cleared.');
  };

  return (
    <WorkspaceLayout
      currentPage="assistant"
      onNavigate={onNavigate}
      title="Accessibility Assistant"
      subtitle="Ask questions about your active image or document and turn complicated text into clear, easy-to-read explanations."
      actions={
        messages.length > 0 && (
          <button
            type="button"
            onClick={handleClearChat}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>Clear Chat</span>
          </button>
        )
      }
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Context Sidebar Panel */}
        <aside className="lg:col-span-4 space-y-5" aria-label="Conversation context and options">
          <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <h2 className="font-display text-sm font-bold text-[var(--ink)]">Active Context</h2>

            {!activeImageContext && !activeDocumentContext ? (
              <div className="space-y-3 text-sm text-[var(--ink-muted)]">
                <p>No image or document is attached right now.</p>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('image')}
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    <span>Analyze an Image</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('reader')}
                    className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  >
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                    <span>Load a Document</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {activeImageContext && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)] cursor-pointer">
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
                        className="rounded p-1 text-[var(--ink-subtle)] hover:text-[var(--danger)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <img
                        src={activeImageContext.previewUrl}
                        alt=""
                        aria-hidden="true"
                        className="h-12 w-12 rounded object-cover bg-[var(--surface-subtle)] shrink-0"
                      />
                      <span className="text-xs text-[var(--ink-muted)] truncate">
                        {activeImageContext.fileName}
                      </span>
                    </div>
                  </div>
                )}

                {activeDocumentContext && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold text-[var(--ink)] cursor-pointer">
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
                        className="rounded p-1 text-[var(--ink-subtle)] hover:text-[var(--danger)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="text-xs font-medium text-[var(--ink)] truncate">
                      {activeDocumentContext.title}
                    </p>
                    <p className="text-[11px] text-[var(--ink-subtle)] tabular-nums">
                      {activeDocumentContext.text.trim().split(/\s+/).length} words loaded in session
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-[var(--border)] pt-4">
              <label className="flex cursor-pointer items-start justify-between gap-3">
                <span>
                  <span className="block text-sm font-semibold text-[var(--ink)]">
                    Plain language mode
                  </span>
                  <span className="block mt-0.5 text-xs text-[var(--ink-muted)]">
                    Short sentences and everyday words instead of jargon.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={simpleLanguage}
                  onChange={(e) => setSimpleLanguage(e.target.checked)}
                  className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
              </label>
            </div>
          </div>

          <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <h2 className="font-display text-sm font-bold text-[var(--ink)]">Suggested Prompts</h2>
            <div className="mt-3 flex flex-col gap-2">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={loading}
                  onClick={() => void sendMessage(prompt)}
                  className="min-h-[40px] rounded-lg border border-[var(--border)] px-3 py-2 text-left text-xs font-medium text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--surface-subtle)] transition-colors disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Conversation Area */}
        <section
          aria-label="Assistant conversation"
          className="lg:col-span-8 flex flex-col hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] min-h-[540px] max-h-[72vh] overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5" aria-live="polite">
            {messages.length === 0 && !loading && (
              <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center px-4">
                <MessageSquareText className="h-10 w-10 text-[var(--accent)]" aria-hidden="true" />
                <h2 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                  Ask anything about your content
                </h2>
                <p className="mt-2 max-w-md text-sm text-[var(--ink-muted)] leading-relaxed">
                  {hasAttachedImage || hasAttachedDoc
                    ? 'Your attached session context is ready. Pick a suggested prompt or ask your own question below.'
                    : 'Paste a complex paragraph to simplify it, ask accessibility questions, or attach an image or document from another studio.'}
                </p>
              </div>
            )}

            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <article
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div className="mb-1 flex items-center gap-2 text-xs text-[var(--ink-subtle)]">
                    <span className="font-semibold text-[var(--ink-muted)]">
                      {isUser ? 'You' : 'ACCESSIFY Assistant'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{msg.timestamp}</span>
                  </div>
                  <div
                    className={`max-w-[90%] rounded-xl px-4 py-3 text-sm sm:text-base leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'border border-[var(--border)] bg-[var(--canvas)] text-[var(--ink)]'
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
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] disabled:opacity-40"
                      >
                        {speech.status === 'playing' && speech.activeKey === msg.id ? (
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
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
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
              <div className="flex items-center gap-2.5 text-sm text-[var(--accent)]">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Preparing a clear response…</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="hc-border flex items-start gap-3 rounded-lg border border-[var(--danger)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--ink)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                <p>{error}</p>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-[var(--border)] bg-[var(--surface)] p-4 flex items-end gap-3"
          >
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
              className="flex-1 resize-none rounded-lg border border-[var(--border-strong)] bg-[var(--canvas)] px-3.5 py-2.5 text-sm sm:text-base text-[var(--ink)] placeholder:text-[var(--ink-subtle)]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>
      </div>
    </WorkspaceLayout>
  );
}
