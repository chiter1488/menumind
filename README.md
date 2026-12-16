# MenuMind — frontend + backend

Умная аналитика для общепита. Фронтенд — статический `public/index.html` (расчёт в браузере). Backend — Node.js + Express для будущего **AI Analyst** через OpenAI Responses API.

ИИ **не пересчитывает** выручку, маржу, склад и прогнозы: он только объясняет уже посчитанные агрегаты, которые клиент передаёт в `context`.

## Структура

```
menumind/
  package.json
  README.md
  .env.example
  .gitignore
  public/
    index.html          # MenuMind UI
    menumind2.html      # копия того же UI
  server/
    index.js            # Express: static + /api/health + /api/ai/chat
    config.js           # env: PORT, OPENAI_API_KEY, limits
    ai.js               # валидация, whitelist context, OpenAI Responses API
```

## Локальный запуск

Требования: Node.js 18+.

```bash
cd menumind
npm install
cp .env.example .env
# OPENAI_API_KEY можно пока не указывать — /api/health ответит, /api/ai/chat вернёт 503
npm start
```

Откройте http://localhost:3000

Проверка здоровья:

```bash
curl -s http://localhost:3000/api/health
```

Пример запроса к AI (после установки ключа):

```bash
curl -s -X POST http://localhost:3000/api/ai/chat \
  -H 'Content-Type: application/json' \
  -d '{
    "message": "Кратко: что не так с маржой?",
    "context": {
      "restaurantName": "Кафе «Зелёный лист»",
      "periodDays": 30,
      "revenue": 450000,
      "grossProfit": 180000,
      "marginPercent": 40,
      "marginThreshold": 45,
      "currency": "RUB"
    }
  }'
```

Без `OPENAI_API_KEY` ответ будет `503` с кодом `OPENAI_KEY_MISSING` — это ожидаемо, пока ключ не создан.

## API

### GET `/api/health`

```json
{
  "ok": true,
  "service": "menumind",
  "time": "…",
  "openaiConfigured": false,
  "model": null
}
```

### POST `/api/ai/chat`

Тело:

- `message` (string, обязательно) — вопрос пользователя, до ~2000 символов
- `context` (object, опционально) — **только агрегаты** из whitelist (имя заведения, выручка, маржа, топ блюд, алерты и т.д.). Полный `localStorage` и сырые журналы не принимаются.

Успех: `{ ok: true, reply, model, id }`  
Ошибки: `{ ok: false, error, code? }` (400 / 413 / 503 / 502)

Ключ читается **только** из `process.env.OPENAI_API_KEY`. В HTML и клиентский JS ключ не кладётся.

## Деплой на Render (Web Service)

1. Залейте репозиторий на GitHub (в репозитории не должно быть `.env` и ключей — см. `.gitignore`).
2. [Render](https://render.com) → **New** → **Web Service** → подключите репозиторий.
3. Настройки:
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `npm start` (или `node server/index.js`)
   - **Instance**: Free / Starter по желанию
4. **Environment**:
   - `OPENAI_API_KEY` = ваш ключ OpenAI (добавите, когда создадите)
   - опционально `OPENAI_MODEL` = `gpt-4.1-mini` (или другая доступная вам модель)
   - опционально `CORS_ORIGINS` = URL сервиса, например `https://menumind.onrender.com`
5. Deploy. После деплоя проверьте `https://<service>.onrender.com/api/health`.
6. Когда появится ключ OpenAI — вставьте его в Environment и сделайте **Manual Deploy** / Restart. Реальные вызовы к API пойдут только после этого.

Порт задаёт Render через `PORT`; сервер его уже читает.

## Безопасность

- Не коммитьте `.env` и ключи.
- Не вставляйте `OPENAI_API_KEY` во фронтенд.
- Передавайте на `/api/ai/chat` только нужные агрегаты, не весь localStorage.
- Лимит тела запроса по умолчанию 64kb.

## Что не делает backend

- Не подменяет ответы заготовками «фейкового ИИ».
- Не вызывает OpenAI, пока нет ключа (возвращает 503).
- Не меняет формулы MenuMind на клиенте: финансы, склад, прогнозы остаются в браузере.
