import {useCallback, useEffect, useRef, useState} from 'react';
import {Bell, BellOff, MicOff, VolumeX} from 'lucide-react';
import {StatusBanner, ToggleSwitch} from '../GlassUI';
import {useAccessibility} from '../../context/AccessibilityContext';
import {useHapticFeedback} from '../../hooks/useHapticFeedback';
import {useSpeechSynthesis} from '../../hooks/useSpeechSynthesis';
import {formatSceneTimestamp} from '../../utils/visionHelpers';
import type {AlertPreferences, AlertSensitivity} from '../../types';

interface PersonalAlertsPanelProps {
  mode: 'blind' | 'deaf' | 'general';
}

interface SoundAlertEvent {
  id: string;
  label: string;
  kind: 'loud' | 'impulse';
  level: number;
  timestamp: string;
}

const SENSITIVITY_THRESHOLDS: Record<AlertSensitivity, {rms: number; jump: number; peak: number}> = {
  high: {rms: 0.12, jump: 0.09, peak: 0.34},
  medium: {rms: 0.18, jump: 0.14, peak: 0.45},
  low: {rms: 0.28, jump: 0.22, peak: 0.62},
};

export function PersonalAlertsPanel({mode}: PersonalAlertsPanelProps) {
  const {preferences, updatePreferences, announce, notify} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-IN';
  const alertPrefs: AlertPreferences = preferences.alertPreferences ?? {
    loudSound: true,
    suddenImpulse: true,
    screenFlash: true,
    hapticAlert: true,
    spokenAlert: true,
    sensitivity: 'medium',
  };

  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);
  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled && alertPrefs.hapticAlert,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  const [isListening, setIsListening] = useState(false);
  const [mutedAlerts, setMutedAlerts] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);
  const [isFlashing, setIsFlashing] = useState(false);
  const [events, setEvents] = useState<SoundAlertEvent[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const lastAlertAtRef = useRef(0);
  const prevRmsRef = useRef(0);
  const alertPrefsRef = useRef(alertPrefs);
  const mutedRef = useRef(mutedAlerts);

  useEffect(() => {
    alertPrefsRef.current = alertPrefs;
  }, [alertPrefs]);

  useEffect(() => {
    mutedRef.current = mutedAlerts;
  }, [mutedAlerts]);

  const stopListening = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setIsListening(false);
    setAudioLevel(0);
    setIsFlashing(false);
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
      tts.stop();
      haptic.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateAlertPref = (patch: Partial<AlertPreferences>) => {
    updatePreferences({
      alertPreferences: {
        ...alertPrefs,
        ...patch,
      },
    });
  };

  const triggerVisualFlash = useCallback(() => {
    if (!alertPrefsRef.current.screenFlash || preferences.reducedMotion) return;
    setIsFlashing(true);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setIsFlashing(false), 400);
  }, [preferences.reducedMotion]);

  const startListening = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
      setErrorMsg(
        isHindi
          ? 'इस ब्राउज़र में माइक्रोफ़ोन या Web Audio API समर्थित नहीं है।'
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

      streamRef.current = stream;
      audioCtxRef.current = ctx;
      setIsListening(true);

      const dataArray = new Uint8Array(analyser.fftSize);
      const tick = () => {
        if (!audioCtxRef.current) return;
        analyser.getByteTimeDomainData(dataArray);

        let sumSquares = 0;
        let peak = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const norm = (dataArray[i] - 128) / 128;
          sumSquares += norm * norm;
          const abs = Math.abs(norm);
          if (abs > peak) peak = abs;
        }
        const rms = Math.sqrt(sumSquares / dataArray.length);
        setAudioLevel(Math.min(100, Math.round(rms * 250)));

        const now = Date.now();
        const jump = rms - prevRmsRef.current;
        prevRmsRef.current = rms;

        const curPrefs = alertPrefsRef.current;
        const thresh = SENSITIVITY_THRESHOLDS[curPrefs.sensitivity];

        // 3.2s cooldown prevents repetitive interruptions
        if (!mutedRef.current && now - lastAlertAtRef.current > 3200) {
          let detected: SoundAlertEvent | null = null;

          if (curPrefs.suddenImpulse && jump > thresh.jump && peak > thresh.peak) {
            detected = {
              id: `${now}`,
              label: isHindi
                ? 'अचानक तेज़ आवाज़ (अज्ञात ध्वनि)'
                : 'Unknown sound detected (sudden impulse)',
              kind: 'impulse',
              level: Math.round(peak * 100),
              timestamp: formatSceneTimestamp(),
            };
          } else if (curPrefs.loudSound && rms > thresh.rms) {
            detected = {
              id: `${now}`,
              label: isHindi ? 'तेज़ ध्वनि का पता चला' : 'Loud sound detected',
              kind: 'loud',
              level: Math.round(rms * 100),
              timestamp: formatSceneTimestamp(),
            };
          }

          if (detected) {
            lastAlertAtRef.current = now;
            setEvents((prev) => [detected!, ...prev.slice(0, 19)]);
            triggerVisualFlash();
            announce(`${detected.label} (${detected.level}%)`);

            if (curPrefs.hapticAlert) {
              haptic.trigger(detected.kind === 'impulse' ? 'obstacleDetected' : 'confirm');
            }
            if (
              mode === 'blind' &&
              curPrefs.spokenAlert &&
              preferences.voiceFeedbackEnabled !== false &&
              tts.supported
            ) {
              tts.speak(detected.label, {lang: speechLang, key: 'sound-alert'});
            }
          }
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopListening();
      setErrorMsg(
        (err as DOMException)?.name === 'NotAllowedError'
          ? isHindi
            ? 'माइक्रोफ़ोन अनुमति अस्वीकार की गई। कृपया ब्राउज़र सेटिंग्स में Allow करें।'
            : 'Microphone permission was denied. Allow microphone access in browser settings and retry.'
          : isHindi
            ? 'ध्वनि निगरानी शुरू नहीं हो सकी।'
            : 'Could not start environmental sound monitoring.',
      );
    }
  };

  return (
    <section
      className={`space-y-5 rounded-[22px] transition-colors ${
        isFlashing ? 'ring-8 ring-[var(--warning)]' : ''
      }`}
      aria-label={isHindi ? 'व्यक्तिगत ध्वनि अलर्ट' : 'Personal Alert Intelligence'}
    >
      {/* Honest Capability Notice */}
      <StatusBanner tone="info" role="status">
        {isHindi
          ? 'यह टूल ब्राउज़र के Web Audio API से केवल ध्वनि स्तर (RMS ऊर्जा) और अचानक आए शोर (impulse) को मापता है। यह दरवाज़े की घंटी, सायरन या आपातकालीन अलार्म की गारंटी पहचान नहीं करता — इसलिए केवल "Loud sound detected" या "Unknown sound detected" दिखाया जाता है।'
          : 'Uses browser Web Audio API volume (RMS) and sudden-spike thresholds. It cannot reliably distinguish a doorbell, alarm, or knocking without a dedicated on-device ML audio model, and does not provide guaranteed emergency detection — alerts are honestly labeled as Loud sound detected or Unknown sound detected.'}
      </StatusBanner>

      {/* Controls & Meter */}
      <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              {isListening
                ? isHindi
                  ? 'पर्यावरण ध्वनि सुन रहा है'
                  : 'Listening for Sound Levels'
                : isHindi
                  ? 'ध्वनि निगरानी बंद है'
                  : 'Sound Monitor Off'}
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              {isHindi
                ? 'माइक्रोफ़ोन ऑडियो केवल ब्राउज़र मेमोरी में संसाधित होता है और कभी सेव नहीं होता।'
                : 'Microphone audio is processed live in memory and never recorded or uploaded.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isListening ? (
              <button
                type="button"
                onClick={() => void startListening()}
                className="glass-btn-primary hc-primary inline-flex min-h-[48px] items-center gap-2 rounded-[14px] px-5 text-sm font-bold"
              >
                <Bell className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'अलर्ट निगरानी शुरू करें' : 'Start Sound Monitor'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopListening}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--danger)] bg-[var(--danger-soft)] px-5 text-sm font-bold text-[var(--danger-soft-ink)]"
              >
                <MicOff className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'निगरानी बंद करें' : 'Stop Monitor'}</span>
              </button>
            )}

            <button
              type="button"
              aria-pressed={mutedAlerts}
              onClick={() => {
                setMutedAlerts((m) => !m);
                tts.stop();
                notify(
                  !mutedAlerts ? 'Alerts muted temporarily.' : 'Alerts unmuted.',
                  'info',
                );
              }}
              className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-sm font-semibold text-[var(--ink)]"
            >
              {mutedAlerts ? (
                <BellOff className="h-4 w-4 text-amber-500" aria-hidden={true} />
              ) : (
                <VolumeX className="h-4 w-4" aria-hidden={true} />
              )}
              <span>{mutedAlerts ? (isHindi ? 'म्यूट है' : 'Muted') : isHindi ? 'म्यूट करें' : 'Mute'}</span>
            </button>
          </div>
        </div>

        {/* Live Sound Energy Bar */}
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-semibold text-[var(--ink-muted)]">
            <span>{isHindi ? 'वर्तमान ध्वनि स्तर' : 'Current Ambient Level'}</span>
            <span className="font-mono-num">{audioLevel}%</span>
          </div>
          <div
            className="h-3.5 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface-subtle)]"
            role="progressbar"
            aria-valuenow={audioLevel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Live microphone volume percentage"
          >
            <div
              className="h-full bg-[var(--accent)] transition-all duration-75"
              style={{width: `${audioLevel}%`}}
            />
          </div>
        </div>

        {/* Alert Preferences */}
        <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
          <ToggleSwitch
            checked={alertPrefs.loudSound}
            onChange={(v) => updateAlertPref({loudSound: v})}
            label={isHindi ? 'तेज़ ध्वनि अलर्ट' : 'Loud sound threshold'}
            description={isHindi ? 'लगातार तेज़ शोर पर सचेत करें।' : 'Trigger on sustained loud sound levels.'}
          />
          <ToggleSwitch
            checked={alertPrefs.suddenImpulse}
            onChange={(v) => updateAlertPref({suddenImpulse: v})}
            label={isHindi ? 'अचानक आई तेज़ आवाज़' : 'Sudden sound impulse'}
            description={isHindi ? 'अचानक हुए शोर या झटके जैसी आवाज़ पर सचेत करें।' : 'Trigger on sudden acoustic spikes.'}
          />
          <ToggleSwitch
            checked={alertPrefs.screenFlash}
            onChange={(v) => updateAlertPref({screenFlash: v})}
            label={isHindi ? 'स्क्रीन फ़्लैश अलर्ट' : 'Visual screen flash'}
            description={isHindi ? 'अलर्ट पर स्क्रीन का किनारा चमकाएँ।' : 'Highlight the screen border on alert.'}
          />
          <ToggleSwitch
            checked={alertPrefs.hapticAlert}
            onChange={(v) => updateAlertPref({hapticAlert: v})}
            label={isHindi ? 'वाइब्रेशन अलर्ट' : 'Vibration alert'}
            description={isHindi ? 'समर्थित मोबाइल उपकरणों पर वाइब्रेशन भेजें।' : 'Vibrate supported devices on alert.'}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-semibold text-[var(--ink-muted)] mr-2">
            {isHindi ? 'संवेदनशीलता:' : 'Sensitivity:'}
          </span>
          {(['low', 'medium', 'high'] as AlertSensitivity[]).map((lvl) => (
            <button
              key={lvl}
              type="button"
              aria-pressed={alertPrefs.sensitivity === lvl}
              onClick={() => updateAlertPref({sensitivity: lvl})}
              className={`min-h-[38px] rounded-[10px] px-3 text-xs font-bold capitalize border ${
                alertPrefs.sensitivity === lvl
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink-muted)]'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <StatusBanner tone="error" role="alert">
          {errorMsg}
        </StatusBanner>
      )}

      {/* Event History */}
      <div aria-live="polite" className="space-y-2.5">
        {events.length === 0 ? (
          <div className="hc-border rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink-muted)]">
            {isListening
              ? isHindi
                ? 'पर्यावरण ध्वनि की निगरानी चल रही है…'
                : 'Monitoring ambient sound levels…'
              : isHindi
                ? 'अलर्ट शुरू करने पर पता चली ध्वनियाँ यहाँ समय के साथ दिखेंगी।'
                : 'Detected sound threshold events and timestamps will appear here.'}
          </div>
        ) : (
          events.map((ev) => (
            <div
              key={ev.id}
              className="hc-border flex items-center justify-between gap-4 rounded-[16px] border border-[var(--warning)] bg-[var(--warning-soft)] p-4 text-[var(--warning-ink)]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Bell className="h-5 w-5 shrink-0" aria-hidden={true} />
                <div className="min-w-0">
                  <p className="text-base font-bold truncate">{ev.label}</p>
                  <p className="text-xs font-medium">
                    {isHindi ? 'स्तर' : 'Level'}: {ev.level}%
                  </p>
                </div>
              </div>
              <span className="font-mono-num text-xs font-semibold shrink-0">{ev.timestamp}</span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
