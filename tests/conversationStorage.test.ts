import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllSavedConversations,
  CONVERSATION_STORAGE_KEY,
  deleteConversationSession,
  readSavedConversations,
  saveConversationSession,
} from '../src/utils/conversationStorage.ts';
import type {StorageLike} from '../src/utils/objectMemoryStorage.ts';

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

describe('conversationStorage — explicit-consent conversation memory', () => {
  it('stays empty by default and only persists when explicitly saved', () => {
    const storage = createMemoryStorage();
    assert.deepEqual(readSavedConversations(storage), []);

    const saved = saveConversationSession(
      {
        title: 'Clinic Checkup',
        turns: [
          {id: '1', speaker: 'Speaker', text: 'Take one tablet after dinner.', timestamp: '10:05'},
          {id: '2', speaker: 'Me', text: 'Got it, thank you.', timestamp: '10:06'},
        ],
        summary: {
          summary: 'Doctor advised taking one tablet after dinner.',
          keyPoints: ['Take one tablet after dinner'],
          actionItems: ['Set an evening reminder'],
          topics: ['Medication'],
        },
      },
      storage,
    );

    assert.equal(saved.length, 1);
    const reloaded = readSavedConversations(storage);
    assert.equal(reloaded.length, 1);
    assert.equal(reloaded[0].title, 'Clinic Checkup');
    assert.equal(reloaded[0].summary?.actionItems[0], 'Set an evening reminder');

    const afterDelete = deleteConversationSession(reloaded[0].id, storage);
    assert.equal(afterDelete.length, 0);

    saveConversationSession(
      {
        title: 'Lecture Notes',
        turns: [{id: '3', text: 'Exam is next Friday.', timestamp: '11:00'}],
        summary: null,
      },
      storage,
    );
    assert.equal(readSavedConversations(storage).length, 1);
    clearAllSavedConversations(storage);
    assert.equal(readSavedConversations(storage).length, 0);
  });

  it('handles corrupted storage JSON safely without crashing', () => {
    const badStorage = createMemoryStorage({
      [CONVERSATION_STORAGE_KEY]: 'corrupted{{json',
    });
    assert.deepEqual(readSavedConversations(badStorage), []);
  });
});
