export type CameraFacingMode = 'environment' | 'user';
export type CameraPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported' | 'insecure';

export type CameraErrorCode =
  | 'INSECURE_CONTEXT'
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'IN_USE'
  | 'OVERCONSTRAINED'
  | 'NO_LIVE_TRACK'
  | 'PLAYBACK_FAILED'
  | 'BLACK_PREVIEW'
  | 'UNKNOWN';

export interface CameraStreamDiagnostics {
  trackCount: number;
  liveTrackCount: number;
  trackLabel: string;
  facingMode: string | null;
  readyState: string;
  enabled: boolean;
  muted: boolean;
  videoWidth: number;
  videoHeight: number;
}

export interface CameraInitResult {
  ok: true;
  stream: MediaStream;
  usedFallbackConstraint: boolean;
  diagnostics: Partial<CameraStreamDiagnostics>;
}

export interface CameraInitError {
  ok: false;
  code: CameraErrorCode;
  messageEn: string;
  messageHi: string;
}

export interface VideoAttachResult {
  ok: boolean;
  code?: 'NO_VIDEO_ELEMENT' | 'PLAYBACK_FAILED' | 'BLACK_PREVIEW';
  videoWidth: number;
  videoHeight: number;
  readyState: number;
  errorMessage?: string;
}

export interface MediaDevicesLike {
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  enumerateDevices?: () => Promise<Array<{kind: string}>>;
}

export function buildCameraConstraintSequence(
  preferredFacing: CameraFacingMode = 'environment',
): MediaStreamConstraints[] {
  return [
    {
      video: {
        facingMode: {ideal: preferredFacing},
        width: {ideal: 1280},
        height: {ideal: 720},
      },
      audio: false,
    },
    {
      video: {
        facingMode: preferredFacing,
      },
      audio: false,
    },
    {
      video: true,
      audio: false,
    },
  ];
}

export function classifyCameraError(err: unknown): {
  code: CameraErrorCode;
  messageEn: string;
  messageHi: string;
} {
  const name = err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      code: 'PERMISSION_DENIED',
      messageEn:
        'Camera permission was denied. Allow camera access in your browser site settings and tap Retry Camera.',
      messageHi:
        'कैमरा अनुमति अस्वीकार की गई है। कृपया ब्राउज़र सेटिंग्स में कैमरा अनुमति दें और फिर से प्रयास करें।',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'NOT_FOUND',
      messageEn: 'No camera was found on this device. Connect a camera or switch to another device.',
      messageHi: 'इस डिवाइस पर कोई कैमरा नहीं मिला। कृपया कैमरा कनेक्ट करें।',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'IN_USE',
      messageEn:
        'Your camera is currently in use by another app or browser tab. Close the other app and tap Retry Camera.',
      messageHi:
        'कैमरा किसी अन्य ऐप या टैब में उपयोग हो रहा है। उसे बंद करके फिर से प्रयास करें।',
    };
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return {
      code: 'OVERCONSTRAINED',
      messageEn: 'The requested camera mode is not supported on this device.',
      messageHi: 'यह कैमरा मोड इस डिवाइस पर उपलब्ध नहीं है।',
    };
  }
  if (name === 'SecurityError') {
    return {
      code: 'INSECURE_CONTEXT',
      messageEn: 'Camera access requires a secure HTTPS or localhost connection.',
      messageHi: 'कैमरा उपयोग के लिए सुरक्षित HTTPS या localhost कनेक्शन आवश्यक है।',
    };
  }
  return {
    code: 'UNKNOWN',
    messageEn: 'Unable to start the camera. Check your device permissions and tap Retry Camera.',
    messageHi: 'कैमरा शुरू नहीं हो सका। कृपया अनुमति जाँचें और फिर से प्रयास करें।',
  };
}

export async function queryCameraPermission(
  permissions?: {query: (desc: {name: PermissionName}) => Promise<PermissionStatus>},
): Promise<CameraPermissionState> {
  if (!permissions?.query) return 'prompt';
  try {
    const result = await permissions.query({name: 'camera' as PermissionName});
    if (result.state === 'granted' || result.state === 'denied' || result.state === 'prompt') {
      return result.state;
    }
    return 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function detectMultipleCameras(
  mediaDevices?: MediaDevicesLike | null,
  isCoarsePointer = false,
): Promise<boolean> {
  if (!mediaDevices?.enumerateDevices) return isCoarsePointer;
  try {
    const devices = await mediaDevices.enumerateDevices();
    const videoInputs = devices.filter((d) => d.kind === 'videoinput');
    return videoInputs.length > 1 || Boolean(isCoarsePointer && videoInputs.length > 0);
  } catch {
    return isCoarsePointer;
  }
}

/**
 * Stops every track on a MediaStream and detaches any bound HTMLVideoElement.
 */
export function stopMediaStream(
  stream: MediaStream | null | undefined,
  video?: HTMLVideoElement | null,
): void {
  if (stream) {
    for (const track of stream.getTracks()) {
      track.onended = null;
      track.onmute = null;
      track.onunmute = null;
      try {
        track.stop();
      } catch {
        // Ignore track stop failures during teardown
      }
    }
  }
  if (video && video.srcObject) {
    try {
      video.pause();
    } catch {
      // Ignore pause errors
    }
    video.srcObject = null;
  }
}

/**
 * Requests a video-only MediaStream using a progressive constraint fallback chain.
 * Microphone is intentionally NOT requested here so permissions remain independent.
 */
export async function requestCameraStream(options: {
  preferredFacing?: CameraFacingMode;
  isSecureContext?: boolean;
  mediaDevices?: MediaDevicesLike | null;
}): Promise<CameraInitResult | CameraInitError> {
  const isSecure =
    options.isSecureContext ?? (typeof window !== 'undefined' ? window.isSecureContext : true);
  if (!isSecure) {
    return {
      ok: false,
      code: 'INSECURE_CONTEXT',
      messageEn: 'Live camera requires a secure HTTPS or localhost connection.',
      messageHi: 'लाइव कैमरा के लिए सुरक्षित HTTPS या localhost कनेक्शन आवश्यक है।',
    };
  }

  const mediaDevices =
    options.mediaDevices ??
    (typeof navigator !== 'undefined' ? (navigator.mediaDevices as MediaDevicesLike | undefined) : null);

  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
    return {
      ok: false,
      code: 'UNSUPPORTED',
      messageEn: 'Camera access is not supported in this browser.',
      messageHi: 'इस ब्राउज़र में कैमरा उपलब्ध नहीं है।',
    };
  }

  const constraintsList = buildCameraConstraintSequence(options.preferredFacing ?? 'environment');
  let lastError: unknown = null;

  for (let i = 0; i < constraintsList.length; i++) {
    try {
      const stream = await mediaDevices.getUserMedia(constraintsList[i]);
      const videoTracks = stream.getVideoTracks();
      if (videoTracks.length === 0) {
        stopMediaStream(stream);
        return {
          ok: false,
          code: 'NO_LIVE_TRACK',
          messageEn: 'Camera opened without a video track. Please retry or switch cameras.',
          messageHi: 'कैमरा वीडियो ट्रैक के बिना खुला। कृपया फिर से प्रयास करें।',
        };
      }

      for (const track of videoTracks) {
        if (!track.enabled) {
          track.enabled = true;
        }
      }

      const primary = videoTracks[0];
      if (primary.readyState === 'ended') {
        stopMediaStream(stream);
        return {
          ok: false,
          code: 'NO_LIVE_TRACK',
          messageEn: 'Camera track ended immediately. Close other camera apps and retry.',
          messageHi: 'कैमरा ट्रैक तुरंत बंद हो गया। अन्य कैमरा ऐप बंद करके फिर से प्रयास करें।',
        };
      }

      const settings = typeof primary.getSettings === 'function' ? primary.getSettings() : {};
      return {
        ok: true,
        stream,
        usedFallbackConstraint: i > 0,
        diagnostics: {
          trackCount: videoTracks.length,
          liveTrackCount: videoTracks.filter((t) => t.readyState === 'live').length,
          trackLabel: primary.label || 'Camera',
          facingMode: typeof settings.facingMode === 'string' ? settings.facingMode : null,
          readyState: primary.readyState,
          enabled: primary.enabled,
          muted: Boolean(primary.muted),
          videoWidth: typeof settings.width === 'number' ? settings.width : 0,
          videoHeight: typeof settings.height === 'number' ? settings.height : 0,
        },
      };
    } catch (err) {
      lastError = err;
      const errName = err instanceof Error ? err.name : '';
      const canRetryConstraint =
        errName === 'OverconstrainedError' || errName === 'ConstraintNotSatisfiedError';
      if (!canRetryConstraint && i < constraintsList.length - 1) {
        // Also allow fallback from ideal/facingMode failure to plain { video: true } on quirky webcams
        if (i === 0 && errName === 'NotFoundError') {
          continue;
        }
        break;
      }
    }
  }

  const classified = classifyCameraError(lastError);
  return {
    ok: false,
    ...classified,
  };
}

/**
 * Safely binds a MediaStream to an HTMLVideoElement, waits for metadata/canplay,
 * calls video.play(), and confirms non-zero decoded dimensions so black screens are caught.
 */
export async function attachStreamToVideo(
  video: HTMLVideoElement | null,
  stream: MediaStream,
  options?: {timeoutMs?: number},
): Promise<VideoAttachResult> {
  if (!video) {
    return {
      ok: false,
      code: 'NO_VIDEO_ELEMENT',
      videoWidth: 0,
      videoHeight: 0,
      readyState: 0,
      errorMessage: 'Camera preview element is not mounted.',
    };
  }

  const timeoutMs = Math.max(400, options?.timeoutMs ?? 3500);

  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute?.('playsinline', 'true');
  video.setAttribute?.('muted', 'true');

  if (video.srcObject !== stream) {
    video.srcObject = stream;
  }

  for (const track of stream.getVideoTracks()) {
    if (!track.enabled) track.enabled = true;
  }

  if (video.readyState < 1 || video.videoWidth === 0) {
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        video.removeEventListener('loadedmetadata', onReady);
        video.removeEventListener('canplay', onReady);
        video.removeEventListener('playing', onReady);
        resolve();
      };
      const onReady = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          finish();
        }
      };
      const timer = globalThis.setTimeout(finish, timeoutMs);
      video.addEventListener('loadedmetadata', onReady);
      video.addEventListener('canplay', onReady);
      video.addEventListener('playing', onReady);
    });
  }

  try {
    const playPromise = video.play();
    if (playPromise && typeof playPromise.then === 'function') {
      await playPromise;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Video playback was blocked.';
    return {
      ok: false,
      code: 'PLAYBACK_FAILED',
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      readyState: video.readyState,
      errorMessage: msg,
    };
  }

  // Give the decoder one brief animation frame window after play() if dimensions are still 0
  if (video.videoWidth === 0 || video.videoHeight === 0) {
    await new Promise<void>((resolve) => {
      let checks = 0;
      const poll = () => {
        checks += 1;
        if ((video.videoWidth > 0 && video.videoHeight > 0) || checks >= 8) {
          resolve();
          return;
        }
        globalThis.setTimeout(poll, 80);
      };
      globalThis.setTimeout(poll, 60);
    });
  }

  if (video.videoWidth === 0 || video.videoHeight === 0) {
    return {
      ok: false,
      code: 'BLACK_PREVIEW',
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      readyState: video.readyState,
      errorMessage: 'Camera connected but did not deliver video frames.',
    };
  }

  return {
    ok: true,
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    readyState: video.readyState,
  };
}
