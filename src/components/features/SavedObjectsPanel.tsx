import {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  CameraOff,
  Download,
  Edit3,
  FolderPlus,
  ImagePlus,
  Package,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {StatusBanner} from '../GlassUI';
import {useAccessibility} from '../../context/AccessibilityContext';
import {useHapticFeedback} from '../../hooks/useHapticFeedback';
import {useSpeechSynthesis} from '../../hooks/useSpeechSynthesis';
import {
  attachStreamToVideo,
  requestCameraStream,
  stopMediaStream,
} from '../../utils/cameraLifecycle';
import {downloadTextFile, validateImageFile} from '../../utils/fileHelpers';
import {blobToDataUrl, dataUrlToBlob, optimizeImageFile} from '../../utils/imageOptimize';
import {
  browserObjectImageStore,
  clearAllSavedObjects,
  createSavedObjectEntry,
  deleteSavedObjectEntry,
  OBJECT_CATEGORIES,
  OBJECT_PRESETS,
  OBJECT_SCHEMA_VERSION,
  readSavedObjectsMetadata,
  StoragePersistenceError,
  updateSavedObjectEntry,
  validateImportBundle,
  writeSavedObjectsMetadata,
} from '../../utils/objectMemoryStorage';
import {captureCompressedFrame} from '../../utils/visionHelpers';
import type {SavedObjectCategory, SavedObjectMetadata} from '../../types';

interface SavedObjectsPanelProps {
  mode: 'blind' | 'deaf' | 'general';
  onSearchObject?: (objectId: string) => void;
  onObjectsChanged?: (objects: SavedObjectMetadata[]) => void;
}

interface PendingImageDraft {
  blob: Blob;
  previewUrl: string;
  mimeType: string;
  width: number;
  height: number;
  byteSize: number;
}

export function SavedObjectsPanel({
  mode,
  onSearchObject,
  onObjectsChanged,
}: SavedObjectsPanelProps) {
  const {preferences, notify, announce} = useAccessibility();
  const isHindi = (preferences.language ?? 'en') === 'hi';
  const speechLang = isHindi ? 'hi-IN' : 'en-US';
  const voiceAllowed = preferences.voiceFeedbackEnabled !== false;

  const tts = useSpeechSynthesis(preferences.defaultSpeechRate);
  const haptic = useHapticFeedback({
    enabled: preferences.hapticEnabled,
    intensity: preferences.hapticIntensity,
    audioFallback: preferences.hapticAudioFallback,
  });

  const [objects, setObjects] = useState<SavedObjectMetadata[]>([]);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [storageError, setStorageError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Add / Edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<SavedObjectCategory>('Personal Belongings');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [draftImage, setDraftImage] = useState<PendingImageDraft | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Camera capture modal state (uses always-mounted video element when open)
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraErr, setCameraErr] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const thumbUrlsRef = useRef<Record<string, string>>({});
  const draftPreviewRef = useRef<string | null>(null);

  const speakFeedback = useCallback(
    (msg: string) => {
      announce(msg);
      if (mode === 'blind' && voiceAllowed && tts.supported) {
        tts.speak(msg, {lang: speechLang, key: 'saved-objects'});
      }
    },
    [announce, mode, speechLang, tts, voiceAllowed],
  );

  const revokeAllThumbs = useCallback((map: Record<string, string>) => {
    Object.values(map).forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const loadSavedObjects = useCallback(async () => {
    setIsLoading(true);
    const meta = readSavedObjectsMetadata();
    if (!mountedRef.current) return;

    if (meta.error) {
      setStorageError(meta.error);
    } else {
      setStorageError(null);
    }

    setObjects(meta.objects);
    onObjectsChanged?.(meta.objects);

    const nextThumbs: Record<string, string> = {};
    for (const item of meta.objects) {
      try {
        const rec = await browserObjectImageStore.getImage(item.imageId);
        if (rec) {
          if (rec.blob) {
            nextThumbs[item.id] = URL.createObjectURL(rec.blob);
          } else if (rec.dataUrl) {
            nextThumbs[item.id] = rec.dataUrl;
          }
        }
      } catch (err) {
        if (err instanceof StoragePersistenceError && mountedRef.current) {
          setStorageError(err.message);
        }
      }
    }

    if (!mountedRef.current) {
      revokeAllThumbs(nextThumbs);
      return;
    }

    revokeAllThumbs(thumbUrlsRef.current);
    thumbUrlsRef.current = nextThumbs;
    setThumbUrls(nextThumbs);
    setIsLoading(false);
  }, [onObjectsChanged, revokeAllThumbs]);

  useEffect(() => {
    mountedRef.current = true;
    void loadSavedObjects();
    return () => {
      mountedRef.current = false;
      stopMediaStream(streamRef.current, videoRef.current);
      streamRef.current = null;
      revokeAllThumbs(thumbUrlsRef.current);
      thumbUrlsRef.current = {};
      if (draftPreviewRef.current) {
        URL.revokeObjectURL(draftPreviewRef.current);
        draftPreviewRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopDraftCamera = useCallback(() => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    setCameraOpen(false);
    setCameraBusy(false);
    setCameraErr(null);
  }, []);

  const openDraftCamera = async () => {
    setCameraErr(null);
    setCameraOpen(true);
    setCameraBusy(true);

    const init = await requestCameraStream({preferredFacing: 'environment'});
    if (!mountedRef.current) {
      if (init.ok) stopMediaStream(init.stream);
      return;
    }
    if (!init.ok) {
      setCameraBusy(false);
      setCameraErr(isHindi ? init.messageHi : init.messageEn);
      return;
    }

    streamRef.current = init.stream;
    const attach = await attachStreamToVideo(videoRef.current, init.stream);
    setCameraBusy(false);
    if (!attach.ok) {
      stopMediaStream(init.stream, videoRef.current);
      streamRef.current = null;
      setCameraErr(attach.errorMessage || 'Camera preview failed to render.');
    }
  };

  const captureObjectPhoto = async () => {
    const video = videoRef.current;
    if (!video) return;
    const captured = captureCompressedFrame(video, {maxDimension: 720, quality: 0.8});
    if (!captured) {
      setCameraErr(
        isHindi ? 'फ़्रेम कैप्चर नहीं हो सका, कृपया फिर प्रयास करें।' : 'Frame not ready yet. Try again.',
      );
      return;
    }

    const blob = await dataUrlToBlob(captured.dataUrl);
    if (draftPreviewRef.current) URL.revokeObjectURL(draftPreviewRef.current);
    const previewUrl = URL.createObjectURL(blob);
    draftPreviewRef.current = previewUrl;

    setDraftImage({
      blob,
      previewUrl,
      mimeType: 'image/jpeg',
      width: captured.width,
      height: captured.height,
      byteSize: blob.size || captured.byteSize,
    });
    haptic.trigger('captureCompleted');
    stopDraftCamera();
    speakFeedback(
      isHindi ? 'वस्तु की फ़ोटो कैप्चर हो गई।' : 'Object reference photo captured.',
    );
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validationErr = validateImageFile(file);
    if (validationErr) {
      setStorageError(validationErr);
      notify(validationErr, 'error');
      return;
    }

    try {
      const optimized = await optimizeImageFile(file, {maxDimension: 720, quality: 0.8});
      if (draftPreviewRef.current) URL.revokeObjectURL(draftPreviewRef.current);
      const previewUrl = URL.createObjectURL(optimized.blob);
      draftPreviewRef.current = previewUrl;
      setDraftImage({
        blob: optimized.blob,
        previewUrl,
        mimeType: optimized.mimeType,
        width: optimized.width,
        height: optimized.height,
        byteSize: optimized.byteSize,
      });
      setStorageError(null);
      haptic.trigger('confirm');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not process selected image.';
      setStorageError(msg);
      notify(msg, 'error');
    }
  };

  const resetForm = () => {
    stopDraftCamera();
    if (draftPreviewRef.current) {
      URL.revokeObjectURL(draftPreviewRef.current);
      draftPreviewRef.current = null;
    }
    setEditingId(null);
    setNameInput('');
    setCategoryInput('Personal Belongings');
    setDescriptionInput('');
    setDraftImage(null);
    setFormOpen(false);
  };

  const handleStartAdd = (preset?: (typeof OBJECT_PRESETS)[number]) => {
    resetForm();
    if (preset) {
      setNameInput(preset.name);
      setCategoryInput(preset.category);
    }
    setFormOpen(true);
  };

  const handleStartEdit = (item: SavedObjectMetadata) => {
    resetForm();
    setEditingId(item.id);
    setNameInput(item.name);
    setCategoryInput(item.category);
    setDescriptionInput(item.description);
    setFormOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      const msg = isHindi ? 'कृपया वस्तु का नाम लिखें।' : 'Please enter a name for your object.';
      setStorageError(msg);
      speakFeedback(msg);
      return;
    }
    if (!editingId && !draftImage) {
      const msg = isHindi
        ? 'कृपया वस्तु की फ़ोटो लें या अपलोड करें।'
        : 'Please capture or upload a reference photo first.';
      setStorageError(msg);
      speakFeedback(msg);
      return;
    }

    setIsSaving(true);
    setStorageError(null);
    try {
      if (editingId) {
        const result = await updateSavedObjectEntry(editingId, {
          name: trimmedName,
          category: categoryInput,
          description: descriptionInput,
          ...(draftImage
            ? {
                replacementImage: {
                  blob: draftImage.blob,
                  mimeType: draftImage.mimeType,
                  width: draftImage.width,
                  height: draftImage.height,
                  byteSize: draftImage.byteSize,
                },
              }
            : {}),
        });
        const msg = result.wasRenamed
          ? `Updated as "${result.entry.name}" to avoid duplicate names.`
          : `Updated "${result.entry.name}".`;
        notify(msg, 'success');
        speakFeedback(msg);
      } else if (draftImage) {
        const result = await createSavedObjectEntry({
          name: trimmedName,
          category: categoryInput,
          description: descriptionInput,
          imageRecord: {
            blob: draftImage.blob,
            mimeType: draftImage.mimeType,
            width: draftImage.width,
            height: draftImage.height,
            byteSize: draftImage.byteSize,
          },
        });
        const msg = result.wasRenamed
          ? isHindi
            ? `"${result.entry.name}" के रूप में सुरक्षित किया गया।`
            : `Saved as "${result.entry.name}" to avoid duplicate names.`
          : isHindi
            ? `"${result.entry.name}" स्थानीय मेमोरी में सुरक्षित किया गया।`
            : `Saved "${result.entry.name}" locally.`;
        notify(msg, 'success');
        speakFeedback(msg);
      }

      haptic.trigger('confirm');
      resetForm();
      await loadSavedObjects();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to save object to local browser storage.';
      setStorageError(msg);
      notify(msg, 'error');
      speakFeedback(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteOne = async (item: SavedObjectMetadata) => {
    try {
      await deleteSavedObjectEntry(item.id);
      const msg = isHindi ? `"${item.name}" हटा दिया गया।` : `Deleted "${item.name}".`;
      notify(msg, 'info');
      speakFeedback(msg);
      await loadSavedObjects();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete saved object.';
      setStorageError(msg);
      notify(msg, 'error');
    }
  };

  const handleDeleteAll = async () => {
    try {
      await clearAllSavedObjects();
      setConfirmClearAll(false);
      const msg = isHindi
        ? 'सभी सुरक्षित वस्तुएँ हटा दी गईं।'
        : 'All saved objects removed from local storage.';
      notify(msg, 'info');
      speakFeedback(msg);
      await loadSavedObjects();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not clear saved objects.';
      setStorageError(msg);
      notify(msg, 'error');
    }
  };

  const handleExportBackup = async () => {
    try {
      const items = [];
      for (const item of objects) {
        const rec = await browserObjectImageStore.getImage(item.imageId);
        let imageDataUrl: string | undefined;
        if (rec?.blob) {
          imageDataUrl = await blobToDataUrl(rec.blob);
        } else if (rec?.dataUrl) {
          imageDataUrl = rec.dataUrl;
        }
        items.push({metadata: item, ...(imageDataUrl ? {imageDataUrl} : {})});
      }
      const payload = {
        app: 'ACCESSIFY',
        schemaVersion: OBJECT_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        items,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `accessify-saved-objects-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      notify(isHindi ? 'बैकअप फ़ाइल डाउनलोड हो गई।' : 'Exported saved objects backup.', 'success');
    } catch {
      downloadTextFile('accessify-export-error', 'Could not export saved objects.');
      notify('Could not export saved objects.', 'error');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      setStorageError('Backup file is too large (max 15 MB).');
      return;
    }

    try {
      const rawText = await file.text();
      const parsed: unknown = JSON.parse(rawText);
      const bundle = validateImportBundle(parsed);

      const {objects: current} = readSavedObjectsMetadata();
      const merged = [...current];
      let importedCount = 0;

      for (const row of bundle.items) {
        if (merged.length >= 60) break;
        const alreadyExists = merged.some(
          (m) => m.name.toLowerCase() === row.metadata.name.toLowerCase(),
        );
        const targetName = alreadyExists ? `${row.metadata.name} (Imported)` : row.metadata.name;
        const newId = `obj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const newImgId = `img_${newId}`;

        if (row.imageDataUrl) {
          const blob = await dataUrlToBlob(row.imageDataUrl);
          await browserObjectImageStore.putImage({
            imageId: newImgId,
            blob,
            mimeType: blob.type || row.metadata.imageMimeType,
            width: row.metadata.imageWidth,
            height: row.metadata.imageHeight,
            byteSize: blob.size,
            updatedAt: new Date().toISOString(),
          });
        }

        merged.unshift({
          ...row.metadata,
          id: newId,
          imageId: newImgId,
          name: targetName,
        });
        importedCount += 1;
      }

      writeSavedObjectsMetadata(merged);
      setStorageError(null);
      notify(`Imported ${importedCount} saved object(s).`, 'success');
      await loadSavedObjects();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to validate or import saved object backup.';
      setStorageError(msg);
      notify(msg, 'error');
    }
  };

  return (
    <section className="space-y-5" aria-label={isHindi ? 'मेरी सुरक्षित वस्तुएँ' : 'My Saved Objects'}>
      {/* Local Storage Privacy Notice + Action Bar */}
      <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--ink)]">
            {isHindi ? 'मेरी सुरक्षित वस्तुएँ (ऑफ़लाइन मेमोरी)' : 'My Saved Objects (Local Device Memory)'}
          </h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)] leading-relaxed">
            {isHindi
              ? 'नाम और विवरण localStorage में तथा फ़ोटो IndexedDB में आपके डिवाइस पर सुरक्षित रहते हैं। बिना आपकी अनुमति के कुछ भी अपलोड नहीं होता।'
              : 'Metadata stays in localStorage and reference photos stay in IndexedDB on this device. Nothing is uploaded until you explicitly search.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleStartAdd()}
            className="glass-btn-primary hc-primary inline-flex min-h-[46px] items-center gap-2 rounded-[14px] px-4 text-sm font-bold whitespace-nowrap"
          >
            <FolderPlus className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'नई वस्तु जोड़ें' : 'Add Object'}</span>
          </button>

          {objects.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExportBackup()}
              className="hc-border inline-flex min-h-[46px] items-center gap-1.5 rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-xs sm:text-sm font-semibold text-[var(--ink)] whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden={true} />
              <span>{isHindi ? 'बैकअप लें' : 'Export'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="hc-border inline-flex min-h-[46px] items-center gap-1.5 rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-xs sm:text-sm font-semibold text-[var(--ink)] whitespace-nowrap"
          >
            <Upload className="h-4 w-4" aria-hidden={true} />
            <span>{isHindi ? 'इंपोर्ट' : 'Import'}</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportBackup(e)}
            className="sr-only"
            aria-label={isHindi ? 'बैकअप फ़ाइल चुनें' : 'Import saved objects JSON file'}
          />
        </div>
      </div>

      {storageError && (
        <StatusBanner tone="error" role="alert">
          {storageError}
        </StatusBanner>
      )}

      {/* Quick Presets */}
      {!formOpen && (
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
            {isHindi ? 'त्वरित जोड़ें' : 'Quick Register Belongings'}
          </p>
          <div className="flex flex-wrap gap-2">
            {OBJECT_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => handleStartAdd(preset)}
                className="hc-border inline-flex min-h-[42px] items-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs sm:text-sm font-semibold text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
              >
                <Package className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden={true} />
                <span>{preset.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Add / Edit Object Modal Card */}
      {formOpen && (
        <form
          onSubmit={(e) => void handleSaveForm(e)}
          className="hc-border rounded-[24px] border border-[var(--accent)]/40 bg-[var(--surface)] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <h3 className="font-display text-lg font-bold text-[var(--ink)]">
              {editingId
                ? isHindi
                  ? 'वस्तु संपादित करें'
                  : 'Edit Saved Object'
                : isHindi
                  ? 'नई वस्तु सुरक्षित करें'
                  : 'Save a Personal Object'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              aria-label={isHindi ? 'फ़ॉर्म बंद करें' : 'Cancel form'}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[12px] text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)]"
            >
              <X className="h-5 w-5" aria-hidden={true} />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="obj-name" className="block text-xs font-semibold text-[var(--ink-muted)] mb-1.5">
                {isHindi ? 'वस्तु का नाम *' : 'Object Name *'}
              </label>
              <input
                id="obj-name"
                type="text"
                required
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g., My Water Bottle"
                className="w-full min-h-[46px] rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-sm text-[var(--ink)]"
              />
            </div>

            <div>
              <label htmlFor="obj-cat" className="block text-xs font-semibold text-[var(--ink-muted)] mb-1.5">
                {isHindi ? 'श्रेणी' : 'Category'}
              </label>
              <select
                id="obj-cat"
                value={categoryInput}
                onChange={(e) => setCategoryInput(e.target.value as SavedObjectCategory)}
                className="w-full min-h-[46px] rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-sm text-[var(--ink)]"
              >
                {OBJECT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="obj-desc" className="block text-xs font-semibold text-[var(--ink-muted)] mb-1.5">
              {isHindi ? 'विवरण (वैकल्पिक, जैसे रंग या पहचान)' : 'Description (optional color, cap, brand cues)'}
            </label>
            <input
              id="obj-desc"
              type="text"
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Blue water bottle with a black cap"
              className="w-full min-h-[46px] rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-sm text-[var(--ink)]"
            />
          </div>

          {/* Photo Capture or Upload */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[var(--ink-muted)]">
              {editingId
                ? isHindi
                  ? 'फ़ोटो बदलें (वैकल्पिक)'
                  : 'Replace Reference Photo (optional)'
                : isHindi
                  ? 'वस्तु की फ़ोटो * (डिवाइस पर सुरक्षित रहेगी)'
                  : 'Reference Photo * (stored locally in IndexedDB)'}
            </p>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void openDraftCamera()}
                className="hc-border inline-flex min-h-[46px] items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-sm font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <Camera className="h-4 w-4 text-[var(--accent)]" aria-hidden={true} />
                <span>{isHindi ? 'कैमरे से फ़ोटो लें' : 'Capture with Camera'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="hc-border inline-flex min-h-[46px] items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-sm font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
              >
                <ImagePlus className="h-4 w-4 text-[var(--accent)]" aria-hidden={true} />
                <span>{isHindi ? 'फ़ोटो अपलोड करें' : 'Upload Photo'}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleUploadPhoto(e)}
                className="sr-only"
                aria-label={isHindi ? 'वस्तु फ़ोटो अपलोड करें' : 'Upload object reference photo'}
              />
            </div>

            {/* Always-mounted inline camera capture surface when cameraOpen */}
            <div className={cameraOpen ? 'space-y-2.5 rounded-[16px] border border-[var(--border)] bg-black p-3' : 'hidden'}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                aria-label="Object reference camera preview"
                className="w-full max-h-[280px] rounded-[12px] object-cover bg-black"
              />
              {cameraErr && <p className="text-sm text-red-300">{cameraErr}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={cameraBusy || Boolean(cameraErr)}
                  onClick={() => void captureObjectPhoto()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] bg-[var(--accent)] px-4 text-sm font-bold text-[var(--accent-ink)] disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'फ़ोटो कैप्चर करें' : 'Capture Photo'}</span>
                </button>
                <button
                  type="button"
                  onClick={stopDraftCamera}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border border-white/25 px-4 text-sm font-semibold text-white"
                >
                  <CameraOff className="h-4 w-4" aria-hidden={true} />
                  <span>{isHindi ? 'कैमरा बंद करें' : 'Close Camera'}</span>
                </button>
              </div>
            </div>

            {draftImage && (
              <div className="flex items-center gap-4 rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
                <img
                  src={draftImage.previewUrl}
                  alt={nameInput || 'Captured object preview'}
                  className="h-20 w-20 rounded-[10px] object-cover border border-[var(--border)] shrink-0"
                />
                <div className="text-xs text-[var(--ink-muted)] space-y-1">
                  <p className="font-semibold text-[var(--ink)]">
                    {isHindi ? 'ऑप्टिमाइज़्ड संदर्भ फ़ोटो तैयार' : 'Optimized Reference Ready'}
                  </p>
                  <p>
                    {draftImage.width} × {draftImage.height}px · {Math.round(draftImage.byteSize / 1024)} KB
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={isSaving}
              className="glass-btn-primary hc-primary inline-flex min-h-[48px] items-center gap-2 rounded-[14px] px-5 text-sm font-bold disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden={true} />
              <span>
                {isSaving
                  ? isHindi
                    ? 'सुरक्षित हो रहा है…'
                    : 'Saving…'
                  : editingId
                    ? isHindi
                      ? 'परिवर्तन सहेजें'
                      : 'Save Changes'
                    : isHindi
                      ? 'वस्तु सहेजें'
                      : 'Save Object Locally'}
              </span>
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="hc-border inline-flex min-h-[48px] items-center rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 text-sm font-semibold text-[var(--ink)]"
            >
              {isHindi ? 'रद्द करें' : 'Cancel'}
            </button>
          </div>
        </form>
      )}

      {/* Saved Objects List */}
      {isLoading ? (
        <div className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--ink-muted)]">
          <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[var(--accent)] mb-2" aria-hidden={true} />
          {isHindi ? 'सुरक्षित वस्तुएँ लोड हो रही हैं…' : 'Loading your saved objects…'}
        </div>
      ) : objects.length === 0 ? (
        <div className="hc-border rounded-[22px] border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-3">
          <Package className="mx-auto h-10 w-10 text-[var(--accent)]" aria-hidden={true} />
          <h3 className="font-display text-lg font-bold text-[var(--ink)]">
            {isHindi ? 'अभी कोई वस्तु सुरक्षित नहीं है' : 'No saved objects yet'}
          </h3>
          <p className="mx-auto max-w-md text-sm text-[var(--ink-muted)]">
            {isHindi
              ? 'अपनी पानी की बोतल, चाबियाँ, बटुआ, चश्मा या बैग की एक फ़ोटो सुरक्षित करें ताकि ACCESSIFY उन्हें कैमरे में ढूँढ सके।'
              : 'Save a photo of your water bottle, keys, wallet, glasses, or school bag so ACCESSIFY can help locate them when needed.'}
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--ink-muted)]">
              {objects.length} {objects.length === 1 ? 'saved object' : 'saved objects'}
            </p>
            {!confirmClearAll ? (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[12px] px-3 text-xs font-semibold text-[var(--danger-soft-ink)] hover:bg-[var(--danger-soft)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                <span>{isHindi ? 'सभी हटाएँ' : 'Delete All Saved Objects'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[var(--danger-soft-ink)]">
                  {isHindi ? 'पक्का हटाएँ?' : 'Delete all items?'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleDeleteAll()}
                  className="min-h-[38px] rounded-[10px] bg-red-600 px-3 text-xs font-bold text-white"
                >
                  {isHindi ? 'हाँ, हटाएँ' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="min-h-[38px] rounded-[10px] border border-[var(--border)] px-3 text-xs font-semibold text-[var(--ink)]"
                >
                  {isHindi ? 'नहीं' : 'Cancel'}
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {objects.map((item) => (
              <article
                key={item.id}
                className="hc-border rounded-[20px] border border-[var(--border)] bg-[var(--surface)] overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="aspect-[16/10] w-full bg-[var(--surface-subtle)] overflow-hidden border-b border-[var(--border)]">
                    {thumbUrls[item.id] ? (
                      <img
                        src={thumbUrls[item.id]}
                        alt={`${item.name}${item.description ? `: ${item.description}` : ''}`}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-[var(--ink-subtle)]">
                        {isHindi ? 'फ़ोटो उपलब्ध नहीं' : 'Photo unavailable'}
                      </div>
                    )}
                  </div>
                  <div className="p-4 space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent)]">
                      {item.category}
                    </p>
                    <h3 className="font-display text-base font-bold text-[var(--ink)]">{item.name}</h3>
                    {item.description && (
                      <p className="text-sm text-[var(--ink-muted)] leading-snug">{item.description}</p>
                    )}
                  </div>
                </div>

                <div className="border-t border-[var(--border)]/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  {onSearchObject && (
                    <button
                      type="button"
                      onClick={() => onSearchObject(item.id)}
                      className="glass-btn-primary hc-primary inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold"
                    >
                      <Search className="h-3.5 w-3.5" aria-hidden={true} />
                      <span>{isHindi ? 'खोजें' : 'Find'}</span>
                    </button>
                  )}

                  <div className="flex items-center gap-1.5 ml-auto">
                    {mode === 'blind' && tts.supported && (
                      <button
                        type="button"
                        onClick={() =>
                          speakFeedback(`${item.name}. ${item.category}. ${item.description}`)
                        }
                        aria-label={`Read details for ${item.name}`}
                        className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-[10px] border border-[var(--border)] text-[var(--ink)]"
                      >
                        <Volume2 className="h-4 w-4" aria-hidden={true} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStartEdit(item)}
                      aria-label={`Edit ${item.name}`}
                      className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-[10px] border border-[var(--border)] text-[var(--ink)] hover:border-[var(--accent)]"
                    >
                      <Edit3 className="h-4 w-4" aria-hidden={true} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteOne(item)}
                      aria-label={`Delete ${item.name}`}
                      className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-[10px] border border-[var(--border)] text-[var(--danger-soft-ink)] hover:bg-[var(--danger-soft)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden={true} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
