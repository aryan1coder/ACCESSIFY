import {useCallback, useEffect, useMemo, useRef} from 'react';
import type {HapticIntensity} from '../types';

export type HapticPatternName =
  | 'experienceStarted'
  | 'cameraStarted'
  | 'captureStarted'
  | 'captureCompleted'
  | 'aiResponseReady'
  | 'objectDetected'
  | 'obstacleDetected'
  | 'wakeWordDetected'
  | 'conversationStarted'
  | 'analysisComplete'
  | 'voiceStarted'
  | 'paused'
  | 'error'
  | 'confirm';

export interface UseHapticFeedbackOptions {
  enabled?: boolean;
  intensity?: HapticIntensity;
  audioFallback?: boolean;
}

export interface UseHapticFeedbackResult {
  isSupported: boolean;
  trigger: (name: HapticPatternName) => void;
  stop: () => void;
}

/**
 * Standard touchscreens cannot physically form refreshable Braille dots.
 * These are Braille-inspired vibration pulse patterns (dot/dash rhythms)
 * scaled safely within 20..260ms and never continuous or excessive.
 */
const BASE_PATTERNS: Record<HapticPatternName, number[]> = {
  experienceStarted: [60, 40, 120],
  cameraStarted: [40, 50, 40],
  captureStarted: [45, 35, 45],
  captureCompleted: [100, 50, 100, 50, 180],
  aiResponseReady: [50, 40, 80],
  objectDetected: [35],
  obstacleDetected: [100, 60, 100, 60, 140],
  wakeWordDetected: [60, 40, 60, 40, 100],
  conversationStarted: [50, 30, 90],
  analysisComplete: [40, 50, 90],
  voiceStarted: [30, 40, 30],
  paused: [90, 40, 40],
  error: [180, 70, 180],
  confirm: [45, 45, 65],
};

const TONE_FREQUENCIES: Record<HapticPatternName, {freq: number; durationMs: number}> = {
  experienceStarted: {freq: 520, durationMs: 90},
  cameraStarted: {freq: 560, durationMs: 90},
  captureStarted: {freq: 460, durationMs: 65},
  captureCompleted: {freq: 760, durationMs: 120},
  aiResponseReady: {freq: 680, durationMs: 80},
  objectDetected: {freq: 640, durationMs: 65},
  obstacleDetected: {freq: 340, durationMs: 160},
  wakeWordDetected: {freq: 784, durationMs: 90},
  conversationStarted: {freq: 620, durationMs: 80},
  analysisComplete: {freq: 720, durationMs: 110},
  voiceStarted: {freq: 580, durationMs: 80},
  paused: {freq: 380, durationMs: 85},
  error: {freq: 220, durationMs: 180},
  confirm: {freq: 660, durationMs: 85},
};

const INTENSITY_MULTIPLIERS: Record<HapticIntensity, number> = {
  light: 0.6,
  medium: 1.0,
  strong: 1.4,
};

function clampDuration(ms: number): number {
  return Math.max(20, Math.min(260, Math.round(ms)));
}

export function useHapticFeedback({
  enabled = true,
  intensity = 'medium',
  audioFallback = false,
}: UseHapticFeedbackOptions = {}): UseHapticFeedbackResult {
  const audioCtxRef = useRef<AudioContext | null>(null);

  const isSupported = useMemo(() => {
    return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }, []);

  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {
          // Ignore close errors during unmount
        });
        audioCtxRef.current = null;
      }
    };
  }, []);

  const playTone = useCallback((name: HapticPatternName) => {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {
          // Ignore autoplay restriction errors
        });
      }

      const {freq, durationMs} = TONE_FREQUENCIES[name];
      const now = ctx.currentTime;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();

      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.06, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);

      oscillator.connect(gain);
      gain.connect(ctx.destination);

      oscillator.start(now);
      oscillator.stop(now + durationMs / 1000 + 0.02);
    } catch {
      // Ignore Web Audio errors gracefully
    }
  }, []);

  const stop = useCallback(() => {
    if (isSupported) {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore vibration cancel errors
      }
    }
  }, [isSupported]);

  const trigger = useCallback(
    (name: HapticPatternName) => {
      if (!enabled) return;

      const scale = INTENSITY_MULTIPLIERS[intensity] ?? 1.0;
      const base = BASE_PATTERNS[name];
      const scaled = base.map((ms) => clampDuration(ms * scale));

      if (isSupported) {
        try {
          navigator.vibrate(scaled);
        } catch {
          // Ignore vibration errors gracefully
        }
      }

      if (audioFallback) {
        playTone(name);
      }
    },
    [audioFallback, enabled, intensity, isSupported, playTone],
  );

  return {isSupported, trigger, stop};
}
