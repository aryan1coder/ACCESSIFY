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
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
          aria-label="Notifications"
        >
          {toasts.map((toast) => {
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
                role={toast.tone === 'error' ? 'alert' : 'status'}
                className="pointer-events-auto hc-border flex items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)] shadow-lg"
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
                <p className="flex-1 leading-snug">{toast.message}</p>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="rounded p-1 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] transition-colors"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
