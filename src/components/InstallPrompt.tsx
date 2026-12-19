import {useEffect, useState} from 'react';
import {Download, Share, X} from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'}>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & {standalone?: boolean};
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean(nav.standalone)
  );
}

function isIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  return isIos && isSafari;
}

export function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [standalone, setStandalone] = useState<boolean>(() => isStandaloneMode());
  const [iosHint, setIosHint] = useState<boolean>(false);
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [installing, setInstalling] = useState<boolean>(false);

  useEffect(() => {
    if (isStandaloneMode()) {
      setStandalone(true);
      return;
    }

    setIosHint(isIosSafari());

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setStandalone(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  if (standalone || dismissed || (!deferredPrompt && !iosHint)) {
    return null;
  }

  const handleInstall = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setStandalone(true);
      }
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  };

  return (
    <aside
      aria-label="Install ACCESSIFY app"
      className="glass-panel hc-border rounded-[20px] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="hc-icon-tile h-10 w-10 shrink-0 rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border)] text-[var(--accent)] flex items-center justify-center">
          {deferredPrompt ? (
            <Download className="h-5 w-5" aria-hidden={true} />
          ) : (
            <Share className="h-5 w-5" aria-hidden={true} />
          )}
        </div>
        <div className="min-w-0">
          <p className="font-display text-sm font-bold text-[var(--ink)]">
            Install ACCESSIFY
          </p>
          <p className="mt-0.5 text-xs sm:text-sm text-[var(--ink-muted)] leading-relaxed">
            {deferredPrompt
              ? 'Add ACCESSIFY to your home screen for quick full-screen access.'
              : 'On iPhone or iPad, tap Share in Safari and choose Add to Home Screen.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {deferredPrompt && (
          <button
            type="button"
            onClick={() => void handleInstall()}
            disabled={installing}
            className="glass-btn-primary hc-primary inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] px-4 py-2 text-sm font-semibold whitespace-nowrap disabled:opacity-60"
          >
            <Download className="h-4 w-4" aria-hidden={true} />
            <span>{installing ? 'Installing…' : 'Install'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss install prompt"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
        >
          <X className="h-4 w-4" aria-hidden={true} />
        </button>
      </div>
    </aside>
  );
}
