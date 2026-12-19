import {useEffect, useState} from 'react';
import {
  ArrowLeft,
  Bell,
  Captions,
  Copy,
  FileText,
  GitCompare,
  Globe,
  MessageSquare,
  Mic,
  MicOff,
  Package,
  Pause,
  Play,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import {StatusBanner} from '../components/GlassUI';
import {ConversationMemoryPanel} from '../components/features/ConversationMemoryPanel';
import {DocumentExplainerPanel} from '../components/features/DocumentExplainerPanel';
import {FindObjectPanel} from '../components/features/FindObjectPanel';
import {PersonalAlertsPanel} from '../components/features/PersonalAlertsPanel';
import {SavedObjectsPanel} from '../components/features/SavedObjectsPanel';
import {WhatsChangedPanel} from '../components/features/WhatsChangedPanel';
import {useAccessibility} from '../context/AccessibilityContext';
import {useSpeechRecognition} from '../hooks/useSpeechRecognition';
import type {PageId} from '../types';

interface DeafModePageProps {
  onNavigate: (page: PageId) => void;
}

type DeafTab =
  | 'captions'
  | 'conversation'
  | 'find-object'
  | 'saved-objects'
  | 'whats-changed'
  | 'document-explainer'
  | 'alerts';

export function DeafModePage({onNavigate}: DeafModePageProps) {
  const {preferences, updatePreferences, notify} = useAccessibility();
  const lang = preferences.language ?? 'en';
  const isHindi = lang === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-US';

  const stt = useSpeechRecognition();

  const [activeTab, setActiveTab] = useState<DeafTab>('captions');
  const [searchObjectId, setSearchObjectId] = useState<string | null>(null);

  // Live Captions state
  const [captionLines, setCaptionLines] = useState<string[]>([]);
  const [isCaptionPaused, setIsCaptionPaused] = useState(false);

  useEffect(() => {
    return () => {
      stt.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartCaptions = () => {
    setIsCaptionPaused(false);
    stt.start({
      lang: speechLang,
      continuous: true,
      onFinal: (text) => {
        if (!text.trim()) return;
        setCaptionLines((prev) => [...prev.slice(-49), text.trim()]);
      },
    });
  };

  const handlePauseCaptions = () => {
    stt.stop();
    setIsCaptionPaused(true);
  };

  const handleStopCaptions = () => {
    stt.stop();
    setIsCaptionPaused(false);
  };

  const handleCopyTranscript = async () => {
    const content = captionLines.join('\n').trim();
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      notify(isHindi ? 'ट्रांसक्रिप्ट कॉपी किया गया।' : 'Transcript copied.', 'success');
    } catch {
      notify(isHindi ? 'कॉपी नहीं हो सका।' : 'Could not copy transcript.', 'error');
    }
  };

  const toggleLanguage = () => {
    updatePreferences({language: isHindi ? 'en' : 'hi'});
  };

  const handleTabChange = (nextTab: DeafTab) => {
    if (activeTab === 'captions' && nextTab !== 'captions' && stt.status === 'listening') {
      stt.stop();
      setIsCaptionPaused(false);
    }
    setActiveTab(nextTab);
  };

  const tabs: Array<{
    id: DeafTab;
    label: string;
    icon: typeof Captions;
  }> = [
    {id: 'captions', label: isHindi ? 'लाइव कैप्शन' : 'Live Captions', icon: Captions},
    {id: 'conversation', label: isHindi ? 'संवाद स्मृति' : 'Conversation Memory', icon: MessageSquare},
    {id: 'find-object', label: isHindi ? 'मेरी वस्तु खोजें' : 'Find My Object', icon: Search},
    {id: 'saved-objects', label: isHindi ? 'मेरी सहेजी गई वस्तुएँ' : 'My Saved Objects', icon: Package},
    {id: 'whats-changed', label: isHindi ? 'क्या बदला है?' : "What's Changed?", icon: GitCompare},
    {id: 'document-explainer', label: isHindi ? 'दस्तावेज़ व्याख्या' : 'Document Explainer', icon: FileText},
    {id: 'alerts', label: isHindi ? 'व्यक्तिगत अलर्ट' : 'Personal Alerts', icon: Bell},
  ];

  return (
    <div className="ambient-bg min-h-screen text-[var(--ink)] flex flex-col transition-colors">
      {/* Top Bar */}
      <header className="glass-nav sticky top-0 z-30 border-b border-[var(--border)] px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            stt.stop();
            onNavigate('profiles');
          }}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] px-3 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden={true} />
          <span>{isHindi ? 'वापस' : 'Back'}</span>
        </button>

        <h1 className="font-display text-base sm:text-lg font-bold text-[var(--ink)] truncate">
          {isHindi ? 'डेफ़ मोड' : 'Deaf Mode'}
        </h1>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLanguage}
            aria-label={isHindi ? 'Switch language to English' : 'भाषा हिन्दी में बदलें'}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs sm:text-sm font-semibold text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
          >
            <Globe className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'EN' : 'हिन्दी'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stt.stop();
              onNavigate('settings');
            }}
            aria-label={isHindi ? 'सेटिंग्स' : 'Settings'}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
          >
            <Settings className="h-5 w-5" aria-hidden={true} />
          </button>
        </div>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6 focus:outline-none"
      >
        {/* 7-Section Deaf Mode Navigation */}
        <div
          role="tablist"
          aria-label={isHindi ? 'डेफ़ मोड उपकरण' : 'Deaf Mode tools'}
          className="flex flex-wrap gap-2 rounded-[18px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1.5"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleTabChange(tab.id)}
                className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] px-3.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                  selected
                    ? 'hc-primary bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Live Captions */}
        {activeTab === 'captions' && (
          <section role="tabpanel" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-semibold">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    stt.status === 'listening' ? 'bg-[var(--danger)]' : 'bg-[var(--ink-subtle)]'
                  }`}
                  aria-hidden={true}
                />
                <span>
                  {stt.status === 'listening'
                    ? isHindi
                      ? 'रिकॉर्डिंग चालू है'
                      : 'Listening (Recording)'
                    : isCaptionPaused
                      ? isHindi
                        ? 'रुका हुआ'
                        : 'Paused'
                      : isHindi
                        ? 'बंद'
                        : 'Idle'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {stt.status !== 'listening' ? (
                  <button
                    type="button"
                    onClick={handleStartCaptions}
                    disabled={!stt.isSupported}
                    className="glass-btn-primary hc-primary inline-flex min-h-[48px] items-center gap-2 rounded-[14px] px-4 text-sm font-bold disabled:opacity-50"
                  >
                    {isCaptionPaused ? (
                      <Play className="h-4 w-4" aria-hidden={true} />
                    ) : (
                      <Mic className="h-4 w-4" aria-hidden={true} />
                    )}
                    <span>
                      {isCaptionPaused
                        ? isHindi
                          ? 'फिर शुरू करें'
                          : 'Resume'
                        : isHindi
                          ? 'शुरू करें'
                          : 'Start'}
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handlePauseCaptions}
                      className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)]"
                    >
                      <Pause className="h-4 w-4" aria-hidden={true} />
                      <span>{isHindi ? 'रोकें' : 'Pause'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleStopCaptions}
                      className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--danger)] bg-[var(--danger-soft)] px-4 text-sm font-semibold text-[var(--danger-soft-ink)]"
                    >
                      <MicOff className="h-4 w-4" aria-hidden={true} />
                      <span>{isHindi ? 'बंद करें' : 'Stop'}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyTranscript()}
                  disabled={captionLines.length === 0}
                  className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
                >
                  <Copy className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'कॉपी' : 'Copy'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setCaptionLines([])}
                  disabled={captionLines.length === 0}
                  className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'साफ़ करें' : 'Clear'}</span>
                </button>
              </div>
            </div>

            {!stt.isSupported && (
              <StatusBanner tone="warning" role="alert">
                {isHindi
                  ? 'इस ब्राउज़र में लाइव कैप्शन समर्थित नहीं है। कृपया Chrome या Edge उपयोग करें।'
                  : 'Speech recognition is not supported in this browser. Try Chrome or Edge.'}
              </StatusBanner>
            )}

            {stt.error && (
              <StatusBanner tone="error" role="alert">
                {stt.error}
              </StatusBanner>
            )}

            <div
              aria-live="polite"
              className="hc-border min-h-[300px] rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 flex flex-col gap-3"
            >
              {captionLines.length === 0 && !stt.interimText ? (
                <p className="text-lg text-[var(--ink-muted)]">
                  {isHindi
                    ? 'कैप्शन यहाँ बड़े और स्पष्ट अक्षरों में दिखाई देंगे।'
                    : 'Captions will appear here in large, high-contrast text.'}
                </p>
              ) : (
                <>
                  {captionLines.map((line, index) => (
                    <p
                      key={`${index}-${line.slice(0, 12)}`}
                      className="text-2xl sm:text-3xl font-bold leading-snug text-[var(--ink)]"
                    >
                      {line}
                    </p>
                  ))}
                  {stt.interimText && (
                    <p className="text-xl sm:text-2xl italic leading-snug text-[var(--ink-muted)]">
                      {stt.interimText}
                    </p>
                  )}
                </>
              )}
            </div>
          </section>
        )}

        {/* Tab 2: Conversation Memory */}
        {activeTab === 'conversation' && (
          <section role="tabpanel">
            <ConversationMemoryPanel mode="deaf" />
          </section>
        )}

        {/* Tab 3: Find My Object */}
        {activeTab === 'find-object' && (
          <section role="tabpanel">
            <FindObjectPanel
              mode="deaf"
              initialObjectId={searchObjectId}
              onOpenSavedObjects={() => handleTabChange('saved-objects')}
            />
          </section>
        )}

        {/* Tab 4: My Saved Objects */}
        {activeTab === 'saved-objects' && (
          <section role="tabpanel">
            <SavedObjectsPanel
              mode="deaf"
              onSearchObject={(id) => {
                setSearchObjectId(id);
                handleTabChange('find-object');
              }}
            />
          </section>
        )}

        {/* Tab 5: What's Changed? */}
        {activeTab === 'whats-changed' && (
          <section role="tabpanel">
            <WhatsChangedPanel mode="deaf" />
          </section>
        )}

        {/* Tab 6: Smart Document Explainer */}
        {activeTab === 'document-explainer' && (
          <section role="tabpanel">
            <DocumentExplainerPanel mode="deaf" />
          </section>
        )}

        {/* Tab 7: Personal Alert Intelligence */}
        {activeTab === 'alerts' && (
          <section role="tabpanel">
            <PersonalAlertsPanel mode="deaf" />
          </section>
        )}
      </main>
    </div>
  );
}
