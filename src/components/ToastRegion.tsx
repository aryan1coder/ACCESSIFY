import {AlertCircle, CheckCircle2, Info, X} from 'lucide-react';
import {useAccessibility} from '../context/AccessibilityContext';

export function ToastRegion() {
  const {toasts, dismissToast, liveMessage} = useAccessibility();

  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>

      {toasts.length > 0 && (
        <div
          className="fixed bottom-20 lg:bottom-4 right-4 z-40 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
          aria-label="Notifications"
        >
          {toasts.map((toast, index) => {
            const isLatest = index === toasts.length - 1;
            const Icon =
              toast.tone === 'success' ? CheckCircle2 : toast.tone === 'error' ? AlertCircle : Info;
            const iconColor =
              toast.tone === 'success'
                ? 'text-[var(--success)]'
                : toast.tone === 'error'
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--accent)]';

            return (
              <div
                key={toast.id}
                className={`pointer-events-auto glass-panel hc-border items-start gap-2.5 rounded-[14px] px-3.5 py-2.5 text-sm text-[var(--ink)] ${
                  isLatest ? 'flex' : 'hidden sm:flex'
                }`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
                <p aria-hidden="true" className="flex-1 leading-snug">
                  {toast.message}
                </p>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label={`Dismiss notification: ${toast.message}`}
                  className="inline-flex min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] -my-2 -mr-2 sm:-my-1 sm:-mr-1 shrink-0 items-center justify-center rounded-[10px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors duration-state-change ease-state-change"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
