import {Contrast, Moon, RotateCcw, Sun, Trash2} from 'lucide-react';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {KEYBOARD_SHORTCUTS} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import type {FontScale, PageId, ThemeMode} from '../types';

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

  const handleResetPrefs = () => {
    resetPreferences();
    notify('Accessibility preferences reset to default.', 'success');
  };

  const handleClearData = () => {
    clearActivity();
    notify('Local activity log and usage counters cleared.', 'success');
  };

  const themeOptions: Array<{
    value: ThemeMode;
    label: string;
    description: string;
    icon: typeof Sun;
  }> = [
    {
      value: 'light',
      label: 'Light (Default)',
      description: 'Crisp high-clarity white surfaces with deep navy ink.',
      icon: Sun,
    },
    {
      value: 'dark',
      label: 'Dark Deep Navy',
      description: 'Reduced glare palette for dim rooms and eye comfort.',
      icon: Moon,
    },
    {
      value: 'high-contrast',
      label: 'High Contrast',
      description: 'Maximum contrast black, white, and yellow focus outlines.',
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
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] whitespace-nowrap"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>Reset Defaults</span>
        </button>
      }
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-6">
          {/* Theme */}
          <section className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">Display Theme</h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Choose the surface and contrast profile that works best for your eyes.
            </p>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                const active = preferences.theme === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updatePreferences({theme: opt.value})}
                    aria-pressed={active}
                    className={`flex flex-col items-start rounded-xl border p-4 text-left transition-colors ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] hc-border'
                        : 'border-[var(--border)] bg-[var(--canvas)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 ${active ? 'text-[var(--accent)]' : 'text-[var(--ink-subtle)]'}`}
                      aria-hidden="true"
                    />
                    <span className="mt-3 text-sm font-bold text-[var(--ink)]">{opt.label}</span>
                    <span className="mt-1 text-xs text-[var(--ink-muted)] leading-relaxed">
                      {opt.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Typography */}
          <section className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--ink)]">Text &amp; Reading</h2>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">
                Adjust scale and typeface across every studio and page.
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-[var(--ink-muted)] mb-2">Font Size</p>
              <div className="grid grid-cols-3 gap-3">
                {fontScaleOptions.map((opt) => {
                  const active = preferences.fontScale === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updatePreferences({fontScale: opt.value})}
                      aria-pressed={active}
                      className={`min-h-[56px] rounded-lg border px-3 py-2 text-center transition-colors ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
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

            <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              <label className="flex cursor-pointer items-start justify-between gap-4 py-4">
                <span>
                  <span className="block text-sm font-semibold text-[var(--ink)]">
                    Dyslexia-friendly font (Lexend)
                  </span>
                  <span className="block mt-1 text-xs text-[var(--ink-muted)]">
                    Applies wider letter spacing and increased line height for smoother scanning.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.dyslexiaFont}
                  onChange={(e) => updatePreferences({dyslexiaFont: e.target.checked})}
                  className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-4 py-4">
                <span>
                  <span className="block text-sm font-semibold text-[var(--ink)]">
                    Reduced motion
                  </span>
                  <span className="block mt-1 text-xs text-[var(--ink-muted)]">
                    Turns off smooth scrolling and visual transitions across the workspace.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.reducedMotion}
                  onChange={(e) => updatePreferences({reducedMotion: e.target.checked})}
                  className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
              </label>

              <label className="flex cursor-pointer items-start justify-between gap-4 py-4">
                <span>
                  <span className="block text-sm font-semibold text-[var(--ink)]">
                    Enhanced keyboard focus indicators
                  </span>
                  <span className="block mt-1 text-xs text-[var(--ink-muted)]">
                    Uses thicker high-visibility outlines when tabbing through controls.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.enhancedFocus}
                  onChange={(e) => updatePreferences({enhancedFocus: e.target.checked})}
                  className="mt-1 h-5 w-5 shrink-0 accent-[var(--accent)]"
                />
              </label>
            </div>

            <div className="rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-4">
              <p className="text-xs font-semibold text-[var(--ink-subtle)]">Live Preview</p>
              <p className="mt-2 text-base text-[var(--ink)] leading-relaxed">
                Technology should never be a barrier to information. Every heading, button, and
                caption adapts immediately to your reading preferences.
              </p>
            </div>
          </section>

          {/* Default Speech Rate */}
          <section className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--ink)]">
                  Default Speech Speed
                </h2>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Applied when listening in Image Studio, Smart Text Reader, and AI Assistant.
                </p>
              </div>
              <span className="font-mono-num text-lg font-bold text-[var(--accent)]">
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
              className="mt-5 w-full accent-[var(--accent)]"
            />
          </section>
        </div>

        {/* Right Column: Shortcuts & Privacy */}
        <div className="lg:col-span-5 space-y-6">
          <section className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">Keyboard Shortcuts</h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Navigate directly between studios without a mouse.
            </p>
            <ul className="mt-4 divide-y divide-[var(--border)]">
              {KEYBOARD_SHORTCUTS.map((item) => (
                <li key={item.keys} className="flex items-center justify-between gap-4 py-3 text-sm">
                  <span className="text-[var(--ink-muted)]">{item.action}</span>
                  <kbd className="font-mono-num shrink-0 rounded border border-[var(--border-strong)] bg-[var(--canvas)] px-2 py-1 text-xs font-medium text-[var(--ink)]">
                    {item.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </section>

          <section className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <h2 className="font-display text-lg font-bold text-[var(--ink)]">
              Privacy &amp; Local Data
            </h2>
            <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
              ACCESSIFY never stores uploaded images, PDF documents, or voice transcripts in browser
              storage or on our server. Only display preferences and brief activity titles/counts are
              kept locally on this device.
            </p>
            <div className="mt-5 flex items-center justify-between border-t border-[var(--border)] pt-4 text-sm">
              <span className="text-[var(--ink-muted)]">Recorded activity entries</span>
              <span className="font-mono-num font-bold text-[var(--ink)]">{activity.length}</span>
            </div>
            <button
              type="button"
              onClick={handleClearData}
              disabled={activity.length === 0}
              className="mt-4 flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[var(--danger)] px-4 py-2 text-sm font-semibold text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors disabled:opacity-40"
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
