'use strict';

/**
 * Server configuration from environment only.
 * Never hardcode API keys.
 */

const PORT = Number(process.env.PORT) || 3000;

const OPENAI_API_KEY = process.env.OPENAI_API_KEY
  ? String(process.env.OPENAI_API_KEY).trim()
  : '';

const OPENAI_MODEL = process.env.OPENAI_MODEL
  ? String(process.env.OPENAI_MODEL).trim()
  : 'gpt-4.1-mini';

/** Max JSON body size for Express */
const BODY_LIMIT = process.env.BODY_LIMIT || '64kb';

/** Max user message length (characters) */
const MAX_MESSAGE_LENGTH = Number(process.env.MAX_MESSAGE_LENGTH) || 2000;

/** Max serialized context size (characters after JSON.stringify) */
const MAX_CONTEXT_CHARS = Number(process.env.MAX_CONTEXT_CHARS) || 12000;

/**
 * CORS origins. Empty list → reflect request origin in development-friendly mode
 * (cors package with origin: true). On production set CORS_ORIGINS explicitly.
 */
function parseCorsOrigins() {
  const raw = process.env.CORS_ORIGINS || '';
  if (!raw.trim()) return null;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

const CORS_ORIGINS = parseCorsOrigins();

function hasOpenAIKey() {
  return Boolean(OPENAI_API_KEY && OPENAI_API_KEY.length > 10);
}

module.exports = {
  PORT,
  OPENAI_API_KEY,
  OPENAI_MODEL,
  BODY_LIMIT,
  MAX_MESSAGE_LENGTH,
  MAX_CONTEXT_CHARS,
  CORS_ORIGINS,
  hasOpenAIKey,
};
