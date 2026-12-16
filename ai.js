'use strict';

/**
 * OpenAI integration via official SDK + Responses API.
 * Calls the API only when OPENAI_API_KEY is set.
 * Does not invent restaurant metrics — only explains provided context.
 */

const OpenAI = require('openai');
const {
  OPENAI_API_KEY,
  OPENAI_MODEL,
  MAX_MESSAGE_LENGTH,
  MAX_CONTEXT_CHARS,
  hasOpenAIKey,
} = require('./config');

/** Allowed keys for restaurant context payload (whitelist). */
const CONTEXT_WHITELIST = new Set([
  'restaurantName',
  'periodDays',
  'revenue',
  'cogs',
  'grossProfit',
  'netProfit',
  'marginPercent',
  'portionsSold',
  'avgCheck',
  'wasteAmount',
  'wasteRatePercent',
  'healthScore',
  'intelligenceScore',
  'criticalAlertsCount',
  'activeAlertsCount',
  'problemsCount',
  'opportunitiesCount',
  'topDishesByProfit',
  'lowMarginDishes',
  'lowStockItems',
  'marginThreshold',
  'extraExpenses',
  'currency',
  'notes',
]);

const SYSTEM_INSTRUCTIONS = [
  'Ты AI-аналитик MenuMind для владельца кафе или ресторана.',
  'Отвечай на русском языке, кратко и по делу.',
  'Используй ТОЛЬКО цифры и факты из переданного контекста ресторана.',
  'Не выдумывай выручку, маржу, продажи, остатки, прогнозы и другие показатели.',
  'Если данных в контексте недостаточно — прямо скажи об этом и укажи, чего не хватает.',
  'Не проси и не используй полный localStorage или сырые журналы; опирайся на агрегированный контекст.',
  'Рекомендации формулируй как гипотезы на основе переданных фактов, без гарантий результата.',
].join(' ');

/**
 * Sanitize and whitelist context object from the client.
 * @param {unknown} raw
 * @returns {{ ok: true, context: object } | { ok: false, error: string }}
 */
function sanitizeContext(raw) {
  if (raw == null) {
    return { ok: true, context: {} };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Поле context должно быть объектом с агрегированными показателями.' };
  }

  const context = {};
  for (const key of Object.keys(raw)) {
    if (!CONTEXT_WHITELIST.has(key)) continue;
    const value = raw[key];
    if (value === null || value === undefined) continue;
    if (typeof value === 'number' || typeof value === 'boolean') {
      if (typeof value === 'number' && !Number.isFinite(value)) continue;
      context[key] = value;
      continue;
    }
    if (typeof value === 'string') {
      context[key] = value.slice(0, 500);
      continue;
    }
    if (Array.isArray(value)) {
      context[key] = value.slice(0, 20).map((item) => {
        if (item == null) return null;
        if (typeof item === 'string') return item.slice(0, 120);
        if (typeof item === 'number' && Number.isFinite(item)) return item;
        if (typeof item === 'object' && !Array.isArray(item)) {
          const row = {};
          for (const [k, v] of Object.entries(item)) {
            if (typeof v === 'string') row[k] = v.slice(0, 80);
            else if (typeof v === 'number' && Number.isFinite(v)) row[k] = v;
          }
          return row;
        }
        return null;
      }).filter((x) => x != null);
      continue;
    }
  }

  const serialized = JSON.stringify(context);
  if (serialized.length > MAX_CONTEXT_CHARS) {
    return {
      ok: false,
      error: `Контекст слишком большой (лимит ${MAX_CONTEXT_CHARS} символов). Передавайте только агрегаты.`,
    };
  }

  return { ok: true, context };
}

/**
 * Validate chat request body.
 * @param {unknown} body
 */
function validateChatBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, status: 400, error: 'Ожидается JSON-объект с полями message и опционально context.' };
  }

  const message = body.message;
  if (typeof message !== 'string' || !message.trim()) {
    return { ok: false, status: 400, error: 'Поле message обязательно и должно быть непустой строкой.' };
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      status: 400,
      error: `Сообщение слишком длинное (максимум ${MAX_MESSAGE_LENGTH} символов).`,
    };
  }

  const ctxResult = sanitizeContext(body.context);
  if (!ctxResult.ok) {
    return { ok: false, status: 400, error: ctxResult.error };
  }

  return {
    ok: true,
    message: message.trim(),
    context: ctxResult.context,
  };
}

/**
 * Extract assistant text from Responses API result.
 * @param {object} response
 * @returns {string}
 */
function extractResponseText(response) {
  if (!response) return '';
  if (typeof response.output_text === 'string' && response.output_text.trim()) {
    return response.output_text.trim();
  }
  if (!Array.isArray(response.output)) return '';
  const parts = [];
  for (const item of response.output) {
    if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const block of item.content) {
      if (block && block.type === 'output_text' && typeof block.text === 'string') {
        parts.push(block.text);
      }
      if (block && block.type === 'text' && typeof block.text === 'string') {
        parts.push(block.text);
      }
    }
  }
  return parts.join('\n').trim();
}

/**
 * Call OpenAI Responses API. Throws if key missing or API fails.
 * @param {{ message: string, context: object }} params
 */
async function createChatReply({ message, context }) {
  if (!hasOpenAIKey()) {
    const err = new Error(
      'OPENAI_API_KEY не задан. Добавьте ключ в переменные окружения сервера (Render → Environment).'
    );
    err.code = 'OPENAI_KEY_MISSING';
    err.status = 503;
    throw err;
  }

  const client = new OpenAI({ apiKey: OPENAI_API_KEY });

  const contextBlock =
    context && Object.keys(context).length
      ? `Контекст ресторана (только факты из MenuMind, не выдумывай цифры):\n${JSON.stringify(context, null, 2)}`
      : 'Контекст ресторана не передан. Если для ответа нужны цифры — скажи, что данных недостаточно.';

  const userContent = `${contextBlock}\n\nВопрос пользователя:\n${message}`;

  const response = await client.responses.create({
    model: OPENAI_MODEL,
    instructions: SYSTEM_INSTRUCTIONS,
    input: userContent,
  });

  const text = extractResponseText(response);
  if (!text) {
    const err = new Error('Модель вернула пустой ответ.');
    err.code = 'EMPTY_RESPONSE';
    err.status = 502;
    throw err;
  }

  return {
    reply: text,
    model: OPENAI_MODEL,
    id: response.id || null,
  };
}

module.exports = {
  validateChatBody,
  sanitizeContext,
  createChatReply,
  CONTEXT_WHITELIST,
  hasOpenAIKey,
};
