import {describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {
  canStartVoice,
  createInitialVoiceSnapshot,
  extractCommandAfterWakeWord,
  getWakeConfirmationText,
  isCaptureCommandMatch,
  isWakeWordMatch,
  MAX_VOICE_RESTARTS,
  transitionVoiceMachine,
} from '../src/utils/voiceStateMachine.ts';

describe('voiceStateMachine', () => {
  it('transitions cleanly through IDLE -> INITIALIZING -> LISTENING -> PROCESSING -> SPEAKING -> LISTENING', () => {
    let snap = createInitialVoiceSnapshot();
    assert.equal(snap.state, 'IDLE');
    assert.equal(canStartVoice(snap), true);

    snap = transitionVoiceMachine(snap, {type: 'REQUEST_START', mode: 'wake'});
    assert.equal(snap.state, 'INITIALIZING');
    assert.equal(snap.listeningMode, 'wake');

    snap = transitionVoiceMachine(snap, {type: 'RECOGNITION_STARTED'});
    assert.equal(snap.state, 'LISTENING');

    snap = transitionVoiceMachine(snap, {type: 'TRANSCRIPT_CAPTURED'});
    assert.equal(snap.state, 'PROCESSING');

    snap = transitionVoiceMachine(snap, {type: 'BEGIN_SPEAKING'});
    assert.equal(snap.state, 'SPEAKING');

    // Duplicate start must be ignored while SPEAKING or PROCESSING
    const blocked = transitionVoiceMachine(snap, {type: 'REQUEST_START', mode: 'command'});
    assert.equal(blocked.state, 'SPEAKING');

    snap = transitionVoiceMachine(snap, {
      type: 'SPEAKING_ENDED',
      resumeListening: true,
      nextMode: 'command',
    });
    assert.equal(snap.state, 'INITIALIZING');
    assert.equal(snap.listeningMode, 'command');

    snap = transitionVoiceMachine(snap, {type: 'RECOGNITION_STARTED'});
    assert.equal(snap.state, 'LISTENING');
    assert.equal(snap.listeningMode, 'command');

    snap = transitionVoiceMachine(snap, {type: 'STOP'});
    assert.equal(snap.state, 'IDLE');
    assert.equal(snap.listeningMode, 'wake');
  });

  it('prevents infinite SpeechRecognition restart loops by bounding restarts to MAX_VOICE_RESTARTS', () => {
    let snap = transitionVoiceMachine(createInitialVoiceSnapshot(), {
      type: 'REQUEST_START',
      mode: 'wake',
    });
    snap = transitionVoiceMachine(snap, {type: 'RECOGNITION_STARTED'});

    for (let i = 0; i < MAX_VOICE_RESTARTS; i++) {
      snap = transitionVoiceMachine(snap, {type: 'RECOGNITION_ENDED', canRestart: true});
      assert.equal(snap.state, 'INITIALIZING');
      assert.equal(snap.restartCount, i + 1);
      snap = transitionVoiceMachine(snap, {type: 'RECOGNITION_STARTED'});
    }

    // Exceeding MAX_VOICE_RESTARTS stops gracefully to IDLE
    snap = transitionVoiceMachine(snap, {type: 'RECOGNITION_ENDED', canRestart: true});
    assert.equal(snap.state, 'IDLE');
    assert.equal(snap.restartCount, 0);
  });

  it('stops cleanly on fatal recognition errors or SPEAKING_ENDED without resume', () => {
    let snap = transitionVoiceMachine(createInitialVoiceSnapshot(), {
      type: 'REQUEST_START',
      mode: 'wake',
    });
    snap = transitionVoiceMachine(snap, {type: 'RECOGNITION_ERROR', fatal: false});
    assert.equal(snap.state, 'INITIALIZING');

    snap = transitionVoiceMachine(snap, {type: 'RECOGNITION_ERROR', fatal: true});
    assert.equal(snap.state, 'IDLE');

    snap = transitionVoiceMachine(snap, {type: 'BEGIN_SPEAKING'});
    assert.equal(snap.state, 'SPEAKING');
    snap = transitionVoiceMachine(snap, {type: 'SPEAKING_ENDED', resumeListening: false});
    assert.equal(snap.state, 'IDLE');
  });

  it('recognizes English and Hindi Hello wake words and extracts inline commands', () => {
    assert.equal(isWakeWordMatch('Hello'), true);
    assert.equal(isWakeWordMatch('  hey accessify! '), true);
    assert.equal(isWakeWordMatch('हैलो'), true);
    assert.equal(isWakeWordMatch('हेलो एक्सेसिफाई'), true);
    assert.equal(isWakeWordMatch('नमस्ते'), true);
    assert.equal(isWakeWordMatch('what color is my shirt'), false);

    assert.equal(extractCommandAfterWakeWord('Hello'), null);
    assert.equal(extractCommandAfterWakeWord('Hey ACCESSIFY'), null);
    assert.equal(extractCommandAfterWakeWord('हैलो'), null);
    assert.equal(
      extractCommandAfterWakeWord('Hello, mere saamne kya hai?'),
      'mere saamne kya hai?',
    );
    assert.equal(
      extractCommandAfterWakeWord('Hey ACCESSIFY what is on the table'),
      'what is on the table',
    );
    assert.equal(extractCommandAfterWakeWord('हैलो सामने क्या रखा है?'), 'सामने क्या रखा है?');
  });

  it('matches capture voice commands and returns localized wake confirmation phrases', () => {
    assert.equal(isCaptureCommandMatch('please describe this'), true);
    assert.equal(isCaptureCommandMatch('take a photo'), true);
    assert.equal(isCaptureCommandMatch('क्या दिख रहा है'), true);
    assert.equal(isCaptureCommandMatch('hello'), false);

    assert.equal(
      getWakeConfirmationText('hi'),
      'ACCESSIFY ready hai. Bataiye, main aapki kya madad kar sakta hoon?',
    );
    assert.equal(
      getWakeConfirmationText('en'),
      'ACCESSIFY is ready. Tell me, how can I help you?',
    );
  });
});
