import type {SavedObjectCategory, SavedObjectMetadata, StoredObjectImageRecord} from '../types';

export const OBJECT_META_STORAGE_KEY = 'accessify_saved_objects_v1';
export const OBJECT_CORRUPT_BACKUP_KEY = 'accessify_saved_objects_backup_v1';
export const OBJECT_SCHEMA_VERSION = 1;
export const OBJECT_IDB_NAME = 'accessify_object_memory_db';
export const OBJECT_IDB_VERSION = 1;
export const OBJECT_IDB_STORE = 'object_images';
export const MAX_SAVED_OBJECTS = 60;
export const MAX_IMPORT_IMAGE_BYTES = 2 * 1024 * 1024;

export const OBJECT_CATEGORIES: readonly SavedObjectCategory[] = [
  'Personal Belongings',
  'Bags & Carry',
  'Keys & Wallet',
  'Eyewear & Medical',
  'Electronics',
  'Study & Office',
  'Custom',
];

export const OBJECT_PRESETS: Array<{name: string; category: SavedObjectCategory; aliases: string[]}> = [
  {name: 'My Water Bottle', category: 'Personal Belongings', aliases: ['bottle', 'water', 'पाणी', 'बोतल']},
  {name: 'My School Bag', category: 'Bags & Carry', aliases: ['bag', 'backpack', 'school bag', 'बैग', 'बस्ता']},
  {name: 'My Wallet', category: 'Keys & Wallet', aliases: ['wallet', 'purse', 'बटुआ', 'वॉलेट']},
  {name: 'My Keys', category: 'Keys & Wallet', aliases: ['key', 'keys', 'keychain', 'चाबी', 'चाबियाँ']},
  {name: 'My Glasses', category: 'Eyewear & Medical', aliases: ['glasses', 'spectacles', 'specs', 'चश्मा']},
  {name: 'My Phone', category: 'Electronics', aliases: ['phone', 'mobile', 'smartphone', 'फ़ोन', 'मोबाइल']},
  {name: 'My Notebook', category: 'Study & Office', aliases: ['notebook', 'diary', 'book', 'कॉपी', 'नोटबुक']},
];

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface ObjectImageStore {
  putImage: (record: StoredObjectImageRecord) => Promise<void>;
  getImage: (imageId: string) => Promise<StoredObjectImageRecord | null>;
  deleteImage: (imageId: string) => Promise<void>;
  clearAll: () => Promise<void>;
}

export class StoragePersistenceError extends Error {
  code: 'UNAVAILABLE' | 'CORRUPTED' | 'QUOTA_EXCEEDED' | 'INVALID_DATA' | 'IDB_ERROR';
  constructor(
    code: StoragePersistenceError['code'],
    message: string,
  ) {
    super(message);
    this.name = 'StoragePersistenceError';
    this.code = code;
  }
}

interface PersistedObjectEnvelope {
  version: number;
  objects: SavedObjectMetadata[];
}

export interface MetadataReadResult {
  objects: SavedObjectMetadata[];
  error: string | null;
  recoveredFromCorruption: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizeCategory(value: unknown): SavedObjectCategory {
  if (typeof value === 'string' && (OBJECT_CATEGORIES as readonly string[]).includes(value)) {
    return value as SavedObjectCategory;
  }
  return 'Personal Belongings';
}

export function sanitizeObjectMetadata(raw: unknown): SavedObjectMetadata | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : '';
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : '';
  const imageId = typeof raw.imageId === 'string' && raw.imageId.trim() ? raw.imageId.trim().slice(0, 80) : id;
  if (!id || !name || !imageId) return null;

  const aliases = Array.isArray(raw.aliases)
    ? raw.aliases
        .filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
        .map((a) => a.trim().toLowerCase().slice(0, 40))
        .slice(0, 10)
    : [];

  const now = new Date().toISOString();
  return {
    id,
    name,
    aliases,
    category: normalizeCategory(raw.category),
    description: typeof raw.description === 'string' ? raw.description.trim().slice(0, 300) : '',
    imageId,
    imageMimeType:
      typeof raw.imageMimeType === 'string' && raw.imageMimeType.startsWith('image/')
        ? raw.imageMimeType
        : 'image/jpeg',
    imageWidth:
      typeof raw.imageWidth === 'number' && Number.isFinite(raw.imageWidth) && raw.imageWidth > 0
        ? Math.round(raw.imageWidth)
        : 640,
    imageHeight:
      typeof raw.imageHeight === 'number' && Number.isFinite(raw.imageHeight) && raw.imageHeight > 0
        ? Math.round(raw.imageHeight)
        : 480,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : now,
  };
}

/**
 * Generates searchable aliases automatically from object name + preset keywords.
 */
export function buildObjectAliases(name: string, extraAliases: string[] = []): string[] {
  const tokens = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && t !== 'my');

  const preset = OBJECT_PRESETS.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const merged = new Set<string>([
    ...tokens,
    ...(preset?.aliases ?? []),
    ...extraAliases.map((a) => a.trim().toLowerCase()).filter(Boolean),
  ]);
  return Array.from(merged).slice(0, 12);
}

/**
 * Deduplicates object names sensibly (e.g. "My Water Bottle" -> "My Water Bottle (2)").
 */
export function deduplicateObjectName(
  desiredName: string,
  existing: SavedObjectMetadata[],
  excludeId?: string,
): {finalName: string; wasRenamed: boolean} {
  const base = desiredName.trim().slice(0, 72) || 'Saved Object';
  const taken = new Set(
    existing
      .filter((item) => item.id !== excludeId)
      .map((item) => item.name.trim().toLowerCase()),
  );
  if (!taken.has(base.toLowerCase())) {
    return {finalName: base, wasRenamed: false};
  }
  let suffix = 2;
  while (taken.has(`${base} (${suffix})`.toLowerCase()) && suffix < 100) {
    suffix += 1;
  }
  return {finalName: `${base} (${suffix})`, wasRenamed: true};
}

/**
 * Reads versioned saved object metadata from localStorage without dropping data on schema upgrades.
 */
export function readSavedObjectsMetadata(
  storage: StorageLike | null = getDefaultStorage(),
): MetadataReadResult {
  if (!storage) {
    return {
      objects: [],
      error: 'Local browser storage is unavailable in this environment.',
      recoveredFromCorruption: false,
    };
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(OBJECT_META_STORAGE_KEY);
  } catch {
    return {
      objects: [],
      error: 'Could not read saved objects from browser storage.',
      recoveredFromCorruption: false,
    };
  }

  if (!raw) {
    return {objects: [], error: null, recoveredFromCorruption: false};
  }

  try {
    const parsed: unknown = JSON.parse(raw);

    // Handle direct legacy array format gracefully without data loss
    const rawList: unknown[] = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && Array.isArray(parsed.objects)
        ? parsed.objects
        : [];

    if (!Array.isArray(parsed) && (!isRecord(parsed) || !Array.isArray(parsed.objects))) {
      throw new Error('Invalid saved object storage envelope');
    }

    const objects = rawList
      .map(sanitizeObjectMetadata)
      .filter((item): item is SavedObjectMetadata => item !== null)
      .slice(0, MAX_SAVED_OBJECTS);

    // Transparently upgrade unversioned/older schemas without dropping valid entries
    if (Array.isArray(parsed) || (isRecord(parsed) && parsed.version !== OBJECT_SCHEMA_VERSION)) {
      writeSavedObjectsMetadata(objects, storage);
    }

    return {objects, error: null, recoveredFromCorruption: false};
  } catch {
    try {
      storage.setItem(OBJECT_CORRUPT_BACKUP_KEY, raw.slice(0, 50_000));
    } catch {
      // Ignore backup write failure
    }
    return {
      objects: [],
      error:
        'Saved object metadata appeared corrupted and could not be parsed cleanly. Any raw backup was preserved locally.',
      recoveredFromCorruption: true,
    };
  }
}

export function writeSavedObjectsMetadata(
  objects: SavedObjectMetadata[],
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) {
    throw new StoragePersistenceError(
      'UNAVAILABLE',
      'Local browser storage is unavailable. Saved objects cannot persist.',
    );
  }

  // Explicitly ensure no image dataUrls accidentally leak into localStorage metadata
  const sanitized = objects.slice(0, MAX_SAVED_OBJECTS).map((obj) => ({
    id: obj.id,
    name: obj.name,
    aliases: obj.aliases,
    category: obj.category,
    description: obj.description,
    imageId: obj.imageId,
    imageMimeType: obj.imageMimeType,
    imageWidth: obj.imageWidth,
    imageHeight: obj.imageHeight,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  }));

  const envelope: PersistedObjectEnvelope = {
    version: OBJECT_SCHEMA_VERSION,
    objects: sanitized,
  };

  try {
    storage.setItem(OBJECT_META_STORAGE_KEY, JSON.stringify(envelope));
  } catch (err) {
    const isQuota =
      err instanceof Error &&
      (err.name === 'QuotaExceededError' || err.message.toLowerCase().includes('quota'));
    throw new StoragePersistenceError(
      isQuota ? 'QUOTA_EXCEEDED' : 'UNAVAILABLE',
      isQuota
        ? 'Browser storage quota was reached. Delete unused objects and try again.'
        : 'Could not save object metadata to local browser storage.',
    );
  }
}

/* ==================== INDEXEDDB IMAGE STORE ==================== */

function openObjectDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
      reject(
        new StoragePersistenceError(
          'UNAVAILABLE',
          'IndexedDB is unavailable in this browser. Reference photos cannot be saved persistently.',
        ),
      );
      return;
    }

    const request = window.indexedDB.open(OBJECT_IDB_NAME, OBJECT_IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OBJECT_IDB_STORE)) {
        db.createObjectStore(OBJECT_IDB_STORE, {keyPath: 'imageId'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        new StoragePersistenceError(
          'IDB_ERROR',
          'Could not open local IndexedDB image database. Check private browsing / storage settings.',
        ),
      );
  });
}

export const browserObjectImageStore: ObjectImageStore = {
  async putImage(record: StoredObjectImageRecord): Promise<void> {
    const db = await openObjectDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OBJECT_IDB_STORE, 'readwrite');
        const store = tx.objectStore(OBJECT_IDB_STORE);
        store.put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(
            new StoragePersistenceError(
              'IDB_ERROR',
              'Failed to save reference photo to IndexedDB storage.',
            ),
          );
      });
    } finally {
      db.close();
    }
  },

  async getImage(imageId: string): Promise<StoredObjectImageRecord | null> {
    const db = await openObjectDatabase();
    try {
      return await new Promise<StoredObjectImageRecord | null>((resolve, reject) => {
        const tx = db.transaction(OBJECT_IDB_STORE, 'readonly');
        const store = tx.objectStore(OBJECT_IDB_STORE);
        const req = store.get(imageId);
        req.onsuccess = () => {
          resolve((req.result as StoredObjectImageRecord | undefined) ?? null);
        };
        req.onerror = () =>
          reject(
            new StoragePersistenceError(
              'IDB_ERROR',
              'Could not load reference photo from local IndexedDB storage.',
            ),
          );
      });
    } finally {
      db.close();
    }
  },

  async deleteImage(imageId: string): Promise<void> {
    const db = await openObjectDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OBJECT_IDB_STORE, 'readwrite');
        tx.objectStore(OBJECT_IDB_STORE).delete(imageId);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(
            new StoragePersistenceError('IDB_ERROR', 'Could not remove photo from IndexedDB.'),
          );
      });
    } finally {
      db.close();
    }
  },

  async clearAll(): Promise<void> {
    const db = await openObjectDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OBJECT_IDB_STORE, 'readwrite');
        tx.objectStore(OBJECT_IDB_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(
            new StoragePersistenceError('IDB_ERROR', 'Could not clear IndexedDB image store.'),
          );
      });
    } finally {
      db.close();
    }
  },
};

/* ==================== NATURAL-LANGUAGE OBJECT MATCHING ==================== */

const SEARCH_STOP_WORDS = new Set([
  'find',
  'locate',
  'search',
  'where',
  'is',
  'are',
  'my',
  'the',
  'a',
  'an',
  'for',
  'me',
  'please',
  'can',
  'you',
  'look',
  'check',
  'get',
  'show',
  'मेरा',
  'मेरी',
  'मेरे',
  'कहाँ',
  'कहां',
  'है',
  'हैं',
  'खोजो',
  'ढूंढो',
  'दिखाओ',
  'कृपया',
]);

export interface ObjectSearchMatchResult {
  matches: SavedObjectMetadata[];
  normalizedQuery: string;
}

export function extractSearchTerms(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !SEARCH_STOP_WORDS.has(token));
}

/**
 * Matches natural language queries like "Find my bottle" or "Where is my school bag?"
 * against saved object names, aliases, categories, and descriptions.
 */
export function matchSavedObjects(
  query: string,
  objects: SavedObjectMetadata[],
): ObjectSearchMatchResult {
  const cleaned = query.trim();
  const terms = extractSearchTerms(cleaned);
  const normalizedQuery = terms.join(' ') || cleaned.toLowerCase();

  if (!normalizedQuery || objects.length === 0) {
    return {matches: [], normalizedQuery};
  }

  const scored: Array<{item: SavedObjectMetadata; score: number}> = [];

  for (const item of objects) {
    const nameLower = item.name.toLowerCase();
    const catLower = item.category.toLowerCase();
    const descLower = item.description.toLowerCase();
    const aliasText = item.aliases.join(' ').toLowerCase();
    let score = 0;

    if (nameLower === normalizedQuery || nameLower === `my ${normalizedQuery}`) {
      score += 100;
    } else if (nameLower.includes(normalizedQuery)) {
      score += 70;
    }

    for (const term of terms) {
      if (item.aliases.includes(term)) {
        score += 45;
      } else if (nameLower.includes(term)) {
        score += 40;
      } else if (aliasText.includes(term)) {
        score += 25;
      } else if (descLower.includes(term)) {
        score += 18;
      } else if (catLower.includes(term)) {
        score += 12;
      }
    }

    if (score > 0) {
      scored.push({item, score});
    }
  }

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    return {matches: [], normalizedQuery};
  }

  // If the top match is a clear exact hit (score >= 100) and much stronger than #2, return just that 1
  if (scored.length > 1 && scored[0].score >= 100 && scored[0].score - scored[1].score >= 40) {
    return {matches: [scored[0].item], normalizedQuery};
  }

  return {
    matches: scored.map((entry) => entry.item),
    normalizedQuery,
  };
}

/* ==================== CRUD ORCHESTRATION + EXPORT/IMPORT ==================== */

export interface CreateSavedObjectInput {
  name: string;
  category: SavedObjectCategory;
  description?: string;
  imageRecord: Omit<StoredObjectImageRecord, 'imageId' | 'updatedAt'>;
}

export interface SaveObjectDependencies {
  storage?: StorageLike | null;
  imageStore?: ObjectImageStore;
}

export async function createSavedObjectEntry(
  input: CreateSavedObjectInput,
  deps: SaveObjectDependencies = {},
): Promise<{entry: SavedObjectMetadata; allObjects: SavedObjectMetadata[]; wasRenamed: boolean}> {
  const storage = deps.storage ?? getDefaultStorage();
  const imageStore = deps.imageStore ?? browserObjectImageStore;

  const {objects: current, error} = readSavedObjectsMetadata(storage);
  if (error && current.length === 0 && !storage) {
    throw new StoragePersistenceError('UNAVAILABLE', error);
  }
  if (current.length >= MAX_SAVED_OBJECTS) {
    throw new StoragePersistenceError(
      'QUOTA_EXCEEDED',
      `Maximum of ${MAX_SAVED_OBJECTS} saved objects reached. Delete an unused item first.`,
    );
  }

  const {finalName, wasRenamed} = deduplicateObjectName(input.name, current);
  const now = new Date().toISOString();
  const id = `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const imageId = `img_${id}`;

  const metadata: SavedObjectMetadata = {
    id,
    name: finalName,
    aliases: buildObjectAliases(finalName),
    category: normalizeCategory(input.category),
    description: (input.description ?? '').trim().slice(0, 300),
    imageId,
    imageMimeType: input.imageRecord.mimeType,
    imageWidth: input.imageRecord.width,
    imageHeight: input.imageRecord.height,
    createdAt: now,
    updatedAt: now,
  };

  // Write binary image to IndexedDB first; only commit metadata if IndexedDB succeeds
  await imageStore.putImage({
    ...input.imageRecord,
    imageId,
    updatedAt: now,
  });

  const next = [metadata, ...current];
  try {
    writeSavedObjectsMetadata(next, storage);
  } catch (err) {
    // Roll back IndexedDB image if metadata save fails so no orphaned blob remains
    await imageStore.deleteImage(imageId).catch(() => {});
    throw err;
  }

  return {entry: metadata, allObjects: next, wasRenamed};
}

export async function updateSavedObjectEntry(
  id: string,
  patch: {
    name?: string;
    category?: SavedObjectCategory;
    description?: string;
    replacementImage?: Omit<StoredObjectImageRecord, 'imageId' | 'updatedAt'>;
  },
  deps: SaveObjectDependencies = {},
): Promise<{entry: SavedObjectMetadata; allObjects: SavedObjectMetadata[]; wasRenamed: boolean}> {
  const storage = deps.storage ?? getDefaultStorage();
  const imageStore = deps.imageStore ?? browserObjectImageStore;

  const {objects: current} = readSavedObjectsMetadata(storage);
  const target = current.find((o) => o.id === id);
  if (!target) {
    throw new StoragePersistenceError('INVALID_DATA', 'The selected object could not be found.');
  }

  const now = new Date().toISOString();
  let finalName = target.name;
  let wasRenamed = false;
  if (typeof patch.name === 'string' && patch.name.trim()) {
    const dedup = deduplicateObjectName(patch.name, current, id);
    finalName = dedup.finalName;
    wasRenamed = dedup.wasRenamed;
  }

  if (patch.replacementImage) {
    await imageStore.putImage({
      ...patch.replacementImage,
      imageId: target.imageId,
      updatedAt: now,
    });
  }

  const updated: SavedObjectMetadata = {
    ...target,
    name: finalName,
    aliases: buildObjectAliases(finalName, target.aliases),
    category: patch.category ? normalizeCategory(patch.category) : target.category,
    description:
      typeof patch.description === 'string'
        ? patch.description.trim().slice(0, 300)
        : target.description,
    imageMimeType: patch.replacementImage?.mimeType ?? target.imageMimeType,
    imageWidth: patch.replacementImage?.width ?? target.imageWidth,
    imageHeight: patch.replacementImage?.height ?? target.imageHeight,
    updatedAt: now,
  };

  const next = current.map((o) => (o.id === id ? updated : o));
  writeSavedObjectsMetadata(next, storage);
  return {entry: updated, allObjects: next, wasRenamed};
}

export async function deleteSavedObjectEntry(
  id: string,
  deps: SaveObjectDependencies = {},
): Promise<SavedObjectMetadata[]> {
  const storage = deps.storage ?? getDefaultStorage();
  const imageStore = deps.imageStore ?? browserObjectImageStore;

  const {objects: current} = readSavedObjectsMetadata(storage);
  const target = current.find((o) => o.id === id);
  const next = current.filter((o) => o.id !== id);
  writeSavedObjectsMetadata(next, storage);

  if (target) {
    await imageStore.deleteImage(target.imageId).catch(() => {});
  }
  return next;
}

export async function clearAllSavedObjects(deps: SaveObjectDependencies = {}): Promise<void> {
  const storage = deps.storage ?? getDefaultStorage();
  const imageStore = deps.imageStore ?? browserObjectImageStore;

  if (storage) {
    storage.removeItem(OBJECT_META_STORAGE_KEY);
  }
  await imageStore.clearAll();
}

export interface ExportedSavedObjectBundle {
  app: 'ACCESSIFY';
  schemaVersion: number;
  exportedAt: string;
  items: Array<{
    metadata: SavedObjectMetadata;
    imageDataUrl?: string;
  }>;
}

export function validateImportBundle(raw: unknown): ExportedSavedObjectBundle {
  if (!isRecord(raw) || raw.app !== 'ACCESSIFY' || !Array.isArray(raw.items)) {
    throw new StoragePersistenceError(
      'INVALID_DATA',
      'Invalid ACCESSIFY object backup file format.',
    );
  }
  if (raw.items.length > MAX_SAVED_OBJECTS) {
    throw new StoragePersistenceError(
      'INVALID_DATA',
      `Backup contains more than ${MAX_SAVED_OBJECTS} items.`,
    );
  }

  const validItems: ExportedSavedObjectBundle['items'] = [];
  for (const row of raw.items) {
    if (!isRecord(row)) continue;
    const meta = sanitizeObjectMetadata(row.metadata);
    if (!meta) continue;

    let safeDataUrl: string | undefined;
    if (typeof row.imageDataUrl === 'string' && row.imageDataUrl.trim()) {
      const trimmed = row.imageDataUrl.trim();
      if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
        throw new StoragePersistenceError(
          'INVALID_DATA',
          `Backup item "${meta.name}" contains an invalid image format.`,
        );
      }
      if (trimmed.length * 0.75 > MAX_IMPORT_IMAGE_BYTES) {
        throw new StoragePersistenceError(
          'INVALID_DATA',
          `Backup item "${meta.name}" exceeds the 2 MB reference photo limit.`,
        );
      }
      safeDataUrl = trimmed;
    }

    validItems.push({metadata: meta, ...(safeDataUrl ? {imageDataUrl: safeDataUrl} : {})});
  }

  if (validItems.length === 0) {
    throw new StoragePersistenceError(
      'INVALID_DATA',
      'No valid saved objects were found in the imported file.',
    );
  }

  return {
    app: 'ACCESSIFY',
    schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : OBJECT_SCHEMA_VERSION,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    items: validItems,
  };
}
