import {
  Bell,
  Contrast,
  EarOff,
  EyeOff,
  Languages,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  Users,
  Vibrate,
  Volume2,
} from 'lucide-react';
import {ToggleSwitch} from '../components/GlassUI';
import {PWAInstallButton} from '../components/PWAInstallPrompt';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {KEYBOARD_SHORTCUTS} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import {useHapticFeedback} from '../hooks/useHapticFeedback';
import type {
  AccessibilityProfile,
  AlertPreferences,
  AlertSensitivity,
  AppLanguage,
  FontScale,
  HapticIntensity,
  PageId,
  ThemeMode,
} from '../types';

interface SettingsPageProps {
  onNavigate: (page: PageId) => void;
}

export function SettingsPage({onNavigate}: SettingsPageProps) {
  const {
    preferences,
    updatePreferences,
    resetPreferences,
    activity,
    clearActivity,
    notify,
  } = useAccessibility();

  const activeProfile = preferences.profile ?? 'general';
  const activeLanguage = preferences.language ?? 'en';
  const hapticEnabled = preferences.hapticEnabled ?? true;
  const hapticIntensity = preferences.hapticIntensity ?? 'medium';
  const hapticAudioFallback = preferences.hapticAudioFallback ?? false;
  const voiceFeedbackEnabled = preferences.voiceFeedbackEnabled ?? true;
  const alertPreferences: AlertPreferences = preferences.alertPreferences ?? {
    loudSound: true,
    suddenImpulse: true,
    screenFlash: true,
    hapticAlert: true,
    spokenAlert: true,
    sensitivity: 'medium',
  };

  const updateAlertPreferences = (patch: Partial<AlertPreferences>) => {
    updatePreferences({
      alertPreferences: {
        ...alertPreferences,
        ...patch,
      },
    });
  };

  const haptic = useHapticFeedback({
    enabled: hapticEnabled,
    intensity: hapticIntensity,
    audioFallback: hapticAudioFallback,
  });

  const handleResetPrefs = () => {
    resetPreferences();
    notify('Accessibility preferences reset to default.', 'success');
  };

  const handleClearData = () => {
    clearActivity();
    notify('Local activity log and usage counters cleared.', 'success');
  };

  const handleSelectProfile = (profile: AccessibilityProfile, openPage?: PageId) => {
    updatePreferences({profile});
    notify(
      profile === 'blind'
        ? 'Blind & Low Vision profile selected.'
        : profile === 'deaf'
          ? 'Deaf & Hard of Hearing profile selected.'
          : 'General profile selected.',
      'success',
      {key: 'profile'},
    );
    if (openPage) {
      onNavigate(openPage);
    }
  };

  const handleTestVibration = () => {
    haptic.trigger('confirm');
    notify(
      haptic.isSupported
        ? 'Test vibration triggered.'
        : hapticAudioFallback
          ? 'Vibration is not supported here; played audio cue instead.'
          : 'Vibration API is not supported in this browser.',
      haptic.isSupported || hapticAudioFallback ? 'info' : 'error',
      {key: 'haptic-test'},
    );
  };

  const profileOptions: Array<{
    value: AccessibilityProfile;
    label: string;
    description: string;
    targetPage: PageId;
    icon: typeof Users;
  }> = [
    {
      value: 'general',
      label: 'General',
      description: 'Standard workspace with all tools',
      targetPage: 'dashboard',
      icon: Users,
    },
    {
      value: 'blind',
      label: 'Blind & Low Vision',
      description: 'Voice-first scene & text guidance',
      targetPage: 'blind',
      icon: EyeOff,
    },
    {
      value: 'deaf',
      label: 'Deaf & Hard of Hearing',
      description: 'Captions, visual alerts & transcripts',
      targetPage: 'deaf',
      icon: EarOff,
    },
  ];

  const languageOptions: Array<{value: AppLanguage; label: string; nativeLabel: string}> = [
    {value: 'en', label: 'English', nativeLabel: 'English'},
    {value: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी'},
  ];

  const intensityOptions: Array<{value: HapticIntensity; label: string}> = [
    {value: 'light', label: 'Light'},
    {value: 'medium', label: 'Medium'},
    {value: 'strong', label: 'Strong'},
  ];

  const themeOptions: Array<{
    value: ThemeMode;
    label: string;
    description: string;
    icon: typeof Sun;
  }> = [
    {
      value: 'light',
      label: 'Light',
      description: 'Bright glass surfaces',
      icon: Sun,
    },
    {
      value: 'dark',
      label: 'Dark',
      description: 'Low-glare midnight UI',
      icon: Moon,
    },
    {
      value: 'high-contrast',
      label: 'High Contrast',
      description: 'Black, white & yellow',
      icon: Contrast,
    },
  ];

  const fontScaleOptions: Array<{value: FontScale; label: string; sample: string}> = [
    {value: 'normal', label: 'Standard', sample: '100% (16px)'},
    {value: 'large', label: 'Large', sample: '112% (18px)'},
    {value: 'xl', label: 'Extra Large', sample: '125% (20px)'},
  ];

  return (
    <WorkspaceLayout
      currentPage="settings"
      onNavigate={onNavigate}
      title="Accessibility Settings"
      subtitle="Customize theme contrast, text scaling, reading typeface, focus outlines, motion, and default speech speed. Changes apply immediately."
      actions={
        <button
          type="button"
          onClick={handleResetPrefs}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold whitespace-nowrap"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Reset Defaults</span>
        </button>
      }
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column */}
        <div className="lg:col-span-7 space-y-6">
          {/* Accessibility Profile */}
          <section className="glass-panel rounded-[24px] p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                  Accessibility Profile
                </h2>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Choose a focused experience tailored to your primary accessibility needs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('profiles')}
                className="inline-flex min-h-[36px] shrink-0 items-center rounded-[12px] glass-btn-secondary px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
              >
                Compare
              </button>
            </div>
            <div
              role="group"
              aria-label="Accessibility profile"
              className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              {profileOptions.map((opt) => {
                const Icon = opt.icon;
                const active = activeProfile === opt.value;
                return (
                  <div
                    key={opt.value}
                    className={`flex h-full min-w-0 flex-col justify-between rounded-[16px] border p-4 transition-colors ${
                      active
                        ? 'hc-primary border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--surface-subtle)]/40 dark:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectProfile(opt.value)}
                      aria-pressed={active}
                      className="flex w-full min-w-0 flex-col items-start text-left"
                    >
                      <Icon
                        className={`h-5 w-5 shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--ink-subtle)]'}`}
                        aria-hidden="true"
                      />
                      <span className="mt-3 text-sm font-bold text-[var(--ink)]">{opt.label}</span>
                      <span className="mt-1 text-xs text-[var(--ink-muted)] leading-snug">
                        {opt.description}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectProfile(opt.value, opt.targetPage)}
                      className="mt-3 inline-flex min-h-[36px] w-full items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--surface)]/75 px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)]/45 transition-colors"
                    >
                      Open {opt.label === 'General' ? 'Dashboard' : 'Mode'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Language */}
          <section className="glass-panel rounded-[24px] p-6">
            <div className="flex items-start gap-3">
              <Languages className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">Language</h2>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Preferred language for speech output and profile modes.
                </p>
              </div>
            </div>
            <div
              role="group"
              aria-label="App language"
              className="surface-inset mt-4 grid grid-cols-2 gap-1 rounded-[14px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] p-1"
            >
              {languageOptions.map((opt) => {
                const active = activeLanguage === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updatePreferences({language: opt.value})}
                    aria-pressed={active}
                    className={`min-h-[48px] rounded-[10px] px-3 py-2 text-center transition-colors ${
                      active
                        ? 'hc-primary bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="block text-sm font-bold">{opt.nativeLabel}</span>
                    {opt.value === 'hi' && (
                      <span className="block text-[11px] text-[var(--ink-subtle)]">{opt.label}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Display Theme */}
          <section className="glass-panel rounded-[24px] p-6">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">Display Theme</h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Choose the surface and contrast profile that works best for your eyes.
            </p>
            <div
              role="group"
              aria-label="Display theme"
              className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3"
            >
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = preferences.theme === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updatePreferences({theme: opt.value})}
                    aria-pressed={active}
                    className={`flex h-full min-h-[96px] flex-col items-start rounded-[16px] border p-4 text-left transition-colors ${
                      active
                        ? 'hc-primary border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--surface-subtle)]/40 dark:bg-white/[0.03] hover:border-[var(--accent)]/45'
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--ink-subtle)]'}`}
                      aria-hidden="true"
                    />
                    <span className="mt-3 text-sm font-bold text-[var(--ink)]">{opt.label}</span>
                    <span className="mt-1 text-xs text-[var(--ink-muted)] leading-snug">
                      {opt.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Text & Reading */}
          <section className="glass-panel rounded-[24px] p-6 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                Text &amp; Reading
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">
                Adjust scale and typeface across every studio and page.
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-[var(--ink-muted)] mb-2">Font Size</p>
              <div
                role="group"
                aria-label="Font size"
                className="surface-inset grid grid-cols-3 gap-1 rounded-[14px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] p-1"
              >
                {fontScaleOptions.map((opt) => {
                  const active = preferences.fontScale === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updatePreferences({fontScale: opt.value})}
                      aria-pressed={active}
                      className={`min-h-[56px] rounded-[10px] px-3 py-2 text-center transition-colors ${
                        active
                          ? 'hc-primary bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span className="block text-sm font-bold">{opt.label}</span>
                      <span className="block text-[11px] font-mono-num text-[var(--ink-subtle)]">
                        {opt.sample}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-5 border-t border-[var(--border)]/80 pt-5">
              <ToggleSwitch
                checked={preferences.dyslexiaFont}
                onChange={(checked) => updatePreferences({dyslexiaFont: checked})}
                label="Dyslexia-friendly font (Lexend)"
                description="Applies wider letter spacing and increased line height for smoother scanning."
              />
              <ToggleSwitch
                checked={preferences.reducedMotion}
                onChange={(checked) => updatePreferences({reducedMotion: checked})}
                label="Reduced motion"
                description="Turns off smooth scrolling and visual transitions across the workspace."
              />
              <ToggleSwitch
                checked={preferences.enhancedFocus}
                onChange={(checked) => updatePreferences({enhancedFocus: checked})}
                label="Enhanced keyboard focus indicators"
                description="Uses thicker high-visibility outlines when tabbing through controls."
              />
            </div>

            <div className="border-t border-[var(--border)]/80 pt-5">
              <div className="surface-inset rounded-[16px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] p-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                  Live Preview
                </p>
                <p className="mt-2 text-base text-[var(--ink)] leading-relaxed">
                  Technology should never be a barrier to information. Every heading, button, and
                  caption adapts immediately to your reading preferences.
                </p>
              </div>
            </div>
          </section>

          {/* Default Speech Speed & Voice Feedback */}
          <section className="glass-panel rounded-[24px] p-6 space-y-5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Volume2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                      Speech &amp; Voice Feedback
                    </h2>
                    <p className="mt-1 text-sm text-[var(--ink-muted)]">
                      Applied across Find My Object, What&apos;s Changed, Document Explainer, and Image Studio.
                    </p>
                  </div>
                </div>
                <span className="font-mono-num text-xl font-bold text-[var(--accent)] shrink-0">
                  {preferences.defaultSpeechRate.toFixed(1)}×
                </span>
              </div>
              <input
                type="range"
                aria-label="Default speech speed"
                min={0.5}
                max={2}
                step={0.1}
                value={preferences.defaultSpeechRate}
                onChange={(e) => updatePreferences({defaultSpeechRate: Number(e.target.value)})}
                className="mt-4 w-full min-h-[44px] cursor-pointer accent-[var(--accent)]"
              />
              <div className="flex justify-between text-[11px] font-mono-num text-[var(--ink-subtle)]">
                <span>0.5× Slower</span>
                <span>1.0×</span>
                <span>2.0× Faster</span>
              </div>
            </div>

            <div className="border-t border-[var(--border)]/80 pt-4">
              <ToggleSwitch
                checked={voiceFeedbackEnabled}
                onChange={(checked) => updatePreferences({voiceFeedbackEnabled: checked})}
                label="Automatic voice feedback"
                description="Automatically speak guidance, summaries, and results in Blind Mode and Smart Tools."
              />
            </div>
          </section>

          {/* Personal Sound Alert Preferences */}
          <section className="glass-panel rounded-[24px] p-6 space-y-5">
            <div className="flex items-start gap-3">
              <Bell className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                  Personal Alert Preferences
                </h2>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Shared across Blind Mode, Deaf Mode, and Personal Alert Intelligence (uses honest energy/impulse detection).
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <ToggleSwitch
                checked={alertPreferences.loudSound}
                onChange={(checked) => updateAlertPreferences({loudSound: checked})}
                label="Loud sustained sound alerts"
                description="Notify when ambient microphone sound stays above threshold."
              />
              <ToggleSwitch
                checked={alertPreferences.suddenImpulse}
                onChange={(checked) => updateAlertPreferences({suddenImpulse: checked})}
                label="Sudden impulse sound alerts"
                description="Notify on sharp unexpected spikes (knocks, drops, nearby sounds)."
              />
              <ToggleSwitch
                checked={alertPreferences.screenFlash}
                onChange={(checked) => updateAlertPreferences({screenFlash: checked})}
                label="Visual screen flash alert"
                description="Flash a calm visual border pulse unless Reduced Motion is enabled."
              />
              <ToggleSwitch
                checked={alertPreferences.hapticAlert}
                onChange={(checked) => updateAlertPreferences({hapticAlert: checked})}
                label="Vibration alert pulse"
                description="Trigger tactile vibration on supported mobile devices."
              />
              <ToggleSwitch
                checked={alertPreferences.spokenAlert}
                onChange={(checked) => updateAlertPreferences({spokenAlert: checked})}
                label="Spoken alert announcement"
                description="Speak brief alerts aloud when voice feedback is enabled."
              />

              <div>
                <p className="text-xs font-semibold text-[var(--ink-muted)] mb-2">
                  Microphone Sensitivity
                </p>
                <div
                  role="group"
                  aria-label="Alert sensitivity"
                  className="surface-inset grid grid-cols-3 gap-1 rounded-[14px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] p-1"
                >
                  {(['low', 'medium', 'high'] as AlertSensitivity[]).map((lvl) => {
                    const active = alertPreferences.sensitivity === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => updateAlertPreferences({sensitivity: lvl})}
                        aria-pressed={active}
                        className={`min-h-[44px] rounded-[10px] px-3 py-2 text-sm font-bold capitalize transition-colors ${
                          active
                            ? 'hc-primary bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {lvl}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
          {/* Haptic Feedback (Tactile) */}
          <section className="glass-panel rounded-[24px] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <Vibrate className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                    Haptic Feedback (Tactile)
                  </h2>
                  <p className="mt-1 text-sm text-[var(--ink-muted)]">
                    Short, Braille-inspired vibration cues for detections, alerts, and actions.
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                  haptic.isSupported
                    ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink-subtle)]'
                }`}
              >
                {haptic.isSupported ? 'Supported' : 'Unsupported'}
              </span>
            </div>

            <div className="space-y-4">
              <ToggleSwitch
                checked={hapticEnabled}
                onChange={(checked) => updatePreferences({hapticEnabled: checked})}
                label="Enable haptic feedback"
                description="Trigger short tactile pulses on supported mobile devices."
              />

              <div>
                <p className="text-xs font-semibold text-[var(--ink-muted)] mb-2">
                  Vibration Intensity
                </p>
                <div
                  role="group"
                  aria-label="Haptic intensity"
                  className="surface-inset grid grid-cols-3 gap-1 rounded-[14px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] p-1"
                >
                  {intensityOptions.map((opt) => {
                    const active = hapticIntensity === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => updatePreferences({hapticIntensity: opt.value})}
                        disabled={!hapticEnabled}
                        aria-pressed={active}
                        className={`min-h-[44px] rounded-[10px] px-3 py-2 text-sm font-bold transition-colors disabled:opacity-45 ${
                          active
                            ? 'hc-primary bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <ToggleSwitch
                checked={hapticAudioFallback}
                onChange={(checked) => updatePreferences({hapticAudioFallback: checked})}
                label="Optional audio equivalent"
                description="Play a brief, subtle tone alongside or in place of vibration."
              />
            </div>

            <div className="flex flex-col gap-3 border-t border-[var(--border)]/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[var(--ink-subtle)] leading-relaxed">
                Note: Standard touchscreens cannot physically form refreshable Braille dots; these
                patterns use vibration rhythm only.
              </p>
              <button
                type="button"
                onClick={handleTestVibration}
                disabled={!hapticEnabled}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold whitespace-nowrap disabled:opacity-45"
              >
                <Vibrate className="h-4 w-4" aria-hidden="true" />
                <span>Test Vibration</span>
              </button>
            </div>
          </section>
        </div>

        {/* Right Column: Shortcuts & Privacy */}
        <div className="lg:col-span-5 space-y-6">
          <section className="glass-panel rounded-[24px] p-6">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              Keyboard Shortcuts
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Navigate directly between studios without a mouse.
            </p>
            <ul className="mt-4 divide-y divide-[var(--border)]/80">
              {KEYBOARD_SHORTCUTS.map((item) => (
                <li
                  key={item.keys}
                  className="flex items-center justify-between gap-4 py-3 text-sm"
                >
                  <span className="text-[var(--ink-muted)]">{item.action}</span>
                  <kbd className="hc-border font-mono-num shrink-0 rounded-[8px] border border-[var(--border-strong)] bg-[var(--surface)]/80 px-2 py-1 text-xs font-medium text-[var(--ink)]">
                    {item.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </section>

          <section className="glass-panel rounded-[24px] p-6 space-y-3">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              App Installation (PWA)
            </h2>
            <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
              Install ACCESSIFY to your device home screen or desktop for faster launch in a
              standalone app window.
            </p>
            <PWAInstallButton variant="card" />
          </section>

          <section className="glass-panel rounded-[24px] p-6">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent)] hc-icon-tile">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                  Privacy &amp; Local Data
                </h2>
                <p className="mt-1.5 text-sm text-[var(--ink-muted)] leading-relaxed">
                  Temporary camera scenes, What&apos;s Changed snapshots, document scans, and live
                  captions stay in memory and are cleared automatically. Only items you explicitly
                  add to My Saved Objects (metadata in{' '}
                  <code className="font-mono-num text-xs">localStorage</code>, optimized photos in
                  IndexedDB), saved conversations, and your accessibility preferences remain locally
                  on this device.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t border-[var(--border)]/80 pt-4 text-sm">
              <span className="text-[var(--ink-muted)]">Recorded activity entries</span>
              <span className="font-mono-num tabular-nums font-bold text-[var(--ink)]">
                {activity.length}
              </span>
            </div>
            <button
              type="button"
              onClick={handleClearData}
              disabled={activity.length === 0}
              className="mt-4 flex w-full min-h-[44px] items-center justify-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold text-[var(--danger-soft-ink)] disabled:opacity-45"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>Clear Local Activity Log</span>
            </button>
          </section>
        </div>
      </div>
    </WorkspaceLayout>
  );
}
