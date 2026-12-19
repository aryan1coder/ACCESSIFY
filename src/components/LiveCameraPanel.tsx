import {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  SwitchCamera,
} from 'lucide-react';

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
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_CAPTURE_DIMENSION = 1600;

function estimateDataUrlBytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return 0;
  const b64 = dataUrl.slice(idx + 1).replace(/\s+/g, '');
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export function LiveCameraPanel({
  analyzing,
  capturedFrame,
  onCaptureFrame,
  onRetake,
  onAnalyzeCaptured,
  onNotify,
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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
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
        if (permStatus.state === 'granted' || permStatus.state === 'denied' || permStatus.state === 'prompt') {
          setPermissionState(permStatus.state);
        }
        permStatus.onchange = () => {
          if (!mountedRef.current || !permStatus) return;
          if (permStatus.state === 'granted' || permStatus.state === 'denied' || permStatus.state === 'prompt') {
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
        onNotify(msg, 'error');
        return;
      }
      if (!hasMediaDevices) {
        const msg = 'Camera access is not supported by this browser.';
        setPermissionState('unsupported');
        setCameraError(msg);
        onNotify(msg, 'error');
        return;
      }
      if (startingRef.current) return;

      startingRef.current = true;
      setCameraError(null);
      setCameraStatus('starting');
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

        // Listen for unexpected camera disconnect
        for (const track of stream.getVideoTracks()) {
          track.onended = () => {
            if (mountedRef.current && streamRef.current === stream) {
              stopTracks();
              onNotify('Camera disconnected.', 'info');
            }
          };
        }

        setPermissionState('granted');
        setCameraStatus('active');
        void refreshDevices();
        onNotify(
          `Camera active (${requestedFacing === 'environment' ? 'rear' : 'front'} view). Point and select Capture Frame when ready.`,
          'success',
        );
      } catch (err) {
        stopTracks();
        const errName = err instanceof Error ? err.name : '';
        let msg = 'Could not access the camera. Please check your device settings and try again.';

        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setPermissionState('denied');
          msg =
            'Camera permission was denied. Allow camera access in your browser site settings, then click Start Camera again.';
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
        onNotify(msg, 'error');
      } finally {
        startingRef.current = false;
      }
    },
    [facingMode, hasMediaDevices, isSecure, onNotify, refreshDevices, stopTracks],
  );

  const handleStopCamera = () => {
    stopTracks();
    setCameraError(null);
    onNotify('Camera stopped.');
  };

  const handleSwitchCamera = async () => {
    const nextFacing: FacingMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (cameraStatus === 'active') {
      await startCamera(nextFacing);
    } else {
      onNotify(`Switched preferred camera to ${nextFacing === 'environment' ? 'rear' : 'front'}.`);
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || cameraStatus !== 'active') {
      onNotify('Start the camera before capturing a frame.', 'error');
      return;
    }

    const srcWidth = video.videoWidth;
    const srcHeight = video.videoHeight;
    if (!srcWidth || !srcHeight || video.readyState < 2) {
      onNotify('Camera video is still warming up. Please wait a moment and try again.', 'error');
      return;
    }

    const scale = Math.min(1, MAX_CAPTURE_DIMENSION / Math.max(srcWidth, srcHeight));
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onNotify('Could not initialize image capture buffer.', 'error');
      return;
    }

    ctx.drawImage(video, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    if (estimateDataUrlBytes(dataUrl) > 6 * 1024 * 1024) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    }

    const bytes = estimateDataUrlBytes(dataUrl);
    if (bytes === 0 || bytes > MAX_IMAGE_BYTES) {
      const msg = 'Captured frame is empty or exceeds the 8 MB limit. Try again.';
      setCameraError(msg);
      onNotify(msg, 'error');
      return;
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    onCaptureFrame({
      fileName: `camera-frame-${timestamp}.jpg`,
      mimeType: 'image/jpeg',
      dataUrl,
    });
    onNotify('Frame captured. Review the preview and choose Analyze Frame when ready.', 'success');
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
      ? `Camera live (${facingMode === 'environment' ? 'Rear' : 'Front'})`
      : cameraStatus === 'starting'
        ? 'Starting camera…'
        : capturedFrame
          ? 'Frame captured'
          : 'Camera off';

  return (
    <div className="hc-border rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-5">
      {/* Status & Permission Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3 text-xs">
        <div className="flex items-center gap-2 font-semibold text-[var(--ink)]">
          <Camera className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          <span>{statusText}</span>
        </div>
        <span className="text-[var(--ink-muted)]" aria-label={`Camera permission status: ${permissionLabel}`}>
          {permissionLabel}
        </span>
      </div>

      {/* Unsupported or Insecure Context Warning */}
      {(permissionState === 'insecure' || permissionState === 'unsupported') && (
        <div
          role="alert"
          className="hc-border flex items-start gap-3 rounded-lg border border-[var(--warning)] bg-[var(--warning-soft)] p-4 text-sm text-[var(--ink)]"
        >
          <CameraOff className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
          <div>
            <p className="font-semibold">
              {permissionState === 'insecure'
                ? 'Secure connection required for camera'
                : 'Camera API unavailable in this browser'}
            </p>
            <p className="mt-1 text-xs text-[var(--ink-muted)] leading-relaxed">
              {permissionState === 'insecure'
                ? 'Open ACCESSIFY over HTTPS or localhost to use the device camera, or switch to Upload Image.'
                : 'This browser does not support navigator.mediaDevices.getUserMedia(). Use Chrome, Edge, or Safari, or switch to Upload Image.'}
            </p>
          </div>
        </div>
      )}

      {/* Camera Error Banner */}
      {cameraError && (
        <div
          role="alert"
          className="hc-border flex items-start gap-3 rounded-lg border border-[var(--danger)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--ink)]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
          <p className="leading-relaxed">{cameraError}</p>
        </div>
      )}

      {/* Responsive Preview Viewport (Live Video OR Captured Still) */}
      <div className="relative overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--navy)] aspect-[4/3] w-full flex items-center justify-center">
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

        {capturedFrame && (
          <img
            src={capturedFrame.dataUrl}
            alt="Captured camera frame ready for analysis"
            className="h-full w-full object-contain bg-[var(--navy)]"
          />
        )}

        {cameraStatus !== 'active' && !capturedFrame && (
          <div className="flex flex-col items-center justify-center p-6 text-center text-white">
            {cameraStatus === 'starting' ? (
              <>
                <Loader2 className="h-9 w-9 animate-spin text-blue-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold">Requesting camera access…</p>
                <p className="mt-1 text-xs text-slate-300">
                  Accept your browser&apos;s camera prompt when asked.
                </p>
              </>
            ) : (
              <>
                <Camera className="h-10 w-10 text-blue-400" aria-hidden="true" />
                <p className="mt-3 font-display text-base font-semibold">Camera preview is off</p>
                <p className="mt-1.5 max-w-xs text-xs text-slate-300 leading-relaxed">
                  Click Start Camera below to preview your surroundings, capture a still frame, and
                  analyze what is in front of you.
                </p>
              </>
            )}
          </div>
        )}

        <canvas ref={canvasRef} className="sr-only" aria-hidden="true" />
      </div>

      {/* Camera Action Controls */}
      {capturedFrame ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onAnalyzeCaptured}
              disabled={analyzing}
              className="inline-flex flex-1 min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Analyzing Frame…</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Analyze Frame</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleRetakeClick}
              disabled={analyzing}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors disabled:opacity-50 whitespace-nowrap"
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
              className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] disabled:opacity-50"
            >
              <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Stop Camera</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {cameraStatus !== 'active' ? (
            <button
              type="button"
              onClick={() => void startCamera(facingMode)}
              disabled={
                cameraStatus === 'starting' ||
                permissionState === 'insecure' ||
                permissionState === 'unsupported'
              }
              className="inline-flex flex-1 min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50 whitespace-nowrap"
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
                onClick={handleCaptureFrame}
                disabled={analyzing}
                className="inline-flex flex-1 min-h-[46px] items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Capture Frame</span>
              </button>
              <button
                type="button"
                onClick={handleStopCamera}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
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
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <SwitchCamera className="h-4 w-4" aria-hidden="true" />
              <span>Switch Camera</span>
            </button>
          )}
        </div>
      )}

      {/* Mandatory Privacy Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--canvas)] p-3 text-xs text-[var(--ink-muted)] leading-relaxed">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <p>
          <strong>Privacy:</strong> Camera access starts only when you click Start Camera. Live
          video stays on your device—nothing is recorded or uploaded until you capture a frame and
          select Analyze Frame.
        </p>
      </div>
    </div>
  );
}
