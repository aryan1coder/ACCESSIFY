import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import type {Server} from 'node:http';
import type {GoogleGenAI} from '@google/genai';
import {createApiApp} from '../server.ts';
import {
  createDefaultModelRegistry,
  FEATURE_ROUTING_CHAINS,
} from '../server/ai/modelRegistry.ts';
import {
  AllModelsUnavailableError,
  ModelRouter,
  redactSensitiveRouterText,
} from '../server/ai/modelRouter.ts';

function createDeterministicClock(startMs = 1_760_000_000_000) {
  let nowMs = startMs;
  return {
    now: () => nowMs,
    advance: (deltaMs: number) => {
      nowMs += deltaMs;
    },
  };
}

// Valid 1x1 PNG base64 for HTTP integration tests
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('Feature-wise Multi-Model AI Router', () => {
  it('1. routes Vision and Text features to their distinct verified primaries', async () => {
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      sleep: async () => {},
      jitter: () => 0.5,
    });

    const visionCalls: string[] = [];
    const visionResult = await router.execute({
      feature: 'live_scene',
      requiredInputModalities: ['image', 'text'],
      requiredOutputModalities: ['text'],
      estimatedInputTokens: 400,
      invoke: async (modelId) => {
        visionCalls.push(modelId);
        return {summary: 'Desk with laptop'};
      },
    });
    assert.equal(visionResult.modelUsed, 'gemini-3.8-flash');
    assert.equal(visionResult.fallbackUsed, false);
    assert.deepEqual(visionCalls, ['gemini-3.8-flash']);

    const textCalls: string[] = [];
    const textResult = await router.execute({
      feature: 'text_qa',
      requiredInputModalities: ['text'],
      requiredOutputModalities: ['text'],
      estimatedInputTokens: 120,
      invoke: async (modelId) => {
        textCalls.push(modelId);
        return {answer: 'Plain answer'};
      },
    });
    assert.equal(textResult.modelUsed, 'gemini-3.5-flash-lite');
    assert.equal(textResult.fallbackUsed, false);
    assert.deepEqual(textCalls, ['gemini-3.5-flash-lite']);

    // Verify disabled models from Section E are excluded from default selection
    const snap = router.getMonitoringSnapshot();
    const neon = snap.models.find((m) => m.id === 'gemini-4-neon');
    const helium = snap.models.find((m) => m.id === 'gemini-helium');
    assert.equal(neon?.enabled, false);
    assert.equal(helium?.enabled, false);
  });

  it('2. fails over immediately on 429 rate-limit with Retry-After cooldown and preserves routing chain', async () => {
    const clock = createDeterministicClock();
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      now: clock.now,
      sleep: async () => {},
      jitter: () => 0.5,
    });

    const attempted: string[] = [];
    const res = await router.execute({
      feature: 'image_understanding',
      requiredInputModalities: ['image', 'text'],
      invoke: async (modelId) => {
        attempted.push(modelId);
        if (modelId === 'gemini-3.8-flash') {
          const err = new Error('RESOURCE_EXHAUSTED: retryDelay: "45s"');
          Object.assign(err, {status: 429, headers: {'retry-after': '45'}});
          throw err;
        }
        return 'Analyzed via fallback';
      },
    });

    assert.equal(res.modelUsed, 'gemini-3.6-flash');
    assert.equal(res.fallbackUsed, true);
    assert.deepEqual(attempted, ['gemini-3.8-flash', 'gemini-3.6-flash']);

    const primaryEntry = router.getModelEntry('gemini-3.8-flash');
    assert.ok(primaryEntry?.cooldownUntil && primaryEntry.cooldownUntil >= clock.now() + 44_000);
    assert.equal(primaryEntry?.quota.rateLimitsObserved, 1);

    // Subsequent call within cooldown skips gemini-3.8-flash directly to gemini-3.6-flash
    const secondAttempted: string[] = [];
    const second = await router.execute({
      feature: 'find_object',
      requiredInputModalities: ['image', 'text'],
      invoke: async (modelId) => {
        secondAttempted.push(modelId);
        return 'Found via 3.6';
      },
    });
    assert.equal(second.modelUsed, 'gemini-3.6-flash');
    assert.deepEqual(secondAttempted, ['gemini-3.6-flash']);
  });

  it('3. retries 503 with exponential backoff + jitter and fails over if still unavailable', async () => {
    const sleepCalls: number[] = [];
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      maxTransientRetriesPerModel: 1,
      baseBackoffMs: 200,
      sleep: async (ms) => {
        sleepCalls.push(ms);
      },
      jitter: () => 0.5, // factor = 0.75 + 0.25 = 1.0
    });

    const calls: string[] = [];
    const out = await router.execute({
      feature: 'whats_changed',
      requiredInputModalities: ['image', 'text'],
      invoke: async (modelId) => {
        calls.push(modelId);
        if (modelId === 'gemini-3.8-flash') {
          const err = new Error('503 Service Unavailable');
          Object.assign(err, {status: 503});
          throw err;
        }
        return 'Compared via 3.6';
      },
    });

    assert.equal(out.modelUsed, 'gemini-3.6-flash');
    assert.equal(out.fallbackUsed, true);
    // 2 calls on 3.8-flash (initial + 1 backoff retry) then 1 call on 3.6-flash
    assert.deepEqual(calls, ['gemini-3.8-flash', 'gemini-3.8-flash', 'gemini-3.6-flash']);
    assert.deepEqual(sleepCalls, [200]);
  });

  it('4. fails fast on 400 INVALID_REQUEST with zero fallback hops', async () => {
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      sleep: async () => {},
    });

    const calls: string[] = [];
    await assert.rejects(
      () =>
        router.execute({
          feature: 'document_explanation',
          requiredInputModalities: ['pdf', 'text'],
          invoke: async (modelId) => {
            calls.push(modelId);
            const err = new Error('INVALID_ARGUMENT: malformed image payload');
            Object.assign(err, {status: 400});
            throw err;
          },
        }),
      (err: unknown) =>
        err instanceof AllModelsUnavailableError &&
        err.code === 'INVALID_REQUEST' &&
        err.status === 400,
    );

    assert.deepEqual(calls, ['gemini-3.8-flash']);
  });

  it('5. fails fast on 401/403 authentication failure without retrying fallback models', async () => {
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      sleep: async () => {},
    });

    const calls: string[] = [];
    await assert.rejects(
      () =>
        router.execute({
          feature: 'assistant_general',
          requiredInputModalities: ['text'],
          invoke: async (modelId) => {
            calls.push(modelId);
            const err = new Error('API_KEY_INVALID: API key not valid for AIzaSyFakeKeyValue1234567890');
            Object.assign(err, {status: 403});
            throw err;
          },
        }),
      (err: unknown) => {
        assert.ok(err instanceof AllModelsUnavailableError);
        assert.equal(err.code, 'INVALID_API_KEY');
        assert.equal(err.status, 403);
        assert.ok(!err.message.includes('AIzaSyFakeKey'));
        return true;
      },
    );

    assert.deepEqual(calls, ['gemini-3.5-flash-lite']);
  });

  it('6. enforces modality & capability matching and rejects unsupported modalities cleanly', async () => {
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      sleep: async () => {},
    });

    let invokeCount = 0;
    await assert.rejects(
      () =>
        router.execute({
          feature: 'live_scene',
          requiredInputModalities: ['audio_file'],
          invoke: async () => {
            invokeCount += 1;
            return 'should not run';
          },
        }),
      (err: unknown) =>
        err instanceof AllModelsUnavailableError &&
        err.code === 'UNSUPPORTED_MODALITY' &&
        err.status === 400,
    );
    assert.equal(invokeCount, 0);
  });

  it('7. reports graceful exhaustion error when every compatible model hits 429', async () => {
    const clock = createDeterministicClock();
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      now: clock.now,
      sleep: async () => {},
    });

    const calls: string[] = [];
    await assert.rejects(
      () =>
        router.execute({
          feature: 'live_scene',
          requiredInputModalities: ['image', 'text'],
          invoke: async (modelId) => {
            calls.push(modelId);
            const err = new Error('Rate limit reached. Please retry in 25s');
            Object.assign(err, {status: 429});
            throw err;
          },
        }),
      (err: unknown) =>
        err instanceof AllModelsUnavailableError &&
        err.code === 'QUOTA_EXHAUSTED' &&
        err.status === 429 &&
        err.retryAfter === '25s' &&
        err.attemptedModels.length === 3,
    );

    assert.deepEqual(calls, FEATURE_ROUTING_CHAINS.live_scene);
  });

  it('8. deduplicates concurrent identical requests via dedupKey and enforces concurrency caps', async () => {
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      maxConcurrentPerFeature: 2,
      sleep: async () => {},
    });

    let upstreamCalls = 0;
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const p1 = router.execute({
      feature: 'live_scene',
      dedupKey: 'live_scene:same-frame',
      requiredInputModalities: ['image', 'text'],
      invoke: async () => {
        upstreamCalls += 1;
        await gate;
        return {summary: 'Shared result'};
      },
    });

    const p2 = router.execute({
      feature: 'live_scene',
      dedupKey: 'live_scene:same-frame',
      requiredInputModalities: ['image', 'text'],
      invoke: async () => {
        upstreamCalls += 1;
        return {summary: 'Should be coalesced'};
      },
    });

    releaseFirst();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(upstreamCalls, 1);
    assert.equal(r1.deduplicated, false);
    assert.equal(r2.deduplicated, true);
    assert.deepEqual(r2.result, {summary: 'Shared result'});

    const metrics = router.getMonitoringSnapshot().features.live_scene;
    assert.equal(metrics.dedupHits, 1);
  });

  it('9. plans Live Audio speech-to-speech primary and degrades cleanly to Live Transcription with client TTS preserved', () => {
    const clock = createDeterministicClock();
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      now: clock.now,
    });

    const primaryPlan = router.planLiveAudioRoute();
    assert.equal(primaryPlan.selectedModel, 'gemini-live-1');
    assert.equal(primaryPlan.mode, 'speech_to_speech');
    assert.equal(primaryPlan.preserveSpeechOutput, true);
    assert.equal(primaryPlan.speechOutputMode, 'native_model_audio');
    // gemini-live-duplex-1 MUST be skipped because its protocol is live_interactions, not live_connect
    assert.ok(primaryPlan.skippedModels.some((m) => m.id === 'gemini-live-duplex-1'));
    // prerecorded gemini-transcribe-1 MUST NEVER appear in live fallback chains
    assert.ok(!primaryPlan.fallbackChain.includes('gemini-transcribe-1'));

    // Now simulate rate limit on gemini-live-1
    router.markModelRateLimited('gemini-live-1', 60_000, '429 Live session limit');
    const degradedPlan = router.planLiveAudioRoute();
    assert.equal(degradedPlan.selectedModel, 'gemini-transcribe-live-1');
    assert.equal(degradedPlan.mode, 'transcription_only');
    assert.equal(degradedPlan.preserveSpeechOutput, true);
    assert.equal(degradedPlan.speechOutputMode, 'client_tts_fallback');
    assert.ok(degradedPlan.skippedModels.some((m) => m.id === 'gemini-live-1'));
    assert.ok(degradedPlan.skippedModels.some((m) => m.id === 'gemini-live-duplex-1'));
  });

  it('10. automatically restores primary model once cooldown window expires', async () => {
    const clock = createDeterministicClock();
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      defaultCooldownMs: 30_000,
      now: clock.now,
      sleep: async () => {},
    });

    // Put primary into a 30s cooldown
    await router.execute({
      feature: 'live_scene',
      requiredInputModalities: ['image', 'text'],
      invoke: async (modelId) => {
        if (modelId === 'gemini-3.8-flash') {
          const err = new Error('429 Limit');
          Object.assign(err, {status: 429});
          throw err;
        }
        return 'from-fallback';
      },
    });

    assert.equal(router.getModelEntry('gemini-3.8-flash')?.cooldownUntil, clock.now() + 30_000);

    // Advance 10s -> still on fallback
    clock.advance(10_000);
    const mid = await router.execute({
      feature: 'live_scene',
      requiredInputModalities: ['image', 'text'],
      invoke: async (modelId) => modelId,
    });
    assert.equal(mid.modelUsed, 'gemini-3.6-flash');

    // Advance past 30s total -> primary recovers!
    clock.advance(25_000);
    const recovered = await router.execute({
      feature: 'live_scene',
      requiredInputModalities: ['image', 'text'],
      invoke: async (modelId) => modelId,
    });
    assert.equal(recovered.modelUsed, 'gemini-3.8-flash');
    assert.equal(router.getModelEntry('gemini-3.8-flash')?.cooldownUntil, null);
  });

  it('11. wires Express endpoints cleanly, exposes sanitized /api/admin/ai-usage & /api/live-audio/plan, and propagates Retry-After', async () => {
    const clock = createDeterministicClock();
    const router = new ModelRouter({
      registry: createDefaultModelRegistry(),
      now: clock.now,
      sleep: async () => {},
      jitter: () => 0.5,
    });

    const recordedCalls: Array<{model: string; promptHasText: boolean}> = [];
    const fakeAi = {
      interactions: {
        create: async (params: {model: string; input: unknown}) => {
          recordedCalls.push({model: params.model, promptHasText: Boolean(params.input)});
          if (params.model === 'gemini-3.8-flash') {
            const err = new Error(
              'Quota hit with AIzaSySecretValueThatMustBeRedacted and data:image/png;base64,SECRETDATA; retry in 20s',
            );
            Object.assign(err, {status: 429, headers: {'retry-after': '20'}});
            throw err;
          }
          if (params.model === 'gemini-3.6-flash') {
            return {
              output_text: JSON.stringify({
                summary: 'Laptop on a desk.',
                hasMeaningfulChange: true,
                confidence: 'high',
                objects: [{name: 'laptop', position: 'center', confidence: 'high'}],
                newObservations: ['laptop visible'],
                textDetected: '',
                visibilityNote: '',
                shouldSpeak: true,
              }),
            };
          }
          // Text route via gemini-3.5-flash-lite
          return {
            output_text: JSON.stringify({
              summary: 'User greeted assistant.',
              keyPoints: ['Point 1'],
              actionItems: [],
              topics: ['greeting'],
            }),
          };
        },
      },
    } as unknown as GoogleGenAI;

    const app = createApiApp({
      router,
      aiClientFactory: () => fakeAi,
    });

    let server!: Server;
    let baseUrl = '';
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    try {
      // A. Vision endpoint hits 3.8 -> 429 -> fails over to 3.6
      const sceneRes = await fetch(`${baseUrl}/api/live-scene`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          imageBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
          mimeType: 'image/png',
        }),
      });
      assert.equal(sceneRes.status, 200);
      const sceneBody = (await sceneRes.json()) as {summary: string};
      assert.equal(sceneBody.summary, 'Laptop on a desk.');

      // B. Text endpoint routes directly to gemini-3.5-flash-lite
      const sumRes = await fetch(`${baseUrl}/api/summarize-conversation`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          transcript: [{speaker: 'Speaker 1', text: 'Private spoken phrase should never leak to admin metrics.'}],
        }),
      });
      assert.equal(sumRes.status, 200);
      assert.ok(recordedCalls.some((c) => c.model === 'gemini-3.5-flash-lite'));

      // C. Live audio planning route
      const livePlanRes = await fetch(`${baseUrl}/api/live-audio/plan`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({}),
      });
      assert.equal(livePlanRes.status, 200);
      const livePlan = (await livePlanRes.json()) as {selectedModel: string; preserveSpeechOutput: boolean};
      assert.equal(livePlan.selectedModel, 'gemini-live-1');
      assert.equal(livePlan.preserveSpeechOutput, true);

      // D. Admin monitoring endpoint contains operational metrics and ZERO secrets or private prompts/images
      const adminRes = await fetch(`${baseUrl}/api/admin/ai-usage`);
      assert.equal(adminRes.status, 200);
      const adminRaw = await adminRes.text();
      assert.ok(!adminRaw.includes('AIzaSySecretValue'));
      assert.ok(!adminRaw.includes('SECRETDATA'));
      assert.ok(!adminRaw.includes('Private spoken phrase'));
      assert.ok(!adminRaw.includes(TINY_PNG_BASE64));

      const adminJson = JSON.parse(adminRaw) as {
        features: Record<string, {requests: number; successes: number; fallbacksTriggered: number}>;
        recentFallbacks: Array<{fromModel: string; toModel: string; reason: string}>;
      };
      assert.equal(adminJson.features.live_scene.fallbacksTriggered, 1);
      assert.equal(adminJson.features.conversation_summary.successes, 1);
      assert.equal(adminJson.recentFallbacks[0].fromModel, 'gemini-3.8-flash');
      assert.equal(adminJson.recentFallbacks[0].toModel, 'gemini-3.6-flash');

      // Sanitization helper sanity check
      const redacted = redactSensitiveRouterText('key=AIzaSy1234567890abcdefghij&url=https://example.com?key=abc');
      assert.ok(!redacted.includes('AIzaSy1234567890'));
      assert.ok(!redacted.includes('example.com'));
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
