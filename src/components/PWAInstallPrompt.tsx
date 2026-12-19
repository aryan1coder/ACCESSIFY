import {useEffect, useState} from 'react';
import {Download, Share, Smartphone, WifiOff, X} from 'lucide-react';
import {useAccessibility} from '../context/AccessibilityContext';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallGuideModalProps {
  open: boolean;
  onClose: () => void;
  isIOS: boolean;
  isInIframe: boolean;
  isHindi: boolean;
}

function PWAInstallGuideModal({
  open,
  onClose,
  isIOS,
  isInIframe,
  isHindi,
}: PWAInstallGuideModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-guide-title"
    >
      <div className="hc-border glass-panel w-full max-w-md rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] glass-btn-primary hc-primary">
              <Smartphone className="h-5 w-5" aria-hidden={true} />
            </span>
            <div>
              <h2 id="pwa-guide-title" className="font-display text-lg font-bold text-[var(--ink)]">
                {isIOS
                  ? isHindi
                    ? 'iPhone / iPad पर इंस्टॉल करें'
                    : 'Install on iPhone / iPad'
                  : isHindi
                    ? 'ACCESSIFY ऐप इंस्टॉल करें'
                    : 'Install ACCESSIFY App'}
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                {isHindi ? 'तेज़ लॉन्च और ऑफ़लाइन शेल एक्सेस' : 'Quick home-screen launch & app window'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isHindi ? 'बंद करें' : 'Close'}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
          >
            <X className="h-5 w-5" aria-hidden={true} />
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-2.5 text-sm text-[var(--ink)] leading-relaxed">
            <li className="flex items-start gap-2.5">
              <span className="font-mono-num font-bold text-[var(--accent)]">1.</span>
              <span>
                {isHindi ? (
                  <>
                    Safari टूलबार में <strong>Share</strong> (<Share className="inline h-4 w-4" aria-hidden={true} />) बटन दबाएँ।
                  </>
                ) : (
                  <>
                    Tap the <strong>Share</strong> (<Share className="inline h-4 w-4" aria-hidden={true} />) button in Safari&apos;s toolbar.
                  </>
                )}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="font-mono-num font-bold text-[var(--accent)]">2.</span>
              <span>
                {isHindi ? (
                  <>
                    नीचे स्क्रॉल करें और <strong>Add to Home Screen</strong> पर टैप करें।
                  </>
                ) : (
                  <>
                    Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.
                  </>
                )}
              </span>
            </li>
          </ol>
        ) : (
          <div className="space-y-2.5 text-sm text-[var(--ink)] leading-relaxed">
            {isInIframe && (
              <p className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3 text-xs text-[var(--ink-muted)]">
                {isHindi
                  ? 'यह ऐप अभी एम्बेडेड प्रीव्यू विंडो में चल रहा है। इंस्टॉल करने के लिए इसे ब्राउज़र के नए टैब में खोलें।'
                  : 'Embedded preview frames block native browser install prompts. Open the app URL directly in Chrome, Edge, or Android browser to install.'}
              </p>
            )}
            <ol className="space-y-2">
              <li className="flex items-start gap-2">
                <span className="font-mono-num font-bold text-[var(--accent)]">1.</span>
                <span>
                  {isHindi
                    ? 'Chrome या Edge में एड्रेस बार के दाएँ ओर Install आइकन दबाएँ, या ब्राउज़र मेन्यू (⋮) खोलें।'
                    : 'In Chrome or Edge, tap the Install icon in the address bar or open the browser menu (⋮).'}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-mono-num font-bold text-[var(--accent)]">2.</span>
                <span>
                  {isHindi ? (
                    <>
                      <strong>Install ACCESSIFY</strong> या <strong>Add to Home screen</strong> चुनें।
                    </>
                  ) : (
                    <>
                      Choose <strong>Install ACCESSIFY</strong> or <strong>Add to Home screen</strong>.
                    </>
                  )}
                </span>
              </li>
            </ol>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="glass-btn-primary hc-primary flex min-h-[44px] w-full items-center justify-center rounded-[12px] px-4 text-sm font-bold"
        >
          {isHindi ? 'ठीक है' : 'Got it'}
        </button>
      </div>
    </div>
  );
}

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'card';
}

export function PWAInstallButton({variant = 'header'}: PWAInstallButtonProps) {
  const {preferences, notify} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const {isInstallable, isInstalled, isIOS, isInIframe, install} = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        notify(isHindi ? 'ACCESSIFY इंस्टॉल हो गया!' : 'ACCESSIFY installed successfully!', 'success');
      }
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="flex w-full min-h-[44px] items-center gap-3 rounded-[12px] border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-3 py-2 text-sm font-semibold text-[var(--accent)] hover:border-[var(--accent)]/50 transition-colors whitespace-nowrap"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{isHindi ? 'ऐप इंस्टॉल करें' : 'Install App'}</span>
        </button>
      ) : variant === 'card' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="glass-btn-primary hc-primary inline-flex min-h-[44px] items-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold whitespace-nowrap"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden={true} />
          <span>{isHindi ? 'ऐप इंस्टॉल करें' : 'Install ACCESSIFY'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] glass-btn-secondary px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-[var(--ink)] whitespace-nowrap shrink-0"
          aria-label={isHindi ? 'ACCESSIFY ऐप इंस्टॉल करें' : 'Install ACCESSIFY app'}
        >
          <Download className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden={true} />
          <span className="hidden sm:inline">{isHindi ? 'इंस्टॉल' : 'Install'}</span>
        </button>
      )}

      <PWAInstallGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        isIOS={isIOS}
        isInIframe={isInIframe}
        isHindi={isHindi}
      />
    </>
  );
}

/**
 * Floating non-blocking PWA Install Pop-up Banner shown when the app is not yet installed.
 */
export function PWAInstallPopup({suppressPopup = false}: {suppressPopup?: boolean}) {
  const {preferences, notify} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const {isInstallable, isInstalled, isIOS, isInIframe, isDismissed, install, dismissPopup} =
    usePWAInstall();
  const [visible, setVisible] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (isInstalled || isDismissed || suppressPopup) {
      setVisible(false);
      return;
    }

    // Pop up immediately when native beforeinstallprompt fires, or gently after 1s on landing/pages
    const delay = isInstallable ? 200 : 1000;
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [isDismissed, isInstallable, isInstalled, suppressPopup]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !guideOpen) {
        dismissPopup();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dismissPopup, guideOpen, visible]);

  if (isInstalled) return null;

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        notify(isHindi ? 'ACCESSIFY इंस्टॉल हो गया!' : 'ACCESSIFY installed!', 'success');
      }
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      {visible && !isDismissed && !suppressPopup && (
        <aside
          role="dialog"
          aria-labelledby="pwa-popup-title"
          aria-describedby="pwa-popup-desc"
          className="fixed bottom-20 right-4 left-4 sm:left-auto sm:bottom-5 sm:right-5 z-[60] sm:w-[360px] hc-border glass-panel rounded-[20px] border border-[var(--border-strong)] bg-[var(--surface)] p-4 shadow-2xl"
        >
          <div className="flex items-start gap-3">
            <img
              src="/pwa-192x192.png"
              alt=""
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-[12px] border border-[var(--border)]"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <h2 id="pwa-popup-title" className="font-display text-sm font-bold text-[var(--ink)]">
                  {isHindi ? 'ACCESSIFY ऐप इंस्टॉल करें' : 'Install ACCESSIFY App'}
                </h2>
                <button
                  type="button"
                  onClick={dismissPopup}
                  aria-label={isHindi ? 'इंस्टॉल पॉप-अप बंद करें' : 'Dismiss install prompt'}
                  className="-mr-1 -mt-1 inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
                >
                  <X className="h-4 w-4" aria-hidden={true} />
                </button>
              </div>
              <p id="pwa-popup-desc" className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                {isHindi
                  ? 'ब्लाइंड मोड, डेफ़ मोड और कैप्शन तक तुरंत पहुँच के लिए होम स्क्रीन पर जोड़ें।'
                  : 'Add ACCESSIFY to your home screen or desktop for instant standalone access.'}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleInstallClick()}
                  className="glass-btn-primary hc-primary inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-[12px] px-3.5 text-xs font-bold whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                  <span>
                    {isInstallable
                      ? isHindi
                        ? 'अभी इंस्टॉल करें'
                        : 'Install Now'
                      : isIOS
                        ? isHindi
                          ? 'iOS पर इंस्टॉल करें'
                          : 'Install on iOS'
                        : isHindi
                          ? 'कैसे इंस्टॉल करें'
                          : 'Install App'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={dismissPopup}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-[12px] glass-btn-secondary px-3 text-xs font-semibold text-[var(--ink-muted)] whitespace-nowrap"
                >
                  {isHindi ? 'बाद में' : 'Not now'}
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}

      <PWAInstallGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        isIOS={isIOS}
        isInIframe={isInIframe}
        isHindi={isHindi}
      />
    </>
  );
}

export function OfflineIndicator() {
  const {preferences} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const {isOnline} = usePWAInstall();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-[12px] border border-[var(--warning)] bg-[var(--warning-soft)] px-3 py-2 text-xs font-semibold text-[var(--warning-ink)] shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
      <span>
        {isHindi
          ? 'ऑफ़लाइन मोड — कैश्ड इंटरफ़ेस सक्रिय है'
          : 'Offline Mode — Cached interface ready'}
      </span>
    </div>
  );
}
