// server.js
// Secure Telegram proxy — the bot token never reaches the browser.
// Deploy on Render / Railway / VPS, then set API_BASE_URL in index.html.

const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// ==== CONFIG (set these in your host dashboard, NOT in code) ====
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID   = process.env.TELEGRAM_CHAT_ID;
const ALLOWED_ORIGIN     = process.env.ALLOWED_ORIGIN || '*';

app.use(cors({ origin: ALLOWED_ORIGIN }));
app.use(express.json({ limit: '100kb' }));

// Serve the static front-end (put index.html inside /public)
app.use(express.static(path.join(__dirname, 'public')));

// ==== Simple in-memory rate limiter (per IP) ====
const hits = new Map();
function rateLimit(req, res, next) {
  const ip = req.ip || req.connection.remoteAddress;
  const now = Date.now();
  const WINDOW = 60 * 1000; // 1 minute
  const MAX = 30;
  const entry = hits.get(ip) || { count: 0, start: now };
  if (now - entry.start > WINDOW) {
    entry.count = 0;
    entry.start = now;
  }
  entry.count++;
  hits.set(ip, entry);
  if (entry.count > MAX) {
    return res.status(429).json({ ok: false, error: 'Too many requests' });
  }
  next();
}

// ==== Telegram proxy endpoint ====
app.post('/api/telegram', rateLimit, async (req, res) => {
  try {
    if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
      return res.status(500).json({ ok: false, error: 'Server not configured' });
    }

    const { text, parse_mode } = req.body || {};

    if (!text || typeof text !== 'string') {
      return res.status(400).json({ ok: false, error: 'Invalid text' });
    }
    if (text.length > 4000) {
      return res.status(400).json({ ok: false, error: 'Text too long' });
    }

    const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;

    const tgRes = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text,
        parse_mode: parse_mode || 'Markdown',
        disable_web_page_preview: true
      })
    });

    const data = await tgRes.json();

    if (!data.ok) {
      console.error('Telegram API error:', data.description);
      return res.status(502).json({ ok: false, error: 'Telegram error' });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error('Proxy error:', err);
    return res.status(500).json({ ok: false, error: 'Internal error' });
  }
});

// ==== Health check ====
app.get('/health', (req, res) => {
  res.json({ ok: true, time: Date.now() });
});

// ==== Start ====
app.listen(PORT, () => {
  console.log(`✅ Secure Telegram proxy running on port ${PORT}`);
});