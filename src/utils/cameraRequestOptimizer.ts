import {frameDiffScore} from './visionHelpers.ts';

export interface CameraRequestConfig {
  /** Minimum visual difference (0..255) required before analyzing a non-forced frame. */
  minFrameDiff?: number;
  /** Maximum visual difference allowed to treat a cached scene as still matching the exact frame. */
  cacheMaxFrameDiff?: number;
  /** Minimum milliseconds between non-forced live-scene API calls. */
  minIntervalMs?: number;
  /** Short TTL (ms) for unchanged-context cache entries. Set 0 to disable caching. */
  cacheTtlMs?: number;
  /** Clock provider for deterministic testing. */
  now?: () => number;
}

export interface CameraSceneExecuteParams<T> {
  signature: Uint8Array;
  contextKey: string;
  force?: boolean;
  /** If true and force=true, abort any in-flight request before starting the forced one. */
  abortPreviousOnForce?: boolean;
  run: (signal: AbortSignal) => Promise<T>;
}

export type CameraSceneOutcome<T> =
  | {status: 'ok'; result: T; fromCache: false; diff: number; epoch: number}
  | {status: 'cache_hit'; result: T; fromCache: true; diff: number}
  | {status: 'skipped_in_flight'}
  | {status: 'skipped_duplicate_frame'; diff: number}
  | {status: 'skipped_throttled'; waitMs: number; reason: 'interval' | 'rate_limit_cooldown'}
  | {status: 'aborted'};

interface CachedSceneEntry<T> {
  result: T;
  signature: Uint8Array;
  contextKey: string;
  expiresAt: number;
}

export function parseRetryAfterMsClient(retryAfterValue: string | null | undefined, fallbackMs = 10_000): number {
  if (!retryAfterValue) return fallbackMs;
  const trimmed = retryAfterValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Math.max(1000, Number(trimmed) * 1000);
  }
  const secMatch = trimmed.match(/^(\d+)\s*s$/i);
  if (secMatch?.[1]) {
    return Math.max(1000, Number(secMatch[1]) * 1000);
  }
  const minMatch = trimmed.match(/^(\d+)\s*m(?:(\d+)\s*s)?$/i);
  if (minMatch?.[1]) {
    const mins = Number(minMatch[1]);
    const secs = Number(minMatch[2] || 0);
    return Math.max(1000, (mins * 60 + secs) * 1000);
  }
  return fallbackMs;
}

/**
 * Coordinates live camera scene requests across LiveSceneGuide and BlindModePage:
 * - Prevents overlapping calls
 * - Skips nearly unchanged frames
 * - Enforces request throttling & 429 cooldown backoff
 * - Cancels stale in-flight calls with AbortController + epoch guards
 * - Caches only short-lived, strictly unchanged-frame & unchanged-context successes
 */
export class CameraSceneRequestManager<T> {
  private readonly minFrameDiff: number;
  private readonly cacheMaxFrameDiff: number;
  private readonly minIntervalMs: number;
  private readonly cacheTtlMs: number;
  private readonly now: () => number;

  private epoch = 0;
  private inFlight = false;
  private activeController: AbortController | null = null;
  private lastRequestAt = 0;
  private cooldownUntil = 0;
  private lastAnalyzedSignature: Uint8Array | null = null;
  private lastContextKey = '';
  private cache: CachedSceneEntry<T> | null = null;

  constructor(config: CameraRequestConfig = {}) {
    this.minFrameDiff = config.minFrameDiff ?? 6;
    this.cacheMaxFrameDiff = config.cacheMaxFrameDiff ?? Math.max(1, this.minFrameDiff * 0.4);
    this.minIntervalMs = Math.max(0, config.minIntervalMs ?? 1500);
    this.cacheTtlMs = Math.max(0, config.cacheTtlMs ?? 6000);
    this.now = config.now ?? (() => Date.now());
  }

  isInFlight(): boolean {
    return this.inFlight;
  }

  getCooldownRemainingMs(): number {
    return Math.max(0, this.cooldownUntil - this.now());
  }

  getLastSignature(): Uint8Array | null {
    return this.lastAnalyzedSignature;
  }

  notifyRateLimited(retryAfterMs: number): void {
    const safeMs = Math.max(1000, Math.min(300_000, retryAfterMs));
    this.cooldownUntil = Math.max(this.cooldownUntil, this.now() + safeMs);
    // Do not retain old cache across rate-limit events
    this.cache = null;
  }

  invalidateCache(): void {
    this.cache = null;
    this.lastAnalyzedSignature = null;
  }

  cancelAll(): void {
    this.epoch += 1;
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
    this.inFlight = false;
    this.cache = null;
  }

  reset(): void {
    this.cancelAll();
    this.lastRequestAt = 0;
    this.cooldownUntil = 0;
    this.lastAnalyzedSignature = null;
    this.lastContextKey = '';
  }

  async execute(params: CameraSceneExecuteParams<T>): Promise<CameraSceneOutcome<T>> {
    const currentMs = this.now();
    const force = params.force === true;
    const contextChanged = this.lastContextKey !== '' && this.lastContextKey !== params.contextKey;

    if (contextChanged) {
      // Context changed (e.g., camera switched, language/detail changed) -> invalidate stale cache immediately
      this.cache = null;
      this.lastAnalyzedSignature = null;
    }

    if (this.inFlight) {
      if (force && params.abortPreviousOnForce !== false) {
        this.epoch += 1;
        this.activeController?.abort();
        this.activeController = null;
        this.inFlight = false;
      } else {
        return {status: 'skipped_in_flight'};
      }
    }

    // Respect backend 429 cooldown backoff even on force=false, and on force=true only if cooldown active?
    // Non-forced background polling always backs off during rate-limit cooldown.
    if (!force && currentMs < this.cooldownUntil) {
      return {
        status: 'skipped_throttled',
        waitMs: this.cooldownUntil - currentMs,
        reason: 'rate_limit_cooldown',
      };
    }

    // Safe short-lived cache check (ONLY when not forced, context unchanged, TTL valid, AND frame unchanged)
    if (!force && this.cache && this.cacheTtlMs > 0) {
      const cacheDiff = frameDiffScore(this.cache.signature, params.signature);
      if (
        currentMs < this.cache.expiresAt &&
        this.cache.contextKey === params.contextKey &&
        cacheDiff < this.cacheMaxFrameDiff
      ) {
        return {
          status: 'cache_hit',
          result: this.cache.result,
          fromCache: true,
          diff: cacheDiff,
        };
      }
      // Frame changed or TTL expired or context changed -> never retain stale cache entry
      if (
        currentMs >= this.cache.expiresAt ||
        this.cache.contextKey !== params.contextKey ||
        cacheDiff >= this.cacheMaxFrameDiff
      ) {
        this.cache = null;
      }
    }

    const diff = frameDiffScore(this.lastAnalyzedSignature, params.signature);
    if (!force && this.lastAnalyzedSignature !== null && !contextChanged && diff < this.minFrameDiff) {
      return {
        status: 'skipped_duplicate_frame',
        diff,
      };
    }

    if (!force && this.lastRequestAt > 0 && currentMs - this.lastRequestAt < this.minIntervalMs) {
      return {
        status: 'skipped_throttled',
        waitMs: this.minIntervalMs - (currentMs - this.lastRequestAt),
        reason: 'interval',
      };
    }

    const requestEpoch = ++this.epoch;
    const controller = new AbortController();
    this.activeController = controller;
    this.inFlight = true;
    this.lastRequestAt = currentMs;
    this.lastContextKey = params.contextKey;

    try {
      const result = await params.run(controller.signal);

      if (controller.signal.aborted || requestEpoch !== this.epoch) {
        return {status: 'aborted'};
      }

      this.lastAnalyzedSignature = new Uint8Array(params.signature);
      this.cooldownUntil = 0;

      if (this.cacheTtlMs > 0) {
        this.cache = {
          result,
          signature: new Uint8Array(params.signature),
          contextKey: params.contextKey,
          expiresAt: this.now() + this.cacheTtlMs,
        };
      }

      return {
        status: 'ok',
        result,
        fromCache: false,
        diff,
        epoch: requestEpoch,
      };
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return {status: 'aborted'};
      }
      // Failed requests never populate or preserve cache
      this.cache = null;
      throw err;
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
        this.inFlight = false;
      }
    }
  }
}
