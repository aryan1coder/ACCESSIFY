import {
  ArrowRight,
  BookOpen,
  Captions,
  Contrast,
  Image as ImageIcon,
  MessageSquareText,
  Moon,
  SlidersHorizontal,
  Sun,
  Trash2,
  Type,
} from 'lucide-react';
import {WorkspaceLayout} from '../components/WorkspaceLayout';
import {TOOL_META} from '../constants';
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

  const totalActions =
    usageCounts.image + usageCounts.reader + usageCounts.captions + usageCounts.assistant;

  const handleClearHistory = () => {
    clearActivity();
    notify('Local activity log and counts cleared.', 'success');
  };

  return (
    <WorkspaceLayout
      currentPage="dashboard"
      onNavigate={onNavigate}
      title="Accessibility Dashboard"
      subtitle="Welcome to your ACCESSIFY workspace. Choose a tool below or adjust your visual and reading preferences."
      actions={
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>All Accessibility Settings</span>
        </button>
      }
    >
      {/* Active Session Context Notice */}
      {(activeImageContext || activeDocumentContext) && (
        <section
          aria-label="Active session context"
          className="mb-8 hc-border flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--accent-soft)] p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--accent)]">Ready in current session</p>
            <p className="mt-1 text-sm text-[var(--ink)]">
              {activeImageContext && (
                <span>
                  Image: <strong>{activeImageContext.fileName}</strong>
                </span>
              )}
              {activeImageContext && activeDocumentContext && <span className="mx-2 text-[var(--ink-subtle)]">·</span>}
              {activeDocumentContext && (
                <span>
                  Document: <strong>{activeDocumentContext.title}</strong>
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('assistant')}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
          >
            <span>Ask Assistant</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>
      )}

      {/* Quick Access to the Four Major Tools */}
      <section aria-labelledby="tools-heading">
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h2 id="tools-heading" className="font-display text-lg font-bold text-[var(--ink)]">
            Assistive Tools
          </h2>
          <span className="text-xs text-[var(--ink-subtle)]">Press Alt+2 through Alt+5 anytime</span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {(['image', 'reader', 'captions', 'assistant'] as ToolKey[]).map((key) => {
            const meta = TOOL_META[key];
            const Icon = TOOL_ICONS[key];
            const count = usageCounts[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(meta.page)}
                className="group hc-border flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-left hover:border-[var(--accent)] transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="font-mono-num text-xs text-[var(--ink-subtle)]">
                      {meta.shortcut}
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
                    {meta.title}
                  </h3>
                  <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                    {meta.description}
                  </p>
                </div>

                <div className="mt-6 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4 text-xs">
                  <span className="tabular-nums text-[var(--ink-subtle)]">
                    {count === 0 ? 'Not used yet' : `${count} ${count === 1 ? 'session' : 'sessions'} recorded`}
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
                    <span>Open</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Usage Overview + Quick Accessibility Shortcuts */}
      <div className="mt-10 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Usage Overview & Recent Activity */}
        <section aria-labelledby="usage-heading" className="lg:col-span-7 flex flex-col gap-6">
          <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="usage-heading" className="font-display text-lg font-bold text-[var(--ink)]">
                Usage Overview
              </h2>
              <span className="text-xs text-[var(--ink-subtle)]">
                Local counts only · No files stored
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4 border-t border-[var(--border)] pt-5">
              <div>
                <p className="font-mono-num text-2xl font-bold text-[var(--ink)]">{usageCounts.image}</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Images analyzed</p>
              </div>
              <div>
                <p className="font-mono-num text-2xl font-bold text-[var(--ink)]">{usageCounts.reader}</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Texts read</p>
              </div>
              <div>
                <p className="font-mono-num text-2xl font-bold text-[var(--ink)]">{usageCounts.captions}</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Caption sessions</p>
              </div>
              <div>
                <p className="font-mono-num text-2xl font-bold text-[var(--ink)]">{usageCounts.assistant}</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">Questions asked</p>
              </div>
            </div>
          </div>

          <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="font-display text-lg font-bold text-[var(--ink)]">Recent Activity</h2>
              {activity.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--danger)] transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear log</span>
                </button>
              )}
            </div>

            {activity.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] px-5 py-8 text-center">
                <p className="text-sm font-medium text-[var(--ink)]">No activity recorded yet</p>
                <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
                  Analyze an image, read a document, start captions, or ask the assistant. Only
                  brief titles and timestamps are saved here in your browser.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('image')}
                  className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors"
                >
                  <span>Start with Image Studio</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {activity.slice(0, 8).map((entry) => {
                  const meta = TOOL_META[entry.tool];
                  return (
                    <li key={entry.id} className="flex items-center justify-between gap-4 py-3 text-sm">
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
                          className="text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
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
              <p className="mt-4 border-t border-[var(--border)] pt-3 text-xs text-[var(--ink-subtle)]">
                Total actions recorded in this browser: <span className="font-mono-num">{totalActions}</span>
              </p>
            )}
          </div>
        </section>

        {/* Accessibility Quick Shortcuts */}
        <section aria-labelledby="shortcuts-heading" className="lg:col-span-5">
          <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-6">
            <div>
              <h2 id="shortcuts-heading" className="font-display text-lg font-bold text-[var(--ink)]">
                Quick Accessibility Controls
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">
                Adjust display comfort immediately without leaving the dashboard.
              </p>
            </div>

            {/* Theme Selection */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Display Theme</p>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => updatePreferences({theme: 'light'})}
                  aria-pressed={preferences.theme === 'light'}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
                    preferences.theme === 'light'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => updatePreferences({theme: 'dark'})}
                  aria-pressed={preferences.theme === 'dark'}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
                    preferences.theme === 'dark'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dark</span>
                </button>
                <button
                  type="button"
                  onClick={() => updatePreferences({theme: 'high-contrast'})}
                  aria-pressed={preferences.theme === 'high-contrast'}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
                    preferences.theme === 'high-contrast'
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <Contrast className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Contrast</span>
                </button>
              </div>
            </div>

            {/* Font Scale */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--ink-muted)]">Text Size</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    {value: 'normal', label: 'Standard'},
                    {value: 'large', label: 'Large'},
                    {value: 'xl', label: 'Extra Large'},
                  ] as Array<{value: FontScale; label: string}>
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => updatePreferences({fontScale: opt.value})}
                    aria-pressed={preferences.fontScale === opt.value}
                    className={`flex min-h-[44px] items-center justify-center rounded-lg border px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      preferences.fontScale === opt.value
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Dyslexia & Reduced Motion Toggles */}
            <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              <label className="flex cursor-pointer items-center justify-between gap-4 py-4">
                <span className="flex items-center gap-2.5 text-sm font-medium text-[var(--ink)]">
                  <Type className="h-4 w-4 text-[var(--ink-subtle)]" aria-hidden="true" />
                  <span>Dyslexia-friendly font (Lexend)</span>
                </span>
                <input
                  type="checkbox"
                  checked={preferences.dyslexiaFont}
                  onChange={(e) => updatePreferences({dyslexiaFont: e.target.checked})}
                  className="h-5 w-5 accent-[var(--accent)] rounded"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-4 py-4">
                <span className="text-sm font-medium text-[var(--ink)]">Reduced motion</span>
                <input
                  type="checkbox"
                  checked={preferences.reducedMotion}
                  onChange={(e) => updatePreferences({reducedMotion: e.target.checked})}
                  className="h-5 w-5 accent-[var(--accent)] rounded"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
            >
              <span>View keyboard shortcuts &amp; full settings</span>
            </button>
          </div>
        </section>
      </div>
    </WorkspaceLayout>
  );
}
