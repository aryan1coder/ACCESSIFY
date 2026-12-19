import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import type {
  AccessibilityPreferences,
  ActiveDocumentContext,
  ActiveImageContext,
  ActivityEntry,
  ToastNotice,
  ToolKey,
  UsageCounts,
} from '../types';

const PREFS_KEY = 'accessify_preferences_v1';
const ACTIVITY_KEY = 'accessify_activity_meta_v1';
const COUNTS_KEY = 'accessify_usage_counts_v1';

const DEFAULT_PREFERENCES: AccessibilityPreferences = {
  theme: 'light',
  fontScale: 'normal',
  dyslexiaFont: false,
  reducedMotion: false,
  enhancedFocus: false,
  defaultSpeechRate: 1,
};

const EMPTY_COUNTS: UsageCounts = {
  image: 0,
  reader: 0,
  captions: 0,
  assistant: 0,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface AccessibilityContextValue {
  preferences: AccessibilityPreferences;
  updatePreferences: (patch: Partial<AccessibilityPreferences>) => void;
  resetPreferences: () => void;
  activity: ActivityEntry[];
  usageCounts: UsageCounts;
  recordActivity: (tool: ToolKey, title: string) => void;
  clearActivity: () => void;
  activeImageContext: ActiveImageContext | null;
  setActiveImageContext: (ctx: ActiveImageContext | null) => void;
  activeDocumentContext: ActiveDocumentContext | null;
  setActiveDocumentContext: (ctx: ActiveDocumentContext | null) => void;
  toasts: ToastNotice[];
  notify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;
  liveMessage: string;
  announce: (message: string) => void;
}

const AccessibilityContext = createContext<AccessibilityContextValue | null>(null);

export function AccessibilityProvider({children}: {children: React.ReactNode}) {
  const [preferences, setPreferences] = useState<AccessibilityPreferences>(() => ({
    ...DEFAULT_PREFERENCES,
    ...readJson<Partial<AccessibilityPreferences>>(PREFS_KEY, {}),
  }));

  const [activity, setActivity] = useState<ActivityEntry[]>(() =>
    readJson<ActivityEntry[]>(ACTIVITY_KEY, []).slice(0, 20),
  );

  const [usageCounts, setUsageCounts] = useState<UsageCounts>(() => ({
    ...EMPTY_COUNTS,
    ...readJson<Partial<UsageCounts>>(COUNTS_KEY, {}),
  }));

  // Session-only memory: uploaded images and extracted document text are never persisted to localStorage.
  const [activeImageContext, setActiveImageContext] = useState<ActiveImageContext | null>(null);
  const [activeDocumentContext, setActiveDocumentContext] = useState<ActiveDocumentContext | null>(null);

  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [liveMessage, setLiveMessage] = useState<string>('');

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'high-contrast');
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else if (preferences.theme === 'high-contrast') {
      root.classList.add('high-contrast');
    }

    root.setAttribute('data-font-scale', preferences.fontScale);
    root.classList.toggle('dyslexia-font', preferences.dyslexiaFont);
    root.classList.toggle('reduced-motion', preferences.reducedMotion);
    root.classList.toggle('enhanced-focus', preferences.enhancedFocus);

    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore storage quota issues
    }
  }, [preferences]);

  const updatePreferences = useCallback((patch: Partial<AccessibilityPreferences>) => {
    setPreferences((prev) => ({...prev, ...patch}));
  }, []);

  const resetPreferences = useCallback(() => {
    setPreferences(DEFAULT_PREFERENCES);
  }, []);

  const recordActivity = useCallback((tool: ToolKey, title: string) => {
    const safeTitle = title.trim().slice(0, 80) || `${tool} session`;
    const entry: ActivityEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tool,
      title: safeTitle,
      timestamp: new Date().toISOString(),
    };

    setActivity((prev) => {
      const next = [entry, ...prev].slice(0, 20);
      try {
        window.localStorage.setItem(ACTIVITY_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });

    setUsageCounts((prev) => {
      const next = {...prev, [tool]: prev[tool] + 1};
      try {
        window.localStorage.setItem(COUNTS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }, []);

  const clearActivity = useCallback(() => {
    setActivity([]);
    setUsageCounts(EMPTY_COUNTS);
    try {
      window.localStorage.removeItem(ACTIVITY_KEY);
      window.localStorage.removeItem(COUNTS_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const announce = useCallback((message: string) => {
    setLiveMessage('');
    window.setTimeout(() => setLiveMessage(message), 30);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: 'info' | 'success' | 'error' = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), {id, message, tone}]);
      announce(message);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, tone === 'error' ? 5500 : 3500);
    },
    [announce],
  );

  return (
    <AccessibilityContext.Provider
      value={{
        preferences,
        updatePreferences,
        resetPreferences,
        activity,
        usageCounts,
        recordActivity,
        clearActivity,
        activeImageContext,
        setActiveImageContext,
        activeDocumentContext,
        setActiveDocumentContext,
        toasts,
        notify,
        dismissToast,
        liveMessage,
        announce,
      }}
    >
      {children}
    </AccessibilityContext.Provider>
  );
}

export function useAccessibility() {
  const ctx = useContext(AccessibilityContext);
  if (!ctx) {
    throw new Error('useAccessibility must be used inside AccessibilityProvider');
  }
  return ctx;
}
