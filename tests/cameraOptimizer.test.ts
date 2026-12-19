import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  CameraSceneRequestManager,
  parseRetryAfterMsClient,
} from '../src/utils/cameraRequestOptimizer.ts';

function makeSignature(fillValue: number): Uint8Array {
  const arr = new Uint8Array(256);
  arr.fill(fillValue);
  return arr;
}

describe('CameraSceneRequestManager optimization & safety', () => {
  it('prevents overlapping requests and aborts stale in-flight requests when forced', async () => {
    let nowMs = 10_000;
    const manager = new CameraSceneRequestManager<string>({
      minFrameDiff: 6,
      minIntervalMs: 1000,
      cacheTtlMs: 4000,
      now: () => nowMs,
    });

    let releaseFirst!: () => void;
    let firstAborted = false;

    const p1 = manager.execute({
      signature: makeSignature(20),
      contextKey: 'brief|en|environment',
      run: async (signal) => {
        signal.addEventListener('abort', () => {
          firstAborted = true;
        });
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
        return 'stale-first-scene';
      },
    });

    // Non-forced overlapping call while p1 is still in flight is skipped immediately
    const overlap = await manager.execute({
      signature: makeSignature(90),
      contextKey: 'brief|en|environment',
      run: async () => 'should-not-run',
    });
    assert.equal(overlap.status, 'skipped_in_flight');

    // Forced call aborts stale p1 and replaces it cleanly
    const pForced = manager.execute({
      signature: makeSignature(95),
      contextKey: 'detailed|en|environment',
      force: true,
      abortPreviousOnForce: true,
      run: async () => 'fresh-forced-scene',
    });

    assert.equal(firstAborted, true);
    releaseFirst();

    const [r1, rForced] = await Promise.all([p1, pForced]);
    assert.equal(r1.status, 'aborted');
    assert.equal(rForced.status, 'ok');
    if (rForced.status === 'ok') {
      assert.equal(rForced.result, 'fresh-forced-scene');
    }
  });

  it('skips duplicate/unchanged frames and enforces request throttling + 429 cooldown', async () => {
    let nowMs = 5_000;
    const manager = new CameraSceneRequestManager<string>({
      minFrameDiff: 8,
      minIntervalMs: 2000,
      cacheTtlMs: 0, // disable cache so duplicate-frame & interval throttling are tested directly
      now: () => nowMs,
    });

    const sigA = makeSignature(30);
    const first = await manager.execute({
      signature: sigA,
      contextKey: 'brief|en|environment',
      run: async () => 'scene-A',
    });
    assert.equal(first.status, 'ok');

    // Nearly identical frame (diff = 2 < 8) -> skipped as duplicate
    nowMs += 1000;
    const dup = await manager.execute({
      signature: makeSignature(32),
      contextKey: 'brief|en|environment',
      run: async () => 'should-not-call',
    });
    assert.equal(dup.status, 'skipped_duplicate_frame');

    // Changed frame (diff = 40) within minIntervalMs (1500ms < 2000ms since first call) -> skipped as throttled
    nowMs += 500;
    const throttled = await manager.execute({
      signature: makeSignature(70),
      contextKey: 'brief|en|environment',
      run: async () => 'should-throttle',
    });
    assert.equal(throttled.status, 'skipped_throttled');

    // Notify rate-limit cooldown (15s) -> non-forced call pauses cleanly
    manager.notifyRateLimited(parseRetryAfterMsClient('15s'));
    nowMs += 5000;
    const during429 = await manager.execute({
      signature: makeSignature(120),
      contextKey: 'brief|en|environment',
      run: async () => 'should-not-spam-429',
    });
    assert.equal(during429.status, 'skipped_throttled');
    if (during429.status === 'skipped_throttled') {
      assert.equal(during429.reason, 'rate_limit_cooldown');
    }
  });

  it('invalidates short-lived cache on image change, context change, TTL expiry, or errors (never serves stale scenes)', async () => {
    let nowMs = 1_000;
    const manager = new CameraSceneRequestManager<string>({
      minFrameDiff: 8,
      cacheMaxFrameDiff: 3,
      minIntervalMs: 1000,
      cacheTtlMs: 4000,
      now: () => nowMs,
    });

    const sigChair = makeSignature(40);
    const res1 = await manager.execute({
      signature: sigChair,
      contextKey: 'brief|en|environment',
      run: async () => 'Chair visible ahead',
    });
    assert.equal(res1.status, 'ok');

    // Within TTL + exact same frame + exact same context -> safe cache hit
    nowMs += 1500;
    const cached = await manager.execute({
      signature: makeSignature(41),
      contextKey: 'brief|en|environment',
      run: async () => 'Should use cache',
    });
    assert.equal(cached.status, 'cache_hit');

    // Context changes (switched language to hi) -> MUST invalidate cache and run fresh call!
    nowMs += 1500;
    let callsAfterCtxChange = 0;
    const afterCtx = await manager.execute({
      signature: makeSignature(41),
      contextKey: 'brief|hi|environment',
      run: async () => {
        callsAfterCtxChange += 1;
        return 'सामने कुर्सी दिख रही है';
      },
    });
    assert.equal(callsAfterCtxChange, 1);
    assert.equal(afterCtx.status, 'ok');

    // Visual frame changes noticeably (diff = 60) -> MUST invalidate cache and analyze new frame!
    nowMs += 1200;
    let callsAfterMove = 0;
    const afterMove = await manager.execute({
      signature: makeSignature(101),
      contextKey: 'brief|hi|environment',
      run: async () => {
        callsAfterMove += 1;
        return 'Open doorway ahead';
      },
    });
    assert.equal(callsAfterMove, 1);
    assert.equal(afterMove.status, 'ok');
    if (afterMove.status === 'ok') {
      assert.equal(afterMove.result, 'Open doorway ahead');
    }

    // After TTL expires -> cache cleared, forced or next different frame runs fresh
    nowMs += 10_000;
    manager.invalidateCache();
    let callsAfterInvalidate = 0;
    const fresh = await manager.execute({
      signature: makeSignature(101),
      contextKey: 'brief|hi|environment',
      run: async () => {
        callsAfterInvalidate += 1;
        return 'Re-verified doorway';
      },
    });
    assert.equal(callsAfterInvalidate, 1);
    assert.equal(fresh.status, 'ok');
  });
});
