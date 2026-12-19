import type {
  ConversationSessionRecord,
  ConversationSummaryResult,
  ConversationTranscriptTurn,
} from '../types';
import type {StorageLike} from './objectMemoryStorage';

export const CONVERSATION_STORAGE_KEY = 'accessify_saved_conversations_v1';
export const MAX_SAVED_CONVERSATIONS = 25;

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeTurn(raw: unknown): ConversationTranscriptTurn | null {
  if (!isRecord(raw)) return null;
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, 2000) : '';
  if (!text) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `${Date.now()}-${Math.random()}`,
    ...(typeof raw.speaker === 'string' && raw.speaker.trim()
      ? {speaker: raw.speaker.trim().slice(0, 40)}
      : {}),
    text,
    timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : '',
  };
}

function sanitizeSummary(raw: unknown): ConversationSummaryResult | null {
  if (!isRecord(raw)) return null;
  const summary = typeof raw.summary === 'string' ? raw.summary.trim() : '';
  if (!summary) return null;
  const strArr = (v: unknown) =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 15)
      : [];
  return {
    summary,
    keyPoints: strArr(raw.keyPoints),
    actionItems: strArr(raw.actionItems),
    topics: strArr(raw.topics),
  };
}

export function readSavedConversations(
  storage: StorageLike | null = getDefaultStorage(),
): ConversationSessionRecord[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CONVERSATION_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const sessions: ConversationSessionRecord[] = [];
    for (const item of parsed) {
      if (!isRecord(item) || typeof item.id !== 'string' || !Array.isArray(item.turns)) continue;
      const turns = item.turns
        .map(sanitizeTurn)
        .filter((t): t is ConversationTranscriptTurn => t !== null)
        .slice(-200);
      if (turns.length === 0) continue;
      sessions.push({
        id: item.id,
        title:
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim().slice(0, 100)
            : 'Saved Conversation',
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
        turns,
        summary: sanitizeSummary(item.summary),
      });
      if (sessions.length >= MAX_SAVED_CONVERSATIONS) break;
    }
    return sessions;
  } catch {
    return [];
  }
}

export function saveConversationSession(
  session: Omit<ConversationSessionRecord, 'id' | 'createdAt'>,
  storage: StorageLike | null = getDefaultStorage(),
): ConversationSessionRecord[] {
  if (!storage) {
    throw new Error('Local browser storage is unavailable.');
  }
  const existing = readSavedConversations(storage);
  const entry: ConversationSessionRecord = {
    id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    title: session.title.trim().slice(0, 100) || 'Conversation Session',
    turns: session.turns.slice(-200),
    summary: session.summary,
  };
  const next = [entry, ...existing].slice(0, MAX_SAVED_CONVERSATIONS);
  storage.setItem(CONVERSATION_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function deleteConversationSession(
  id: string,
  storage: StorageLike | null = getDefaultStorage(),
): ConversationSessionRecord[] {
  const next = readSavedConversations(storage).filter((s) => s.id !== id);
  if (storage) {
    storage.setItem(CONVERSATION_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function clearAllSavedConversations(
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (storage) {
    storage.removeItem(CONVERSATION_STORAGE_KEY);
  }
}
