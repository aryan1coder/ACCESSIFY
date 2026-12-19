import {useState} from 'react';
import {
  ArrowRight,
  BookOpen,
  Captions,
  Eye,
  Keyboard,
  Menu,
  MessageSquareText,
  ShieldCheck,
  Volume2,
  X,
} from 'lucide-react';
import {HERO_IMAGE, SAMPLE_IMAGES} from '../constants';
import type {PageId} from '../types';

interface LandingPageProps {
  onNavigate: (page: PageId) => void;
}

export function LandingPage({onNavigate}: LandingPageProps) {
  const [heroError, setHeroError] = useState(false);
  const [transitError, setTransitError] = useState(false);
  const [labelError, setLabelError] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--ink)] flex flex-col">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            className="font-display text-lg font-extrabold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0"
          >
            ACCESSIFY
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[var(--ink-muted)]" aria-label="Primary">
            <a href="#capabilities" className="hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#examples" className="hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0">
              Real Scenarios
            </a>
            <a href="#standards" className="hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0">
              Standards
            </a>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Preferences
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap shrink-0"
            >
              Open Dashboard
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-expanded={mobileNavOpen}
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="md:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink)]"
            >
              {mobileNavOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <nav
            className="md:hidden border-t border-[var(--border)] bg-[var(--surface)] px-4 py-4 space-y-2"
            aria-label="Mobile navigation"
          >
            <a
              href="#capabilities"
              onClick={() => setMobileNavOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              Capabilities
            </a>
            <a
              href="#examples"
              onClick={() => setMobileNavOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              Real Scenarios
            </a>
            <a
              href="#standards"
              onClick={() => setMobileNavOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              Standards
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                onNavigate('settings');
              }}
              className="block w-full text-left rounded-lg px-3 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              Preferences
            </button>
          </nav>
        )}
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {/* Hero Split */}
        <section id="top" className="border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
            <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="flex flex-col justify-center lg:col-span-6">
                <p className="text-sm font-semibold text-[var(--accent)]">
                  TC3 · Accessible Everything
                </p>
                <h1
                  className="mt-4 font-display font-extrabold tracking-tight text-[var(--ink)] leading-[1.08] text-balance"
                  style={{fontSize: 'clamp(2.25rem, 4.2vw, 3.65rem)'}}
                >
                  Making Digital Experiences Accessible to Everyone.
                </h1>
                <p className="mt-6 max-w-xl text-base sm:text-lg text-[var(--ink-muted)] leading-relaxed">
                  Technology should never be a barrier to information. ACCESSIFY turns images, PDFs,
                  spoken conversations, and dense text into clear descriptions, natural speech, live
                  captions, and plain-language answers.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => onNavigate('dashboard')}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
                  >
                    <span>Open Workspace</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('image')}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-6 py-3 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
                  >
                    <span>Analyze an Image</span>
                  </button>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--ink-subtle)]">
                  <span>Real Gemini Vision analysis</span>
                  <span aria-hidden="true">·</span>
                  <span>Browser-native speech</span>
                  <span aria-hidden="true">·</span>
                  <span>Zero cloud file retention</span>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="hc-border relative h-full min-h-[300px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]">
                  {heroError ? (
                    <div className="flex h-full min-h-[320px] flex-col items-center justify-center p-8 text-center">
                      <Eye className="h-10 w-10 text-[var(--accent)]" aria-hidden="true" />
                      <p className="mt-4 font-display text-lg font-semibold text-[var(--ink)]">
                        Independent access to visual and spoken information
                      </p>
                      <p className="mt-2 max-w-sm text-sm text-[var(--ink-muted)]">
                        Designed for screen readers, keyboard navigation, high-contrast viewing, and
                        live captioning.
                      </p>
                    </div>
                  ) : (
                    <img
                      src={HERO_IMAGE}
                      alt="A blind woman wearing headphones smiles while working independently at a bright oak desk with a laptop and braille display beside sunlit library windows."
                      referrerPolicy="no-referrer"
                      onError={() => setHeroError(true)}
                      className="h-full w-full object-cover lg:h-full"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Quiet Fact Row below Hero Split */}
            <div className="mt-14 grid grid-cols-1 gap-6 border-t border-[var(--border)] pt-8 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="font-display text-base font-semibold text-[var(--ink)]">Four Integrated Studios</p>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Vision, reading, live captions, and Q&amp;A connected in one workspace.
                </p>
              </div>
              <div>
                <p className="font-display text-base font-semibold text-[var(--ink)]">Light, Dark &amp; High Contrast</p>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Switch themes, font scale, and Lexend dyslexia-friendly type anytime.
                </p>
              </div>
              <div>
                <p className="font-display text-base font-semibold text-[var(--ink)]">Honest Browser APIs</p>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Uses real speech synthesis and recognition with clear fallback notices.
                </p>
              </div>
              <div>
                <p className="font-display text-base font-semibold text-[var(--ink)]">Private by Default</p>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  Images and PDFs are processed transiently with no server storage.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Asymmetric Capabilities Bento */}
        <section id="capabilities" className="py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-[var(--accent)]">Platform Capabilities</p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--ink)] text-balance">
                Every tool works together from upload to understanding.
              </h2>
              <p className="mt-3 text-base text-[var(--ink-muted)] leading-relaxed">
                Analyze an image or extract text from a PDF, listen aloud immediately, then send it
                straight to the Accessibility Assistant for plain-language follow-up.
              </p>
            </div>

            <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
              {/* 01 - Wide */}
              <div className="hc-border flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7 lg:col-span-2">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono-num text-sm font-medium text-[var(--accent)]">01</span>
                    <Eye className="h-5 w-5 text-[var(--ink-subtle)]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-display text-2xl font-bold text-[var(--ink)]">
                    AI Image Understanding Studio
                  </h3>
                  <p className="mt-3 max-w-xl text-sm sm:text-base text-[var(--ink-muted)] leading-relaxed">
                    Drag and drop photos, street signs, medication bottles, slides, or charts. Receive
                    a concise screen-reader summary, a rich spatial description, visible text
                    extraction, practical context, WCAG-ready alt text, and one-click audio playback.
                  </p>
                </div>
                <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-5">
                  <span className="text-xs text-[var(--ink-subtle)]">PNG, JPEG, WebP · Up to 8 MB · Instant listen</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('image')}
                    className="inline-flex min-h-[40px] items-center gap-2 text-sm font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    <span>Open Image Studio</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* 02 */}
              <div className="hc-border flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono-num text-sm font-medium text-[var(--accent)]">02</span>
                    <BookOpen className="h-5 w-5 text-[var(--ink-subtle)]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-display text-xl font-bold text-[var(--ink)]">
                    Smart Text Reader
                  </h3>
                  <p className="mt-3 text-sm text-[var(--ink-muted)] leading-relaxed">
                    Paste text or upload TXT, MD, and PDF documents. Play, pause, resume, adjust
                    speaking speed, choose system voices, and follow highlighted spoken words where
                    supported.
                  </p>
                </div>
                <div className="mt-8 border-t border-[var(--border)] pt-5">
                  <button
                    type="button"
                    onClick={() => onNavigate('reader')}
                    className="inline-flex min-h-[40px] items-center gap-2 text-sm font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    <span>Open Text Reader</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* 03 */}
              <div className="hc-border flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono-num text-sm font-medium text-[var(--accent)]">03</span>
                    <Captions className="h-5 w-5 text-[var(--ink-subtle)]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-display text-xl font-bold text-[var(--ink)]">
                    Live Caption Studio
                  </h3>
                  <p className="mt-3 text-sm text-[var(--ink-muted)] leading-relaxed">
                    Turn microphone speech into large, high-contrast captions in real time using
                    browser speech recognition. Includes language selection, copy, and transcript
                    download with honest compatibility guidance.
                  </p>
                </div>
                <div className="mt-8 border-t border-[var(--border)] pt-5">
                  <button
                    type="button"
                    onClick={() => onNavigate('captions')}
                    className="inline-flex min-h-[40px] items-center gap-2 text-sm font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    <span>Open Live Captions</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* 04 - Wide */}
              <div className="hc-border flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7 lg:col-span-2">
                <div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono-num text-sm font-medium text-[var(--accent)]">04</span>
                    <MessageSquareText className="h-5 w-5 text-[var(--ink-subtle)]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-display text-2xl font-bold text-[var(--ink)]">
                    Smart Accessibility Assistant
                  </h3>
                  <p className="mt-3 max-w-xl text-sm sm:text-base text-[var(--ink-muted)] leading-relaxed">
                    Ask contextual follow-up questions about any image you analyzed or document you
                    loaded. Toggle plain-language mode for short, jargon-free answers tailored to
                    screen-reader listening and quick comprehension.
                  </p>
                </div>
                <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-5">
                  <span className="text-xs text-[var(--ink-subtle)]">Plain-language mode · Audio playback · Context handoff</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('assistant')}
                    className="inline-flex min-h-[40px] items-center gap-2 text-sm font-semibold text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    <span>Open AI Assistant</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Real-World Scenarios */}
        <section id="examples" className="border-y border-[var(--border)] bg-[var(--surface)] py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-xl">
                <p className="text-sm font-semibold text-[var(--accent)]">Real-World Scenarios</p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--ink)] text-balance">
                  Built for everyday moments that matter.
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('image')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--border-strong)] px-4 py-2 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <span>Test these samples live</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-2">
              <article className="hc-border flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--canvas)]">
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
                  <p className="text-xs text-[var(--ink-subtle)]">Public Transit · Navigation &amp; OCR</p>
                  <h3 className="mt-2 font-display text-xl font-bold text-[var(--ink)]">
                    Read departure boards and platform cues quickly
                  </h3>
                  <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                    Identify platform numbers, accessible elevator directions, and exact departure
                    times from a single photo—then hear them read aloud immediately.
                  </p>
                </div>
              </article>

              <article className="hc-border flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--canvas)]">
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
                  <p className="text-xs text-[var(--ink-subtle)]">Daily Living · Small Print &amp; Context</p>
                  <h3 className="mt-2 font-display text-xl font-bold text-[var(--ink)]">
                    Verify supplement and packaging labels independently
                  </h3>
                  <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                    Extract dosage instructions, tablet counts, and product names accurately, then
                    ask follow-up questions in plain language when text is dense.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* Standards & Privacy */}
        <section id="standards" className="py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold text-[var(--accent)]">Accessibility First</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-[var(--ink)] text-balance">
                Engineered around legibility, keyboard control, and trust.
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-8 border-t border-[var(--border)] pt-10 md:grid-cols-3">
              <div>
                <Keyboard className="h-6 w-6 text-[var(--accent)]" aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-semibold text-[var(--ink)]">
                  Full Keyboard Navigation
                </h3>
                <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                  Skip-to-content navigation, strong visible focus indicators, semantic landmarks,
                  and keyboard shortcuts (Alt+1 through Alt+6, Alt+H, Alt+D).
                </p>
              </div>
              <div>
                <Volume2 className="h-6 w-6 text-[var(--accent)]" aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-semibold text-[var(--ink)]">
                  Screen-Reader &amp; Low-Vision Ready
                </h3>
                <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                  Polite live announcements for actions and errors, scalable font sizes up to 125%,
                  optional Lexend dyslexia-friendly type, and WCAG AAA high contrast mode.
                </p>
              </div>
              <div>
                <ShieldCheck className="h-6 w-6 text-[var(--accent)]" aria-hidden="true" />
                <h3 className="mt-4 font-display text-lg font-semibold text-[var(--ink)]">
                  Minimal Local Storage
                </h3>
                <p className="mt-2 text-sm text-[var(--ink-muted)] leading-relaxed">
                  Only display preferences and brief activity counts/titles remain in your browser.
                  Uploaded images, PDFs, and spoken transcripts are never stored permanently.
                </p>
              </div>
            </div>

            {/* Closing CTA */}
            <div className="mt-16 hc-border flex flex-col items-start justify-between gap-6 rounded-xl border border-[var(--border)] bg-[var(--navy)] p-8 text-white sm:flex-row sm:items-center sm:p-10">
              <div className="max-w-xl">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-balance">
                  Ready to explore digital content without barriers?
                </h2>
                <p className="mt-2 text-sm sm:text-base text-slate-300">
                  Launch the dashboard to access all four tools, adjust visual preferences, and try
                  live accessibility analysis right away.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="inline-flex min-h-[48px] shrink-0 items-center gap-2 rounded-lg bg-blue-500 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-400 transition-colors whitespace-nowrap"
              >
                <span>Open Dashboard</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--border)] bg-[var(--surface)] py-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div>
            <p className="font-display text-base font-extrabold tracking-tight text-[var(--ink)]">ACCESSIFY</p>
            <p className="mt-1 text-xs text-[var(--ink-subtle)]">
              Making Digital Experiences Accessible to Everyone · TC3 Accessible Everything
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-sm text-[var(--ink-muted)]">
            <button type="button" onClick={() => onNavigate('image')} className="hover:text-[var(--ink)]">
              Image Studio
            </button>
            <button type="button" onClick={() => onNavigate('reader')} className="hover:text-[var(--ink)]">
              Text Reader
            </button>
            <button type="button" onClick={() => onNavigate('captions')} className="hover:text-[var(--ink)]">
              Live Captions
            </button>
            <button type="button" onClick={() => onNavigate('assistant')} className="hover:text-[var(--ink)]">
              AI Assistant
            </button>
            <button type="button" onClick={() => onNavigate('settings')} className="hover:text-[var(--ink)]">
              Settings
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
