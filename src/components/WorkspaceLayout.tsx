import React, {useEffect, useRef, useState} from 'react';
import {
  Accessibility,
  Bell,
  BookOpen,
  Captions,
  Contrast,
  FileText,
  GitCompare,
  Home,
  Image as ImageIcon,
  LayoutDashboard,
  Menu,
  MessageSquare,
  MessageSquareText,
  Moon,
  Package,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {PWAInstallButton} from './PWAInstallPrompt';
import {useAccessibility} from '../context/AccessibilityContext';
import type {PageId} from '../types';

interface NavItem {
  id: PageId;
  label: string;
  shortLabel?: string;
  shortcut?: string;
  icon: React.ComponentType<{className?: string; 'aria-hidden'?: boolean}>;
}

const NAV_ITEMS: NavItem[] = [
  {id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', shortcut: 'Alt+1', icon: LayoutDashboard},
  {id: 'image', label: 'Image Studio', shortLabel: 'Image', shortcut: 'Alt+2', icon: ImageIcon},
  {id: 'reader', label: 'Text Reader', shortLabel: 'Reader', shortcut: 'Alt+3', icon: BookOpen},
  {id: 'captions', label: 'Live Captions', shortLabel: 'Captions', shortcut: 'Alt+4', icon: Captions},
  {id: 'assistant', label: 'AI Assistant', shortLabel: 'AI', shortcut: 'Alt+5', icon: MessageSquareText},
  {id: 'settings', label: 'Settings', shortcut: 'Alt+6', icon: Settings},
  {id: 'profiles', label: 'Profiles', icon: Users},
];

const TOOL_NAV_ITEMS: NavItem[] = [
  {id: 'find-object', label: 'Find My Object', shortLabel: 'Find', icon: Search},
  {id: 'saved-objects', label: 'My Saved Objects', shortLabel: 'Saved', icon: Package},
  {id: 'whats-changed', label: "What's Changed?", shortLabel: 'Changes', icon: GitCompare},
  {id: 'conversation-memory', label: 'Conversation Memory', shortLabel: 'Memory', icon: MessageSquare},
  {id: 'document-explainer', label: 'Document Explainer', shortLabel: 'Docs', icon: FileText},
  {id: 'alerts', label: 'Personal Alerts', shortLabel: 'Alerts', icon: Bell},
];

const MOBILE_BOTTOM_ITEMS: NavItem[] = NAV_ITEMS.slice(0, 5);

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface WorkspaceLayoutProps {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
  title: string;
  shortTitle?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export function WorkspaceLayout({
  currentPage,
  onNavigate,
  title,
  shortTitle,
  subtitle,
  actions,
  children,
}: WorkspaceLayoutProps) {
  const {preferences, updatePreferences, notify} = useAccessibility();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const openMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawerPanelRef = useRef<HTMLElement | null>(null);
  const wasMenuOpenRef = useRef(false);

  useEffect(() => {
    if (mobileMenuOpen) {
      wasMenuOpenRef.current = true;
      closeMenuButtonRef.current?.focus();

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setMobileMenuOpen(false);
          return;
        }

        if (e.key !== 'Tab') return;
        const container = drawerPanelRef.current;
        if (!container) return;

        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !container.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      };

      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    } else if (wasMenuOpenRef.current) {
      wasMenuOpenRef.current = false;
      openMenuButtonRef.current?.focus();
    }
  }, [mobileMenuOpen]);

  const handleSelectPage = (page: PageId) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  const toggleLightDark = () => {
    const next = preferences.theme === 'dark' ? 'light' : 'dark';
    updatePreferences({theme: next});
    notify(`Switched to ${next} theme.`, 'info', {key: 'theme'});
  };

  const toggleHighContrast = () => {
    const next = preferences.theme === 'high-contrast' ? 'light' : 'high-contrast';
    updatePreferences({theme: next});
    notify(
      next === 'high-contrast' ? 'High contrast mode enabled.' : 'High contrast mode disabled.',
      'info',
      {key: 'theme'},
    );
  };

  const renderSidebarContent = (isMobileDrawer: boolean) => (
    <>
      <div className="flex flex-col gap-6 min-h-0">
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <button
            type="button"
            onClick={() => handleSelectPage('landing')}
            className="flex items-center gap-2.5 text-left group shrink-0 rounded-[12px] py-1 pr-2 transition-colors duration-state-change ease-state-change"
            aria-label="ACCESSIFY — Go to landing page"
          >
            <span className="w-8 h-8 rounded-[10px] glass-btn-primary inline-flex items-center justify-center shrink-0">
              <Accessibility className="h-4.5 w-4.5" aria-hidden={true} />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
              ACCESSIFY
            </span>
          </button>

          {isMobileDrawer && (
            <button
              ref={closeMenuButtonRef}
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="inline-flex min-w-[44px] min-h-[44px] items-center justify-center rounded-[12px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors duration-state-change ease-state-change"
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" aria-hidden={true} />
            </button>
          )}
        </div>

        <nav className="overflow-y-auto" aria-label="Workspace navigation">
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
                    className={`group/item flex w-full min-h-[44px] items-center justify-between gap-2 rounded-[12px] px-3 py-2 text-left text-sm font-medium transition-colors duration-state-change ease-state-change whitespace-nowrap border ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/20'
                        : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden={true} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.shortcut && (
                      <kbd
                        aria-hidden="true"
                        className="hidden xl:inline-flex items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--surface)]/75 px-1.5 py-0.5 font-mono-num text-[11px] font-medium text-[var(--ink-subtle)] opacity-65 group-hover/item:opacity-100 group-focus-visible/item:opacity-100 transition-opacity duration-state-change ease-state-change shrink-0"
                      >
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-5 pt-4 border-t border-[var(--border)]/70">
            <p className="px-3 mb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--ink-subtle)]">
              Smart Tools
            </p>
            <ul className="space-y-1">
              {TOOL_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = currentPage === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectPage(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`group/item flex w-full min-h-[44px] items-center gap-3 rounded-[12px] px-3 py-2 text-left text-sm font-medium transition-colors duration-state-change ease-state-change whitespace-nowrap border ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/20'
                          : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden={true} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>
      </div>

      <div className="border-t border-[var(--border)] pt-3 space-y-2">
        <PWAInstallButton variant="sidebar" />
        <button
          type="button"
          onClick={() => handleSelectPage('landing')}
          className="flex w-full min-h-[44px] items-center gap-3 rounded-[12px] px-3 py-2 text-sm font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors duration-state-change ease-state-change whitespace-nowrap"
        >
          <Home className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>Back to Home</span>
        </button>
        <p className="px-3 text-xs leading-relaxed text-[var(--ink-subtle)]">
          Scene frames stay in memory; saved objects stay locally in your browser.
        </p>
      </div>
    </>
  );

  const mobileLabel = shortTitle ?? title;
  const isHighContrast = preferences.theme === 'high-contrast';

  return (
    <div className="ambient-bg min-h-screen text-[var(--ink)] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between sticky top-0 h-screen glass-nav border-r border-[var(--border)] p-4">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile / Tablet Slide-over Glass Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-[60] lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <button
            type="button"
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation overlay"
          />
          <aside
            ref={drawerPanelRef}
            className="relative z-10 flex flex-col justify-between w-72 max-w-[85vw] glass-nav border-r border-[var(--border)] h-full p-4 shadow-2xl"
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="glass-nav border-b border-[var(--border)] sticky top-0 z-30 h-16 px-4 md:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              ref={openMenuButtonRef}
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex min-w-[44px] min-h-[44px] shrink-0 items-center justify-center rounded-[12px] text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors duration-state-change ease-state-change"
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              <Menu className="h-5 w-5" aria-hidden={true} />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm text-[var(--ink-muted)] min-w-0">
              <span className="hidden sm:inline whitespace-nowrap">Workspace</span>
              <span className="hidden sm:inline text-[var(--ink-subtle)]" aria-hidden="true">
                /
              </span>
              <span className="sm:hidden font-display font-semibold text-[var(--ink)] truncate">
                {mobileLabel}
              </span>
              <span className="hidden sm:inline font-display font-semibold text-[var(--ink)] truncate">
                {title}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleHighContrast}
              aria-pressed={isHighContrast}
              aria-label={isHighContrast ? 'Disable high contrast mode' : 'Enable high contrast mode'}
              className={`inline-flex min-w-[44px] min-h-[44px] items-center justify-center gap-2 rounded-[12px] px-2.5 sm:px-3.5 text-xs font-semibold transition-colors duration-state-change ease-state-change whitespace-nowrap shrink-0 border ${
                isHighContrast
                  ? 'hc-primary bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
              }`}
              title="Toggle High Contrast mode (Alt + H)"
            >
              <Contrast className="h-4 w-4 shrink-0" aria-hidden={true} />
              <span className="hidden sm:inline">Contrast</span>
            </button>

            <button
              type="button"
              onClick={toggleLightDark}
              aria-label={
                preferences.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
              }
              className="inline-flex min-w-[44px] min-h-[44px] shrink-0 items-center justify-center rounded-[12px] border border-transparent text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors duration-state-change ease-state-change"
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

        <main
          id="main-content"
          tabIndex={-1}
          className="max-w-6xl w-full mx-auto px-4 md:px-6 lg:px-8 py-6 md:py-8 pb-28 lg:pb-16 flex flex-col gap-6 focus:outline-none"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-[var(--border)]/80 pb-5">
            <div className="min-w-0">
              <h1 className="font-display text-[26px] md:text-[34px] font-bold tracking-tight text-[var(--ink)] leading-tight text-balance">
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
        </main>
      </div>

      {/* Compact Mobile Bottom Glass Navigation Bar */}
      <nav
        aria-label="Quick navigation"
        className="lg:hidden glass-nav border-t border-[var(--border)] fixed bottom-0 inset-x-0 z-30 h-16 px-1 flex items-center justify-around"
      >
        {MOBILE_BOTTOM_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = currentPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectPage(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 min-w-[44px] min-h-[44px] px-2.5 rounded-[12px] text-[11px] font-semibold transition-colors duration-state-change ease-state-change ${
                active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/20'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
              }`}
            >
              <Icon className="h-4.5 w-4.5 shrink-0" aria-hidden={true} />
              <span className="leading-none">{item.shortLabel ?? item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
