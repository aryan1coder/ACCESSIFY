import {useState} from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Captions,
  Contrast,
  Image as ImageIcon,
  MessageSquareText,
  Moon,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import {ToggleSwitch} from '../components/GlassUI';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {HERO_IMAGE, TOOL_META} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import type {FontScale, PageId, ToolKey} from '../types';
import {formatRelativeTime} from '../utils/fileHelpers';

interface DashboardPageProps {
  onNavigate: (page: PageId) => void;
}

const TOOL_ICONS: Record<ToolKey, typeof ImageIcon> = {
  image: ImageIcon,
  reader: BookOpen,
  captions: Captions,
  assistant: MessageSquareText,
};

export function DashboardPage({onNavigate}: DashboardPageProps) {
  const {
    preferences,
    updatePreferences,
    activity,
    usageCounts,
    clearActivity,
    activeImageContext,
    activeDocumentContext,
    notify,
  } = useAccessibility();

  const [heroError, setHeroError] = useState(false);

  const totalActions =
    usageCounts.image + usageCounts.reader + usageCounts.captions + usageCounts.assistant;

  const hasContext = Boolean(activeImageContext || activeDocumentContext);

  const handleClearHistory = () => {
    clearActivity();
    notify('Local activity log and counts cleared.', 'success');
  };

  return (
    <WorkspaceLayout
      currentPage="dashboard"
      onNavigate={onNavigate}
      title="Accessibility Command Center"
      subtitle="Choose an assistive studio below or adjust your display and reading preferences immediately."
      actions={
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold whitespace-nowrap"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>Settings</span>
        </button>
      }
    >
      {/* Dashboard Visual Banner */}
      {!heroError && (
        <section
          aria-label="ACCESSIFY overview illustration"
          className="hc-border overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--surface-subtle)]"
        >
          <div className="aspect-[16/9] max-h-[340px] w-full">
            <img
              src={HERO_IMAGE}
              alt="Split-screen illustration showing accessibility barriers without assistive tools on the left and empowerment with ACCESSIFY live audio, tactile navigation, and real-time captions on the right."
              onError={() => setHeroError(true)}
              className="h-full w-full object-cover"
            />
          </div>
        </section>
      )}

      {/* Active Session Context — prominent banner only when media/document is loaded */}
      {hasContext ? (
        <section
          aria-label="Active session context"
          className="glass-panel rounded-[24px] p-5 md:p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-[var(--accent)]/35"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
              Active in current session
            </p>
            <p className="mt-1 text-sm text-[var(--ink)] leading-relaxed">
              {activeImageContext && (
                <span>
                  Image: <strong className="font-semibold">{activeImageContext.fileName}</strong>
                </span>
              )}
              {activeImageContext && activeDocumentContext && (
                <span className="mx-2 text-[var(--ink-subtle)]" aria-hidden="true">
                  ·
                </span>
              )}
              {activeDocumentContext && (
                <span>
                  Document:{' '}
                  <strong className="font-semibold">{activeDocumentContext.title}</strong>
                </span>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-5 py-2.5 text-sm font-semibold whitespace-nowrap"
          >
            <span>Ask Assistant</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>
      ) : (
        <p className="text-xs sm:text-sm text-[var(--ink-subtle)] leading-relaxed">
          Session ready · No image or document loaded yet. Open{' '}
          <button
            type="button"
            onClick={() => onNavigate('image')}
            className="font-medium text-[var(--accent)] hover:underline"
          >
            Image Studio
          </button>{' '}
          or{' '}
          <button
            type="button"
            onClick={() => onNavigate('reader')}
            className="font-medium text-[var(--accent)] hover:underline"
          >
            Text Reader
          </button>{' '}
          to carry context into the AI Assistant.
        </p>
      )}

      {/* Assistive Studios 2x2 Grid */}
      <section aria-labelledby="tools-heading">
        <div className="mb-4">
          <h2 id="tools-heading" className="font-display text-lg font-bold text-[var(--ink)]">
            Assistive Studios
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {(['image', 'reader', 'captions', 'assistant'] as ToolKey[]).map((key) => {
            const meta = TOOL_META[key];
            const Icon = TOOL_ICONS[key];
            const count = usageCounts[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(meta.page)}
                className="group glass-panel flex flex-col justify-between rounded-[24px] p-6 text-left transition-colors duration-state-change ease-state-change hover:border-[var(--accent)]/45"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent)] hc-icon-tile">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <ArrowUpRight
                      className="h-4.5 w-4.5 shrink-0 text-[var(--ink-subtle)] transition-colors group-hover:text-[var(--accent)]"
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
                    {meta.title}
                  </h3>
                  <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                    {meta.description}
                  </p>
                </div>

                <p className="mt-5 text-xs tabular-nums text-[var(--ink-subtle)]">
                  {count > 0
                    ? `${count} ${count === 1 ? 'session' : 'sessions'} recorded`
                    : 'Ready'}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Lower 12-Col Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Usage Overview & Recent Activity */}
        <section aria-labelledby="usage-heading" className="lg:col-span-7 flex flex-col gap-6">
          <div className="glass-panel rounded-[24px] p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="usage-heading" className="font-display text-lg font-bold text-[var(--ink)]">
                Usage Overview
              </h2>
              <span className="text-xs text-[var(--ink-subtle)]">
                Local counts only · No files stored
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-y-5 sm:grid-cols-4 sm:gap-y-0 sm:divide-x divide-[var(--border)]">
              <div className="pr-4">
                <p className="font-mono-num tabular-nums text-2xl font-bold text-[var(--ink)]">
                  {usageCounts.image}
                </p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Images analyzed</p>
              </div>
              <div className="sm:px-4">
                <p className="font-mono-num tabular-nums text-2xl font-bold text-[var(--ink)]">
                  {usageCounts.reader}
                </p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Texts read</p>
              </div>
              <div className="pr-4 sm:px-4">
                <p className="font-mono-num tabular-nums text-2xl font-bold text-[var(--ink)]">
                  {usageCounts.captions}
                </p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Caption sessions</p>
              </div>
              <div className="sm:pl-4">
                <p className="font-mono-num tabular-nums text-2xl font-bold text-[var(--ink)]">
                  {usageCounts.assistant}
                </p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Questions asked</p>
              </div>
            </div>
          </div>

          <div className="glass-panel rounded-[24px] p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="font-display text-lg font-bold text-[var(--ink)]">Recent Activity</h2>
              {activity.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[12px] glass-btn-secondary px-3 py-1.5 text-xs font-medium text-[var(--danger-soft-ink)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear log</span>
                </button>
              )}
            </div>

            {activity.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm font-semibold text-[var(--ink)]">No activity recorded yet</p>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--ink-muted)]">
                  Analyze an image, read a document, start captions, or ask the assistant. Only
                  brief titles and timestamps stay locally in your browser.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('image')}
                  className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-[14px] glass-btn-secondary px-5 py-2 text-sm font-semibold"
                >
                  <span>Start with Image Studio</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)]/80">
                {activity.slice(0, 8).map((entry) => {
                  const meta = TOOL_META[entry.tool];
                  return (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-4 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--ink)] truncate">{entry.title}</p>
                        <p className="text-xs text-[var(--ink-subtle)]">{meta.shortLabel}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono-num text-xs text-[var(--ink-subtle)]">
                          {formatRelativeTime(entry.timestamp)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigate(meta.page)}
                          className="inline-flex min-h-[40px] items-center px-2 text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                        >
                          Open
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {totalActions > 0 && (
              <p className="mt-4 border-t border-[var(--border)]/80 pt-3 text-xs text-[var(--ink-subtle)]">
                Total actions recorded in this browser:{' '}
                <span className="font-mono-num tabular-nums">{totalActions}</span>
              </p>
            )}
          </div>
        </section>

        {/* Right: Quick Accessibility Controls */}
        <section aria-labelledby="shortcuts-heading" className="lg:col-span-5">
          <div className="glass-panel rounded-[24px] p-6 space-y-6">
            <div>
              <h2
                id="shortcuts-heading"
                className="font-display text-lg font-bold text-[var(--ink)]"
              >
                Quick Accessibility Controls
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">
                Adjust display comfort immediately without leaving the command center.
              </p>
            </div>

            {/* Display Theme */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Display Theme</p>
              <div
                role="group"
                aria-label="Display theme"
                className="surface-inset grid grid-cols-3 gap-1 rounded-[14px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] p-1"
              >
                {(
                  [
                    {value: 'light', label: 'Light', icon: Sun},
                    {value: 'dark', label: 'Dark', icon: Moon},
                    {value: 'high-contrast', label: 'Contrast', icon: Contrast},
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = preferences.theme === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updatePreferences({theme: opt.value})}
                      aria-pressed={active}
                      className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-[10px] px-2 py-2 text-xs font-semibold transition-colors ${
                        active
                          ? 'hc-primary bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Text Size */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Text Size</p>
              <div
                role="group"
                aria-label="Text size"
                className="surface-inset grid grid-cols-3 gap-1 rounded-[14px] bg-[var(--surface-subtle)]/55 dark:bg-white/[0.04] p-1"
              >
                {(
                  [
                    {value: 'normal', label: 'Standard'},
                    {value: 'large', label: 'Large'},
                    {value: 'xl', label: 'Extra Large'},
                  ] as Array<{value: FontScale; label: string}>
                ).map((opt) => {
                  const active = preferences.fontScale === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updatePreferences({fontScale: opt.value})}
                      aria-pressed={active}
                      className={`flex min-h-[44px] items-center justify-center rounded-[10px] px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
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

            {/* Toggles */}
            <div className="space-y-4 border-t border-[var(--border)]/80 pt-5">
              <ToggleSwitch
                checked={preferences.dyslexiaFont}
                onChange={(checked) => updatePreferences({dyslexiaFont: checked})}
                label="Dyslexia-friendly font (Lexend)"
                description="Wider letter spacing and increased line height."
              />
              <ToggleSwitch
                checked={preferences.reducedMotion}
                onChange={(checked) => updatePreferences({reducedMotion: checked})}
                label="Reduced motion"
                description="Turns off visual transitions across the workspace."
              />
            </div>

            <div className="border-t border-[var(--border)]/80 pt-4">
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[var(--accent)] hover:underline"
              >
                <span>Settings &amp; shortcuts</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </WorkspaceLayout>
  );
}
