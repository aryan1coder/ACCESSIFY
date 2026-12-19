import dotenv from 'dotenv';
import express, {type Request, type Response} from 'express';
import path from 'path';
import fs from 'fs';
import {fileURLToPath} from 'url';
import {GoogleGenAI} from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MODEL_NAME = 'gemini-helium';

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
  });
}

function estimateBase64Bytes(base64: string): number {
  const cleaned = base64.replace(/\s+/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

function stripDataUrlPrefix(raw: string): {data: string; detectedMime?: string} {
  const match = raw.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return {detectedMime: match[1].toLowerCase(), data: match[2].trim()};
  }
  return {data: raw.trim()};
}

function mapGeminiError(err: unknown): {status: number; message: string} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      message:
        'The Gemini API key could not be validated. Please check your GEMINI_API_KEY in the Settings > Secrets panel.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'AI request limit reached right now. Please wait a moment and try again, or verify your API quota in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 502,
      message: `The AI model (${MODEL_NAME}) is temporarily unavailable. Please try again shortly.`,
    };
  }
  if (lower.includes('invalid_argument') || lower.includes('400')) {
    return {
      status: 400,
      message: 'The uploaded content could not be processed. Please verify the file format and try again.',
    };
  }

  return {
    status: 502,
    message: 'Unable to reach the AI service right now. Please check your connection and retry.',
  };
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i <= attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const isTransient =
        msg.includes('503') ||
        msg.includes('504') ||
        msg.includes('unavailable') ||
        msg.includes('timeout') ||
        msg.includes('econnreset');
      if (!isTransient || i === attempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, i)));
    }
  }
  throw lastError;
}

const IMAGE_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    shortDescription: {
      type: 'string',
      description: 'A clear 1 to 2 sentence summary suitable for immediate screen reader playback.',
    },
    detailedDescription: {
      type: 'string',
      description:
        'A rich, natural-language paragraph describing layout, spatial relationships, colors, lighting, and key visual details in plain English.',
    },
    objects: {
      type: 'array',
      items: {type: 'string'},
      description:
        'Distinct objects, people, signs, or UI elements visible in the image with approximate positions (e.g., "Wooden chair (foreground left)", "Exit sign (top center)"), up to 10 concise items.',
    },
    surroundings: {
      type: 'string',
      description: 'Description of the environment, setting, background, and orientation cues.',
    },
    extractedText: {
      type: 'string',
      description:
        'Exact readable text visible inside the image (signs, labels, menus, slides, documents), preserving order. Use an empty string if no readable text is present.',
    },
    visualContext: {
      type: 'string',
      description:
        'Clear, concise practical guidance based strictly on what is visible (for example: safety cues, departure timing, dosage instructions, chart takeaway, or action needed).',
    },
    accessibilityObservations: {
      type: 'string',
      description:
        'Potential obstacles, steps, narrow paths, glare, low lighting, or accessibility-relevant observations based strictly on what is visible. State clearly if no obvious obstacles are visible.',
    },
    altText: {
      type: 'string',
      description: 'Concise WCAG-friendly alt text under 160 characters for HTML or documents.',
    },
  },
  required: [
    'shortDescription',
    'detailedDescription',
    'objects',
    'surroundings',
    'extractedText',
    'visualContext',
    'accessibilityObservations',
    'altText',
  ],
};

async function startServer() {
  const app = express();
  app.use(express.json({limit: '18mb'}));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({status: 'ok', configured: getAiClient() !== null});
  });

  app.post('/api/analyze-image', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Please add your key in the Settings > Secrets panel.',
      });
      return;
    }

    const {imageBase64, mimeType, fileName, source} = req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.trim().length === 0) {
      res.status(400).json({error: 'Please provide an image file to analyze.'});
      return;
    }

    const {data, detectedMime} = stripDataUrlPrefix(imageBase64);
    const resolvedMime = (typeof mimeType === 'string' && mimeType ? mimeType : detectedMime || '').toLowerCase();

    if (!ALLOWED_IMAGE_MIMES.has(resolvedMime)) {
      res.status(400).json({
        error: 'Unsupported image format. Please upload a PNG, JPEG, or WebP image.',
      });
      return;
    }

    const byteSize = estimateBase64Bytes(data);
    if (byteSize === 0 || byteSize > MAX_IMAGE_BYTES) {
      res.status(400).json({
        error: 'Image exceeds the 8 MB limit or is empty. Please choose a smaller image.',
      });
      return;
    }

    try {
      const safeName = typeof fileName === 'string' ? fileName.slice(0, 120) : 'uploaded image';
      const isCamera = source === 'camera';
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: MODEL_NAME,
          system_instruction:
            'You are an accessibility vision specialist helping blind and low-vision users understand images independently. ' +
            'Describe strictly and honestly based ONLY on what is actually visible in the frame. Never invent objects, people, text, or environmental details. ' +
            'Transcribe every clearly legible word or number on signs, labels, screens, or documents in extractedText. ' +
            'Prioritize spatial orientation (left, right, center, foreground, background, top, bottom), approximate object positions, and potential obstacles or accessibility observations.',
          input: [
            {
              type: 'image',
              mime_type: resolvedMime,
              data,
            },
            {
              type: 'text',
              text: isCamera
                ? `Analyze this captured live camera frame (${safeName}) for a blind or low-vision user. Provide a short summary, detailed visual description, important objects with approximate positions, surroundings, exact visible text via OCR, potential obstacles or accessibility-relevant observations, concise guidance based only on what is visible, and WCAG alt text.`
                : `Analyze this image (${safeName}) for someone using a screen reader. Provide a short description, detailed description, key objects with approximate positions, surroundings, exact extracted text, accessibility observations, practical visual context, and concise WCAG alt text.`,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: IMAGE_ANALYSIS_SCHEMA,
          },
          generation_config: {thinking_level: 'low'},
          store: false,
        }),
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({error: 'The AI did not return a description for this image. Please try again.'});
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        shortDescription: String(parsed.shortDescription || ''),
        detailedDescription: String(parsed.detailedDescription || ''),
        objects: Array.isArray(parsed.objects) ? parsed.objects.map(String).filter(Boolean).slice(0, 12) : [],
        surroundings: String(parsed.surroundings || ''),
        extractedText: String(parsed.extractedText || ''),
        visualContext: String(parsed.visualContext || ''),
        accessibilityObservations: String(parsed.accessibilityObservations || ''),
        altText: String(parsed.altText || ''),
      });
    } catch (err) {
      console.error('Image analysis failed:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({error: mapped.message});
    }
  });

  app.post('/api/extract-document', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Please add your key in the Settings > Secrets panel.',
      });
      return;
    }

    const {fileBase64, mimeType, fileName} = req.body ?? {};
    if (typeof fileBase64 !== 'string' || fileBase64.trim().length === 0) {
      res.status(400).json({error: 'Please provide a PDF document to extract text from.'});
      return;
    }

    const {data, detectedMime} = stripDataUrlPrefix(fileBase64);
    const resolvedMime = (typeof mimeType === 'string' && mimeType ? mimeType : detectedMime || '').toLowerCase();
    if (resolvedMime !== 'application/pdf') {
      res.status(400).json({error: 'Only PDF documents are processed on the server. Upload TXT or MD files directly.'});
      return;
    }

    const byteSize = estimateBase64Bytes(data);
    if (byteSize === 0 || byteSize > MAX_PDF_BYTES) {
      res.status(400).json({error: 'PDF exceeds the 10 MB limit or is empty. Please choose a smaller document.'});
      return;
    }

    try {
      const safeName = typeof fileName === 'string' ? fileName.slice(0, 120) : 'document.pdf';
      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: MODEL_NAME,
          system_instruction:
            'You are a document accessibility extractor. Transcribe the readable text from the PDF cleanly in natural reading order so a text-to-speech engine can read it smoothly. ' +
            'Use plain paragraphs separated by blank lines. Do not add markdown asterisks, code fences, or commentary before or after the extracted text. ' +
            'Preserve headings as short standalone lines.',
          input: [
            {
              type: 'document',
              mime_type: 'application/pdf',
              data,
            },
            {
              type: 'text',
              text: `Extract all readable text from "${safeName}" in proper reading order for audio playback.`,
            },
          ],
          generation_config: {thinking_level: 'low'},
          store: false,
        }),
      );

      const text = interaction.output_text?.trim();
      if (!text) {
        res.status(422).json({error: 'No readable text could be extracted from this PDF.'});
        return;
      }

      res.json({text});
    } catch (err) {
      console.error('Document extraction failed:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({error: mapped.message});
    }
  });

  app.post('/api/assistant', async (req: Request, res: Response) => {
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Please add your key in the Settings > Secrets panel.',
      });
      return;
    }

    const {messages, imageContext, documentContext, simpleLanguage} = req.body ?? {};
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({error: 'Please enter a question for the assistant.'});
      return;
    }

    const sanitizedMessages = messages
      .filter(
        (m: unknown): m is {role: 'user' | 'assistant'; content: string} =>
          typeof m === 'object' &&
          m !== null &&
          ((m as {role?: string}).role === 'user' || (m as {role?: string}).role === 'assistant') &&
          typeof (m as {content?: string}).content === 'string' &&
          (m as {content: string}).content.trim().length > 0,
      )
      .slice(-16);

    if (sanitizedMessages.length === 0) {
      res.status(400).json({error: 'Message content cannot be empty.'});
      return;
    }

    const lastMessage = sanitizedMessages[sanitizedMessages.length - 1];
    if (lastMessage.role !== 'user') {
      res.status(400).json({error: 'The latest message must come from the user.'});
      return;
    }

    try {
      const styleInstruction = simpleLanguage
        ? 'Use plain, everyday language with short sentences, clear structure, and avoid jargon. Explain any technical term briefly in parentheses.'
        : 'Be clear, concise, structured, and easy to scan or listen to with a screen reader.';

      const systemParts = [
        'You are the ACCESSIFY Accessibility Assistant, helping people with visual, hearing, cognitive, or reading barriers understand digital content independently.',
        styleInstruction,
        'Avoid markdown tables or decorative symbols that read awkwardly on screen readers. Keep paragraphs short and actionable.',
      ];

      let validImageBlock: {type: 'image'; mime_type: string; data: string} | null = null;
      if (
        imageContext &&
        typeof imageContext.base64 === 'string' &&
        typeof imageContext.mimeType === 'string' &&
        ALLOWED_IMAGE_MIMES.has(imageContext.mimeType.toLowerCase())
      ) {
        const {data} = stripDataUrlPrefix(imageContext.base64);
        if (estimateBase64Bytes(data) <= MAX_IMAGE_BYTES) {
          validImageBlock = {
            type: 'image',
            mime_type: imageContext.mimeType.toLowerCase(),
            data,
          };
          systemParts.push(
            `The user has attached an image (${String(imageContext.fileName || 'uploaded image').slice(0, 120)}) for contextual Q&A.`,
          );
          if (typeof imageContext.analysisSummary === 'string' && imageContext.analysisSummary.trim()) {
            systemParts.push(`Prior vision summary: ${imageContext.analysisSummary.slice(0, 1500)}`);
          }
        }
      }

      if (documentContext && typeof documentContext.text === 'string' && documentContext.text.trim()) {
        const docTitle = String(documentContext.title || 'active document').slice(0, 120);
        const docExcerpt = documentContext.text.slice(0, 12000);
        systemParts.push(`Active document context ("${docTitle}"):\n${docExcerpt}`);
      }

      const transcriptLines = sanitizedMessages
        .slice(0, -1)
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.trim().slice(0, 2500)}`)
        .join('\n\n');

      const finalUserText = transcriptLines
        ? `Previous conversation:\n${transcriptLines}\n\nLatest user question:\n${lastMessage.content.trim().slice(0, 4000)}`
        : lastMessage.content.trim().slice(0, 4000);

      const inputBlocks: Array<{type: 'image'; mime_type: string; data: string} | {type: 'text'; text: string}> = [];
      if (validImageBlock) {
        inputBlocks.push(validImageBlock);
      }
      inputBlocks.push({type: 'text', text: finalUserText});

      const interaction = await withRetry(() =>
        ai.interactions.create({
          model: MODEL_NAME,
          system_instruction: systemParts.join('\n\n'),
          input: inputBlocks,
          generation_config: {thinking_level: 'low'},
          store: false,
        }),
      );

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({error: 'The assistant returned an empty response. Please try rephrasing your question.'});
        return;
      }

      res.json({reply});
    } catch (err) {
      console.error('Assistant request failed:', err);
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({error: mapped.message});
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({error: 'API route not found.'});
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use('*', async (req: Request, res: Response, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({'Content-Type': 'text/html'}).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ACCESSIFY server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ACCESSIFY server:', err);
  process.exit(1);
});
