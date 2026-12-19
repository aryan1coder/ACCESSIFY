import React, {useEffect, useState} from 'react';
import {
  BookOpen,
  Captions,
  Contrast,
  Home,
  Image as ImageIcon,
  LayoutDashboard,
  Menu,
  MessageSquareText,
  Moon,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import {useAccessibility} from '../context/AccessibilityContext';
import type {PageId} from '../types';

interface NavItem {
  id: PageId;
  label: string;
  shortcut?: string;
  icon: React.ComponentType<{className?: string; 'aria-hidden'?: boolean}>;
}

const NAV_ITEMS: NavItem[] = [
  {id: 'dashboard', label: 'Dashboard', shortcut: 'Alt+1', icon: LayoutDashboard},
  {id: 'image', label: 'Image Studio', shortcut: 'Alt+2', icon: ImageIcon},
  {id: 'reader', label: 'Text Reader', shortcut: 'Alt+3', icon: BookOpen},
  {id: 'captions', label: 'Live Captions', shortcut: 'Alt+4', icon: Captions},
  {id: 'assistant', label: 'AI Assistant', shortcut: 'Alt+5', icon: MessageSquareText},
  {id: 'settings', label: 'Settings', shortcut: 'Alt+6', icon: Settings},
];

interface WorkspaceLayoutProps {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function WorkspaceLayout({
  currentPage,
  onNavigate,
  title,
  subtitle,
  actions,
  children,
}: WorkspaceLayoutProps) {
  const {preferences, updatePreferences, notify} = useAccessibility();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const handleSelectPage = (page: PageId) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  const toggleLightDark = () => {
    const next = preferences.theme === 'dark' ? 'light' : 'dark';
    updatePreferences({theme: next});
    notify(`Switched to ${next} theme.`);
  };

  const toggleHighContrast = () => {
    const next = preferences.theme === 'high-contrast' ? 'light' : 'high-contrast';
    updatePreferences({theme: next});
    notify(next === 'high-contrast' ? 'High contrast mode enabled.' : 'High contrast mode disabled.');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-[var(--border)] px-5">
        <button
          type="button"
          onClick={() => handleSelectPage('landing')}
          className="font-display text-lg font-extrabold tracking-tight text-[var(--ink)] hover:text-[var(--accent)] transition-colors whitespace-nowrap shrink-0"
          aria-label="ACCESSIFY — Go to landing page"
        >
          ACCESSIFY
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" aria-hidden={true} />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Workspace navigation">
        <ul className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = currentPage === item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleSelectPage(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full min-h-[44px] items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] hc-border border border-transparent'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.shortcut && (
                    <span className="hidden xl:inline font-mono-num text-[11px] text-[var(--ink-subtle)]">
                      {item.shortcut.replace('Alt+', '⌥')}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-[var(--border)] p-3 space-y-1">
        <button
          type="button"
          onClick={() => handleSelectPage('landing')}
          className="flex w-full min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 text-sm text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
        >
          <Home className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>Back to Home</span>
        </button>
        <p className="px-3 pt-1 text-xs leading-relaxed text-[var(--ink-subtle)]">
          Uploads stay in memory and are never saved to browser storage.
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--ink)] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-r border-[var(--border)] bg-[var(--surface)] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <button
            type="button"
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation overlay"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[var(--surface)] border-r border-[var(--border)] h-full shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" aria-hidden={true} />
            </button>
            <div className="flex items-center gap-2 text-sm text-[var(--ink-muted)] min-w-0">
              <span className="hidden sm:inline whitespace-nowrap">Workspace</span>
              <span className="hidden sm:inline text-[var(--ink-subtle)]" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-[var(--ink)] truncate">{title}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleHighContrast}
              aria-pressed={preferences.theme === 'high-contrast'}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                preferences.theme === 'high-contrast'
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
              }`}
              title="Toggle High Contrast mode (Alt + H)"
            >
              <Contrast className="h-4 w-4 shrink-0" aria-hidden={true} />
              <span className="hidden sm:inline">Contrast</span>
            </button>
            <button
              type="button"
              onClick={toggleLightDark}
              aria-label={preferences.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
              title="Toggle Light / Dark theme (Alt + D)"
            >
              {preferences.theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden={true} />
              ) : (
                <Moon className="h-4 w-4" aria-hidden={true} />
              )}
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 focus:outline-none">
          <div className="mx-auto max-w-6xl">
            <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-[var(--border)] pb-6">
              <div className="min-w-0">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)] text-balance">
                  {title}
                </h1>
                {subtitle && (
                  <p className="mt-2 max-w-2xl text-sm sm:text-base text-[var(--ink-muted)] leading-relaxed">
                    {subtitle}
                  </p>
                )}
              </div>
              {actions && <div className="flex flex-wrap items-center gap-3 shrink-0">{actions}</div>}
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
