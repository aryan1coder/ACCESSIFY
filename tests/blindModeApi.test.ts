import {after, before, describe, it} from 'node:test';
import assert from 'node:assert/strict';
import type {Server} from 'node:http';
import {createApiApp} from '../server.ts';
import {
  estimateDataUrlBytes,
  frameDiffScore,
  isLikelyDuplicateDescription,
} from '../src/utils/visionHelpers.ts';

describe('visionHelpers & Blind Mode API validation', () => {
  let server: Server;
  let baseUrl = '';
  const originalKey = process.env.GEMINI_API_KEY;

  before(async () => {
    const app = createApiApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (originalKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalKey;
    }
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('calculates frame signature differences and detects duplicate scene summaries', () => {
    const sigA = new Uint8Array([10, 20, 30, 40]);
    const sigB = new Uint8Array([10, 20, 30, 40]);
    const sigC = new Uint8Array([50, 60, 70, 80]);

    assert.equal(frameDiffScore(sigA, sigB), 0);
    assert.equal(frameDiffScore(sigA, sigC), 40);
    assert.equal(frameDiffScore(null, sigA), 255);

    assert.equal(
      isLikelyDuplicateDescription(
        'A wooden desk with a laptop in front of you.',
        'A wooden desk with a laptop in front of you!',
      ),
      true,
    );
    assert.equal(
      isLikelyDuplicateDescription(
        'A wooden desk with a laptop in front of you.',
        'A person holding a coffee mug walked into the doorway on the left.',
      ),
      false,
    );

    assert.equal(estimateDataUrlBytes('data:image/jpeg;base64,AAAA'), 3);
    assert.equal(estimateDataUrlBytes(''), 0);
  });

  it('reports health capabilities via GET /api/health', async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      status: string;
      configured: boolean;
      capabilities: Record<string, boolean>;
    };
    assert.equal(body.status, 'ok');
    assert.equal(body.configured, false);
    assert.equal(body.capabilities.liveSceneGuide, true);
    assert.equal(body.capabilities.visionQuestions, true);
    assert.equal(body.capabilities.findMyObject, true);
    assert.equal(body.capabilities.whatsChanged, true);
    assert.equal(body.capabilities.conversationSummary, true);
    assert.equal(body.capabilities.documentExplainer, true);
  });

  it('returns clear 503 error when GEMINI_API_KEY is missing', async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await fetch(`${baseUrl}/api/live-scene`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({imageBase64: 'data:image/jpeg;base64,AAAA'}),
    });
    assert.equal(res.status, 503);
    const body = (await res.json()) as {code?: string; error?: string};
    assert.equal(body.code, 'API_KEY_MISSING');
    assert.ok(body.error && body.error.length > 0);
  });

  it('validates /api/live-scene, /api/vision-question, and /api/analyze-image inputs cleanly', async () => {
    process.env.GEMINI_API_KEY = 'test-key-for-validation-only';

    const missingFrame = await fetch(`${baseUrl}/api/live-scene`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({}),
    });
    assert.equal(missingFrame.status, 400);

    const badMime = await fetch(`${baseUrl}/api/live-scene`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        imageBase64: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
        mimeType: 'image/gif',
      }),
    });
    assert.equal(badMime.status, 400);

    const corruptPng = await fetch(`${baseUrl}/api/analyze-image`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        imageBase64: 'data:image/png;base64,AAAA',
        mimeType: 'image/png',
      }),
    });
    assert.equal(corruptPng.status, 400);

    const emptyQuestion = await fetch(`${baseUrl}/api/vision-question`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({question: '   '}),
    });
    assert.equal(emptyQuestion.status, 400);

    const tooLongQuestion = await fetch(`${baseUrl}/api/vision-question`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({question: 'x'.repeat(1001)}),
    });
    assert.equal(tooLongQuestion.status, 400);
  });

  it('validates ACCESSIFY 2.0 endpoints (/api/find-object, /api/compare-scenes, /api/summarize-conversation, /api/explain-document)', async () => {
    delete process.env.GEMINI_API_KEY;
    const noKeyFind = await fetch(`${baseUrl}/api/find-object`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({}),
    });
    assert.equal(noKeyFind.status, 503);

    process.env.GEMINI_API_KEY = 'test-key-for-validation-only';

    const missingObjectName = await fetch(`${baseUrl}/api/find-object`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        sceneImageBase64: 'data:image/jpeg;base64,/9j/4AAQ',
        referenceImageBase64: 'data:image/jpeg;base64,/9j/4AAQ',
      }),
    });
    assert.equal(missingObjectName.status, 400);

    const badRefFind = await fetch(`${baseUrl}/api/find-object`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        objectName: 'My Keys',
        sceneImageBase64: 'data:image/jpeg;base64,/9j/4AAQ',
        referenceImageBase64: 'data:image/png;base64,AAAA',
        referenceMimeType: 'image/png',
      }),
    });
    assert.equal(badRefFind.status, 400);

    const missingBeforeCompare = await fetch(`${baseUrl}/api/compare-scenes`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        afterImageBase64: 'data:image/jpeg;base64,/9j/4AAQ',
      }),
    });
    assert.equal(missingBeforeCompare.status, 400);

    const emptyTranscript = await fetch(`${baseUrl}/api/summarize-conversation`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({transcript: '   '}),
    });
    assert.equal(emptyTranscript.status, 400);

    const emptyDoc = await fetch(`${baseUrl}/api/explain-document`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({}),
    });
    assert.equal(emptyDoc.status, 400);

    const badPdfMime = await fetch(`${baseUrl}/api/explain-document`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        fileBase64: 'data:application/zip;base64,AAAA',
        mimeType: 'application/zip',
      }),
    });
    assert.equal(badPdfMime.status, 400);
  });
});
