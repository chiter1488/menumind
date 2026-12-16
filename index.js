'use strict';

/**
 * MenuMind HTTP server — Express, static frontend, AI Analyst API stub ready for OpenAI.
 * Deploy-friendly for Render Web Service (PORT from env, start: node server/index.js).
 */

const path = require('path');
const express = require('express');
const cors = require('cors');
const {
  PORT,
  BODY_LIMIT,
  CORS_ORIGINS,
  hasOpenAIKey,
  OPENAI_MODEL,
} = require('./config');
const { validateChatBody, createChatReply, hasOpenAIKey: aiHasKey } = require('./ai');

const app = express();
const publicDir = path.join(__dirname, '..', 'public');

// Trust proxy when behind Render / reverse proxy
app.set('trust proxy', 1);

// CORS
const corsOptions = CORS_ORIGINS
  ? {
      origin(origin, callback) {
        if (!origin || CORS_ORIGINS.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by CORS'));
        }
      },
    }
  : { origin: true };

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Body parser with size limit
app.use(express.json({ limit: BODY_LIMIT }));

// Health check — no secrets
app.get('/api/health', (req, res) => {
  res.status(200).json({
    ok: true,
    service: 'menumind',
    time: new Date().toISOString(),
    openaiConfigured: hasOpenAIKey(),
    model: hasOpenAIKey() ? OPENAI_MODEL : null,
  });
});

/**
 * POST /api/ai/chat
 * Body: { message: string, context?: object }
 * context — only aggregated restaurant metrics (whitelist in server/ai.js).
 * Does not accept or store full localStorage dumps.
 */
app.post('/api/ai/chat', async (req, res) => {
  const validated = validateChatBody(req.body);
  if (!validated.ok) {
    return res.status(validated.status || 400).json({
      ok: false,
      error: validated.error,
    });
  }

  if (!aiHasKey()) {
    return res.status(503).json({
      ok: false,
      error:
        'AI Analyst пока недоступен: на сервере не задан OPENAI_API_KEY. Добавьте ключ в Environment (Render) и перезапустите сервис.',
      code: 'OPENAI_KEY_MISSING',
    });
  }

  try {
    const result = await createChatReply({
      message: validated.message,
      context: validated.context,
    });
    return res.status(200).json({
      ok: true,
      reply: result.reply,
      model: result.model,
      id: result.id,
    });
  } catch (err) {
    const status = err.status || err.statusCode || 502;
    const code = err.code || 'OPENAI_ERROR';
    console.error('[ai/chat]', code, err.message);
    return res.status(status >= 400 && status < 600 ? status : 502).json({
      ok: false,
      error: err.message || 'Ошибка обращения к OpenAI.',
      code,
    });
  }
});

// Static frontend (MenuMind SPA)
app.use(express.static(publicDir, {
  extensions: ['html'],
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

// SPA fallback
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: 'Неизвестный API-маршрут.' });
  }
  res.sendFile(path.join(publicDir, 'index.html'), (err) => {
    if (err) next(err);
  });
});

// JSON parse / generic errors
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      ok: false,
      error: 'Тело запроса слишком большое. Передавайте только короткий вопрос и агрегаты.',
    });
  }
  if (err && err.message === 'Origin not allowed by CORS') {
    return res.status(403).json({ ok: false, error: 'CORS: origin не разрешён.' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ ok: false, error: 'Некорректный JSON.' });
  }
  console.error('[server]', err);
  res.status(500).json({ ok: false, error: 'Внутренняя ошибка сервера.' });
});

app.listen(PORT, () => {
  console.log(`MenuMind server listening on port ${PORT}`);
  console.log(`OpenAI key configured: ${hasOpenAIKey() ? 'yes' : 'no'}`);
});
