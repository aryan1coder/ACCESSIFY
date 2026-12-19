import {useEffect, useRef, useState} from 'react';
import {
  Accessibility,
  ArrowRight,
  BookOpen,
  Captions,
  Ear,
  Eye,
  Keyboard,
  Menu,
  MessageSquareText,
  Moon,
  ShieldCheck,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import {PWAInstallButton} from '../components/PWAInstallPrompt';
import {HERO_IMAGE, SAMPLE_IMAGES, TOOL_META} from '../constants';
import {useAccessibility} from '../context/AccessibilityContext';
import type {AccessibilityProfile, PageId, ToolKey} from '../types';

interface LandingPageProps {
  onNavigate: (page: PageId) => void;
}

const STUDIO_ORDER: Array<{
  key: ToolKey;
  index: string;
  cta: string;
  icon: typeof Eye;
}> = [
  {key: 'image', index: '01', cta: 'Open Image Studio', icon: Eye},
  {key: 'reader', index: '02', cta: 'Open Text Reader', icon: BookOpen},
  {key: 'captions', index: '03', cta: 'Open Live Captions', icon: Captions},
  {key: 'assistant', index: '04', cta: 'Open AI Assistant', icon: MessageSquareText},
];

const LANDING_PROFILES: Array<{
  id: AccessibilityProfile;
  label: string;
  announcement: string;
  icon: typeof Accessibility;
}> = [
  {
    id: 'general',
    label: 'General',
    announcement: 'Switched to General Accessibility profile.',
    icon: Accessibility,
  },
  {
    id: 'blind',
    label: 'Blind & Low Vision',
    announcement: 'Switched to Blind & Low Vision profile.',
    icon: Eye,
  },
  {
    id: 'deaf',
    label: 'Deaf & Hard of Hearing',
    announcement: 'Switched to Deaf & Hard of Hearing profile.',
    icon: Ear,
  },
];

export function LandingPage({onNavigate}: LandingPageProps) {
  const {preferences, updatePreferences, notify} = useAccessibility();
  const [heroError, setHeroError] = useState(false);
  const [transitError, setTransitError] = useState(false);
  const [labelError, setLabelError] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  const isDark = preferences.theme === 'dark';
  const activeProfile: AccessibilityProfile = preferences.profile ?? 'general';

  useEffect(() => {
    if (mobileNavOpen) {
      wasOpenRef.current = true;
      closeMenuButtonRef.current?.focus();
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setMobileNavOpen(false);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
  }, [mobileNavOpen]);

  const toggleTheme = () => {
    const next = isDark ? 'light' : 'dark';
    updatePreferences({theme: next});
    notify(`Switched to ${next} theme.`);
  };

  const handleProfileSelect = (nextProfile: AccessibilityProfile, announcement: string) => {
    updatePreferences({profile: nextProfile});
    notify(announcement, 'info', {key: 'profile'});
  };

  return (
    <div className="ambient-bg min-h-screen text-[var(--ink)] flex flex-col">
      {/* Sticky 64px Liquid Glass Top Bar */}
      <header className="sticky top-0 z-40 h-16 glass-nav border-b border-[var(--border)]">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({
                top: 0,
                behavior: preferences.reducedMotion ? 'auto' : 'smooth',
              });
            }}
            className="inline-flex min-h-[44px] items-center gap-2.5 rounded-[12px] py-1 pr-2 group shrink-0 whitespace-nowrap"
          >
            <span className="w-8 h-8 rounded-[12px] glass-btn-primary hc-primary inline-flex items-center justify-center shrink-0">
              <Accessibility className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
              ACCESSIFY
            </span>
          </a>

          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[var(--ink-muted)]"
            aria-label="Primary"
          >
            <a
              href="#capabilities"
              className="flex min-h-[44px] items-center hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#scenarios"
              className="flex min-h-[44px] items-center hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Real Scenarios
            </a>
            <a
              href="#standards"
              className="flex min-h-[44px] items-center hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Standards
            </a>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="flex min-h-[44px] items-center hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Preferences
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-pressed={isDark}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title="Toggle Light / Dark theme (Alt + D)"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[14px] glass-btn-secondary text-[var(--ink)] transition-colors"
            >
              {isDark ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="hidden sm:inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] glass-btn-secondary px-4 py-2 text-sm font-semibold whitespace-nowrap shrink-0"
            >
              <span>Open Workspace</span>
            </button>

            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-expanded={mobileNavOpen}
              aria-controls="landing-mobile-nav"
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="md:hidden inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[14px] glass-btn-secondary text-[var(--ink)]"
            >
              {mobileNavOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <nav
            id="landing-mobile-nav"
            className="md:hidden mx-4 mt-2 rounded-[24px] glass-panel p-3 space-y-1 shadow-xl"
            aria-label="Mobile navigation"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)]/80 px-2 pb-2 mb-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                Navigation
              </span>
              <button
                ref={closeMenuButtonRef}
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]/70 hover:text-[var(--ink)]"
              >
                <X className="h-4.5 w-4.5" aria-hidden="true" />
              </button>
            </div>
            <a
              href="#capabilities"
              onClick={() => setMobileNavOpen(false)}
              className="flex min-h-[44px] items-center rounded-[12px] px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]/80"
            >
              Features
            </a>
            <a
              href="#scenarios"
              onClick={() => setMobileNavOpen(false)}
              className="flex min-h-[44px] items-center rounded-[12px] px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]/80"
            >
              Real Scenarios
            </a>
            <a
              href="#standards"
              onClick={() => setMobileNavOpen(false)}
              className="flex min-h-[44px] items-center rounded-[12px] px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]/80"
            >
              Standards
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                onNavigate('profiles');
              }}
              className="flex w-full min-h-[44px] items-center rounded-[12px] px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]/80"
            >
              Profiles &amp; Language
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                onNavigate('settings');
              }}
              className="flex w-full min-h-[44px] items-center rounded-[12px] px-3 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]/80"
            >
              Preferences
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                onNavigate('dashboard');
              }}
              className="mt-2 flex w-full min-h-[44px] items-center justify-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-4 text-sm font-semibold"
            >
              <span>Open Workspace</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </nav>
        )}
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {/* Hero Split */}
        <section
          id="top"
          className="mx-auto max-w-6xl px-4 pt-12 pb-14 sm:px-6 sm:pt-16 sm:pb-20 lg:px-8 lg:pt-20 lg:pb-24"
        >
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="flex flex-col justify-center lg:col-span-6">
              <h1
                className="font-display font-extrabold tracking-tight text-[var(--ink)] leading-[1.05] text-balance"
                style={{fontSize: 'clamp(2.4rem, 4.9vw, 4rem)'}}
              >
                See, hear, and read every moment.
              </h1>

              <p className="mt-5 max-w-lg text-base sm:text-lg text-[var(--ink-muted)] leading-relaxed">
                One intelligent workspace to understand images, listen to documents, caption live
                speech, and ask questions in plain language.
              </p>

              {/* Profile Switcher on Landing Page */}
              <div className="mt-6 max-w-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span
                    id="landing-profile-label"
                    className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]"
                  >
                    Experience Profile
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('profiles')}
                    className="inline-flex min-h-[32px] items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    <span>Profiles &amp; Language</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div
                  role="group"
                  aria-labelledby="landing-profile-label"
                  className="hc-border flex flex-col sm:flex-row sm:flex-wrap gap-1.5 rounded-[16px] border border-[var(--border)] bg-[var(--surface-subtle)] p-1.5"
                >
                  {LANDING_PROFILES.map((profileOption) => {
                    const Icon = profileOption.icon;
                    const selected = activeProfile === profileOption.id;
                    return (
                      <button
                        key={profileOption.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          handleProfileSelect(profileOption.id, profileOption.announcement)
                        }
                        className={`inline-flex min-h-[44px] min-w-0 sm:flex-1 items-center justify-center gap-2 rounded-[12px] px-3 py-2 text-xs sm:text-sm font-semibold leading-snug text-center transition-colors ${
                          selected
                            ? 'glass-btn-primary hc-primary shadow-sm'
                            : 'text-[var(--ink-muted)] hover:bg-[var(--surface)]/80 hover:text-[var(--ink)]'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{profileOption.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-3.5">
                {activeProfile === 'blind' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('blind')}
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-6 py-3 text-sm font-semibold whitespace-nowrap"
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      <span>Open Blind Mode</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('dashboard')}
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] glass-btn-secondary px-6 py-3 text-sm font-semibold whitespace-nowrap"
                    >
                      <span>Open Workspace</span>
                    </button>
                  </>
                ) : activeProfile === 'deaf' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('deaf')}
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-6 py-3 text-sm font-semibold whitespace-nowrap"
                    >
                      <Ear className="h-4 w-4" aria-hidden="true" />
                      <span>Open Deaf Mode</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('dashboard')}
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] glass-btn-secondary px-6 py-3 text-sm font-semibold whitespace-nowrap"
                    >
                      <span>Open Workspace</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('dashboard')}
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-6 py-3 text-sm font-semibold whitespace-nowrap"
                    >
                      <span>Explore ACCESSIFY</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('image')}
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-[14px] glass-btn-secondary px-6 py-3 text-sm font-semibold whitespace-nowrap"
                    >
                      <span>Open Vision Assistant</span>
                    </button>
                  </>
                )}
              </div>

              <div
                aria-label="Key capabilities"
                className="mt-8 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[var(--ink-subtle)]"
              >
                <span>Gemini Vision</span>
                <span aria-hidden="true">·</span>
                <span>Local Speech</span>
                <span aria-hidden="true">·</span>
                <span>Zero Cloud Retention</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="hc-border p-0 overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--surface-subtle)] shadow-[0_20px_48px_-24px_rgba(17,24,39,0.22)]">
                <div className="aspect-[16/9] w-full">
                  {heroError ? (
                    <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
                      <Eye className="h-10 w-10 text-[var(--accent)]" aria-hidden="true" />
                      <p className="mt-4 font-display text-lg font-semibold text-[var(--ink)]">
                        Independent access to visual and spoken information
                      </p>
                      <p className="mt-2 max-w-sm text-sm text-[var(--ink-muted)]">
                        Built for screen readers, keyboard navigation, high-contrast viewing, and
                        live captioning.
                      </p>
                    </div>
                  ) : (
                    <img
                      src={HERO_IMAGE}
                      alt="Split-screen illustration showing accessibility barriers without assistive tools on the left and empowerment with ACCESSIFY live audio, tactile navigation, and real-time captions on the right."
                      referrerPolicy="no-referrer"
                      onError={() => setHeroError(true)}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Four Assistive Studios (2x2 Grid) */}
        <section id="capabilities" className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                Four Assistive Studios
              </p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--ink)] text-balance">
                Every tool works together from upload to understanding.
              </h2>
            </div>
            <p className="max-w-md text-sm sm:text-base text-[var(--ink-muted)] leading-relaxed lg:text-right">
              Analyze an image, stream live scene guidance, extract text from a PDF, or transcribe
              speech—then carry context straight into the AI Assistant.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
            {STUDIO_ORDER.map((item) => {
              const meta = TOOL_META[item.key];
              const Icon = item.icon;
              return (
                <article
                  key={item.key}
                  className="glass-panel rounded-[24px] p-6 md:p-8 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent)] hc-icon-tile">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="font-mono-num text-xs font-medium text-[var(--ink-subtle)]">
                        {item.index}
                      </span>
                    </div>

                    <h3 className="mt-5 font-display text-xl sm:text-2xl font-bold text-[var(--ink)]">
                      {meta.title}
                    </h3>
                    <p className="mt-3 text-sm sm:text-base text-[var(--ink-muted)] leading-relaxed">
                      {meta.description}
                    </p>
                  </div>

                  <div className="mt-7 border-t border-[var(--border)]/80 pt-4">
                    <button
                      type="button"
                      onClick={() => onNavigate(meta.page)}
                      className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                    >
                      <span>{item.cta}</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Real-World Scenarios */}
        <section id="scenarios" className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                Real-World Scenarios
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--ink)] text-balance">
                Built for everyday moments that matter.
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('image')}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[14px] glass-btn-secondary px-5 py-2.5 text-sm font-semibold whitespace-nowrap self-start sm:self-auto"
            >
              <span>Test these samples live</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
            <article className="glass-panel rounded-[24px] overflow-hidden flex flex-col">
              <div className="aspect-[4/3] w-full overflow-hidden bg-[var(--surface-subtle)]">
                {transitError ? (
                  <div className="flex h-full items-center justify-center p-6 text-center text-sm text-[var(--ink-muted)]">
                    Commuter station sign: Platform 4, Express East, Elevator Ahead, 10:42 AM
                  </div>
                ) : (
                  <img
                    src={SAMPLE_IMAGES[0].url}
                    alt={SAMPLE_IMAGES[0].alt}
                    referrerPolicy="no-referrer"
                    onError={() => setTransitError(true)}
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
              <div className="flex flex-1 flex-col p-6">
                <p className="font-mono-num text-xs text-[var(--ink-subtle)]">
                  Public Transit · Navigation &amp; OCR
                </p>
                <h3 className="mt-2 font-display text-lg sm:text-xl font-bold text-[var(--ink)]">
                  Read departure boards and platform cues quickly
                </h3>
                <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                  Identify platform numbers, accessible elevator directions, and exact departure
                  times from a single photo—then hear them read aloud immediately.
                </p>
              </div>
            </article>

            <article className="glass-panel rounded-[24px] overflow-hidden flex flex-col">
              <div className="aspect-[4/3] w-full overflow-hidden bg-[var(--surface-subtle)]">
                {labelError ? (
                  <div className="flex h-full items-center justify-center p-6 text-center text-sm text-[var(--ink-muted)]">
                    Vitamin D3 1000 IU bottle label on a kitchen countertop
                  </div>
                ) : (
                  <img
                    src={SAMPLE_IMAGES[1].url}
                    alt={SAMPLE_IMAGES[1].alt}
                    referrerPolicy="no-referrer"
                    onError={() => setLabelError(true)}
                    className="h-full w-full object-cover"
                  />
                )}
              </div>
              <div className="flex flex-1 flex-col p-6">
                <p className="font-mono-num text-xs text-[var(--ink-subtle)]">
                  Daily Living · Small Print &amp; Context
                </p>
                <h3 className="mt-2 font-display text-lg sm:text-xl font-bold text-[var(--ink)]">
                  Verify supplement and packaging labels independently
                </h3>
                <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                  Extract dosage instructions, tablet counts, and product names accurately, then ask
                  follow-up questions in plain language when text is dense.
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Standards & Privacy */}
        <section
          id="standards"
          className="mx-auto max-w-6xl px-4 py-12 pb-20 sm:px-6 sm:py-16 lg:px-8"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">
                Standards &amp; Privacy
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--ink)] text-balance">
                Engineered around legibility, keyboard control, and trust.
              </h2>
            </div>
            <p className="max-w-md text-sm text-[var(--ink-muted)] leading-relaxed lg:text-right">
              Every control supports screen readers, keyboard shortcuts, and memory-only file
              handling by default.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="glass-panel rounded-[24px] p-6">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent)] hc-icon-tile">
                <Keyboard className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                Full Keyboard Navigation
              </h3>
              <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                Skip-to-content link, strong visible focus indicators, semantic landmarks, and
                keyboard shortcuts (Alt+1 through Alt+6, Alt+H, Alt+D).
              </p>
            </div>

            <div className="glass-panel rounded-[24px] p-6">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent)] hc-icon-tile">
                <Volume2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                Screen-Reader &amp; AAA Ready
              </h3>
              <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                Polite live announcements for actions and errors, font scaling up to 125%, optional
                Lexend dyslexia-friendly type, and WCAG AAA high contrast mode.
              </p>
            </div>

            <div className="glass-panel rounded-[24px] p-6">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent)] hc-icon-tile">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <h3 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
                Memory-Only Privacy
              </h3>
              <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                Only display preferences and brief activity counts remain locally. Uploaded images,
                live camera frames, PDFs, and spoken transcripts are never stored.
              </p>
            </div>
          </div>

          {/* Spatial Navy Closing Banner */}
          <div className="mt-14 hc-border rounded-[28px] border border-white/10 bg-[var(--navy)] p-8 md:p-10 text-on-navy-stage flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
            <div className="max-w-xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
                Ready to explore digital content without barriers?
              </h2>
              <p className="mt-2.5 text-sm sm:text-base text-slate-300 leading-relaxed">
                Launch the command center to access all four assistive studios, adjust visual
                preferences, and try real-time accessibility analysis right away.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-[14px] glass-btn-primary hc-primary px-6 py-3 text-sm font-semibold whitespace-nowrap"
            >
              <span>Explore ACCESSIFY</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      </main>

      {/* Quiet 1-Row Glass Footer */}
      <footer className="glass-nav border-t border-[var(--border)] py-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 md:flex-row md:items-center md:justify-between sm:px-6 lg:px-8">
          <div className="flex flex-col gap-0.5 shrink-0">
            <span className="font-display text-sm font-extrabold tracking-tight text-[var(--ink)]">
              ACCESSIFY
            </span>
            <span className="text-xs text-[var(--ink-subtle)]">
              Making digital experiences accessible to everyone
            </span>
          </div>
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap items-center gap-x-5 gap-y-1 md:flex-nowrap md:gap-6 text-sm text-[var(--ink-muted)]"
          >
            <button
              type="button"
              onClick={() => onNavigate('image')}
              className="min-h-[44px] whitespace-nowrap hover:text-[var(--ink)] transition-colors"
            >
              Image Studio
            </button>
            <button
              type="button"
              onClick={() => onNavigate('reader')}
              className="min-h-[44px] whitespace-nowrap hover:text-[var(--ink)] transition-colors"
            >
              Text Reader
            </button>
            <button
              type="button"
              onClick={() => onNavigate('captions')}
              className="min-h-[44px] whitespace-nowrap hover:text-[var(--ink)] transition-colors"
            >
              Live Captions
            </button>
            <button
              type="button"
              onClick={() => onNavigate('assistant')}
              className="min-h-[44px] whitespace-nowrap hover:text-[var(--ink)] transition-colors"
            >
              AI Assistant
            </button>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="min-h-[44px] whitespace-nowrap hover:text-[var(--ink)] transition-colors"
            >
              Settings
            </button>
          </nav>
        </div>
      </footer>
    </div>
  );
}
