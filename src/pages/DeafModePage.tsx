import {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeft,
  Bell,
  Captions,
  Copy,
  Globe,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  Settings,
  Trash2,
  Volume2,
} from 'lucide-react';
import {StatusBanner, ToggleSwitch} from '../components/GlassUI';
import {useAccessibility} from '../context/AccessibilityContext';
import {useSpeechRecognition} from '../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../hooks/useSpeechSynthesis';
import {formatSceneTimestamp} from '../utils/visionHelpers';
import type {PageId} from '../types';

interface DeafModePageProps {
  onNavigate: (page: PageId) => void;
}

type DeafTab = 'captions' | 'alerts' | 'conversation';

interface SoundAlertEvent {
  id: string;
  label: string;
  kind: 'sustained' | 'impulse';
  level: number;
  timestamp: string;
}

interface ConversationMessage {
  id: string;
  sender: 'other' | 'me';
  text: string;
  timestamp: string;
}

export function DeafModePage({onNavigate}: DeafModePageProps) {
  const {preferences, updatePreferences, notify} = useAccessibility();
  const lang = preferences.language ?? 'en';
  const isHindi = lang === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-US';

  const stt = useSpeechRecognition();
  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);

  const [activeTab, setActiveTab] = useState<DeafTab>('captions');

  // Live Captions state
  const [captionLines, setCaptionLines] = useState<string[]>([]);
  const [isCaptionPaused, setIsCaptionPaused] = useState(false);

  // Sound Alerts state
  const [alertsActive, setAlertsActive] = useState(false);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [screenFlashEnabled, setScreenFlashEnabled] = useState(true);
  const [isFlashing, setIsFlashing] = useState(false);
  const [soundEvents, setSoundEvents] = useState<SoundAlertEvent[]>([]);

  // Conversation Mode state
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [draftText, setDraftText] = useState('');
  const [displayBanner, setDisplayBanner] = useState('');

  const audioCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const lastAlertTimeRef = useRef(0);
  const prevRmsRef = useRef(0);

  const stopSoundAlerts = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAlertsActive(false);
    setAudioLevel(0);
    setIsFlashing(false);
  }, []);

  useEffect(() => {
    return () => {
      stopSoundAlerts();
      stt.stop();
      tts.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const triggerFlash = useCallback(() => {
    if (!screenFlashEnabled || preferences.reducedMotion) return;
    setIsFlashing(true);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setIsFlashing(false);
    }, 350);
  }, [preferences.reducedMotion, screenFlashEnabled]);

  const startSoundAlerts = async () => {
    setAlertsError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      setAlertsError(
        isHindi
          ? 'इस ब्राउज़र में माइक्रोफ़ोन या ऑडियो विश्लेषण समर्थित नहीं है।'
          : 'Microphone or Web Audio API is not supported in this browser.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      mediaStreamRef.current = stream;
      audioCtxRef.current = ctx;
      setAlertsActive(true);

      const dataArray = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (!audioCtxRef.current) return;
        analyser.getByteTimeDomainData(dataArray);

        let sumSquares = 0;
        let peak = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const normalized = (dataArray[i] - 128) / 128;
          sumSquares += normalized * normalized;
          const abs = Math.abs(normalized);
          if (abs > peak) peak = abs;
        }
        const rms = Math.sqrt(sumSquares / dataArray.length);
        setAudioLevel(Math.min(100, Math.round(rms * 250)));

        const now = Date.now();
        const jump = rms - prevRmsRef.current;
        prevRmsRef.current = rms;

        if (now - lastAlertTimeRef.current > 2200) {
          if (jump > 0.14 && peak > 0.45) {
            lastAlertTimeRef.current = now;
            setSoundEvents((prev) => [
              {
                id: `${now}`,
                label: isHindi ? 'अज्ञात ध्वनि का पता चला' : 'Unknown sound detected',
                kind: 'impulse',
                level: Math.round(peak * 100),
                timestamp: formatSceneTimestamp(),
              },
              ...prev.slice(0, 14),
            ]);
            triggerFlash();
          } else if (rms > 0.18) {
            lastAlertTimeRef.current = now;
            setSoundEvents((prev) => [
              {
                id: `${now}`,
                label: isHindi ? 'सामान्य तेज़ ध्वनि' : 'General loud sound',
                kind: 'sustained',
                level: Math.round(rms * 100),
                timestamp: formatSceneTimestamp(),
              },
              ...prev.slice(0, 14),
            ]);
            triggerFlash();
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopSoundAlerts();
      setAlertsError(
        (err as DOMException)?.name === 'NotAllowedError'
          ? isHindi
            ? 'माइक्रोफ़ोन अनुमति अस्वीकार की गई।'
            : 'Microphone permission was denied.'
          : isHindi
            ? 'ध्वनि अलर्ट शुरू नहीं किए जा सके।'
            : 'Could not start sound alerts.',
      );
    }
  };

  const handleStartCaptions = () => {
    setIsCaptionPaused(false);
    stt.start({
      lang: speechLang,
      continuous: true,
      onFinal: (text) => {
        if (!text.trim()) return;
        setCaptionLines((prev) => [...prev.slice(-49), text.trim()]);
        if (activeTab === 'conversation') {
          setMessages((prev) => [
            ...prev,
            {
              id: `${Date.now()}-${prev.length}`,
              sender: 'other',
              text: text.trim(),
              timestamp: formatSceneTimestamp(),
            },
          ]);
        }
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

  const handleSendConversation = (speakToo: boolean) => {
    const text = draftText.trim();
    if (!text) return;
    setDisplayBanner(text);
    setMessages((prev) => [
      ...prev,
      {
        id: `${Date.now()}-me`,
        sender: 'me',
        text,
        timestamp: formatSceneTimestamp(),
      },
    ]);
    if (speakToo) {
      tts.speak(text, {lang: speechLang, key: 'deaf-reply'});
    }
    setDraftText('');
  };

  const toggleLanguage = () => {
    updatePreferences({language: isHindi ? 'en' : 'hi'});
  };

  const handleTabChange = (nextTab: DeafTab) => {
    setActiveTab(nextTab);
    if (nextTab !== 'alerts' && alertsActive) {
      stopSoundAlerts();
    }
    if (nextTab !== 'captions' && nextTab !== 'conversation' && stt.status === 'listening') {
      stt.stop();
    }
  };

  return (
    <div
      className={`ambient-bg min-h-screen text-[var(--ink)] flex flex-col transition-colors ${
        isFlashing ? 'ring-8 ring-inset ring-[var(--warning)]' : ''
      }`}
    >
      {/* Top Bar */}
      <header className="glass-nav sticky top-0 z-30 border-b border-[var(--border)] px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            stopSoundAlerts();
            stt.stop();
            tts.stop();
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
              stopSoundAlerts();
              stt.stop();
              tts.stop();
              onNavigate('settings');
            }}
            aria-label={isHindi ? 'सेटिंग्स' : 'Settings'}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
          >
            <Settings className="h-5 w-5" aria-hidden={true} />
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6">
        {/* Tabs */}
        <div
          role="tablist"
          aria-label={isHindi ? 'डेफ़ मोड उपकरण' : 'Deaf Mode tools'}
          className="grid grid-cols-3 gap-2 rounded-[16px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1.5"
        >
          {(
            [
              {
                id: 'captions' as const,
                label: isHindi ? 'लाइव कैप्शन' : 'Live Captions',
                icon: Captions,
              },
              {
                id: 'alerts' as const,
                label: isHindi ? 'ध्वनि अलर्ट' : 'Visual Sound Alerts',
                icon: Bell,
              },
              {
                id: 'conversation' as const,
                label: isHindi ? 'संवाद मोड' : 'Conversation Mode',
                icon: MessageSquare,
              },
            ]
          ).map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleTabChange(tab.id)}
                className={`flex min-h-[48px] items-center justify-center gap-2 rounded-[12px] px-3 text-xs sm:text-sm font-bold transition-colors ${
                  selected
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1: Live Captions */}
        {activeTab === 'captions' && (
          <section role="tabpanel" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-semibold">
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

        {/* Tab 2: Visual Sound Alerts */}
        {activeTab === 'alerts' && (
          <section role="tabpanel" className="flex flex-col gap-4">
            <StatusBanner tone="info" role="status">
              {isHindi
                ? 'यह सुविधा वेब ऑडियो एपीआई से ध्वनि ऊर्जा और अचानक आई आवाज़ का पता लगाती है। दरवाज़े की घंटी, सायरन या कुत्ते की आवाज़ जैसी विशिष्ट पहचान के लिए ऑन-डिवाइस ML मॉडल की आवश्यकता होती है जो यहाँ शामिल नहीं है।'
                : 'Uses Web Audio API RMS energy and impulse detection. Specific classes (doorbell, siren, dog bark) require an on-device ML audio model not bundled here, so events are honestly labeled as General loud sound or Unknown sound detected.'}
            </StatusBanner>

            <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col gap-4">
              <ToggleSwitch
                checked={screenFlashEnabled}
                onChange={setScreenFlashEnabled}
                label={isHindi ? 'स्क्रीन फ़्लैश अलर्ट' : 'Screen flash alert'}
                description={
                  preferences.reducedMotion
                    ? isHindi
                      ? 'Reduced Motion चालू होने के कारण फ़्लैश बंद रहता है।'
                      : 'Flash is automatically disabled while Reduced Motion is enabled.'
                    : isHindi
                      ? 'तेज़ आवाज़ होने पर स्क्रीन का बॉर्डर क्षणिक रूप से चमकता है।'
                      : 'Briefly flashes the screen border when a loud sound is detected.'
                }
              />

              <div className="flex flex-wrap items-center gap-3">
                {!alertsActive ? (
                  <button
                    type="button"
                    onClick={() => void startSoundAlerts()}
                    className="glass-btn-primary hc-primary inline-flex min-h-[52px] items-center gap-2 rounded-[14px] px-5 text-base font-bold"
                  >
                    <Bell className="h-5 w-5" aria-hidden={true} />
                    <span>{isHindi ? 'ध्वनि अलर्ट शुरू करें' : 'Start Sound Alerts'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopSoundAlerts}
                    className="hc-border inline-flex min-h-[52px] items-center gap-2 rounded-[14px] border border-[var(--danger)] bg-[var(--danger-soft)] px-5 text-base font-bold text-[var(--danger-soft-ink)]"
                  >
                    <MicOff className="h-5 w-5" aria-hidden={true} />
                    <span>{isHindi ? 'ध्वनि अलर्ट बंद करें' : 'Stop Sound Alerts'}</span>
                  </button>
                )}

                <span className="text-sm font-semibold text-[var(--ink-muted)]">
                  {isHindi ? 'स्तर:' : 'Level:'} {audioLevel}%
                </span>
              </div>

              <div
                className="h-4 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)] border border-[var(--border)]"
                role="progressbar"
                aria-valuenow={audioLevel}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={isHindi ? 'माइक्रोफ़ोन ध्वनि स्तर' : 'Microphone sound level'}
              >
                <div
                  className="h-full bg-[var(--accent)] transition-all duration-75"
                  style={{width: `${audioLevel}%`}}
                />
              </div>
            </div>

            {alertsError && (
              <StatusBanner tone="error" role="alert">
                {alertsError}
              </StatusBanner>
            )}

            <div aria-live="polite" className="space-y-3">
              {soundEvents.length === 0 ? (
                <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-[var(--ink-muted)]">
                  {alertsActive
                    ? isHindi
                      ? 'ध्वनि की निगरानी हो रही है...'
                      : 'Monitoring ambient sound levels...'
                    : isHindi
                      ? 'ध्वनि अलर्ट शुरू करने पर घटनाएँ यहाँ दिखाई देंगी।'
                      : 'Detected sound events will appear here after you start sound alerts.'}
                </div>
              ) : (
                soundEvents.map((event) => (
                  <div
                    key={event.id}
                    className="hc-border flex items-center justify-between gap-4 rounded-[18px] border border-[var(--warning)] bg-[var(--warning-soft)] p-4 text-[var(--warning-ink)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Bell className="h-6 w-6 shrink-0" aria-hidden={true} />
                      <div className="min-w-0">
                        <p className="text-lg font-bold truncate">{event.label}</p>
                        <p className="text-xs font-medium">
                          {event.kind === 'impulse'
                            ? isHindi
                              ? 'अचानक तेज़ आवाज़'
                              : 'Sudden sound spike'
                            : isHindi
                              ? 'लगातार तेज़ आवाज़'
                              : 'Sustained loud level'}{' '}
                          • {event.level}%
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold shrink-0">{event.timestamp}</span>
                  </div>
                ))
              )}
            </div>
          </section>
        )}

        {/* Tab 3: Conversation Mode */}
        {activeTab === 'conversation' && (
          <section role="tabpanel" className="flex flex-col gap-4">
            {displayBanner && (
              <div className="hc-border rounded-[24px] border-2 border-[var(--accent)] bg-[var(--accent-soft)] p-6 text-center">
                <p className="text-xs font-bold uppercase tracking-wide text-[var(--accent)] mb-1">
                  {isHindi ? 'आपका संदेश (प्रदर्शित)' : 'Your Message (Displayed)'}
                </p>
                <p className="text-2xl sm:text-3xl font-bold text-[var(--ink)]">{displayBanner}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[var(--ink-muted)]">
                {isHindi
                  ? 'सामने वाले व्यक्ति की आवाज़ ऊपर दिखाई देगी।'
                  : 'Speech from the other person appears above.'}
              </p>
              {stt.status !== 'listening' ? (
                <button
                  type="button"
                  onClick={handleStartCaptions}
                  disabled={!stt.isSupported}
                  className="glass-btn-primary hc-primary inline-flex min-h-[48px] items-center gap-2 rounded-[14px] px-4 text-sm font-bold disabled:opacity-50"
                >
                  <Mic className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'सुनना शुरू करें' : 'Start Listening'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopCaptions}
                  className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--danger)] bg-[var(--danger-soft)] px-4 text-sm font-bold text-[var(--danger-soft-ink)]"
                >
                  <MicOff className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'सुनना बंद करें' : 'Stop Listening'}</span>
                </button>
              )}
            </div>

            <div
              aria-live="polite"
              className="hc-border min-h-[220px] max-h-[360px] overflow-y-auto rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
            >
              {messages.length === 0 && !stt.interimText ? (
                <p className="text-base text-[var(--ink-muted)]">
                  {isHindi ? 'अभी तक कोई संवाद नहीं।' : 'No messages yet.'}
                </p>
              ) : (
                <>
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-[16px] p-3.5 max-w-[85%] ${
                        msg.sender === 'me'
                          ? 'ml-auto bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink)]'
                      }`}
                    >
                      <p className="text-lg font-semibold leading-snug">{msg.text}</p>
                      <p className="mt-1 text-[11px] opacity-80">{msg.timestamp}</p>
                    </div>
                  ))}
                  {stt.interimText && (
                    <div className="rounded-[16px] bg-[var(--surface-subtle)] p-3.5 max-w-[85%] italic text-[var(--ink-muted)]">
                      {stt.interimText}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
              <label htmlFor="deaf-reply-input" className="sr-only">
                {isHindi ? 'अपना उत्तर लिखें' : 'Type your response'}
              </label>
              <textarea
                id="deaf-reply-input"
                rows={2}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder={isHindi ? 'अपना उत्तर लिखें...' : 'Type your response...'}
                className="w-full resize-none rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3 text-lg text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-2 focus:outline-[var(--focus-ring)]"
              />
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleSendConversation(false)}
                  disabled={!draftText.trim()}
                  className="glass-btn-primary hc-primary inline-flex min-h-[50px] items-center gap-2 rounded-[14px] px-5 text-sm sm:text-base font-bold disabled:opacity-50"
                >
                  <Send className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'स्क्रीन पर दिखाएँ' : 'Send to Display'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSendConversation(true)}
                  disabled={!draftText.trim() || !tts.supported}
                  className="hc-border inline-flex min-h-[50px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-5 text-sm sm:text-base font-semibold text-[var(--ink)] disabled:opacity-50"
                >
                  <Volume2 className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'बोलकर सुनाएँ' : 'Speak Response'}</span>
                </button>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
