import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  attachStreamToVideo,
  buildCameraConstraintSequence,
  detectMultipleCameras,
  queryCameraPermission,
  requestCameraStream,
  stopMediaStream,
} from '../src/utils/cameraLifecycle.ts';

function createMockTrack(overrides: Partial<{
  enabled: boolean;
  readyState: MediaStreamTrackState;
  label: string;
  muted: boolean;
  facingMode: string;
  width: number;
  height: number;
}> = {}) {
  let stopped = false;
  const track = {
    kind: 'video',
    enabled: overrides.enabled ?? true,
    readyState: overrides.readyState ?? 'live',
    label: overrides.label ?? 'Mock Camera',
    muted: overrides.muted ?? false,
    onended: null as (() => void) | null,
    onmute: null as (() => void) | null,
    onunmute: null as (() => void) | null,
    stop() {
      stopped = true;
      track.readyState = 'ended';
    },
    getSettings() {
      return {
        facingMode: overrides.facingMode ?? 'environment',
        width: overrides.width ?? 1280,
        height: overrides.height ?? 720,
      };
    },
    get wasStopped() {
      return stopped;
    },
  };
  return track;
}

function createMockStream(tracks: ReturnType<typeof createMockTrack>[]) {
  return {
    getTracks: () => tracks as unknown as MediaStreamTrack[],
    getVideoTracks: () => tracks as unknown as MediaStreamTrack[],
  } as unknown as MediaStream;
}

function createMockVideoElement(options: {
  initialReadyState?: number;
  initialWidth?: number;
  initialHeight?: number;
  onPlay?: (video: Record<string, unknown>) => Promise<void> | void;
} = {}) {
  const listeners = new Map<string, Set<() => void>>();
  let paused = true;

  const video: Record<string, unknown> = {
    muted: false,
    defaultMuted: false,
    playsInline: false,
    autoplay: false,
    srcObject: null,
    readyState: options.initialReadyState ?? 0,
    videoWidth: options.initialWidth ?? 0,
    videoHeight: options.initialHeight ?? 0,
    get paused() {
      return paused;
    },
    setAttribute() {},
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string) {
      for (const fn of listeners.get(type) ?? []) fn();
    },
    pause() {
      paused = true;
    },
    async play() {
      paused = false;
      if (options.onPlay) {
        await options.onPlay(video);
      }
    },
  };

  return video;
}

describe('cameraLifecycle', () => {
  it('builds constraint fallbacks with audio: false on every tier', () => {
    const seq = buildCameraConstraintSequence('environment');
    assert.equal(seq.length, 3);
    for (const c of seq) {
      assert.equal(c.audio, false);
      assert.ok(c.video);
    }
    assert.deepEqual(seq[2], {video: true, audio: false});
  });

  it('requests camera stream cleanly and enables disabled video tracks', async () => {
    const track = createMockTrack({enabled: false, label: 'Rear Camera'});
    const stream = createMockStream([track]);
    const calls: MediaStreamConstraints[] = [];

    const res = await requestCameraStream({
      preferredFacing: 'environment',
      isSecureContext: true,
      mediaDevices: {
        async getUserMedia(constraints) {
          calls.push(constraints);
          return stream;
        },
      },
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.usedFallbackConstraint, false);
      assert.equal(track.enabled, true);
      assert.equal(res.diagnostics.trackLabel, 'Rear Camera');
      assert.equal(calls[0]?.audio, false);
    }
  });

  it('falls back to simpler constraints on OverconstrainedError', async () => {
    const track = createMockTrack();
    const stream = createMockStream([track]);
    let attempt = 0;

    const res = await requestCameraStream({
      preferredFacing: 'environment',
      isSecureContext: true,
      mediaDevices: {
        async getUserMedia() {
          attempt += 1;
          if (attempt < 3) {
            const err = new Error('Overconstrained');
            err.name = 'OverconstrainedError';
            throw err;
          }
          return stream;
        },
      },
    });

    assert.equal(attempt, 3);
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.usedFallbackConstraint, true);
    }
  });

  it('classifies permission denied, missing camera, in-use, insecure context, and unsupported browsers', async () => {
    const denied = await requestCameraStream({
      isSecureContext: true,
      mediaDevices: {
        async getUserMedia() {
          const err = new Error('Permission denied');
          err.name = 'NotAllowedError';
          throw err;
        },
      },
    });
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.code, 'PERMISSION_DENIED');

    const notFound = await requestCameraStream({
      isSecureContext: true,
      mediaDevices: {
        async getUserMedia() {
          const err = new Error('Requested device not found');
          err.name = 'NotFoundError';
          throw err;
        },
      },
    });
    assert.equal(notFound.ok, false);
    if (!notFound.ok) assert.equal(notFound.code, 'NOT_FOUND');

    const inUse = await requestCameraStream({
      isSecureContext: true,
      mediaDevices: {
        async getUserMedia() {
          const err = new Error('Device in use');
          err.name = 'NotReadableError';
          throw err;
        },
      },
    });
    assert.equal(inUse.ok, false);
    if (!inUse.ok) assert.equal(inUse.code, 'IN_USE');

    const insecure = await requestCameraStream({isSecureContext: false, mediaDevices: null});
    assert.equal(insecure.ok, false);
    if (!insecure.ok) assert.equal(insecure.code, 'INSECURE_CONTEXT');

    const unsupported = await requestCameraStream({isSecureContext: true, mediaDevices: null});
    assert.equal(unsupported.ok, false);
    if (!unsupported.ok) assert.equal(unsupported.code, 'UNSUPPORTED');
  });

  it('rejects streams with no video tracks or immediately ended tracks and cleans up', async () => {
    const endedTrack = createMockTrack({readyState: 'ended'});
    const stream = createMockStream([endedTrack]);

    const res = await requestCameraStream({
      isSecureContext: true,
      mediaDevices: {getUserMedia: async () => stream},
    });

    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, 'NO_LIVE_TRACK');
    assert.equal(endedTrack.wasStopped, true);

    const emptyStream = createMockStream([]);
    const emptyRes = await requestCameraStream({
      isSecureContext: true,
      mediaDevices: {getUserMedia: async () => emptyStream},
    });
    assert.equal(emptyRes.ok, false);
    if (!emptyRes.ok) assert.equal(emptyRes.code, 'NO_LIVE_TRACK');
  });

  it('attaches stream to video, awaits metadata, plays muted inline video, and detects black preview or playback failure', async () => {
    const track = createMockTrack();
    const stream = createMockStream([track]);

    // Missing video element
    const missing = await attachStreamToVideo(null, stream);
    assert.equal(missing.ok, false);
    assert.equal(missing.code, 'NO_VIDEO_ELEMENT');

    // Valid playback
    const goodVideo = createMockVideoElement({
      initialReadyState: 2,
      initialWidth: 1280,
      initialHeight: 720,
    });
    const goodRes = await attachStreamToVideo(goodVideo as unknown as HTMLVideoElement, stream);
    assert.equal(goodRes.ok, true);
    assert.equal(goodRes.videoWidth, 1280);
    assert.equal(goodRes.videoHeight, 720);
    assert.equal(goodVideo.muted, true);
    assert.equal(goodVideo.defaultMuted, true);
    assert.equal(goodVideo.playsInline, true);
    assert.equal(goodVideo.srcObject, stream);

    // Playback failure
    const blockedVideo = createMockVideoElement({
      initialReadyState: 2,
      initialWidth: 640,
      initialHeight: 480,
      onPlay: async () => {
        throw new Error('NotAllowedError: play() blocked');
      },
    });
    const blockedRes = await attachStreamToVideo(blockedVideo as unknown as HTMLVideoElement, stream);
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.code, 'PLAYBACK_FAILED');

    // Black preview (play() succeeds, dimensions remain 0x0)
    const blackVideo = createMockVideoElement({
      initialReadyState: 2,
      initialWidth: 0,
      initialHeight: 0,
    });
    const blackRes = await attachStreamToVideo(
      blackVideo as unknown as HTMLVideoElement,
      stream,
      {timeoutMs: 400},
    );
    assert.equal(blackRes.ok, false);
    assert.equal(blackRes.code, 'BLACK_PREVIEW');
  });

  it('stops all media tracks and detaches video element cleanly on exit', () => {
    const track = createMockTrack();
    track.onended = () => {};
    const stream = createMockStream([track]);
    const video = createMockVideoElement({initialReadyState: 2, initialWidth: 640, initialHeight: 480});
    video.srcObject = stream;

    stopMediaStream(stream, video as unknown as HTMLVideoElement);
    assert.equal(track.wasStopped, true);
    assert.equal(track.onended, null);
    assert.equal(video.srcObject, null);
    assert.equal(video.paused, true);
  });

  it('detects multiple cameras and safely queries camera permissions', async () => {
    const twoCams = await detectMultipleCameras({
      async getUserMedia() {
        throw new Error('unused');
      },
      async enumerateDevices() {
        return [{kind: 'audioinput'}, {kind: 'videoinput'}, {kind: 'videoinput'}];
      },
    });
    assert.equal(twoCams, true);

    const oneCam = await detectMultipleCameras({
      async getUserMedia() {
        throw new Error('unused');
      },
      async enumerateDevices() {
        return [{kind: 'videoinput'}];
      },
    });
    assert.equal(oneCam, false);

    const permGranted = await queryCameraPermission({
      async query() {
        return {state: 'granted'} as PermissionStatus;
      },
    });
    assert.equal(permGranted, 'granted');

    const permFallback = await queryCameraPermission(undefined);
    assert.equal(permFallback, 'prompt');
  });
});
