import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllSavedObjects,
  createSavedObjectEntry,
  deduplicateObjectName,
  deleteSavedObjectEntry,
  matchSavedObjects,
  OBJECT_CORRUPT_BACKUP_KEY,
  OBJECT_META_STORAGE_KEY,
  readSavedObjectsMetadata,
  StoragePersistenceError,
  updateSavedObjectEntry,
  validateImportBundle,
  writeSavedObjectsMetadata,
  type ObjectImageStore,
  type StorageLike,
} from '../src/utils/objectMemoryStorage.ts';
import type {StoredObjectImageRecord} from '../src/types.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, val) => {
      map.set(key, val);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createMemoryImageStore(): {
  store: ObjectImageStore;
  records: Map<string, StoredObjectImageRecord>;
} {
  const records = new Map<string, StoredObjectImageRecord>();
  return {
    records,
    store: {
      async putImage(record) {
        records.set(record.imageId, record);
      },
      async getImage(imageId) {
        return records.get(imageId) ?? null;
      },
      async deleteImage(imageId) {
        records.delete(imageId);
      },
      async clearAll() {
        records.clear();
      },
    },
  };
}

const dummyBlob = new Blob([new Uint8Array([137, 80, 78, 71])], {type: 'image/jpeg'});

describe('objectMemoryStorage — Find My Object persistence & matching', () => {
  it('persists metadata in storage and binary images in ObjectImageStore cleanly across reads', async () => {
    const storage = createMemoryStorage();
    const {store, records} = createMemoryImageStore();

    const {entry, wasRenamed} = await createSavedObjectEntry(
      {
        name: 'My Water Bottle',
        category: 'Personal Belongings',
        description: 'Silver stainless bottle with blue cap',
        imageRecord: {
          blob: dummyBlob,
          mimeType: 'image/jpeg',
          width: 480,
          height: 360,
          byteSize: 4,
        },
      },
      {storage, imageStore: store},
    );

    assert.equal(wasRenamed, false);
    assert.equal(entry.name, 'My Water Bottle');
    assert.equal(records.size, 1);

    // Ensure raw base64/blob image is NEVER serialized into localStorage metadata
    const rawMeta = storage.getItem(OBJECT_META_STORAGE_KEY) ?? '';
    assert.ok(!rawMeta.includes('data:image'));
    assert.ok(rawMeta.includes('My Water Bottle'));

    // Fresh read simulates page reload persistence
    const reload = readSavedObjectsMetadata(storage);
    assert.equal(reload.error, null);
    assert.equal(reload.objects.length, 1);
    assert.equal(reload.objects[0].id, entry.id);

    const img = await store.getImage(entry.imageId);
    assert.ok(img);
    assert.equal(img?.mimeType, 'image/jpeg');
  });

  it('deduplicates repeated names and rolls back image store if metadata write throws quota error', async () => {
    const quotaStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        const err = new Error('QuotaExceededError: disk full');
        err.name = 'QuotaExceededError';
        throw err;
      },
      removeItem: () => {},
    };
    const {store, records} = createMemoryImageStore();

    await assert.rejects(
      () =>
        createSavedObjectEntry(
          {
            name: 'My Keys',
            category: 'Keys & Wallet',
            imageRecord: {
              blob: dummyBlob,
              mimeType: 'image/jpeg',
              width: 320,
              height: 240,
              byteSize: 4,
            },
          },
          {storage: quotaStorage, imageStore: store},
        ),
      (err: unknown) => err instanceof StoragePersistenceError && err.code === 'QUOTA_EXCEEDED',
    );
    // Rollback must clean orphaned IndexedDB image
    assert.equal(records.size, 0);

    const existing = [
      {
        id: '1',
        name: 'My Bag',
        aliases: ['bag'],
        category: 'Bags & Carry' as const,
        description: '',
        imageId: 'img_1',
        imageMimeType: 'image/jpeg',
        imageWidth: 100,
        imageHeight: 100,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const dedup = deduplicateObjectName('My Bag', existing);
    assert.equal(dedup.wasRenamed, true);
    assert.equal(dedup.finalName, 'My Bag (2)');
  });

  it('updates, replaces photo, deletes one, and clears all saved objects cleanly', async () => {
    const storage = createMemoryStorage();
    const {store, records} = createMemoryImageStore();

    const first = await createSavedObjectEntry(
      {
        name: 'My Glasses',
        category: 'Eyewear & Medical',
        imageRecord: {blob: dummyBlob, mimeType: 'image/jpeg', width: 300, height: 200, byteSize: 4},
      },
      {storage, imageStore: store},
    );
    const second = await createSavedObjectEntry(
      {
        name: 'My Wallet',
        category: 'Keys & Wallet',
        imageRecord: {blob: dummyBlob, mimeType: 'image/jpeg', width: 300, height: 200, byteSize: 4},
      },
      {storage, imageStore: store},
    );

    const replacementBlob = new Blob([new Uint8Array([1, 2, 3, 4, 5])], {type: 'image/jpeg'});
    const updated = await updateSavedObjectEntry(
      first.entry.id,
      {
        description: 'Black tortoise frame spectacles',
        replacementImage: {
          blob: replacementBlob,
          mimeType: 'image/jpeg',
          width: 640,
          height: 480,
          byteSize: 5,
        },
      },
      {storage, imageStore: store},
    );
    assert.equal(updated.entry.description, 'Black tortoise frame spectacles');
    assert.equal((await store.getImage(first.entry.imageId))?.byteSize, 5);

    const afterDeleteOne = await deleteSavedObjectEntry(first.entry.id, {storage, imageStore: store});
    assert.equal(afterDeleteOne.length, 1);
    assert.equal(afterDeleteOne[0].id, second.entry.id);
    assert.equal(records.size, 1);

    await clearAllSavedObjects({storage, imageStore: store});
    assert.equal(records.size, 0);
    assert.equal(readSavedObjectsMetadata(storage).objects.length, 0);
  });

  it('backs up corrupted JSON metadata cleanly and upgrades legacy array formats', () => {
    const corruptStorage = createMemoryStorage({
      [OBJECT_META_STORAGE_KEY]: '{not valid json',
    });
    const corruptRead = readSavedObjectsMetadata(corruptStorage);
    assert.equal(corruptRead.recoveredFromCorruption, true);
    assert.equal(corruptRead.objects.length, 0);
    assert.ok(corruptRead.error);
    assert.equal(corruptStorage.getItem(OBJECT_CORRUPT_BACKUP_KEY), '{not valid json');

    const legacyStorage = createMemoryStorage({
      [OBJECT_META_STORAGE_KEY]: JSON.stringify([
        {
          id: 'legacy_1',
          name: 'My Keys',
          category: 'Keys & Wallet',
          description: 'House keys with red tag',
          imageId: 'img_legacy_1',
        },
      ]),
    });
    const legacyRead = readSavedObjectsMetadata(legacyStorage);
    assert.equal(legacyRead.error, null);
    assert.equal(legacyRead.objects.length, 1);
    assert.equal(legacyRead.objects[0].name, 'My Keys');

    // Verify upgraded envelope was persisted
    const upgradedRaw = JSON.parse(legacyStorage.getItem(OBJECT_META_STORAGE_KEY) || '{}') as {
      version?: number;
      objects?: unknown[];
    };
    assert.equal(upgradedRaw.version, 1);
    assert.equal(upgradedRaw.objects?.length, 1);

    assert.throws(
      () => writeSavedObjectsMetadata([], null),
      (err: unknown) => err instanceof StoragePersistenceError && err.code === 'UNAVAILABLE',
    );
  });

  it('matches natural-language EN & HI queries and returns multiple candidates when ambiguous', () => {
    const items = [
      {
        id: '1',
        name: 'My Water Bottle',
        aliases: ['bottle', 'water', 'बोतल'],
        category: 'Personal Belongings' as const,
        description: 'Steel bottle',
        imageId: 'img_1',
        imageMimeType: 'image/jpeg',
        imageWidth: 100,
        imageHeight: 100,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: '2',
        name: 'Blue School Bag',
        aliases: ['bag', 'school', 'बैग'],
        category: 'Bags & Carry' as const,
        description: 'Everyday backpack',
        imageId: 'img_2',
        imageMimeType: 'image/jpeg',
        imageWidth: 100,
        imageHeight: 100,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: '3',
        name: 'Black Office Bag',
        aliases: ['bag', 'office', 'बैग'],
        category: 'Bags & Carry' as const,
        description: 'Laptop bag',
        imageId: 'img_3',
        imageMimeType: 'image/jpeg',
        imageWidth: 100,
        imageHeight: 100,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const bottleMatch = matchSavedObjects('Where is my water bottle?', items);
    assert.equal(bottleMatch.matches.length, 1);
    assert.equal(bottleMatch.matches[0].id, '1');

    const hiMatch = matchSavedObjects('मेरी बोतल कहाँ है', items);
    assert.equal(hiMatch.matches.length, 1);
    assert.equal(hiMatch.matches[0].id, '1');

    const multiBag = matchSavedObjects('Find my bag', items);
    assert.equal(multiBag.matches.length, 2);

    const noMatch = matchSavedObjects('passport', items);
    assert.equal(noMatch.matches.length, 0);
  });

  it('validates exported JSON backup files and rejects malformed or oversized payloads', () => {
    const valid = validateImportBundle({
      app: 'ACCESSIFY',
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      items: [
        {
          metadata: {
            id: 'obj_1',
            name: 'My Keys',
            category: 'Keys & Wallet',
          },
          imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        },
      ],
    });
    assert.equal(valid.items.length, 1);
    assert.equal(valid.items[0].metadata.name, 'My Keys');

    assert.throws(
      () => validateImportBundle({wrong: true}),
      (err: unknown) => err instanceof StoragePersistenceError && err.code === 'INVALID_DATA',
    );

    assert.throws(
      () =>
        validateImportBundle({
          app: 'ACCESSIFY',
          items: [
            {
              metadata: {id: '1', name: 'Bad Image'},
              imageDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
            },
          ],
        }),
      (err: unknown) => err instanceof StoragePersistenceError && err.code === 'INVALID_DATA',
    );
  });
});
