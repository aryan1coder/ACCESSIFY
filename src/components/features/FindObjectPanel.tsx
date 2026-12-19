import {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  HelpCircle,
  Loader2,
  Mic,
  MicOff,
  Package,
  RefreshCw,
  Repeat,
  Search,
  SwitchCamera,
  XCircle,
} from 'lucide-react';
import {StatusBanner, VisionSafetyNotice} from '../GlassUI';
import {useAccessibility} from '../../context/AccessibilityContext';
import {useHapticFeedback} from '../../hooks/useHapticFeedback';
import {useSpeechRecognition} from '../../hooks/useSpeechRecognition';
import {useSpeechSynthesis} from '../../hooks/useSpeechSynthesis';
import {
  attachStreamToVideo,
  detectMultipleCameras,
  requestCameraStream,
  stopMediaStream,
  type CameraFacingMode,
} from '../../utils/cameraLifecycle';
import {blobToDataUrl} from '../../utils/imageOptimize';
import {
  browserObjectImageStore,
  matchSavedObjects,
  readSavedObjectsMetadata,
} from '../../utils/objectMemoryStorage';
import {captureCompressedFrame} from '../../utils/visionHelpers';
import type {FindObjectResult, SavedObjectMetadata} from '../../types';

interface FindObjectPanelProps {
  mode: 'blind' | 'deaf' | 'general';
  initialObjectId?: string | null;
  onOpenSavedObjects?: () => void;
}

export function FindObjectPanel({
  mode,
  initialObjectId,
  onOpenSavedObjects,
}: FindObjectPanelProps) {
  const {preferences, notify, announce, recordActivity} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-IN';
  const voiceAllowed = preferences.voiceFeedbackEnabled !== false;

  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);
  const stt = useSpeechRecognition();
  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  const [savedObjects, setSavedObjects] = useState<SavedObjectMetadata[]>([]);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<SavedObjectMetadata[]>([]);
  const [selectedObject, setSelectedObject] = useState<SavedObjectMetadata | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<CameraFacingMode>('environment');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);

  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [notSavedNotice, setNotSavedNotice] = useState<string | null>(null);
  const [result, setResult] = useState<FindObjectResult | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const thumbUrlsRef = useRef<Record<string, string>>({});
  const mountedRef = useRef(true);

  const speakMessage = useCallback(
    (msg: string) => {
      announce(msg);
      if (mode === 'blind' && voiceAllowed && tts.supported) {
        tts.speak(msg, {lang: speechLang, key: 'find-object'});
      }
    },
    [announce, mode, speechLang, tts, voiceAllowed],
  );

  // Load saved objects & thumbnails from localStorage + IndexedDB
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    const {objects} = readSavedObjectsMetadata();
    setSavedObjects(objects);

    if (initialObjectId) {
      const target = objects.find((o) => o.id === initialObjectId) || null;
      if (target) {
        setSelectedObject(target);
        setQuery(target.name);
      }
    }

    void (async () => {
      const map: Record<string, string> = {};
      for (const obj of objects) {
        try {
          const rec = await browserObjectImageStore.getImage(obj.imageId);
          if (rec?.blob) map[obj.id] = URL.createObjectURL(rec.blob);
          else if (rec?.dataUrl) map[obj.id] = rec.dataUrl;
        } catch {
          // Ignore single thumbnail read error
        }
      }
      if (cancelled) {
        Object.values(map).forEach((u) => URL.revokeObjectURL(u));
        return;
      }
      thumbUrlsRef.current = map;
      setThumbUrls(map);
    })();

    const isCoarse =
      typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    void detectMultipleCameras(navigator.mediaDevices, isCoarse).then((multi) => {
      if (mountedRef.current) setCanSwitchCamera(multi);
    });

    return () => {
      cancelled = true;
      mountedRef.current = false;
      abortRef.current?.abort();
      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;
      stt.stop();
      tts.stop();
      Object.values(thumbUrlsRef.current).forEach((u) => URL.revokeObjectURL(u));
      thumbUrlsRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialObjectId]);

  const stopCamera = useCallback(() => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setCameraActive(false);
    setCameraStarting(false);
  }, []);

  const ensureCameraStarted = useCallback(
    async (requestedFacing: CameraFacingMode = facingMode): Promise<boolean> => {
      if (streamRef.current && videoRef.current && videoRef.current.videoWidth > 0) {
        return true;
      }
      setCameraError(null);
      setCameraStarting(true);
      setCameraActive(true);

      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;

      const init = await requestCameraStream({preferredFacing: requestedFacing});
      if (!mountedRef.current) {
        if (init.ok) stopMediaStream(init.stream);
        return false;
      }
      if (!init.ok) {
        setCameraStarting(false);
        setCameraActive(false);
        const msg = isHindi ? init.messageHi : init.messageEn;
        setCameraError(msg);
        speakMessage(msg);
        return false;
      }

      streamRef.current = init.stream;
      const attached = await attachStreamToVideo(videoRef.current, init.stream);
      setCameraStarting(false);
      if (!attached.ok) {
        stopMediaStream(init.stream, videoRef.current);
        streamRef.current = null;
        setCameraActive(false);
        const msg = attached.errorMessage || 'Camera preview failed to render.';
        setCameraError(msg);
        speakMessage(msg);
        return false;
      }

      return true;
    },
    [facingMode, isHindi, speakMessage],
  );

  const runSearchForObject = useCallback(
    async (target: SavedObjectMetadata) => {
      setSelectedObject(target);
      setCandidates([]);
      setNotSavedNotice(null);
      setSearchError(null);
      setResult(null);

      const readyMsg = isHindi
        ? `${target.name} खोजने के लिए कैमरा शुरू हो रहा है…`
        : `Starting camera to look for ${target.name}…`;
      speakMessage(readyMsg);

      const ok = await ensureCameraStarted();
      if (!ok || !videoRef.current) return;

      // Wait briefly for camera auto-exposure frame stability before grabbing frame
      await new Promise((r) => setTimeout(r, 250));
      if (!mountedRef.current || !videoRef.current) return;

      const sceneFrame = captureCompressedFrame(videoRef.current, {
        maxDimension: 640,
        quality: 0.72,
      });
      if (!sceneFrame || sceneFrame.byteSize === 0) {
        setSearchError(
          isHindi
            ? 'कैमरा फ़्रेम अभी तैयार नहीं है। कृपया Scan Scene दबाएँ।'
            : 'Camera frame is not ready yet. Tap Scan Current View.',
        );
        return;
      }

      let refDataUrl = '';
      let refMime = target.imageMimeType || 'image/jpeg';
      try {
        const stored = await browserObjectImageStore.getImage(target.imageId);
        if (!stored) {
          throw new Error(
            isHindi
              ? `"${target.name}" की संदर्भ फ़ोटो डिवाइस में नहीं मिली। कृपया इसे फिर से सुरक्षित करें।`
              : `Saved reference photo for "${target.name}" could not be found in IndexedDB.`,
          );
        }
        if (stored.blob) {
          refDataUrl = await blobToDataUrl(stored.blob);
          refMime = stored.blob.type || stored.mimeType || 'image/jpeg';
        } else if (stored.dataUrl) {
          refDataUrl = stored.dataUrl;
          refMime = stored.mimeType || 'image/jpeg';
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load saved reference image.';
        setSearchError(msg);
        speakMessage(msg);
        return;
      }

      if (!refDataUrl) {
        const msg = `Reference image for "${target.name}" is empty.`;
        setSearchError(msg);
        speakMessage(msg);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsSearching(true);
      try {
        const response = await fetch('/api/find-object', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          signal: controller.signal,
          body: JSON.stringify({
            referenceImageBase64: refDataUrl,
            referenceMimeType: refMime,
            sceneImageBase64: sceneFrame.dataUrl,
            sceneMimeType: 'image/jpeg',
            objectName: target.name,
            objectDescription: target.description,
            objectCategory: target.category,
            language: preferences.language ?? 'en',
          }),
        });

        const data = (await response.json().catch(() => ({}))) as Partial<FindObjectResult> & {
          error?: string;
        };
        if (!response.ok) {
          throw new Error(data.error || `Server returned ${response.status}`);
        }
        if (!mountedRef.current || controller.signal.aborted) return;

        const parsed: FindObjectResult = {
          found: data.found === 'yes' || data.found === 'no' ? data.found : 'uncertain',
          matchedObjectName: data.matchedObjectName || target.name,
          approximatePosition: data.approximatePosition || '',
          visualEvidence: data.visualEvidence || '',
          confidenceExplanation: data.confidenceExplanation || '',
          suggestedNextAction: data.suggestedNextAction || '',
          spokenSummary:
            data.spokenSummary ||
            (data.found === 'yes'
              ? `Your saved ${target.name} appears to be visible.`
              : `I cannot confidently find ${target.name} in this camera view.`),
        };

        setResult(parsed);
        recordActivity('image', `Find Object: ${target.name}`);
        haptic.trigger(parsed.found === 'yes' ? 'objectDetected' : 'analysisComplete');
        speakMessage(parsed.spokenSummary);
      } catch (err) {
        if ((err as Error).name === 'AbortError' || !mountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Object search failed.';
        setSearchError(msg);
        haptic.trigger('error');
        speakMessage(msg);
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        if (mountedRef.current) setIsSearching(false);
      }
    },
    [ensureCameraStarted, haptic, isHindi, preferences.language, recordActivity, speakMessage],
  );

  const handleQuerySubmit = (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q) return;
    setSearchError(null);
    setNotSavedNotice(null);
    setResult(null);

    if (savedObjects.length === 0) {
      const msg = isHindi
        ? 'मेरे पास अभी कोई सुरक्षित वस्तु नहीं है। कृपया पहले "My Saved Objects" में अपनी वस्तु जोड़ें।'
        : "I don't have any saved reference objects yet. Add an item to My Saved Objects first.";
      setNotSavedNotice(msg);
      speakMessage(msg);
      return;
    }

    const {matches} = matchSavedObjects(q, savedObjects);
    if (matches.length === 0) {
      const msg = isHindi
        ? 'मेरे पास उस वस्तु की सुरक्षित फ़ोटो नहीं है। कृपया पहले इसे "My Saved Objects" में जोड़ें।'
        : "I don't have a saved reference for that object. You can add it to My Saved Objects first.";
      setNotSavedNotice(msg);
      setCandidates([]);
      speakMessage(msg);
      return;
    }

    if (matches.length > 1) {
      setCandidates(matches);
      const prompt = isHindi
        ? `${matches.length} मिलती-जुलती वस्तुएँ मिलीं: ${matches.map((m) => m.name).join(', ')}। कृपया इनमें से एक चुनें।`
        : `Multiple saved objects matched (${matches.map((m) => m.name).join(', ')}). Please select one to search.`;
      speakMessage(prompt);
      return;
    }

    void runSearchForObject(matches[0]);
  };

  const handleVoiceSearch = () => {
    if (!stt.isSupported) {
      notify('Voice recognition is unavailable in this browser. Type your search below.', 'error');
      return;
    }
    if (stt.status === 'listening') {
      stt.stop();
      return;
    }
    tts.stop();
    haptic.trigger('voiceStarted');
    stt.start({
      lang: speechLang,
      continuous: false,
      onFinal: (spoken) => {
        if (!spoken.trim()) return;
        setQuery(spoken.trim());
        handleQuerySubmit(spoken.trim());
      },
    });
  };

  const handleSwitchCamera = async () => {
    const nextFacing: CameraFacingMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextFacing);
    if (cameraActive) {
      await ensureCameraStarted(nextFacing);
    }
  };

  return (
    <section className="space-y-5" aria-label={isHindi ? 'मेरी वस्तु खोजें' : 'Find My Object'}>
      <VisionSafetyNotice compact />

      {/* Search Bar (Voice + Typed) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleQuerySubmit(query);
        }}
        className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-3"
      >
        <label htmlFor="find-object-input" className="block text-sm font-bold text-[var(--ink)]">
          {isHindi
            ? 'क्या ढूँढना है? (जैसे: "Find my bottle", "मेरी चाबी कहाँ है")'
            : 'What are you looking for? (e.g., "Find my bottle", "Where is my school bag?")'}
        </label>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            id="find-object-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isHindi ? 'वस्तु का नाम बोलें या लिखें…' : 'Type e.g. Find my keys…'}
            className="flex-1 min-w-[200px] min-h-[48px] rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-sm sm:text-base text-[var(--ink)]"
          />

          <button
            type="button"
            onClick={handleVoiceSearch}
            disabled={!stt.isSupported}
            className={`inline-flex min-h-[48px] items-center gap-2 rounded-[14px] px-4 text-sm font-bold whitespace-nowrap disabled:opacity-45 ${
              stt.status === 'listening'
                ? 'bg-emerald-500 text-slate-950'
                : 'hc-border border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)]'
            }`}
          >
            {stt.status === 'listening' ? (
              <MicOff className="h-4 w-4" aria-hidden={true} />
            ) : (
              <Mic className="h-4 w-4 text-[var(--accent)]" aria-hidden={true} />
            )}
            <span>
              {stt.status === 'listening'
                ? isHindi
                  ? 'सुनना बंद करें'
                  : 'Stop Mic'
                : isHindi
                  ? 'बोलकर खोजें'
                  : 'Voice Search'}
            </span>
          </button>

          <button
            type="submit"
            className="glass-btn-primary hc-primary inline-flex min-h-[48px] items-center gap-2 rounded-[14px] px-5 text-sm font-bold whitespace-nowrap"
          >
            <Search className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'खोजें' : 'Search'}</span>
          </button>
        </div>
        {stt.interimText && (
          <p className="text-xs italic text-[var(--accent)]">{stt.interimText}</p>
        )}
      </form>

      {/* Disambiguation Picker */}
      {candidates.length > 1 && (
        <div
          role="region"
          aria-label="Multiple matching saved objects"
          className="hc-border rounded-[18px] border border-[var(--accent)] bg-[var(--accent-soft)] p-4 space-y-3"
        >
          <p className="text-sm font-bold text-[var(--ink)]">
            {isHindi
              ? 'एक से अधिक वस्तुएँ मिलीं — चुनें कि किसे खोजना है:'
              : 'Multiple saved objects matched — select which one to find:'}
          </p>
          <div className="flex flex-wrap gap-2">
            {candidates.map((cand) => (
              <button
                key={cand.id}
                type="button"
                onClick={() => void runSearchForObject(cand)}
                className="glass-btn-primary hc-primary inline-flex min-h-[44px] items-center gap-2 rounded-[12px] px-4 text-sm font-bold"
              >
                <Package className="h-4 w-4" aria-hidden={true} />
                <span>{cand.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {notSavedNotice && (
        <StatusBanner tone="warning" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{notSavedNotice}</span>
            {onOpenSavedObjects && (
              <button
                type="button"
                onClick={onOpenSavedObjects}
                className="underline font-bold"
              >
                {isHindi ? 'My Saved Objects खोलें' : 'Go to My Saved Objects'}
              </button>
            )}
          </div>
        </StatusBanner>
      )}

      {/* Quick Select Cards from Saved Objects */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
            {isHindi ? 'सीधे चुनें' : 'Tap a Saved Object to Search'}
          </h3>
          {onOpenSavedObjects && (
            <button
              type="button"
              onClick={onOpenSavedObjects}
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
            >
              {isHindi ? 'वस्तुएँ प्रबंधित करें' : 'Manage Saved Objects'}
            </button>
          )}
        </div>
        {savedObjects.length === 0 ? (
          <p className="text-sm text-[var(--ink-muted)]">
            {isHindi
              ? 'खोजने के लिए पहले "My Saved Objects" में कम से कम एक वस्तु जोड़ें।'
              : 'Save at least one item in My Saved Objects to search for it with your camera.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {savedObjects.map((obj) => {
              const isSelected = selectedObject?.id === obj.id;
              return (
                <button
                  key={obj.id}
                  type="button"
                  onClick={() => void runSearchForObject(obj)}
                  className={`hc-border flex items-center gap-3 rounded-[16px] border p-3 text-left transition-colors min-h-[72px] ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--accent)]'
                  }`}
                >
                  {thumbUrls[obj.id] ? (
                    <img
                      src={thumbUrls[obj.id]}
                      alt={obj.name}
                      className="h-14 w-14 rounded-[10px] object-cover border border-[var(--border)] shrink-0"
                    />
                  ) : (
                    <span className="h-14 w-14 rounded-[10px] bg-[var(--surface-subtle)] flex items-center justify-center shrink-0">
                      <Package className="h-6 w-6 text-[var(--accent)]" aria-hidden={true} />
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-[var(--ink)] truncate">{obj.name}</p>
                    <p className="text-xs text-[var(--ink-muted)] truncate">
                      {obj.description || obj.category}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Camera + Reference Preview Split */}
      <div
        className={
          cameraActive || cameraError || result
            ? 'grid grid-cols-1 gap-5 lg:grid-cols-12'
            : 'hidden'
        }
      >
        <div className="lg:col-span-7 space-y-3">
          <div className="relative overflow-hidden rounded-[22px] border border-[var(--border)] bg-black min-h-[260px]">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              aria-label="Find My Object live camera view"
              className="w-full max-h-[380px] object-cover bg-black"
            />
            {cameraStarting && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/75 text-white text-sm font-semibold gap-2">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden={true} />
                <span>{isHindi ? 'कैमरा शुरू हो रहा है…' : 'Starting camera…'}</span>
              </div>
            )}
          </div>

          {cameraError && (
            <StatusBanner tone="error" role="alert">
              {cameraError}
            </StatusBanner>
          )}

          {searchError && (
            <StatusBanner tone="error" role="alert">
              {searchError}
            </StatusBanner>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            {selectedObject && (
              <button
                type="button"
                disabled={isSearching || cameraStarting}
                onClick={() => void runSearchForObject(selectedObject)}
                className="glass-btn-primary hc-primary inline-flex min-h-[48px] items-center gap-2 rounded-[14px] px-5 text-sm font-bold disabled:opacity-50"
              >
                {isSearching ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden={true} />
                ) : (
                  <RefreshCw className="h-4 w-4" aria-hidden={true} />
                )}
                <span>
                  {isSearching
                    ? isHindi
                      ? 'जाँच हो रही है…'
                      : 'Scanning…'
                    : isHindi
                      ? 'फिर से स्कैन करें'
                      : 'Retry / Scan Now'}
                </span>
              </button>
            )}

            {canSwitchCamera && (
              <button
                type="button"
                onClick={() => void handleSwitchCamera()}
                className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)]"
              >
                <SwitchCamera className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'कैमरा बदलें' : 'Switch Camera'}</span>
              </button>
            )}

            {cameraActive && (
              <button
                type="button"
                onClick={stopCamera}
                className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--danger)] bg-[var(--danger-soft)] px-4 text-sm font-semibold text-[var(--danger-soft-ink)]"
              >
                <CameraOff className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'कैमरा बंद करें' : 'Stop Camera'}</span>
              </button>
            )}

            {!cameraActive && selectedObject && (
              <button
                type="button"
                onClick={() => void ensureCameraStarted()}
                className="hc-border inline-flex min-h-[48px] items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--ink)]"
              >
                <Camera className="h-4 w-4" aria-hidden={true} />
                <span>{isHindi ? 'कैमरा चालू करें' : 'Start Camera'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Result + Saved Reference Card */}
        <div className="lg:col-span-5 space-y-4">
          {selectedObject && (
            <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 flex items-center gap-3">
              {thumbUrls[selectedObject.id] && (
                <img
                  src={thumbUrls[selectedObject.id]}
                  alt={`Saved reference for ${selectedObject.name}`}
                  className="h-16 w-16 rounded-[12px] object-cover border border-[var(--border)] shrink-0"
                />
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                  {isHindi ? 'लक्षित वस्तु' : 'Searching Against Saved Reference'}
                </p>
                <p className="font-display text-base font-bold text-[var(--ink)] truncate">
                  {selectedObject.name}
                </p>
                {selectedObject.description && (
                  <p className="text-xs text-[var(--ink-muted)] truncate">{selectedObject.description}</p>
                )}
              </div>
            </div>
          )}

          {result && (
            <div
              role="status"
              aria-live="polite"
              className={`hc-border rounded-[22px] border-2 p-5 space-y-3 ${
                result.found === 'yes'
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : result.found === 'no'
                    ? 'border-red-400 bg-red-500/10'
                    : 'border-amber-400 bg-amber-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-display text-base font-bold text-[var(--ink)]">
                  {result.found === 'yes' ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden={true} />
                  ) : result.found === 'no' ? (
                    <XCircle className="h-5 w-5 text-red-500" aria-hidden={true} />
                  ) : (
                    <HelpCircle className="h-5 w-5 text-amber-500" aria-hidden={true} />
                  )}
                  <span>
                    {result.found === 'yes'
                      ? isHindi
                        ? `मिला: ${result.matchedObjectName}`
                        : `Found: ${result.matchedObjectName}`
                      : result.found === 'no'
                        ? isHindi
                          ? 'इस दृश्य में नहीं मिला'
                          : 'Not Confidently Visible'
                        : isHindi
                          ? 'स्पष्ट नहीं / अनिश्चित'
                          : 'Uncertain Match'}
                  </span>
                </span>

                {tts.supported && (
                  <button
                    type="button"
                    onClick={() => speakMessage(result.spokenSummary)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--ink)]"
                  >
                    <Repeat className="h-3.5 w-3.5" aria-hidden={true} />
                    <span>{isHindi ? 'दोहराएँ' : 'Repeat'}</span>
                  </button>
                )}
              </div>

              <p className="text-sm sm:text-base font-semibold text-[var(--ink)] leading-relaxed">
                {result.spokenSummary}
              </p>

              {result.approximatePosition && (
                <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
                  <strong>{isHindi ? 'अनुमानित स्थान:' : 'Approximate position:'}</strong>{' '}
                  {result.approximatePosition}
                </p>
              )}

              {result.visualEvidence && (
                <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
                  <strong>{isHindi ? 'दृश्य प्रमाण:' : 'Visual evidence:'}</strong>{' '}
                  {result.visualEvidence}
                </p>
              )}

              {result.confidenceExplanation && (
                <p className="text-xs sm:text-sm text-[var(--ink-muted)]">
                  <strong>{isHindi ? 'विश्वसनीयता:' : 'Confidence:'}</strong>{' '}
                  {result.confidenceExplanation}
                </p>
              )}

              {result.suggestedNextAction && (
                <p className="text-xs sm:text-sm font-semibold text-[var(--accent)]">
                  {result.suggestedNextAction}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
