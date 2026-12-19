export type VoiceState = 'IDLE' | 'INITIALIZING' | 'LISTENING' | 'PROCESSING' | 'SPEAKING';

export type ListeningMode = 'wake' | 'command';

export type VoiceTransitionEvent =
  | {type: 'REQUEST_START'; mode: ListeningMode}
  | {type: 'RECOGNITION_STARTED'}
  | {type: 'RECOGNITION_ENDED'; canRestart: boolean}
  | {type: 'RECOGNITION_ERROR'; fatal: boolean}
  | {type: 'TRANSCRIPT_CAPTURED'}
  | {type: 'BEGIN_SPEAKING'}
  | {type: 'SPEAKING_ENDED'; resumeListening: boolean; nextMode?: ListeningMode}
  | {type: 'STOP'};

export interface VoiceMachineSnapshot {
  state: VoiceState;
  listeningMode: ListeningMode;
  restartCount: number;
}

export const MAX_VOICE_RESTARTS = 4;

const WAKE_WORD_PREFIX_RE =
  /^\s*(?:hey\s+accessify|hello\s+accessify|hi\s+accessify|ok\s+accessify|accessify|hello|hallo|hlo|हैलो|हेलो|हैल्लो|हेल्लो|नमस्ते|सुनो)\b[\s,!?.।:-]*/i;

const WAKE_WORD_ANYWHERE_RE =
  /(?:\b(?:hey\s+accessify|hello\s+accessify|hi\s+accessify|ok\s+accessify|hello|hallo|hlo)\b|हैलो|हेलो|हैल्लो|हेल्लो|नमस्ते)/i;

const CAPTURE_COMMAND_RE =
  /\b(capture|take a photo|take a picture|click a photo|describe this|kya dikh raha hai)\b|फोटो लो|फोटो खींचो|क्या दिख रहा है/i;

export function createInitialVoiceSnapshot(): VoiceMachineSnapshot {
  return {
    state: 'IDLE',
    listeningMode: 'wake',
    restartCount: 0,
  };
}

export function canStartVoice(snapshot: VoiceMachineSnapshot): boolean {
  return snapshot.state === 'IDLE';
}

export function transitionVoiceMachine(
  current: VoiceMachineSnapshot,
  event: VoiceTransitionEvent,
): VoiceMachineSnapshot {
  switch (event.type) {
    case 'STOP':
      return {
        state: 'IDLE',
        listeningMode: 'wake',
        restartCount: 0,
      };

    case 'REQUEST_START':
      if (current.state === 'PROCESSING' || current.state === 'SPEAKING') {
        return current;
      }
      return {
        state: 'INITIALIZING',
        listeningMode: event.mode,
        restartCount: 0,
      };

    case 'RECOGNITION_STARTED':
      if (current.state === 'IDLE' || current.state === 'PROCESSING' || current.state === 'SPEAKING') {
        return current;
      }
      return {
        ...current,
        state: 'LISTENING',
      };

    case 'RECOGNITION_ENDED': {
      if (current.state === 'IDLE' || current.state === 'PROCESSING' || current.state === 'SPEAKING') {
        return current;
      }
      if (event.canRestart && current.restartCount < MAX_VOICE_RESTARTS) {
        return {
          ...current,
          state: 'INITIALIZING',
          restartCount: current.restartCount + 1,
        };
      }
      return {
        state: 'IDLE',
        listeningMode: 'wake',
        restartCount: 0,
      };
    }

    case 'RECOGNITION_ERROR':
      if (event.fatal) {
        return {
          state: 'IDLE',
          listeningMode: 'wake',
          restartCount: 0,
        };
      }
      return current;

    case 'TRANSCRIPT_CAPTURED':
      if (current.state === 'IDLE') return current;
      return {
        ...current,
        state: 'PROCESSING',
        restartCount: 0,
      };

    case 'BEGIN_SPEAKING':
      return {
        ...current,
        state: 'SPEAKING',
        restartCount: 0,
      };

    case 'SPEAKING_ENDED':
      if (current.state !== 'SPEAKING') return current;
      if (event.resumeListening) {
        return {
          state: 'INITIALIZING',
          listeningMode: event.nextMode ?? 'wake',
          restartCount: 0,
        };
      }
      return {
        state: 'IDLE',
        listeningMode: 'wake',
        restartCount: 0,
      };

    default:
      return current;
  }
}

/**
 * Returns true if the transcript contains a supported wake word ("Hello", "Hey ACCESSIFY", Hindi equivalents).
 */
export function isWakeWordMatch(transcript: string): boolean {
  const cleaned = transcript.trim();
  if (!cleaned) return false;
  return WAKE_WORD_ANYWHERE_RE.test(cleaned);
}

/**
 * Returns true if the user asked to capture and describe a photo.
 */
export function isCaptureCommandMatch(transcript: string): boolean {
  const cleaned = transcript.trim();
  if (!cleaned) return false;
  return CAPTURE_COMMAND_RE.test(cleaned);
}

/**
 * If a user says "Hello, mere saamne kya hai?" in one breath, extracts the question after the wake phrase.
 * If only "Hello" was spoken, returns null so the assistant speaks confirmation and listens for the question.
 */
export function extractCommandAfterWakeWord(transcript: string): string | null {
  const trimmed = transcript.trim();
  if (!trimmed || !isWakeWordMatch(trimmed)) return null;

  if (WAKE_WORD_PREFIX_RE.test(trimmed)) {
    const remainder = trimmed.replace(WAKE_WORD_PREFIX_RE, '').trim();
    return remainder.length >= 2 ? remainder : null;
  }

  const match = WAKE_WORD_ANYWHERE_RE.exec(trimmed);
  if (!match) return null;
  const after = trimmed
    .slice(match.index + match[0].length)
    .replace(/^[\s,!?.।:-]+/, '')
    .trim();
  return after.length >= 2 ? after : null;
}

export function getWakeConfirmationText(language: 'en' | 'hi'): string {
  return language === 'hi'
    ? 'ACCESSIFY ready hai. Bataiye, main aapki kya madad kar sakta hoon?'
    : 'ACCESSIFY is ready. Tell me, how can I help you?';
}
