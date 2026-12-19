import {
  createDefaultModelRegistry,
  FEATURE_ROUTING_CHAINS,
  type ApiEndpointType,
  type FeatureKey,
  type InputModality,
  type ModelErrorSnapshot,
  type ModelRegistryEntry,
  type OutputModality,
} from './modelRegistry.ts';

export type ErrorClassification =
  | 'rate_limit'
  | 'transient_unavailable'
  | 'auth_error'
  | 'invalid_request'
  | 'unsupported_modality'
  | 'model_not_found'
  | 'unknown';

export interface ClassifiedRouterError {
  classification: ErrorClassification;
  status?: number;
  retryAfterMs?: number;
  retryAfterLabel?: string;
  shouldFailover: boolean;
  shouldRetrySameModel: boolean;
  safeMessage: string;
}

export interface FallbackTransitionEvent {
  at: string;
  feature: FeatureKey;
  fromModel: string;
  toModel: string;
  reason: ErrorClassification;
  status?: number;
}

export interface FeatureUsageMetrics {
  requests: number;
  successes: number;
  failures: number;
  dedupHits: number;
  fallbacksTriggered: number;
  lastModelUsed: string | null;
}

export interface ModelRouterOptions {
  registry?: Map<string, ModelRegistryEntry>;
  maxModelHops?: number;
  maxTransientRetriesPerModel?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  defaultCooldownMs?: number;
  maxCooldownMs?: number;
  maxConcurrentPerFeature?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  jitter?: () => number;
}

export interface ExecuteRouteRequest<T> {
  feature: FeatureKey;
  requiredEndpointType?: ApiEndpointType;
  requiredInputModalities?: InputModality[];
  requiredOutputModalities?: OutputModality[];
  dedupKey?: string;
  estimatedInputTokens?: number;
  invoke: (modelId: string, entry: ModelRegistryEntry) => Promise<T>;
}

export interface ExecuteRouteResult<T> {
  result: T;
  modelUsed: string;
  attempts: number;
  fallbackUsed: boolean;
  deduplicated: boolean;
  attemptedModels: string[];
}

export interface LiveAudioPlanResult {
  selectedModel: string;
  endpointType: ApiEndpointType;
  mode: 'speech_to_speech' | 'transcription_only';
  preserveSpeechOutput: boolean;
  speechOutputMode: 'native_model_audio' | 'client_tts_fallback';
  skippedModels: Array<{id: string; reason: string}>;
  fallbackChain: string[];
}

export class AllModelsUnavailableError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfter?: string;
  readonly attemptedModels: string[];
  readonly lastAttemptedModel: string;
  readonly classification: ErrorClassification;

  constructor(params: {
    message: string;
    code: string;
    status: number;
    retryAfter?: string;
    attemptedModels: string[];
    lastAttemptedModel: string;
    classification: ErrorClassification;
  }) {
    super(params.message);
    this.name = 'AllModelsUnavailableError';
    this.code = params.code;
    this.status = params.status;
    this.retryAfter = params.retryAfter;
    this.attemptedModels = params.attemptedModels;
    this.lastAttemptedModel = params.lastAttemptedModel;
    this.classification = params.classification;
  }
}

export function redactSensitiveRouterText(input: string, extraSecret?: string): string {
  let text = input || '';
  if (extraSecret && extraSecret.trim().length >= 8) {
    text = text.split(extraSecret.trim()).join('[redacted-key]');
  }
  return text
    .replace(/data:[^;]+;base64,[A-Za-z0-9+/=\s]+/g, '[redacted-data-url]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted-key]')
    .replace(/([?&]key=)[^&\s"'<>)]+/gi, '$1[redacted]')
    .replace(/((?:api[_-]?key|x-goog-api-key|authorization)\s*["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[redacted]')
    .replace(/https?:\/\/[^\s"'<>)]+/gi, '[redacted-url]');
}

export function extractStatusFromError(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    response?: {status?: unknown};
  };
  for (const candidate of [e.status, e.statusCode, e.response?.status, e.code]) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return candidate;
    }
    if (typeof candidate === 'string' && /^\d{3,4}$/.test(candidate.trim())) {
      return Number(candidate.trim());
    }
  }
  return undefined;
}

export function extractRetryAfterMs(err: unknown, nowMs: number = Date.now()): {
  retryAfterMs?: number;
  retryAfterLabel?: string;
} {
  if (err && typeof err === 'object') {
    const e = err as {
      retryAfterMs?: unknown;
      headers?: Record<string, unknown> | {get?: (k: string) => string | null};
      response?: {headers?: Record<string, unknown> | {get?: (k: string) => string | null}};
    };

    if (typeof e.retryAfterMs === 'number' && Number.isFinite(e.retryAfterMs) && e.retryAfterMs > 0) {
      const sec = Math.ceil(e.retryAfterMs / 1000);
      return {retryAfterMs: e.retryAfterMs, retryAfterLabel: `${sec}s`};
    }

    const headerSources = [e.headers, e.response?.headers];
    for (const h of headerSources) {
      if (!h) continue;
      let rawHeader: unknown;
      if (typeof (h as {get?: unknown}).get === 'function') {
        rawHeader = (h as {get: (k: string) => string | null}).get('retry-after');
      } else {
        const rec = h as Record<string, unknown>;
        rawHeader = rec['retry-after'] ?? rec['Retry-After'];
      }
      if (typeof rawHeader === 'string' && rawHeader.trim()) {
        const trimmed = rawHeader.trim();
        if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
          const secs = Math.max(1, Math.ceil(Number(trimmed)));
          return {retryAfterMs: secs * 1000, retryAfterLabel: `${secs}s`};
        }
        const parsedDate = Date.parse(trimmed);
        if (!Number.isNaN(parsedDate) && parsedDate > nowMs) {
          const ms = parsedDate - nowMs;
          const secs = Math.max(1, Math.ceil(ms / 1000));
          return {retryAfterMs: ms, retryAfterLabel: `${secs}s`};
        }
      }
    }
  }

  const rawMsg = redactSensitiveRouterText(err instanceof Error ? err.message : String(err));
  const phraseMatch = rawMsg.match(
    /(?:retry|try again)\s+in\s+(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+(?:\.\d+)?)\s*s)?/i,
  );
  if (phraseMatch && (phraseMatch[1] || phraseMatch[2] || phraseMatch[3])) {
    const h = Number(phraseMatch[1] || 0);
    const m = Number(phraseMatch[2] || 0);
    const s = Math.ceil(Number(phraseMatch[3] || 0));
    const totalSec = h * 3600 + m * 60 + s;
    if (totalSec > 0) {
      const label = h > 0 ? `${h}h${m ? `${m}m` : ''}` : m > 0 ? `${m}m${s ? `${s}s` : ''}` : `${s}s`;
      return {retryAfterMs: totalSec * 1000, retryAfterLabel: label};
    }
  }

  const delayMatch = rawMsg.match(/retryDelay["']?\s*[:=]\s*["']?(\d+)(?:\.\d+)?s/i);
  if (delayMatch?.[1]) {
    const secs = Number(delayMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return {retryAfterMs: secs * 1000, retryAfterLabel: `${secs}s`};
    }
  }

  return {};
}

export function classifyRouterError(err: unknown, nowMs: number = Date.now()): ClassifiedRouterError {
  const status = extractStatusFromError(err);
  const raw = err instanceof Error ? err.message : String(err);
  const safeMessage = redactSensitiveRouterText(raw).replace(/\s+/g, ' ').trim().slice(0, 260);
  const lower = safeMessage.toLowerCase();

  // 1. Auth errors MUST fail fast and never retry across every model
  const isInvalidKey =
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('unauthorized');
  if (status === 401 || isInvalidKey || (status === 403 && !lower.includes('quota'))) {
    return {
      classification: 'auth_error',
      status: status ?? 401,
      shouldFailover: false,
      shouldRetrySameModel: false,
      safeMessage:
        'Authentication failed while contacting the AI provider. Verify GEMINI_API_KEY configuration.',
    };
  }

  // 2. Unsupported modality / incompatible endpoint protocol (never blindly retry invalid content across text models)
  if (
    lower.includes('unsupported modality') ||
    lower.includes('modality') ||
    lower.includes('only supports interactions api') ||
    status === 1007
  ) {
    return {
      classification: 'unsupported_modality',
      status: status ?? 400,
      shouldFailover: false,
      shouldRetrySameModel: false,
      safeMessage: 'This model does not support the requested input or output modality.',
    };
  }

  // 3. Invalid request / validation failure (400 / INVALID_ARGUMENT / blocked) — NEVER retry across models
  if (
    status === 400 ||
    status === 413 ||
    status === 422 ||
    lower.includes('invalid_argument') ||
    lower.includes('invalid request') ||
    lower.includes('malformed')
  ) {
    return {
      classification: 'invalid_request',
      status: status ?? 400,
      shouldFailover: false,
      shouldRetrySameModel: false,
      safeMessage: 'The request input could not be processed. Please verify the file format or prompt.',
    };
  }

  // 4. Quota / HTTP 429 — immediate cooldown + failover to next compatible model
  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('too many requests')
  ) {
    const {retryAfterMs, retryAfterLabel} = extractRetryAfterMs(err, nowMs);
    return {
      classification: 'rate_limit',
      status: 429,
      retryAfterMs,
      retryAfterLabel,
      shouldFailover: true,
      shouldRetrySameModel: false,
      safeMessage: safeMessage || 'AI quota or rate limit reached.',
    };
  }

  // 5. Model missing / 404 -> mark disabled/cooldown and fail over if another compatible model exists
  if (status === 404 || lower.includes('not_found') || lower.includes('no longer available')) {
    return {
      classification: 'model_not_found',
      status: 404,
      shouldFailover: true,
      shouldRetrySameModel: false,
      safeMessage: safeMessage || 'Requested model is unavailable.',
    };
  }

  // 6. 503 / 504 / transient network issues -> jittered retry + failover
  if (
    status === 503 ||
    status === 504 ||
    status === 502 ||
    status === 500 ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('eai_again')
  ) {
    return {
      classification: 'transient_unavailable',
      status: status ?? 503,
      shouldFailover: true,
      shouldRetrySameModel: true,
      safeMessage: safeMessage || 'AI service temporarily unavailable.',
    };
  }

  return {
    classification: 'unknown',
    status,
    shouldFailover: false,
    shouldRetrySameModel: false,
    safeMessage: safeMessage || 'Unexpected AI service error.',
  };
}

export class ModelRouter {
  private readonly registry: Map<string, ModelRegistryEntry>;
  private readonly maxModelHops: number;
  private readonly maxTransientRetriesPerModel: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly defaultCooldownMs: number;
  private readonly maxCooldownMs: number;
  private readonly maxConcurrentPerFeature: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly jitter: () => number;

  private readonly inFlightDedup = new Map<string, Promise<ExecuteRouteResult<unknown>>>();
  private readonly activeConcurrencyByFeature = new Map<FeatureKey, number>();
  private readonly featureMetrics = new Map<FeatureKey, FeatureUsageMetrics>();
  private readonly fallbackHistory: FallbackTransitionEvent[] = [];

  constructor(options: ModelRouterOptions = {}) {
    this.registry = options.registry ?? createDefaultModelRegistry();
    this.maxModelHops = Math.max(1, options.maxModelHops ?? 3);
    this.maxTransientRetriesPerModel = Math.max(0, options.maxTransientRetriesPerModel ?? 1);
    this.baseBackoffMs = Math.max(10, options.baseBackoffMs ?? 250);
    this.maxBackoffMs = Math.max(this.baseBackoffMs, options.maxBackoffMs ?? 2500);
    this.defaultCooldownMs = Math.max(1000, options.defaultCooldownMs ?? 30_000);
    this.maxCooldownMs = Math.max(this.defaultCooldownMs, options.maxCooldownMs ?? 300_000);
    this.maxConcurrentPerFeature = Math.max(1, options.maxConcurrentPerFeature ?? 6);
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.jitter = options.jitter ?? (() => Math.random());
  }

  private ensureFeatureMetric(feature: FeatureKey): FeatureUsageMetrics {
    let metric = this.featureMetrics.get(feature);
    if (!metric) {
      metric = {
        requests: 0,
        successes: 0,
        failures: 0,
        dedupHits: 0,
        fallbacksTriggered: 0,
        lastModelUsed: null,
      };
      this.featureMetrics.set(feature, metric);
    }
    return metric;
  }

  /**
   * Clear expired cooldowns deterministically (cooldown recovery).
   */
  refreshCooldowns(): void {
    const currentMs = this.now();
    for (const entry of this.registry.values()) {
      if (entry.cooldownUntil !== null && currentMs >= entry.cooldownUntil) {
        entry.cooldownUntil = null;
        entry.cooldownReason = null;
        entry.consecutiveRateLimits = 0;
      }
    }
  }

  /**
   * Deterministic local candidate selection (no extra AI call needed).
   */
  selectCandidateModels(params: {
    feature: FeatureKey;
    requiredEndpointType?: ApiEndpointType;
    requiredInputModalities?: InputModality[];
    requiredOutputModalities?: OutputModality[];
  }): {
    eligible: ModelRegistryEntry[];
    skipped: Array<{id: string; reason: string}>;
  } {
    this.refreshCooldowns();
    const currentMs = this.now();
    const chain = FEATURE_ROUTING_CHAINS[params.feature] ?? [];
    const eligible: ModelRegistryEntry[] = [];
    const skipped: Array<{id: string; reason: string}> = [];

    for (const modelId of chain) {
      const entry = this.registry.get(modelId);
      if (!entry) {
        skipped.push({id: modelId, reason: 'Not found in central model registry'});
        continue;
      }
      if (!entry.enabled) {
        skipped.push({id: modelId, reason: entry.disabledReason || 'Model disabled in registry'});
        continue;
      }
      if (!entry.featureCapabilities.includes(params.feature)) {
        skipped.push({id: modelId, reason: `Feature "${params.feature}" not supported`});
        continue;
      }
      if (params.requiredEndpointType && entry.endpointType !== params.requiredEndpointType) {
        skipped.push({
          id: modelId,
          reason: `Endpoint type "${entry.endpointType}" incompatible with "${params.requiredEndpointType}"`,
        });
        continue;
      }
      if (
        params.requiredInputModalities &&
        !params.requiredInputModalities.every((m) => entry.inputModalities.includes(m))
      ) {
        skipped.push({
          id: modelId,
          reason: `Missing required input modality (${params.requiredInputModalities.join(', ')})`,
        });
        continue;
      }
      if (
        params.requiredOutputModalities &&
        !params.requiredOutputModalities.every((m) => entry.outputModalities.includes(m))
      ) {
        skipped.push({
          id: modelId,
          reason: `Missing required output modality (${params.requiredOutputModalities.join(', ')})`,
        });
        continue;
      }
      if (entry.cooldownUntil !== null && currentMs < entry.cooldownUntil) {
        const remainingSec = Math.ceil((entry.cooldownUntil - currentMs) / 1000);
        skipped.push({
          id: modelId,
          reason: `Cooling down (${remainingSec}s remaining: ${entry.cooldownReason || '429'})`,
        });
        continue;
      }
      eligible.push(entry);
    }

    return {eligible, skipped};
  }

  private putModelInCooldown(entry: ModelRegistryEntry, retryAfterMs?: number, reason?: string): void {
    const currentMs = this.now();
    entry.consecutiveRateLimits += 1;
    const expCooldown = Math.min(
      this.maxCooldownMs,
      this.defaultCooldownMs * Math.pow(2, Math.max(0, entry.consecutiveRateLimits - 1)),
    );
    const durationMs = retryAfterMs
      ? Math.min(Math.max(retryAfterMs, 1000), this.maxCooldownMs)
      : expCooldown;
    entry.cooldownUntil = currentMs + durationMs;
    entry.cooldownReason = reason || '429 Quota/Rate limit';
  }

  private recordModelError(entry: ModelRegistryEntry, classified: ClassifiedRouterError): void {
    const snapshot: ModelErrorSnapshot = {
      code: classified.classification.toUpperCase(),
      ...(classified.status !== undefined ? {status: classified.status} : {}),
      message: classified.safeMessage,
      at: new Date(this.now()).toISOString(),
    };
    entry.lastError = snapshot;
    entry.quota.failuresObserved += 1;
    if (classified.classification === 'rate_limit') {
      entry.quota.rateLimitsObserved += 1;
    }
  }

  private computeJitteredDelay(attempt: number): number {
    const exp = Math.min(this.maxBackoffMs, this.baseBackoffMs * Math.pow(2, attempt));
    const jitterFactor = 0.75 + Math.min(1, Math.max(0, this.jitter())) * 0.5;
    return Math.round(exp * jitterFactor);
  }

  async execute<T>(req: ExecuteRouteRequest<T>): Promise<ExecuteRouteResult<T>> {
    const metric = this.ensureFeatureMetric(req.feature);

    if (req.dedupKey) {
      const existing = this.inFlightDedup.get(req.dedupKey);
      if (existing) {
        metric.dedupHits += 1;
        const shared = (await existing) as ExecuteRouteResult<T>;
        return {...shared, deduplicated: true};
      }
    }

    const activeCount = this.activeConcurrencyByFeature.get(req.feature) ?? 0;
    if (activeCount >= this.maxConcurrentPerFeature) {
      throw new AllModelsUnavailableError({
        message: `Too many concurrent ${req.feature} requests in flight. Please wait a moment and try again.`,
        code: 'CONCURRENCY_LIMIT',
        status: 429,
        retryAfter: '2s',
        attemptedModels: [],
        lastAttemptedModel: 'none',
        classification: 'rate_limit',
      });
    }

    metric.requests += 1;
    this.activeConcurrencyByFeature.set(req.feature, activeCount + 1);

    const runPromise = (async (): Promise<ExecuteRouteResult<T>> => {
      try {
        const {eligible, skipped} = this.selectCandidateModels({
          feature: req.feature,
          requiredEndpointType: req.requiredEndpointType ?? 'interactions',
          requiredInputModalities: req.requiredInputModalities,
          requiredOutputModalities: req.requiredOutputModalities,
        });

        if (eligible.length === 0) {
          metric.failures += 1;
          const allCooling = skipped.some((s) => s.reason.includes('Cooling down'));
          const anyModalityMismatch =
            !allCooling &&
            skipped.length > 0 &&
            skipped.every((s) => s.reason.includes('modality') || s.reason.includes('Incompatible') || s.reason.includes('Endpoint'));

          const maxRemainingSec = this.getShortestRemainingCooldownSec(FEATURE_ROUTING_CHAINS[req.feature] ?? []);
          throw new AllModelsUnavailableError({
            message: anyModalityMismatch
              ? `No enabled model supports the requested modalities for ${req.feature}.`
              : allCooling
                ? `All compatible AI models for ${req.feature} are temporarily cooling down after rate limits.${maxRemainingSec ? ` Try again in ~${maxRemainingSec}s.` : ''}`
                : `No enabled AI models are available for ${req.feature}.`,
            code: anyModalityMismatch ? 'UNSUPPORTED_MODALITY' : allCooling ? 'QUOTA_EXHAUSTED' : 'MODEL_UNAVAILABLE',
            status: anyModalityMismatch ? 400 : 429,
            ...(maxRemainingSec ? {retryAfter: `${maxRemainingSec}s`} : {}),
            attemptedModels: [],
            lastAttemptedModel: FEATURE_ROUTING_CHAINS[req.feature]?.[0] || 'none',
            classification: anyModalityMismatch ? 'unsupported_modality' : 'rate_limit',
          });
        }

        const candidates = eligible.slice(0, this.maxModelHops);
        const attemptedModels: string[] = [];
        let totalAttempts = 0;
        let lastClassified: ClassifiedRouterError | null = null;
        let lastModelId = candidates[0].id;

        for (let idx = 0; idx < candidates.length; idx++) {
          const entry = candidates[idx];
          attemptedModels.push(entry.id);
          lastModelId = entry.id;

          if (idx > 0 && lastClassified) {
            metric.fallbacksTriggered += 1;
            this.fallbackHistory.push({
              at: new Date(this.now()).toISOString(),
              feature: req.feature,
              fromModel: candidates[idx - 1].id,
              toModel: entry.id,
              reason: lastClassified.classification,
              status: lastClassified.status,
            });
            if (this.fallbackHistory.length > 100) {
              this.fallbackHistory.shift();
            }
          }

          for (let retry = 0; retry <= this.maxTransientRetriesPerModel; retry++) {
            totalAttempts += 1;
            entry.quota.requestsObserved += 1;
            if (req.estimatedInputTokens && req.estimatedInputTokens > 0) {
              entry.quota.estimatedTokensUsed += req.estimatedInputTokens;
            }

            try {
              const result = await req.invoke(entry.id, entry);
              entry.quota.successesObserved += 1;
              entry.consecutiveRateLimits = 0;
              entry.cooldownUntil = null;
              entry.cooldownReason = null;
              metric.successes += 1;
              metric.lastModelUsed = entry.id;
              return {
                result,
                modelUsed: entry.id,
                attempts: totalAttempts,
                fallbackUsed: idx > 0,
                deduplicated: false,
                attemptedModels,
              };
            } catch (err) {
              const classified = classifyRouterError(err, this.now());
              lastClassified = classified;
              this.recordModelError(entry, classified);

              // Fail fast on auth, invalid request, or unsupported modality — NO cross-model retry!
              if (!classified.shouldFailover && !classified.shouldRetrySameModel) {
                metric.failures += 1;
                throw new AllModelsUnavailableError({
                  message: classified.safeMessage,
                  code:
                    classified.classification === 'auth_error'
                      ? 'INVALID_API_KEY'
                      : classified.classification === 'unsupported_modality'
                        ? 'UNSUPPORTED_MODALITY'
                        : 'INVALID_REQUEST',
                  status: classified.status ?? 400,
                  attemptedModels,
                  lastAttemptedModel: entry.id,
                  classification: classified.classification,
                });
              }

              // Rate limit (429): put model in cooldown immediately and fail over without waiting
              if (classified.classification === 'rate_limit') {
                this.putModelInCooldown(
                  entry,
                  classified.retryAfterMs,
                  classified.retryAfterLabel
                    ? `429 Retry-After ${classified.retryAfterLabel}`
                    : '429 Rate/Quota limit',
                );
                break;
              }

              // Model not found (404): mark cooldown and fail over
              if (classified.classification === 'model_not_found') {
                this.putModelInCooldown(entry, this.maxCooldownMs, '404 Model unavailable');
                break;
              }

              // Transient 503/504: retry same model with exponential backoff + jitter up to maxTransientRetriesPerModel
              if (classified.shouldRetrySameModel && retry < this.maxTransientRetriesPerModel) {
                await this.sleep(this.computeJitteredDelay(retry));
                continue;
              }

              // Transient retries exhausted on this model -> cooldown briefly and fail over to next candidate
              this.putModelInCooldown(entry, Math.min(15_000, this.defaultCooldownMs), 'Transient 503/504');
              break;
            }
          }
        }

        metric.failures += 1;
        const retryAfter = lastClassified?.retryAfterLabel;
        const status = lastClassified?.classification === 'rate_limit' ? 429 : (lastClassified?.status ?? 503);
        const code =
          lastClassified?.classification === 'rate_limit'
            ? 'QUOTA_EXHAUSTED'
            : lastClassified?.classification === 'model_not_found'
              ? 'MODEL_UNAVAILABLE'
              : 'UPSTREAM_ERROR';

        throw new AllModelsUnavailableError({
          message:
            lastClassified?.classification === 'rate_limit'
              ? `All compatible AI models for ${req.feature} are temporarily rate-limited or out of quota.${retryAfter ? ` Try again in about ${retryAfter}.` : ' Please retry shortly.'}`
              : lastClassified?.safeMessage || `All compatible AI models for ${req.feature} are currently unavailable.`,
          code,
          status,
          ...(retryAfter ? {retryAfter} : {}),
          attemptedModels,
          lastAttemptedModel: lastModelId,
          classification: lastClassified?.classification ?? 'transient_unavailable',
        });
      } finally {
        const cur = this.activeConcurrencyByFeature.get(req.feature) ?? 1;
        if (cur <= 1) {
          this.activeConcurrencyByFeature.delete(req.feature);
        } else {
          this.activeConcurrencyByFeature.set(req.feature, cur - 1);
        }
      }
    })();

    if (req.dedupKey) {
      this.inFlightDedup.set(req.dedupKey, runPromise as Promise<ExecuteRouteResult<unknown>>);
      try {
        return await runPromise;
      } finally {
        this.inFlightDedup.delete(req.dedupKey);
      }
    }

    return await runPromise;
  }

  /**
   * Plan or negotiate Live Audio routing while enforcing protocol compatibility
   * (e.g., live_connect vs live_interactions) and preserving spoken output on transcription fallback.
   */
  planLiveAudioRoute(options?: {
    preferredEndpointType?: ApiEndpointType;
    requireAudioOutput?: boolean;
  }): LiveAudioPlanResult {
    const endpointPref = options?.preferredEndpointType ?? 'live_connect';
    const chain = FEATURE_ROUTING_CHAINS.live_audio;
    const {eligible, skipped} = this.selectCandidateModels({
      feature: 'live_audio',
      requiredEndpointType: endpointPref,
    });

    if (eligible.length === 0) {
      throw new AllModelsUnavailableError({
        message: 'No compatible Live Audio or Live Transcription models are currently available.',
        code: 'MODEL_UNAVAILABLE',
        status: 503,
        attemptedModels: [],
        lastAttemptedModel: chain[0] || 'gemini-live-1',
        classification: 'model_not_found',
      });
    }

    const speechCapable = eligible.find((m) => m.outputModalities.includes('audio_pcm24k'));
    if (speechCapable) {
      return {
        selectedModel: speechCapable.id,
        endpointType: speechCapable.endpointType,
        mode: 'speech_to_speech',
        preserveSpeechOutput: true,
        speechOutputMode: 'native_model_audio',
        skippedModels: skipped,
        fallbackChain: eligible.map((m) => m.id),
      };
    }

    // Degrade cleanly to streaming live transcription while preserving speech output via client TTS
    const transcribeFallback = eligible.find((m) => m.outputModalities.includes('transcript'));
    if (!transcribeFallback) {
      throw new AllModelsUnavailableError({
        message: 'No speech-to-speech or live-transcription model available.',
        code: 'UNSUPPORTED_MODALITY',
        status: 400,
        attemptedModels: [],
        lastAttemptedModel: chain[0] || 'gemini-live-1',
        classification: 'unsupported_modality',
      });
    }

    return {
      selectedModel: transcribeFallback.id,
      endpointType: transcribeFallback.endpointType,
      mode: 'transcription_only',
      preserveSpeechOutput: true,
      speechOutputMode: 'client_tts_fallback',
      skippedModels: skipped,
      fallbackChain: eligible.map((m) => m.id),
    };
  }

  markModelRateLimited(modelId: string, retryAfterMs?: number, reason?: string): void {
    const entry = this.registry.get(modelId);
    if (!entry) return;
    entry.quota.rateLimitsObserved += 1;
    entry.quota.failuresObserved += 1;
    this.putModelInCooldown(entry, retryAfterMs, reason);
  }

  getModelEntry(modelId: string): ModelRegistryEntry | undefined {
    this.refreshCooldowns();
    return this.registry.get(modelId);
  }

  private getShortestRemainingCooldownSec(modelIds: string[]): number | undefined {
    const currentMs = this.now();
    let best: number | undefined;
    for (const id of modelIds) {
      const e = this.registry.get(id);
      if (e?.enabled && e.cooldownUntil !== null && e.cooldownUntil > currentMs) {
        const sec = Math.max(1, Math.ceil((e.cooldownUntil - currentMs) / 1000));
        if (best === undefined || sec < best) best = sec;
      }
    }
    return best;
  }

  getMonitoringSnapshot() {
    this.refreshCooldowns();
    const currentMs = this.now();

    const models = Array.from(this.registry.values()).map((m) => ({
      id: m.id,
      displayName: m.displayName,
      provider: m.provider,
      endpointType: m.endpointType,
      enabled: m.enabled,
      disabledReason: m.disabledReason ?? null,
      featureCapabilities: m.featureCapabilities,
      inputModalities: m.inputModalities,
      outputModalities: m.outputModalities,
      priority: m.priority,
      cooldownActive: m.cooldownUntil !== null && m.cooldownUntil > currentMs,
      cooldownRemainingSec:
        m.cooldownUntil !== null && m.cooldownUntil > currentMs
          ? Math.ceil((m.cooldownUntil - currentMs) / 1000)
          : 0,
      cooldownReason: m.cooldownReason,
      lastError: m.lastError,
      quota: {
        ...m.quota,
      },
    }));

    const features: Record<string, FeatureUsageMetrics> = {};
    for (const [k, v] of this.featureMetrics.entries()) {
      features[k] = {...v};
    }

    return {
      generatedAt: new Date(currentMs).toISOString(),
      privacyNote:
        'Aggregate operational metrics only. No API keys, private images, audio recordings, or user transcripts are logged.',
      quotaNote:
        'Model capabilities and Free Tier rejections reflect verified API probes; remaining quota consumption is tracked as observed estimates.',
      routingChains: FEATURE_ROUTING_CHAINS,
      models,
      features,
      recentFallbacks: [...this.fallbackHistory],
    };
  }
}
