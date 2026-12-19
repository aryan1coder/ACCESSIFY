export type FeatureKey =
  | 'live_scene'
  | 'image_understanding'
  | 'document_explanation'
  | 'find_object'
  | 'whats_changed'
  | 'text_qa'
  | 'conversation_summary'
  | 'bilingual_simplification'
  | 'assistant_general'
  | 'live_audio'
  | 'live_transcription'
  | 'decision_eval';

export type InputModality = 'text' | 'image' | 'pdf' | 'audio_pcm16k' | 'audio_file' | 'video_frames';
export type OutputModality = 'text' | 'json' | 'audio_pcm24k' | 'transcript' | 'image_gen' | 'music' | 'world_stream' | 'decision';
export type ApiEndpointType =
  | 'interactions'
  | 'live_connect'
  | 'live_interactions'
  | 'decisions'
  | 'media_interactions'
  | 'audio_interactions';

export type QuotaSource = 'api_verified' | 'observed_estimate';

export interface ModelQuotaInfo {
  source: QuotaSource;
  verifiedAccessible: boolean;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
  limitNote: string;
  requestsObserved: number;
  successesObserved: number;
  failuresObserved: number;
  rateLimitsObserved: number;
  estimatedTokensUsed: number;
  verifiedAt?: string;
}

export interface ModelErrorSnapshot {
  code: string;
  status?: number;
  message: string;
  at: string;
}

export interface ModelRegistryEntry {
  id: string;
  displayName: string;
  provider: 'google-gemini';
  apiVersion: 'v1' | 'v1beta';
  endpointType: ApiEndpointType;
  featureCapabilities: FeatureKey[];
  inputModalities: InputModality[];
  outputModalities: OutputModality[];
  priority: number;
  enabled: boolean;
  disabledReason?: string;
  cooldownUntil: number | null;
  cooldownReason: string | null;
  consecutiveRateLimits: number;
  lastError: ModelErrorSnapshot | null;
  quota: ModelQuotaInfo;
}

export const VISION_FEATURES: ReadonlySet<FeatureKey> = new Set([
  'live_scene',
  'image_understanding',
  'document_explanation',
  'find_object',
  'whats_changed',
]);

export const TEXT_FEATURES: ReadonlySet<FeatureKey> = new Set([
  'text_qa',
  'conversation_summary',
  'bilingual_simplification',
  'assistant_general',
]);

export const LIVE_AUDIO_FEATURES: ReadonlySet<FeatureKey> = new Set([
  'live_audio',
  'live_transcription',
]);

export const FEATURE_ROUTING_CHAINS: Record<FeatureKey, string[]> = {
  // Vision Routing: gemini-3.8-flash -> gemini-3.6-flash -> gemini-3.5-flash-lite
  live_scene: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
  image_understanding: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
  document_explanation: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
  find_object: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
  whats_changed: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],

  // Text Routing: gemini-3.5-flash-lite -> gemini-3.8-flash -> (gemini-4-neon only if verified & enabled)
  text_qa: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-neon'],
  conversation_summary: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-neon'],
  bilingual_simplification: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-neon'],
  assistant_general: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-neon'],

  // Live Audio Routing: gemini-live-1 -> (gemini-live-duplex-1 if live_interactions supported) -> gemini-transcribe-live-1
  live_audio: ['gemini-live-1', 'gemini-live-duplex-1', 'gemini-transcribe-live-1'],
  live_transcription: ['gemini-transcribe-live-1', 'gemini-live-1'],

  // Optional Decision Helper (never used to select another AI model)
  decision_eval: ['gemini-decision-2'],
};

const AUDIT_VERIFIED_AT = '2026-12-19T11:06:00Z';

export function createDefaultModelRegistry(options?: {
  enableNeonVerified?: boolean;
  enableDuplexLiveInteractions?: boolean;
  enableDecisionApi?: boolean;
}): Map<string, ModelRegistryEntry> {
  const enableNeon = options?.enableNeonVerified === true;
  const enableDuplex = options?.enableDuplexLiveInteractions === true;
  const enableDecision = options?.enableDecisionApi === true;

  const entries: ModelRegistryEntry[] = [
    {
      id: 'gemini-3.8-flash',
      displayName: 'Gemini 3.8 Flash',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'interactions',
      featureCapabilities: [
        'live_scene',
        'image_understanding',
        'document_explanation',
        'find_object',
        'whats_changed',
        'text_qa',
        'conversation_summary',
        'bilingual_simplification',
        'assistant_general',
      ],
      inputModalities: ['text', 'image', 'pdf'],
      outputModalities: ['text', 'json'],
      priority: 1,
      enabled: true,
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: true,
        inputTokenLimit: 1_048_576,
        outputTokenLimit: 65_536,
        limitNote:
          'Verified via models.get() and Interactions API text + vision probes; runtime remaining quota tracked via observed estimates and HTTP 429 Retry-After headers.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-3.6-flash',
      displayName: 'Gemini 3.6 Flash',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'interactions',
      featureCapabilities: [
        'live_scene',
        'image_understanding',
        'document_explanation',
        'find_object',
        'whats_changed',
      ],
      inputModalities: ['text', 'image', 'pdf'],
      outputModalities: ['text', 'json'],
      priority: 2,
      enabled: true,
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: true,
        inputTokenLimit: 1_048_576,
        outputTokenLimit: 65_536,
        limitNote:
          'Verified via models.get() and Interactions API text + vision probes; runtime remaining quota tracked via observed estimates.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-3.5-flash-lite',
      displayName: 'Gemini 3.5 Flash Lite',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'interactions',
      featureCapabilities: [
        'text_qa',
        'conversation_summary',
        'bilingual_simplification',
        'assistant_general',
        'live_scene',
        'image_understanding',
        'document_explanation',
        'find_object',
        'whats_changed',
      ],
      inputModalities: ['text', 'image', 'pdf'],
      outputModalities: ['text', 'json'],
      priority: 1,
      enabled: true,
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: true,
        inputTokenLimit: 1_048_576,
        outputTokenLimit: 65_536,
        limitNote:
          'Verified via models.get(), Interactions API text + vision probes, and live production /api/health.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-4-neon',
      displayName: 'Gemini 4 Neon',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'interactions',
      featureCapabilities: [
        'text_qa',
        'conversation_summary',
        'bilingual_simplification',
        'assistant_general',
      ],
      inputModalities: ['text'],
      outputModalities: ['text', 'json'],
      priority: 3,
      enabled: enableNeon,
      disabledReason: enableNeon
        ? undefined
        : 'Verification check returned HTTP 429 (limit: 0 input tokens per minute on Free Tier for this project API key). Kept disabled per routing policy.',
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: enableNeon
        ? null
        : {
            code: 'QUOTA_ZERO',
            status: 429,
            message: 'Rate limit exceeded for model gemini-4-neon (limit: 0 input tokens per minute on Free Tier).',
            at: AUDIT_VERIFIED_AT,
          },
      quota: {
        source: 'api_verified',
        verifiedAccessible: enableNeon,
        inputTokenLimit: 1_048_576,
        outputTokenLimit: 65_536,
        limitNote: enableNeon
          ? 'Explicitly enabled after verification.'
          : 'Verified 0 TPM Free Tier quota on this project API key; disabled until billing/quota is available.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-live-1',
      displayName: 'Gemini Live 1',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'live_connect',
      featureCapabilities: ['live_audio', 'live_transcription'],
      inputModalities: ['audio_pcm16k', 'video_frames', 'text'],
      outputModalities: ['audio_pcm24k', 'transcript'],
      priority: 1,
      enabled: true,
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: true,
        inputTokenLimit: 131_072,
        outputTokenLimit: 65_536,
        limitNote: 'Verified bidirectional live.connect(Modality.AUDIO) handshake on v1beta.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-live-duplex-1',
      displayName: 'Gemini Live Duplex 1',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'live_interactions',
      featureCapabilities: ['live_audio'],
      inputModalities: ['audio_pcm16k', 'video_frames', 'text'],
      outputModalities: ['audio_pcm24k', 'transcript'],
      priority: 2,
      enabled: enableDuplex,
      disabledReason: enableDuplex
        ? undefined
        : 'Live WebSocket BidiGenerateContent rejected with 1007: "This model only supports Interactions API." Incompatible with live.connect fallback.',
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: enableDuplex
        ? null
        : {
            code: 'PROTOCOL_INCOMPATIBLE',
            status: 1007,
            message: 'BidiGenerateContent closed with code 1007: This model only supports Interactions API.',
            at: AUDIT_VERIFIED_AT,
          },
      quota: {
        source: 'api_verified',
        verifiedAccessible: false,
        inputTokenLimit: 1_048_576,
        outputTokenLimit: 65_536,
        limitNote: 'Requires Live Interactions API (interactions.connect), not standard live.connect.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-transcribe-live-1',
      displayName: 'Gemini Transcribe Live 1',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'live_connect',
      featureCapabilities: ['live_audio', 'live_transcription'],
      inputModalities: ['audio_pcm16k'],
      outputModalities: ['transcript'],
      priority: 3,
      enabled: true,
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: true,
        inputTokenLimit: 32_768,
        outputTokenLimit: 8_192,
        limitNote:
          'Verified live.connect(Modality.TEXT) bidiGenerateContent handshake on v1beta; transcription-only (client TTS preserves spoken output).',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-decision-2',
      displayName: 'Gemini Decision 2',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'decisions',
      featureCapabilities: ['decision_eval'],
      inputModalities: ['text', 'image', 'pdf'],
      outputModalities: ['decision'],
      priority: 1,
      enabled: enableDecision,
      disabledReason: enableDecision
        ? undefined
        : 'Optional Decisions API helper (requires @google/genai >= 3.2.0 or v1beta REST createDecision). Never used for model selection.',
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: false,
        inputTokenLimit: 262_144,
        outputTokenLimit: 1,
        limitNote: 'Verified createDecision action on v1beta; @google/genai 2.32.0 SDK does not expose ai.decisions.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },

    // Explicitly Disabled Models per Section E
    {
      id: 'gemini-helium',
      displayName: 'Gemini Helium',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'interactions',
      featureCapabilities: [],
      inputModalities: ['text', 'image'],
      outputModalities: ['text', 'json'],
      priority: 99,
      enabled: false,
      disabledReason: 'Disabled per policy: quota exhausted on primary workload.',
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'observed_estimate',
        verifiedAccessible: false,
        inputTokenLimit: 1_048_576,
        outputTokenLimit: 65_536,
        limitNote: 'Disabled: treated as quota exhausted per routing policy.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'lyria-4',
      displayName: 'Lyria 4',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'media_interactions',
      featureCapabilities: [],
      inputModalities: ['text', 'image'],
      outputModalities: ['music'],
      priority: 99,
      enabled: false,
      disabledReason: 'Disabled: music generation model — not a text or vision fallback.',
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: false,
        inputTokenLimit: null,
        outputTokenLimit: null,
        limitNote: 'Music-only modality; excluded from accessibility routing.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-nano-banana-3',
      displayName: 'Nano Banana 3',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'media_interactions',
      featureCapabilities: [],
      inputModalities: ['text', 'image'],
      outputModalities: ['image_gen'],
      priority: 99,
      enabled: false,
      disabledReason: 'Disabled: image generation model — not a general vision fallback.',
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: false,
        inputTokenLimit: null,
        outputTokenLimit: null,
        limitNote: 'Image-generation modality; excluded from accessibility routing.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'genie-4',
      displayName: 'Genie 4',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'live_interactions',
      featureCapabilities: [],
      inputModalities: ['text'],
      outputModalities: ['world_stream'],
      priority: 99,
      enabled: false,
      disabledReason: 'Disabled: interactive world model — not a general assistant fallback.',
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: false,
        inputTokenLimit: null,
        outputTokenLimit: null,
        limitNote: 'Interactive world-stream model; excluded from accessibility routing.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
    {
      id: 'gemini-transcribe-1',
      displayName: 'Gemini Transcribe 1',
      provider: 'google-gemini',
      apiVersion: 'v1beta',
      endpointType: 'audio_interactions',
      featureCapabilities: [],
      inputModalities: ['audio_file'],
      outputModalities: ['transcript'],
      priority: 99,
      enabled: false,
      disabledReason: 'Disabled: prerecorded audio model — must not replace live-streaming audio models.',
      cooldownUntil: null,
      cooldownReason: null,
      consecutiveRateLimits: 0,
      lastError: null,
      quota: {
        source: 'api_verified',
        verifiedAccessible: false,
        inputTokenLimit: null,
        outputTokenLimit: null,
        limitNote: 'Static/prerecorded transcription only; excluded from live audio chain.',
        requestsObserved: 0,
        successesObserved: 0,
        failuresObserved: 0,
        rateLimitsObserved: 0,
        estimatedTokensUsed: 0,
        verifiedAt: AUDIT_VERIFIED_AT,
      },
    },
  ];

  const map = new Map<string, ModelRegistryEntry>();
  for (const entry of entries) {
    map.set(entry.id, entry);
  }
  return map;
}
