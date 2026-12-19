import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Archive,
  CheckSquare,
  ListChecks,
  Loader2,
  Mic,
  MicOff,
  Repeat,
  Save,
  Search,
  Send,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {StatusBanner} from '../GlassUI';
import {useAccessibility} from '../../context/AccessibilityContext';
import {useHapticFeedback} from '../../hooks/useHapticFeedback';
import {useSpeechRecognition} from '../../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../../hooks/useSpeechSynthesis';
import {
  clearAllSavedConversations,
  deleteConversationSession,
  readSavedConversations,
  saveConversationSession,
} from '../../utils/conversationStorage';
import {formatSceneTimestamp} from '../../utils/visionHelpers';
import type {
  ConversationSessionRecord,
  ConversationSummaryResult,
  ConversationTranscriptTurn,
} from '../../types';

interface ConversationMemoryPanelProps {
  mode: 'blind' | 'deaf' | 'general';
}

export function ConversationMemoryPanel({mode}: ConversationMemoryPanelProps) {
  const {preferences, notify, announce, recordActivity} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-IN';
  const voiceAllowed = preferences.voiceFeedbackEnabled !== false;

  const stt = useSpeechRecognition();
  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);
  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  // Temporary conversation state (never saved unless user clicks Save Session)
  const [turns, setTurns] = useState<ConversationTranscriptTurn[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [draftText, setDraftText] = useState('');
  const [displayBanner, setDisplayBanner] = useState('');
  const [sessionTitle, setSessionTitle] = useState('');

  const [summary, setSummary] = useState<ConversationSummaryResult | null>(null);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [savedSessions, setSavedSessions] = useState<ConversationSessionRecord[]>(() =>
    readSavedConversations(),
  );
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const speakFeedback = useCallback(
    (msg: string) => {
      announce(msg);
      if (mode === 'blind' && voiceAllowed && tts.supported) {
        tts.speak(msg, {lang: speechLang, key: 'conv-memory'});
      }
    },
    [announce, mode, speechLang, tts, voiceAllowed],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      stt.stop();
      tts.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleMic = () => {
    if (!stt.isSupported) {
      notify(
        isHindi
          ? 'इस ब्राउज़र में लाइव ट्रांसक्रिप्शन उपलब्ध नहीं है।'
          : 'Speech recognition is unavailable in this browser.',
        'error',
      );
      return;
    }

    if (stt.status === 'listening' || stt.status === 'initializing') {
      stt.stop();
      return;
    }

    haptic.trigger('conversationStarted');
    stt.start({
      lang: speechLang,
      continuous: true,
      maxRestarts: 4,
      onFinal: (spoken) => {
        const cleaned = spoken.trim();
        if (!cleaned || !mountedRef.current) return;
        setTurns((prev) => [
          ...prev.slice(-199),
          {
            id: `${Date.now()}-${prev.length}`,
            speaker: mode === 'deaf' ? (isHindi ? 'वक्ता' : 'Speaker') : undefined,
            text: cleaned,
            timestamp: formatSceneTimestamp(),
          },
        ]);
      },
    });
  };

  const handleAddTypedTurn = (speakToo: boolean) => {
    const cleaned = draftText.trim();
    if (!cleaned) return;
    setDisplayBanner(cleaned);
    setTurns((prev) => [
      ...prev.slice(-199),
      {
        id: `${Date.now()}-me`,
        speaker: isHindi ? 'मैं' : 'Me (Typed)',
        text: cleaned,
        timestamp: formatSceneTimestamp(),
      },
    ]);
    if (speakToo && tts.supported) {
      tts.speak(cleaned, {lang: speechLang, key: 'conv-reply'});
    }
    setDraftText('');
  };

  const handleSummarize = async () => {
    if (turns.length === 0) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsSummarizing(true);
    setSummaryError(null);
    try {
      const res = await fetch('/api/summarize-conversation', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        signal: controller.signal,
        body: JSON.stringify({
          transcript: turns,
          language: preferences.language ?? 'en',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<ConversationSummaryResult> & {
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || `Server returned ${res.status}`);
      if (!mountedRef.current || controller.signal.aborted) return;

      const parsed: ConversationSummaryResult = {
        summary: data.summary || '',
        keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
        actionItems: Array.isArray(data.actionItems) ? data.actionItems : [],
        topics: Array.isArray(data.topics) ? data.topics : [],
      };
      setSummary(parsed);
      recordActivity('captions', 'Conversation summary');
      haptic.trigger('analysisComplete');

      const spokenText = [
        parsed.summary,
        parsed.keyPoints.length > 0
          ? `${isHindi ? 'मुख्य बिंदु:' : 'Key points:'} ${parsed.keyPoints.join('. ')}`
          : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (spokenText) {
        speakFeedback(spokenText);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError' || !mountedRef.current) return;
      const msg = err instanceof Error ? err.message : 'Could not summarize conversation.';
      setSummaryError(msg);
      speakFeedback(msg);
    } finally {
      if (mountedRef.current) setIsSummarizing(false);
    }
  };

  const handleSaveWithConsent = () => {
    if (turns.length === 0) return;
    try {
      const title =
        sessionTitle.trim() ||
        `${isHindi ? 'संवाद सत्र' : 'Conversation'} · ${turns[0]?.timestamp || formatSceneTimestamp()}`;
      const next = saveConversationSession({title, turns, summary});
      setSavedSessions(next);
      setSessionTitle('');
      notify(
        isHindi ? 'सत्र आपकी अनुमति से सुरक्षित किया गया।' : 'Conversation session saved locally.',
        'success',
      );
      haptic.trigger('confirm');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save session.', 'error');
    }
  };

  const handleLoadSession = (session: ConversationSessionRecord) => {
    setTurns(session.turns);
    setSummary(session.summary);
    setSearchFilter('');
    if (mode === 'blind' && session.summary) {
      speakFeedback(
        `${session.title}. ${session.summary.summary} ${session.summary.keyPoints.join('. ')}`,
      );
    }
  };

  const handleDeleteSession = (id: string) => {
    const next = deleteConversationSession(id);
    setSavedSessions(next);
    notify(isHindi ? 'सहेजा गया सत्र हटाया गया।' : 'Saved session deleted.', 'info');
  };

  const handleClearAllSessions = () => {
    clearAllSavedConversations();
    setSavedSessions([]);
    setConfirmClearAll(false);
    notify(isHindi ? 'सभी सहेजे गए सत्र साफ़ किए गए।' : 'All saved sessions cleared.', 'info');
  };

  const filteredTurns = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    if (!q) return turns;
    return turns.filter(
      (t) =>
        t.text.toLowerCase().includes(q) ||
        (t.speaker && t.speaker.toLowerCase().includes(q)),
    );
  }, [searchFilter, turns]);

  const speakFullSummary = () => {
    if (!summary) return;
    const text = [
      summary.summary,
      summary.keyPoints.length ? `Key points: ${summary.keyPoints.join('. ')}` : '',
      summary.actionItems.length ? `Action items: ${summary.actionItems.join('. ')}` : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (tts.supported && text) {
      tts.speak(text, {lang: speechLang, key: 'conv-summary-read'});
    }
  };

  return (
    <section className="space-y-5" aria-label={isHindi ? 'स्मार्ट संवाद मेमोरी' : 'Smart Conversation Memory'}>
      {/* Privacy & Temporary Default Notice */}
      <StatusBanner tone="info" role="status">
        {isHindi
          ? 'संवाद डिफ़ॉल्ट रूप से अस्थायी (temporary) रहता है। ऑडियो रिकॉर्ड नहीं किया जाता। जब तक आप "Save Session" नहीं दबाते, कुछ भी सुरक्षित नहीं होता।'
          : 'Conversations stay temporary in memory by default. No raw microphone audio is recorded or kept. Nothing persists unless you explicitly click Save Session.'}
      </StatusBanner>

      {displayBanner && mode === 'deaf' && (
        <div className="hc-border rounded-[22px] border-2 border-[var(--accent)] bg-[var(--accent-soft)] p-5 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
            {isHindi ? 'आपका प्रदर्शित संदेश' : 'Your Displayed Reply'}
          </p>
          <p className="mt-1 text-2xl sm:text-3xl font-bold text-[var(--ink)]">{displayBanner}</p>
        </div>
      )}

      {/* Microphone Status & Controls */}
      <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-sm font-bold text-[var(--ink)]">
          {stt.status === 'listening' ? (
            <Mic className="h-5 w-5 text-emerald-500" aria-hidden={true} />
          ) : (
            <MicOff className="h-5 w-5 text-[var(--ink-subtle)]" aria-hidden={true} />
          )}
          <span>
            {stt.status === 'listening'
              ? isHindi
                ? 'माइक्रोफ़ोन सक्रिय: लाइव सुन रहा है'
                : 'Microphone Active: Transcribing Live'
              : isHindi
                ? 'माइक्रोफ़ोन बंद है'
                : 'Microphone Stopped'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!stt.isSupported}
            onClick={toggleMic}
            className={`inline-flex min-h-[46px] items-center gap-2 rounded-[14px] px-4 text-sm font-bold whitespace-nowrap disabled:opacity-45 ${
              stt.status === 'listening'
                ? 'border border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger-soft-ink)]'
                : 'glass-btn-primary hc-primary'
            }`}
          >
            {stt.status === 'listening' ? (
              <MicOff className="h-4 w-4" aria-hidden={true} />
            ) : (
              <Mic className="h-4 w-4" aria-hidden={true} />
            )}
            <span>
              {stt.status === 'listening'
                ? isHindi
                  ? 'सुनना बंद करें'
                  : 'Stop Listening'
                : isHindi
                  ? 'लाइव सुनना शुरू करें'
                  : 'Start Live Transcript'}
            </span>
          </button>

          <button
            type="button"
            disabled={turns.length === 0 || isSummarizing}
            onClick={() => void handleSummarize()}
            className="hc-border inline-flex min-h-[46px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-sm font-bold text-[var(--ink)] disabled:opacity-45"
          >
            {isSummarizing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden={true} />
            ) : (
              <Sparkles className="h-4 w-4 text-[var(--accent)]" aria-hidden={true} />
            )}
            <span>{isHindi ? 'AI सारांश बनाएँ' : 'Summarize Session'}</span>
          </button>

          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stt.stop();
                setTurns([]);
                setSummary(null);
                setDisplayBanner('');
              }}
              className="hc-border inline-flex min-h-[46px] items-center gap-1.5 rounded-[14px] border border-[var(--border)] px-3.5 text-sm font-semibold text-[var(--ink-muted)]"
            >
              <Trash2 className="h-4 w-4" aria-hidden={true} />
              <span>{isHindi ? 'अस्थायी सत्र साफ़ करें' : 'Clear Temp'}</span>
            </button>
          )}
        </div>
      </div>

      {stt.error && (
        <StatusBanner tone="error" role="alert">
          {stt.error}
        </StatusBanner>
      )}
      {summaryError && (
        <StatusBanner tone="error" role="alert">
          {summaryError}
        </StatusBanner>
      )}

      {/* Search Current Conversation */}
      <div className="flex items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-3.5">
        <Search className="h-4 w-4 text-[var(--ink-subtle)] shrink-0" aria-hidden={true} />
        <label htmlFor="conv-search" className="sr-only">
          {isHindi ? 'बातचीत में खोजें' : 'Search current conversation'}
        </label>
        <input
          id="conv-search"
          type="text"
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          placeholder={isHindi ? 'मौजूदा बातचीत में खोजें…' : 'Search current transcript…'}
          className="w-full min-h-[44px] bg-transparent text-sm text-[var(--ink)] focus:outline-none"
        />
      </div>

      {/* Readable Transcript */}
      <div
        aria-live="polite"
        className="hc-border min-h-[200px] max-h-[340px] overflow-y-auto rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-2.5"
      >
        {filteredTurns.length === 0 && !stt.interimText ? (
          <p className="text-sm text-[var(--ink-muted)]">
            {turns.length === 0
              ? isHindi
                ? 'लाइव ट्रांसक्रिप्शन शुरू करें या नीचे संदेश लिखें।'
                : 'Start live transcription above or add typed notes below.'
              : isHindi
                ? 'खोज से कोई वाक्य नहीं मिला।'
                : 'No transcript lines match your search.'}
          </p>
        ) : (
          filteredTurns.map((t) => (
            <div
              key={t.id}
              className="rounded-[14px] border border-[var(--border)]/70 bg-[var(--surface-subtle)] px-4 py-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-subtle)] mb-0.5">
                <span className="font-bold text-[var(--accent)]">
                  {t.speaker || (isHindi ? 'प्रतिलेखन' : 'Transcript')}
                </span>
                <span className="font-mono-num">{t.timestamp}</span>
              </div>
              <p className="text-base sm:text-lg font-medium text-[var(--ink)] leading-snug">{t.text}</p>
            </div>
          ))
        )}
        {stt.interimText && (
          <p className="text-base italic text-[var(--ink-muted)] px-2">{stt.interimText}</p>
        )}
      </div>

      {/* Typed Entry / Two-Way Reply */}
      <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <label htmlFor="conv-typed-input" className="block text-xs font-semibold text-[var(--ink-muted)]">
          {isHindi ? 'अपना वाक्य जोड़ें या जवाब दें' : 'Add a message or spoken reply'}
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="conv-typed-input"
            type="text"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddTypedTurn(false);
              }
            }}
            placeholder={isHindi ? 'यहाँ लिखें…' : 'Type a reply or note…'}
            className="flex-1 min-w-[200px] min-h-[46px] rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-sm sm:text-base text-[var(--ink)]"
          />
          <button
            type="button"
            disabled={!draftText.trim()}
            onClick={() => handleAddTypedTurn(false)}
            className="glass-btn-primary hc-primary inline-flex min-h-[46px] items-center gap-1.5 rounded-[12px] px-4 text-sm font-bold disabled:opacity-45"
          >
            <Send className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'जोड़ें' : 'Add'}</span>
          </button>
          <button
            type="button"
            disabled={!draftText.trim() || !tts.supported}
            onClick={() => handleAddTypedTurn(true)}
            className="hc-border inline-flex min-h-[46px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-45"
          >
            <Volume2 className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'बोलें' : 'Speak'}</span>
          </button>
        </div>
      </div>

      {/* AI Conversation Summary */}
      {summary && (
        <div
          role="region"
          aria-label="Conversation summary"
          className="hc-border rounded-[22px] border border-[var(--accent)]/40 bg-[var(--surface)] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[var(--ink)]">
              {isHindi ? 'बातचीत का सारांश' : 'AI Conversation Summary'}
            </h3>
            {tts.supported && (
              <button
                type="button"
                onClick={speakFullSummary}
                className="hc-border inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--ink)]"
              >
                <Repeat className="h-3.5 w-3.5" aria-hidden={true} />
                <span>{isHindi ? 'सारांश सुनें / दोहराएँ' : 'Speak / Repeat Summary'}</span>
              </button>
            )}
          </div>

          <p className="text-base font-medium text-[var(--ink)] leading-relaxed">{summary.summary}</p>

          {summary.keyPoints.length > 0 && (
            <div className="space-y-1.5">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                <ListChecks className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'मुख्य बिंदु' : 'Key Points'}</span>
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-sm text-[var(--ink)]">
                {summary.keyPoints.map((kp, i) => (
                  <li key={i}>{kp}</li>
                ))}
              </ul>
            </div>
          )}

          {summary.actionItems.length > 0 && (
            <div className="space-y-1.5">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-500">
                <CheckSquare className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'अगले कार्य' : 'Action Items'}</span>
              </h4>
              <ul className="list-disc pl-5 space-y-1 text-sm text-[var(--ink)]">
                {summary.actionItems.map((ai, i) => (
                  <li key={i}>{ai}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Explicit Consent Save Session Box */}
      {turns.length > 0 && (
        <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap items-center gap-2.5">
          <label htmlFor="conv-save-title" className="sr-only">
            Session title
          </label>
          <input
            id="conv-save-title"
            type="text"
            value={sessionTitle}
            onChange={(e) => setSessionTitle(e.target.value)}
            placeholder={isHindi ? 'सत्र का नाम (वैकल्पिक)…' : 'Session title (optional)…'}
            className="flex-1 min-w-[180px] min-h-[44px] rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-sm text-[var(--ink)]"
          />
          <button
            type="button"
            onClick={handleSaveWithConsent}
            className="glass-btn-primary hc-primary inline-flex min-h-[44px] items-center gap-2 rounded-[12px] px-4 text-sm font-bold whitespace-nowrap"
          >
            <Save className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'सत्र सहेजें (अनुमति सहित)' : 'Save Session'}</span>
          </button>
        </div>
      )}

      {/* Saved Sessions Archive */}
      <div className="space-y-3 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="inline-flex items-center gap-2 font-display text-base font-bold text-[var(--ink)]">
            <Archive className="h-4 w-4 text-[var(--accent)]" aria-hidden={true} />
            <span>
              {isHindi
                ? `सहेजे गए संवाद (${savedSessions.length})`
                : `Saved Conversation Sessions (${savedSessions.length})`}
            </span>
          </h3>

          {savedSessions.length > 0 &&
            (!confirmClearAll ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-[10px] px-3 text-xs font-semibold text-[var(--danger-soft-ink)] hover:bg-[var(--danger-soft)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                <span>{isHindi ? 'सभी सत्र हटाएँ' : 'Clear All Sessions'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearAllSessions}
                  className="min-h-[36px] rounded-[10px] bg-red-600 px-3 text-xs font-bold text-white"
                >
                  {isHindi ? 'हाँ, सभी हटाएँ' : 'Confirm Clear All'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="min-h-[36px] rounded-[10px] border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink)]"
                >
                  {isHindi ? 'रद्द करें' : 'Cancel'}
                </button>
              </div>
            ))}
        </div>

        {savedSessions.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">
            {isHindi
              ? 'कोई सहेजा गया संवाद नहीं है। केवल "Save Session" दबाने पर ही सत्र सुरक्षित होता है।'
              : 'No saved sessions yet. Temporary sessions remain private until you choose Save Session.'}
          </p>
        ) : (
          <div className="space-y-2.5">
            {savedSessions.map((session) => (
              <div
                key={session.id}
                className="hc-border rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-[var(--ink)] truncate">
                    {session.title}
                  </p>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {session.turns.length} lines ·{' '}
                    {new Date(session.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleLoadSession(session)}
                    className="hc-border min-h-[40px] rounded-[10px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--ink)]"
                  >
                    {isHindi ? 'खोलें / सुनें' : 'Load'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSession(session.id)}
                    aria-label={`Delete ${session.title}`}
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-[10px] border border-[var(--border)] text-[var(--danger-soft-ink)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden={true} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
