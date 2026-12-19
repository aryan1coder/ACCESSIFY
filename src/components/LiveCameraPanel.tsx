import {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  RefreshCw,
  ScanEye,
  ShieldCheck,
  SwitchCamera,
} from 'lucide-react';
import {StatusBanner} from './GlassUI';
import {captureCompressedFrame, estimateDataUrlBytes} from '../utils/visionHelpers';

export type CameraPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported' | 'insecure';
export type FacingMode = 'environment' | 'user';

export interface CapturedFrame {
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

interface LiveCameraPanelProps {
  analyzing: boolean;
  capturedFrame: CapturedFrame | null;
  onCaptureFrame: (frame: CapturedFrame) => void;
  onRetake: () => void;
  onAnalyzeCaptured: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  onSpeak?: (text: string) => void;
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_CAPTURE_DIMENSION = 1600;

export function LiveCameraPanel({
  analyzing,
  capturedFrame,
  onCaptureFrame,
  onRetake,
  onAnalyzeCaptured,
  onNotify,
  onSpeak,
}: LiveCameraPanelProps) {
  const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;
  const hasMediaDevices =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

  const [permissionState, setPermissionState] = useState<CameraPermissionState>(() => {
    if (!isSecure) return 'insecure';
    if (!hasMediaDevices) return 'unsupported';
    return 'prompt';
  });
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active'>('idle');
  const [facingMode, setFacingMode] = useState<FacingMode>('environment');
  const [canSwitchCamera, setCanSwitchCamera] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(pointer: coarse)').matches;
  });
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);
  const onNotifyRef = useRef(onNotify);
  const onSpeakRef = useRef(onSpeak);

  useEffect(() => {
    onNotifyRef.current = onNotify;
    onSpeakRef.current = onSpeak;
  }, [onNotify, onSpeak]);

  const speakFeedback = useCallback((message: string) => {
    onSpeakRef.current?.(message);
  }, []);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.onended = null;
        try {
          track.stop();
        } catch {
          // Ignore individual track stop errors
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (mountedRef.current) {
      setCameraStatus('idle');
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!hasMediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === 'videoinput');
      const isTouch =
        typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
      if (mountedRef.current) {
        setCanSwitchCamera(videoInputs.length > 1 || Boolean(isTouch && videoInputs.length > 0));
      }
    } catch {
      // Ignore device enumeration errors
    }
  }, [hasMediaDevices]);

  // Monitor permission status passively without starting the camera
  useEffect(() => {
    mountedRef.current = true;
    void refreshDevices();

    let permStatus: PermissionStatus | null = null;
    const checkPermission = async () => {
      if (!isSecure || !hasMediaDevices || !navigator.permissions?.query) return;
      try {
        permStatus = await navigator.permissions.query({name: 'camera' as PermissionName});
        if (!mountedRef.current) return;
        if (
          permStatus.state === 'granted' ||
          permStatus.state === 'denied' ||
          permStatus.state === 'prompt'
        ) {
          setPermissionState(permStatus.state);
        }
        permStatus.onchange = () => {
          if (!mountedRef.current || !permStatus) return;
          if (
            permStatus.state === 'granted' ||
            permStatus.state === 'denied' ||
            permStatus.state === 'prompt'
          ) {
            setPermissionState(permStatus.state);
          }
        };
      } catch {
        // Browsers such as Safari/Firefox may not support querying 'camera' permission
      }
    };

    void checkPermission();

    return () => {
      mountedRef.current = false;
      if (permStatus) {
        permStatus.onchange = null;
      }
      stopTracks();
    };
  }, [hasMediaDevices, isSecure, refreshDevices, stopTracks]);

  // Keep video element synced whenever stream is active and captured preview is not hiding it
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream || cameraStatus !== 'active') return;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }
    void video.play().catch(() => {
      // Autoplay with muted+playsInline may still reject if interrupted
    });
  }, [cameraStatus, capturedFrame]);

  const startCamera = useCallback(
    async (requestedFacing: FacingMode = facingMode) => {
      if (!isSecure) {
        const msg = 'Live camera requires a secure HTTPS or localhost connection.';
        setPermissionState('insecure');
        setCameraError(msg);
        onNotifyRef.current(msg, 'error');
        return;
      }
      if (!hasMediaDevices) {
        const msg = 'Camera access is not supported by this browser.';
        setPermissionState('unsupported');
        setCameraError(msg);
        onNotifyRef.current(msg, 'error');
        return;
      }
      if (startingRef.current) return;

      startingRef.current = true;
      setCameraError(null);
      stopTracks();
      setCameraStatus('starting');

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: {ideal: requestedFacing},
              width: {ideal: 1280},
              height: {ideal: 720},
            },
            audio: false,
          });
        } catch (firstErr) {
          const name = firstErr instanceof Error ? firstErr.name : '';
          if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
            stream = await navigator.mediaDevices.getUserMedia({video: true, audio: false});
          } else {
            throw firstErr;
          }
        }

        if (!mountedRef.current) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        for (const track of stream.getVideoTracks()) {
          track.onended = () => {
            if (mountedRef.current && streamRef.current === stream) {
              stopTracks();
              onNotifyRef.current('Camera disconnected.', 'info');
              speakFeedback('Camera disconnected.');
            }
          };
        }

        setPermissionState('granted');
        setCameraStatus('active');
        void refreshDevices();
        const label = requestedFacing === 'environment' ? 'rear' : 'front';
        onNotifyRef.current(
          `Camera active (${label} view). Select Capture Photo when ready.`,
          'success',
        );
        speakFeedback('Camera started.');
      } catch (err) {
        stopTracks();
        const errName = err instanceof Error ? err.name : '';
        let msg = 'Could not access the camera. Please check your device settings and try again.';

        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setPermissionState('denied');
          msg =
            'Camera permission was denied. Allow camera access in your browser site settings, then select Start Camera again.';
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          msg = 'No camera was found on this device. Connect a webcam or switch to Upload Image.';
        } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          msg =
            'Your camera is currently in use by another application or browser tab. Close the other app and try again.';
        } else if (errName === 'SecurityError') {
          setPermissionState('insecure');
          msg = 'Camera access is blocked because this page is not running in a secure context.';
        }

        setCameraError(msg);
        onNotifyRef.current(msg, 'error');
        speakFeedback('Unable to start camera.');
      } finally {
        startingRef.current = false;
      }
    },
    [facingMode, hasMediaDevices, isSecure, refreshDevices, speakFeedback, stopTracks],
  );

  const handleStopCamera = () => {
    stopTracks();
    setCameraError(null);
    onNotifyRef.current('Camera stopped.');
    speakFeedback('Camera stopped.');
  };

  const handleSwitchCamera = async () => {
    const nextFacing: FacingMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (cameraStatus === 'active') {
      await startCamera(nextFacing);
    } else {
      const label = nextFacing === 'environment' ? 'rear' : 'front';
      onNotifyRef.current(`Switched preferred camera to ${label}.`);
      speakFeedback(`Switched to ${label} camera.`);
    }
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || cameraStatus !== 'active') {
      onNotifyRef.current('Start the camera before capturing a photo.', 'error');
      return;
    }

    if (!video.videoWidth || !video.videoHeight || video.readyState < 2) {
      onNotifyRef.current('Camera video is still warming up. Please wait a moment and try again.', 'error');
      return;
    }

    let captured = captureCompressedFrame(video, {
      maxDimension: MAX_CAPTURE_DIMENSION,
      quality: 0.88,
    });

    if (captured && captured.byteSize > 6 * 1024 * 1024) {
      captured = captureCompressedFrame(video, {
        maxDimension: 1280,
        quality: 0.72,
      });
    }

    const bytes = captured ? estimateDataUrlBytes(captured.dataUrl) : 0;
    if (!captured || bytes === 0 || bytes > MAX_IMAGE_BYTES) {
      const msg = 'Captured photo is empty or exceeds the 8 MB limit. Please try again.';
      setCameraError(msg);
      onNotifyRef.current(msg, 'error');
      return;
    }

    setCameraError(null);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    onCaptureFrame({
      fileName: `camera-photo-${timestamp}.jpg`,
      mimeType: 'image/jpeg',
      dataUrl: captured.dataUrl,
    });
    onNotifyRef.current(
      'Photo captured. Review the preview and select Analyze Photo when ready.',
      'success',
    );
    speakFeedback('Photo captured. Ready to analyze.');
  };

  const handleRetakeClick = () => {
    onRetake();
    if (cameraStatus === 'idle' && isSecure && hasMediaDevices) {
      void startCamera(facingMode);
    }
  };

  const permissionLabel =
    permissionState === 'granted'
      ? 'Permission granted'
      : permissionState === 'denied'
        ? 'Permission blocked'
        : permissionState === 'insecure'
          ? 'HTTPS required'
          : permissionState === 'unsupported'
            ? 'Browser unsupported'
            : 'Requested on start';

  const statusText =
    cameraStatus === 'active'
      ? `Camera Active (${facingMode === 'environment' ? 'Rear' : 'Front'})`
      : cameraStatus === 'starting'
        ? 'Starting camera…'
        : capturedFrame
          ? 'Photo captured'
          : 'Camera off';

  return (
    <div className="space-y-4">
      {/* Status & Permission Summary */}
      <div
        role="status"
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5 text-xs"
      >
        <div className="flex items-center gap-2 font-semibold text-[var(--ink)]">
          {cameraStatus === 'active' ? (
            <Camera className="h-4 w-4 text-[var(--success)]" aria-hidden="true" />
          ) : (
            <CameraOff className="h-4 w-4 text-[var(--ink-muted)]" aria-hidden="true" />
          )}
          <span>{statusText}</span>
        </div>
        <span className="text-[var(--ink-muted)]">
          <span className="sr-only">Camera permission status: </span>
          {permissionLabel}
        </span>
      </div>

      {/* Unsupported or Insecure Context Warning */}
      {(permissionState === 'insecure' || permissionState === 'unsupported') && (
        <StatusBanner
          tone="warning"
          title={
            permissionState === 'insecure'
              ? 'Secure connection required for camera'
              : 'Camera API unavailable in this browser'
          }
        >
          {permissionState === 'insecure'
            ? 'Open ACCESSIFY over HTTPS or localhost to use your device camera, or switch to Upload Image.'
            : 'This browser does not support camera access. Use Chrome, Edge, or Safari, or switch to Upload Image.'}
        </StatusBanner>
      )}

      {/* Denied Permission Guidance */}
      {permissionState === 'denied' && !cameraError && (
        <StatusBanner tone="warning" title="Camera permission blocked">
          Allow camera access in your browser site settings, then select Start Camera to try again.
        </StatusBanner>
      )}

      {/* Camera Error Banner */}
      {cameraError && (
        <StatusBanner tone="error" title="Camera issue">
          {cameraError}
        </StatusBanner>
      )}

      {/* Preview Stage */}
      <div className="hc-border relative overflow-hidden rounded-[20px] border border-white/15 bg-navy-stage aspect-[4/3] w-full flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          aria-label="Live camera preview"
          className={`h-full w-full object-cover ${
            cameraStatus === 'active' && !capturedFrame ? 'block' : 'hidden'
          }`}
        />

        {cameraStatus === 'active' && !capturedFrame && (
          <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/70 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
            <Camera className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>Active · {facingMode === 'environment' ? 'Rear' : 'Front'}</span>
          </div>
        )}

        {capturedFrame && (
          <img
            src={capturedFrame.dataUrl}
            alt="Captured camera photo ready for analysis"
            className="h-full w-full object-contain bg-navy-stage"
          />
        )}

        {cameraStatus !== 'active' && !capturedFrame && (
          <div className="flex flex-col items-center justify-center p-6 text-center text-white">
            {cameraStatus === 'starting' ? (
              <>
                <Loader2 className="h-9 w-9 animate-spin text-indigo-300" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold">Requesting camera access…</p>
                <p className="mt-1 text-xs text-slate-300">
                  Accept your browser&apos;s camera prompt when asked.
                </p>
              </>
            ) : (
              <>
                <Camera className="h-10 w-10 text-indigo-300" aria-hidden="true" />
                <p className="mt-3 font-display text-base font-semibold">Camera preview is off</p>
                <p className="mt-1.5 max-w-xs text-xs text-slate-300 leading-relaxed">
                  Select Start Camera below to preview locally, capture a photo, and choose when to
                  submit it for AI analysis.
                </p>
              </>
            )}
          </div>
        )}
      </div>

      {/* Camera Action Controls */}
      {capturedFrame ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={onAnalyzeCaptured}
              disabled={analyzing}
              className="glass-btn-primary inline-flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-[16px] px-4 py-2.5 text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing Photo…</span>
                </>
              ) : (
                <>
                  <ScanEye className="h-4 w-4" aria-hidden="true" />
                  <span>Analyze Photo</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleRetakeClick}
              disabled={analyzing}
              className="glass-btn-secondary inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] px-4 py-2.5 text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retake</span>
            </button>
          </div>

          {cameraStatus === 'active' && (
            <button
              type="button"
              onClick={handleStopCamera}
              disabled={analyzing}
              aria-pressed={cameraStatus === 'active'}
              className="glass-btn-secondary flex w-full min-h-[44px] items-center justify-center gap-2 rounded-[14px] px-3 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <CameraOff className="h-4 w-4" aria-hidden="true" />
              <span>Stop Camera</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          {cameraStatus !== 'active' ? (
            <button
              type="button"
              onClick={() => void startCamera(facingMode)}
              aria-pressed={false}
              disabled={
                cameraStatus === 'starting' ||
                permissionState === 'insecure' ||
                permissionState === 'unsupported'
              }
              className="glass-btn-primary inline-flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-[16px] px-4 py-2.5 text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
            >
              {cameraStatus === 'starting' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Starting…</span>
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>Start Camera</span>
                </>
              )}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleCapturePhoto}
                disabled={analyzing}
                className="glass-btn-primary inline-flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-[16px] px-4 py-2.5 text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Capture Photo</span>
              </button>
              <button
                type="button"
                onClick={handleStopCamera}
                aria-pressed={true}
                className="glass-btn-secondary inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] px-4 py-2.5 text-sm font-semibold whitespace-nowrap"
              >
                <CameraOff className="h-4 w-4" aria-hidden="true" />
                <span>Stop Camera</span>
              </button>
            </>
          )}

          {canSwitchCamera && (
            <button
              type="button"
              onClick={() => void handleSwitchCamera()}
              disabled={cameraStatus === 'starting'}
              aria-label={`Switch camera (currently ${facingMode === 'environment' ? 'rear' : 'front'})`}
              className="glass-btn-secondary inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[16px] px-3.5 py-2.5 text-sm font-medium disabled:opacity-50 whitespace-nowrap"
            >
              <SwitchCamera className="h-4 w-4" aria-hidden="true" />
              <span>Switch Camera</span>
            </button>
          )}
        </div>
      )}

      {/* Privacy Notice */}
      <div className="border-t border-[var(--border)] pt-3 flex items-start gap-2 text-xs text-[var(--ink-muted)] leading-relaxed">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-subtle)]" aria-hidden="true" />
        <p>
          <strong className="font-semibold text-[var(--ink)]">Local preview first:</strong> Camera
          access starts only when you select Start Camera. Live video stays on your device until you
          capture a photo and select Analyze Photo.
        </p>
      </div>
    </div>
  );
}
