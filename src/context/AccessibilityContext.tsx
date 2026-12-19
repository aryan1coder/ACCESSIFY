import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import type {
  AccessibilityPreferences,
  AccessibilityProfile,
  ActiveDocumentContext,
  ActiveImageContext,
  ActivityEntry,
  AlertPreferences,
  AlertSensitivity,
  AppLanguage,
  FontScale,
  HapticIntensity,
  ThemeMode,
  ToastNotice,
  ToolKey,
  UsageCounts,
} from '../types';

const PREFS_KEY = 'accessify_preferences_v1';
const ACTIVITY_KEY = 'accessify_activity_meta_v1';
const COUNTS_KEY = 'accessify_usage_counts_v1';

const VALID_THEMES: readonly ThemeMode[] = ['light', 'dark', 'high-contrast'];
const VALID_FONT_SCALES: readonly FontScale[] = ['normal', 'large', 'xl'];
const VALID_PROFILES: readonly AccessibilityProfile[] = ['general', 'blind', 'deaf'];
const VALID_LANGUAGES: readonly AppLanguage[] = ['en', 'hi'];
const VALID_HAPTIC_INTENSITIES: readonly HapticIntensity[] = ['light', 'medium', 'strong'];
const VALID_TOOLS: readonly ToolKey[] = ['image', 'reader', 'captions', 'assistant'];

const VALID_ALERT_SENSITIVITIES: readonly AlertSensitivity[] = ['low', 'medium', 'high'];

const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  loudSound: true,
  suddenImpulse: true,
  screenFlash: true,
  hapticAlert: true,
  spokenAlert: true,
  sensitivity: 'medium',
};

const DEFAULT_PREFERENCES: AccessibilityPreferences = {
  theme: 'light',
  fontScale: 'normal',
  dyslexiaFont: false,
  reducedMotion: false,
  enhancedFocus: false,
  defaultSpeechRate: 1,
  profile: 'general',
  language: 'en',
  hapticEnabled: true,
  hapticIntensity: 'medium',
  hapticAudioFallback: false,
  voiceFeedbackEnabled: true,
  alertPreferences: DEFAULT_ALERT_PREFERENCES,
};

const EMPTY_COUNTS: UsageCounts = {
  image: 0,
  reader: 0,
  captions: 0,
  assistant: 0,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validatePreferences(raw: unknown): AccessibilityPreferences {
  if (!isRecord(raw)) return DEFAULT_PREFERENCES;

  const theme =
    typeof raw.theme === 'string' && (VALID_THEMES as readonly string[]).includes(raw.theme)
      ? (raw.theme as ThemeMode)
      : DEFAULT_PREFERENCES.theme;

  const fontScale =
    typeof raw.fontScale === 'string' &&
    (VALID_FONT_SCALES as readonly string[]).includes(raw.fontScale)
      ? (raw.fontScale as FontScale)
      : DEFAULT_PREFERENCES.fontScale;

  const rawRate = raw.defaultSpeechRate;
  const defaultSpeechRate =
    typeof rawRate === 'number' && Number.isFinite(rawRate)
      ? Math.min(2, Math.max(0.5, rawRate))
      : DEFAULT_PREFERENCES.defaultSpeechRate;

  const profile =
    typeof raw.profile === 'string' && (VALID_PROFILES as readonly string[]).includes(raw.profile)
      ? (raw.profile as AccessibilityProfile)
      : DEFAULT_PREFERENCES.profile;

  const language =
    typeof raw.language === 'string' && (VALID_LANGUAGES as readonly string[]).includes(raw.language)
      ? (raw.language as AppLanguage)
      : DEFAULT_PREFERENCES.language;

  const hapticIntensity =
    typeof raw.hapticIntensity === 'string' &&
    (VALID_HAPTIC_INTENSITIES as readonly string[]).includes(raw.hapticIntensity)
      ? (raw.hapticIntensity as HapticIntensity)
      : DEFAULT_PREFERENCES.hapticIntensity;

  return {
    theme,
    fontScale,
    dyslexiaFont:
      typeof raw.dyslexiaFont === 'boolean' ? raw.dyslexiaFont : DEFAULT_PREFERENCES.dyslexiaFont,
    reducedMotion:
      typeof raw.reducedMotion === 'boolean'
        ? raw.reducedMotion
        : DEFAULT_PREFERENCES.reducedMotion,
    enhancedFocus:
      typeof raw.enhancedFocus === 'boolean'
        ? raw.enhancedFocus
        : DEFAULT_PREFERENCES.enhancedFocus,
    defaultSpeechRate,
    profile,
    language,
    hapticEnabled:
      typeof raw.hapticEnabled === 'boolean'
        ? raw.hapticEnabled
        : DEFAULT_PREFERENCES.hapticEnabled,
    hapticIntensity,
    hapticAudioFallback:
      typeof raw.hapticAudioFallback === 'boolean'
        ? raw.hapticAudioFallback
        : DEFAULT_PREFERENCES.hapticAudioFallback,
    voiceFeedbackEnabled:
      typeof raw.voiceFeedbackEnabled === 'boolean'
        ? raw.voiceFeedbackEnabled
        : DEFAULT_PREFERENCES.voiceFeedbackEnabled,
    alertPreferences: isRecord(raw.alertPreferences)
      ? {
          loudSound:
            typeof raw.alertPreferences.loudSound === 'boolean'
              ? raw.alertPreferences.loudSound
              : DEFAULT_ALERT_PREFERENCES.loudSound,
          suddenImpulse:
            typeof raw.alertPreferences.suddenImpulse === 'boolean'
              ? raw.alertPreferences.suddenImpulse
              : DEFAULT_ALERT_PREFERENCES.suddenImpulse,
          screenFlash:
            typeof raw.alertPreferences.screenFlash === 'boolean'
              ? raw.alertPreferences.screenFlash
              : DEFAULT_ALERT_PREFERENCES.screenFlash,
          hapticAlert:
            typeof raw.alertPreferences.hapticAlert === 'boolean'
              ? raw.alertPreferences.hapticAlert
              : DEFAULT_ALERT_PREFERENCES.hapticAlert,
          spokenAlert:
            typeof raw.alertPreferences.spokenAlert === 'boolean'
              ? raw.alertPreferences.spokenAlert
              : DEFAULT_ALERT_PREFERENCES.spokenAlert,
          sensitivity:
            typeof raw.alertPreferences.sensitivity === 'string' &&
            (VALID_ALERT_SENSITIVITIES as readonly string[]).includes(
              raw.alertPreferences.sensitivity,
            )
              ? (raw.alertPreferences.sensitivity as AlertSensitivity)
              : DEFAULT_ALERT_PREFERENCES.sensitivity,
        }
      : DEFAULT_ALERT_PREFERENCES,
  };
}

function validateActivity(raw: unknown): ActivityEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: ActivityEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      typeof item.id !== 'string' ||
      !item.id ||
      typeof item.tool !== 'string' ||
      !(VALID_TOOLS as readonly string[]).includes(item.tool) ||
      typeof item.title !== 'string' ||
      typeof item.timestamp !== 'string'
    ) {
      continue;
    }
    valid.push({
      id: item.id,
      tool: item.tool as ToolKey,
      title: item.title.slice(0, 80),
      timestamp: item.timestamp,
    });
    if (valid.length >= 20) break;
  }
  return valid;
}

function validateUsageCounts(raw: unknown): UsageCounts {
  if (!isRecord(raw)) return EMPTY_COUNTS;
  const toCount = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;

  return {
    image: toCount(raw.image),
    reader: toCount(raw.reader),
    captions: toCount(raw.captions),
    assistant: toCount(raw.assistant),
  };
}

function readJson<T>(key: string, fallback: T, validate?: (value: unknown) => T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return validate ? validate(parsed) : (parsed as T);
  } catch {
    return fallback;
  }
}

export interface NotifyOptions {
  key?: string;
  visual?: boolean;
  durationMs?: number;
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
  notify: (
    message: string,
    tone?: 'info' | 'success' | 'error',
    options?: NotifyOptions,
  ) => void;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
  liveMessage: string;
  announce: (message: string) => void;
}

const AccessibilityContext = createContext<AccessibilityContextValue | null>(null);

export function AccessibilityProvider({children}: {children: React.ReactNode}) {
  const [preferences, setPreferences] = useState<AccessibilityPreferences>(() =>
    readJson<AccessibilityPreferences>(PREFS_KEY, DEFAULT_PREFERENCES, validatePreferences),
  );

  const [activity, setActivity] = useState<ActivityEntry[]>(() =>
    readJson<ActivityEntry[]>(ACTIVITY_KEY, [], validateActivity),
  );

  const [usageCounts, setUsageCounts] = useState<UsageCounts>(() =>
    readJson<UsageCounts>(COUNTS_KEY, EMPTY_COUNTS, validateUsageCounts),
  );

  // Session-only memory: uploaded images and extracted document text are never persisted to localStorage.
  const [activeImageContext, setActiveImageContext] = useState<ActiveImageContext | null>(null);
  const [activeDocumentContext, setActiveDocumentContext] = useState<ActiveDocumentContext | null>(null);

  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [liveMessage, setLiveMessage] = useState<string>('');

  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const toastKeysRef = useRef<Map<string, string>>(new Map());
  const announceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const timers = toastTimersRef.current;
    const keys = toastKeysRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
      keys.clear();
      if (announceTimerRef.current !== null) {
        window.clearTimeout(announceTimerRef.current);
      }
    };
  }, []);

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
    setPreferences((prev) => validatePreferences({...prev, ...patch}));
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
    if (announceTimerRef.current !== null) {
      window.clearTimeout(announceTimerRef.current);
    }
    setLiveMessage('');
    announceTimerRef.current = window.setTimeout(() => {
      setLiveMessage(message);
      announceTimerRef.current = null;
    }, 30);
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    toastKeysRef.current.forEach((value, key) => {
      if (value === id) toastKeysRef.current.delete(key);
    });
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    toastTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    toastTimersRef.current.clear();
    toastKeysRef.current.clear();
    setToasts([]);
  }, []);

  const notify = useCallback(
    (
      message: string,
      tone: 'info' | 'success' | 'error' = 'info',
      options?: NotifyOptions,
    ) => {
      announce(message);

      if (options?.visual === false) {
        return;
      }

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const key = options?.key;
      const previousIdForKey = key ? toastKeysRef.current.get(key) : undefined;

      if (previousIdForKey) {
        const prevTimer = toastTimersRef.current.get(previousIdForKey);
        if (prevTimer !== undefined) {
          window.clearTimeout(prevTimer);
          toastTimersRef.current.delete(previousIdForKey);
        }
      }

      if (key) {
        toastKeysRef.current.set(key, id);
      }

      setToasts((prev) => {
        const filtered = previousIdForKey ? prev.filter((t) => t.id !== previousIdForKey) : prev;
        return [...filtered.slice(-2), {id, message, tone}];
      });

      const duration = options?.durationMs ?? (tone === 'error' ? 5000 : 2800);
      const timerId = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        if (key && toastKeysRef.current.get(key) === id) {
          toastKeysRef.current.delete(key);
        }
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);

      toastTimersRef.current.set(id, timerId);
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
        clearToasts,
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
