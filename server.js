// server.js — Gemini Studio backend.
// Loads the API key from .env (server-side ONLY) and exposes a small HTTP API
// the frontend calls: /api/ask (text), /api/image (Imagen), /api/video (Veo).
// The browser NEVER sees the key — it only talks to this server.
require('dotenv').config();

const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { GoogleGenAI } = require('@google/genai');
const { PRICING } = require('./pricing');

// --- Startup key guard -------------------------------------------------------
const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY || API_KEY.trim() === '' || API_KEY.includes('your_api_key_here')) {
  console.error('\n[FATAL] GEMINI_API_KEY is not set.');
  console.error('Create a .env file containing:  GEMINI_API_KEY=your_key_here');
  console.error('Get a key at https://aistudio.google.com/apikey\n');
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey: API_KEY });

// --- App / static serving ----------------------------------------------------
const app = express();
const PORT = process.env.PORT || 3000;
const OUTPUTS_DIR = path.join(__dirname, 'outputs');
fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

app.use(express.json({ limit: '2mb' })); // bodies are just prompts/options — small
app.use(express.static(path.join(__dirname, 'public')));
app.use('/outputs', express.static(OUTPUTS_DIR));
app.get('/pricing.js', (req, res) => res.sendFile(path.join(__dirname, 'pricing.js')));

// --- Boot-time cleanup: prune generated files older than 24h -----------------
(function pruneOldOutputs() {
  try {
    const now = Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    for (const f of fs.readdirSync(OUTPUTS_DIR)) {
      if (f === '.gitkeep') continue;
      const p = path.join(OUTPUTS_DIR, f);
      try {
        if (now - fs.statSync(p).mtimeMs > DAY) fs.unlinkSync(p);
      } catch (_) {}
    }
  } catch (_) {}
})();

// --- Allow-list of models (derived from pricing.js) --------------------------
// Rejects any model not in the known set, so a tampered page can't call
// arbitrary / more expensive models.
const ALLOWED = {
  ask: new Set(PRICING.ask.models.map((m) => m.id)),
  image: new Set(PRICING.image.models.map((m) => m.id)),
  video: new Set(PRICING.video.models.map((m) => m.id)),
};

// --- Map SDK / HTTP errors to clear, user-facing messages --------------------
function classifyError(err) {
  const raw = (err && (err.message || err.toString())) || 'Unknown error';
  const msg = raw.toLowerCase();
  const status = err && (err.status || err.code || (err.error && err.error.code));

  if (status === 401 || status === 403) {
    if (msg.includes('billing') || msg.includes('failed_precondition') || msg.includes('permission')) {
      return { message: 'This model needs a paid (billing-enabled) Gemini key. Imagen & Veo are not free-tier.', code: 'BILLING', httpStatus: 403 };
    }
    return { message: 'Invalid or unauthorized API key. Check GEMINI_API_KEY in your .env file.', code: 'INVALID_KEY', httpStatus: 401 };
  }
  if (status === 429 || msg.includes('quota') || msg.includes('resource_exhausted') || msg.includes('rate limit')) {
    return { message: 'Quota or rate limit reached. Wait a bit, or check your billing/credits.', code: 'QUOTA', httpStatus: 429 };
  }
  if (msg.includes('safety') || msg.includes('blocked') || msg.includes('prohibited')) {
    return { message: 'Your prompt was blocked by safety filters. Try rephrasing it.', code: 'SAFETY', httpStatus: 400 };
  }
  if (msg.includes('api key') || msg.includes('api_key') || msg.includes('invalid key')) {
    return { message: 'Invalid API key. Check GEMINI_API_KEY in your .env file.', code: 'INVALID_KEY', httpStatus: 401 };
  }
  if (status === 503 || msg.includes('unavailable') || msg.includes('overloaded') || msg.includes('high demand')) {
    return { message: 'The model is busy right now (high demand on Google’s side). Wait a few seconds and try again.', code: 'BUSY', httpStatus: 503 };
  }
  if (status === 400) {
    return { message: 'Bad request: ' + extractMessage(raw), code: 'BAD_REQUEST', httpStatus: 400 };
  }
  return { message: extractMessage(raw), code: 'SERVER', httpStatus: 500 };
}

// Pull a clean human message out of a raw error string that may be JSON.
function extractMessage(raw) {
  const m = ('' + raw).match(/"message"\s*:\s*"([^"]+)"/);
  return m ? m[1] : raw;
}

// Retry transient errors (model overloaded / 503 / 500) a few times with backoff.
function isTransient(err) {
  const msg = ('' + (err && (err.message || err))).toLowerCase();
  const status = err && (err.status || err.code || (err.error && err.error.code));
  return status === 503 || status === 500 || msg.includes('unavailable') || msg.includes('overloaded') || msg.includes('high demand');
}

async function withRetry(fn, tries = 3, delayMs = 1500) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransient(err) || i === tries - 1) throw err;
      console.warn(`[retry] transient error — attempt ${i + 1}/${tries}, backing off…`);
      await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
    }
  }
  throw lastErr;
}

function fail(res, err) {
  const e = classifyError(err);
  console.error('[error]', e.code, '-', e.message);
  res.status(e.httpStatus).json({ error: e.message, code: e.code });
}

// --- /api/ask — text Q&A (synchronous) ---------------------------------------
app.post('/api/ask', async (req, res) => {
  try {
    const { prompt, model } = req.body || {};
    if (!prompt || !prompt.trim()) return res.status(400).json({ error: 'Prompt is empty.', code: 'BAD_REQUEST' });
    if (!ALLOWED.ask.has(model)) return res.status(400).json({ error: 'Unknown text model.', code: 'BAD_REQUEST' });

    const response = await withRetry(() => ai.models.generateContent({ model, contents: prompt }));
    res.json({ text: response.text });
  } catch (err) {
    fail(res, err);
  }
});

// --- /api/image — Imagen (synchronous) ---------------------------------------
app.post('/api/image', async (req, res) => {
  try {
    const { prompt, model, aspectRatio } = req.body || {};
    if (!prompt || !prompt.trim()) return res.status(400).json({ error: 'Prompt is empty.', code: 'BAD_REQUEST' });
    if (!ALLOWED.image.has(model)) return res.status(400).json({ error: 'Unknown image model.', code: 'BAD_REQUEST' });
    const ar = aspectRatio || '1:1';

    const response = await withRetry(() => ai.models.generateImages({
      model,
      prompt,
      config: { numberOfImages: 1, aspectRatio: ar },
    }));

    const img = response && response.generatedImages && response.generatedImages[0] && response.generatedImages[0].image;
    if (!img || !img.imageBytes) {
      return res.status(400).json({ error: 'No image returned — the prompt may have been blocked by safety filters.', code: 'SAFETY' });
    }
    const buffer = Buffer.from(img.imageBytes, 'base64');
    const filename = `img_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.png`;
    fs.writeFileSync(path.join(OUTPUTS_DIR, filename), buffer);
    res.json({ imageUrl: `/outputs/${filename}` });
  } catch (err) {
    fail(res, err);
  }
});

// --- /api/video — Veo (asynchronous job) -------------------------------------
// Veo takes 1–6 minutes, so we DON'T block the HTTP request. POST starts a job
// and returns a jobId immediately; the frontend polls GET /api/video/:jobId.
// NOTE: this job store is in-memory and volatile — restarting the server forgets
// job metadata (the mp4 files on disk survive, but the poll will 404). Fine for
// a local single-user app.
const videoJobs = new Map(); // jobId -> { status, videoUrl?, error?, code?, createdAt }

async function runVideoJob(jobId, opts) {
  try {
    let operation = await withRetry(() => ai.models.generateVideos({
      model: opts.model,
      prompt: opts.prompt,
      config: { aspectRatio: opts.aspectRatio, resolution: opts.resolution, durationSeconds: '8' },
    }));
    while (!operation.done) {
      await new Promise((r) => setTimeout(r, 10000));
      operation = await ai.operations.getVideosOperation({ operation });
    }
    const video =
      operation.response &&
      operation.response.generatedVideos &&
      operation.response.generatedVideos[0] &&
      operation.response.generatedVideos[0].video;
    if (!video) throw new Error('No video returned — possibly blocked by safety filters.');

    const filename = `vid_${Date.now()}_${jobId.slice(0, 8)}.mp4`;
    // MUST await — otherwise the job is marked "done" before the file is written
    // and the browser would 404 the video URL.
    await ai.files.download({ file: video, downloadPath: path.join(OUTPUTS_DIR, filename) });
    videoJobs.set(jobId, { status: 'done', videoUrl: `/outputs/${filename}`, createdAt: Date.now() });
  } catch (err) {
    const e = classifyError(err);
    console.error('[video job error]', e.code, '-', e.message);
    videoJobs.set(jobId, { status: 'error', error: e.message, code: e.code, createdAt: Date.now() });
  }
}

app.post('/api/video', async (req, res) => {
  try {
    const { prompt, model, aspectRatio, resolution } = req.body || {};
    if (!prompt || !prompt.trim()) return res.status(400).json({ error: 'Prompt is empty.', code: 'BAD_REQUEST' });
    if (!ALLOWED.video.has(model)) return res.status(400).json({ error: 'Unknown video model.', code: 'BAD_REQUEST' });

    const jobId = crypto.randomUUID();
    videoJobs.set(jobId, { status: 'pending', createdAt: Date.now() });
    res.status(202).json({ jobId }); // respond immediately

    // Fire-and-forget; the frontend polls for completion.
    runVideoJob(jobId, {
      prompt,
      model,
      aspectRatio: aspectRatio || '16:9',
      resolution: resolution || '720p',
    });
  } catch (err) {
    fail(res, err);
  }
});

app.get('/api/video/:jobId', (req, res) => {
  const job = videoJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ status: 'error', error: 'Job not found (the server may have restarted).', code: 'NOT_FOUND' });
  res.json(job);
});

// --- Start -------------------------------------------------------------------
app.listen(PORT, () => {
  console.log(`\n✅ Gemini Studio running at http://localhost:${PORT}\n`);
});
