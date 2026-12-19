import {useCallback, useEffect, useMemo, useRef} from 'react';
import type {HapticIntensity} from '../types';

export type HapticPatternName =
  | 'cameraStarted'
  | 'objectDetected'
  | 'obstacleDetected'
  | 'analysisComplete'
  | 'voiceStarted'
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
 * scaled safely within 20..220ms and never continuous or excessive.
 */
const BASE_PATTERNS: Record<HapticPatternName, number[]> = {
  cameraStarted: [40, 50, 40],
  objectDetected: [35],
  obstacleDetected: [80, 60, 80, 60, 120],
  analysisComplete: [40, 50, 90],
  voiceStarted: [30, 40, 30],
  error: [140, 80, 140],
  confirm: [45, 45, 65],
};

const TONE_FREQUENCIES: Record<HapticPatternName, {freq: number; durationMs: number}> = {
  cameraStarted: {freq: 520, durationMs: 90},
  objectDetected: {freq: 640, durationMs: 65},
  obstacleDetected: {freq: 340, durationMs: 160},
  analysisComplete: {freq: 720, durationMs: 110},
  voiceStarted: {freq: 580, durationMs: 80},
  error: {freq: 220, durationMs: 180},
  confirm: {freq: 660, durationMs: 85},
};

const INTENSITY_MULTIPLIERS: Record<HapticIntensity, number> = {
  light: 0.6,
  medium: 1.0,
  strong: 1.35,
};

function clampDuration(ms: number): number {
  return Math.max(20, Math.min(220, Math.round(ms)));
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
