// ============================================================
//  Extract Snapshot — turn a fetched page into a comparable snapshot
//  Code node · Run Once for All Items · JavaScript
//  Input : Fetch Pages output (one item per page, same order as Watchlist)
//  Output: one item per page — title, price tokens, clean visible text, hash
// ============================================================
const watch = ($('Watchlist').all() || []).map((i) => i.json || {});
let cfg = {};
try { cfg = $('Config').first().json || {}; } catch (e) { cfg = {}; }

let MAX_CHARS = Number(cfg.maxTextChars);
if (!Number.isFinite(MAX_CHARS) || MAX_CHARS < 200) MAX_CHARS = 4000;
if (MAX_CHARS > 20000) MAX_CHARS = 20000;
const MAX_PRICES = 40;

// ---------------------------------------------------------------------------
// HTML → text
// ---------------------------------------------------------------------------
const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  laquo: '«', raquo: '»', euro: '€', pound: '£', yen: '¥', cent: '¢',
  copy: '©', reg: '®', trade: '™', times: '×', middot: '·', bull: '•', deg: '°',
  uarr: '↑', darr: '↓', harr: '↔',
};

function decodeEntities(input) {
  return String(input).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]{1,10});/gi, (match, code) => {
    if (code.charAt(0) === '#') {
      const hex = code.charAt(1) === 'x' || code.charAt(1) === 'X';
      const n = parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff) return ' ';
      try { return String.fromCodePoint(n); } catch (e) { return ' '; }
    }
    const v = NAMED[code.toLowerCase()];
    return v !== undefined ? v : match;
  });
}

function collapse(s) {
  return String(s)
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function stripBlocks(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|canvas|object|head)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|canvas|object)\b[^>]*\/?>/gi, ' ');
}

function extractTitle(html) {
  const m = String(html).match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  if (!m) return '';
  return collapse(decodeEntities(m[1].replace(/<[^>]*>/g, ' '))).replace(/\n/g, ' ').slice(0, 200);
}

function htmlToText(html) {
  let s = stripBlocks(html);
  // block-level boundaries become new lines so neighbouring blocks do not glue together
  s = s.replace(/<\/?(?:p|div|br|li|tr|td|th|h[1-6]|section|article|header|footer|nav|ul|ol|table|thead|tbody|tfoot|form|option|select|button|label|dd|dt|dl|figure|figcaption|main|aside|details|summary|hr|blockquote|pre)\b[^>]*>/gi, '\n');
  s = s.replace(/<[^>]*>/g, ' ');
  s = decodeEntities(s);
  return collapse(s);
}

// ---------------------------------------------------------------------------
// Prices — currency-adjacent numbers only, e.g. $29, 29,000원, €1.299,00, USD 49/mo
// ---------------------------------------------------------------------------
const CURRENCY_CODES = 'USD|EUR|GBP|JPY|KRW|INR|CAD|AUD|CHF|SEK|NOK|DKK|PLN|BRL|MXN|SGD|HKD|NZD|TWD|THB|IDR|VND|MYR|CNY|CZK|HUF|ZAR|AED|SAR|ILS';
const NUM = '(?:\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
const UNIT = '(?:\\s*\\/\\s*(?:mo|Mo|MO|month|Month|MONTH|yr|Yr|YR|year|Year|YEAR|annual|Annual|annually|Annually|user|User|seat|Seat|license|License|월|개월|년))?';
const PRICE_RE = new RegExp(
  '(?:(?:US|CA|C|AU|A|NZ|HK|SG|S|R)?[$€£¥₩₹]\\s?' + NUM + ')' +
  '|(?:\\b(?:' + CURRENCY_CODES + ')\\b\\s?' + NUM + ')' +
  '|(?:' + NUM + '\\s?(?:원|円|€|£|¥|₩|₹|[$]))' +
  '|(?:' + NUM + '\\s?\\b(?:' + CURRENCY_CODES + ')\\b)',
  'g'
);
const PRICE_TOKEN_RE = new RegExp('(?:' + PRICE_RE.source + ')' + UNIT, 'g');

const PREFIX_CURRENCY = {
  'US$': 'USD', 'CA$': 'CAD', 'C$': 'CAD', 'AU$': 'AUD', 'A$': 'AUD',
  'NZ$': 'NZD', 'HK$': 'HKD', 'SG$': 'SGD', 'S$': 'SGD', 'R$': 'BRL',
};
const SYMBOL_CURRENCY = { '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₩': 'KRW', '₹': 'INR', '원': 'KRW', '円': 'JPY' };
const DISPLAY_SYMBOL = {
  USD: '$', EUR: '€', GBP: '£', JPY: '¥', KRW: '₩', INR: '₹', CAD: 'CA$', AUD: 'A$',
  NZD: 'NZ$', HKD: 'HK$', SGD: 'S$', BRL: 'R$', CNY: '¥', TWD: 'NT$',
};

function parseAmount(numRaw) {
  let s = String(numRaw).replace(/[.,]+$/, '');
  const hasComma = s.indexOf(',') !== -1;
  const hasDot = s.indexOf('.') !== -1;
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length === 2) s = parts[0] + '.' + parts[1];
    else s = parts.join('');
  } else if (hasDot) {
    const parts = s.split('.');
    if (parts.length !== 2 || parts[1].length > 2) s = parts.join('');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function normalizeUnit(raw) {
  const u = String(raw || '').trim().toLowerCase();
  if (!u) return '';
  if (['mo', 'month', 'monthly', '월', '개월'].indexOf(u) !== -1) return 'mo';
  if (['yr', 'year', 'annual', 'annually', '년'].indexOf(u) !== -1) return 'yr';
  return u;
}

function detectCurrency(compactBody) {
  for (const key of Object.keys(PREFIX_CURRENCY)) {
    if (compactBody.indexOf(key) === 0) return PREFIX_CURRENCY[key];
  }
  const codeMatch = compactBody.match(new RegExp('(?:' + CURRENCY_CODES + ')'));
  if (codeMatch) return codeMatch[0];
  for (const sym of Object.keys(SYMBOL_CURRENCY)) {
    if (compactBody.indexOf(sym) !== -1) return SYMBOL_CURRENCY[sym];
  }
  return '';
}

function formatNumber(amount) {
  const isInt = Math.abs(amount - Math.round(amount)) < 1e-9;
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: isInt ? 0 : 2, maximumFractionDigits: 2 }).format(amount);
}

function extractPrices(text) {
  const out = [];
  const seen = new Set();
  PRICE_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = PRICE_TOKEN_RE.exec(text)) !== null) {
    if (!m[0]) { PRICE_TOKEN_RE.lastIndex++; continue; }
    const raw = m[0].replace(/\s+/g, ' ').trim();
    let body = raw;
    let unit = '';
    const um = body.match(/\s*\/\s*([A-Za-z가-힣]+)\s*$/);
    if (um) {
      unit = normalizeUnit(um[1]);
      body = body.slice(0, um.index).trim();
    }
    const nm = body.match(/\d[\d.,]*/);
    if (!nm) continue;
    const amount = parseAmount(nm[0]);
    if (!Number.isFinite(amount)) continue;
    const compact = body.replace(/\s+/g, '');
    const currency = detectCurrency(compact);
    if (!currency) continue;
    const key = currency + '|' + amount.toFixed(2) + '|' + unit;
    if (seen.has(key)) continue;
    seen.add(key);
    const num = formatNumber(amount);
    const sym = DISPLAY_SYMBOL[currency];
    const display = (sym ? sym + num : currency + ' ' + num) + (unit ? '/' + unit : '');
    out.push({ key, display, currency, amount, unit });
    if (out.length >= MAX_PRICES) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------
function applyStrip(text, patterns) {
  let out = String(text);
  for (const p of patterns || []) {
    try {
      out = out.replace(new RegExp(p, 'gi'), ' ');
    } catch (e) {
      // an invalid pattern is skipped here; Watchlist already validated them
    }
  }
  return collapse(out);
}

function fnv1a(str, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function hashText(s) {
  const body = String(s);
  const a = fnv1a(body, 2166136261);
  const edge = body.slice(0, 400) + '|' + body.slice(-400);
  const b = fnv1a(edge, (2166136261 ^ 0x9e3779b9) >>> 0) ^ fnv1a(body, 0x811c9dc5);
  return a.toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------------------
// One snapshot per fetched page
// ---------------------------------------------------------------------------
const fetchedAt = ($now && $now.toISO) ? $now.toISO() : new Date().toISOString();

return $input.all().map((item, index) => {
  const meta = watch[index] || { name: 'Page ' + (index + 1), url: (item.json && item.json.url) || '', strip: [] };
  const j = item.json || {};
  const statusCode = Number(j.statusCode) || 0;
  const base = { name: meta.name, url: meta.url, fetchedAt, statusCode };

  if (j.error) {
    const msg = typeof j.error === 'string' ? j.error : (j.error.message || JSON.stringify(j.error));
    return { json: Object.assign(base, { ok: false, error: String(msg).slice(0, 300) }) };
  }
  if (statusCode >= 400) {
    return { json: Object.assign(base, { ok: false, error: 'HTTP ' + statusCode }) };
  }
  const html = typeof j.data === 'string' ? j.data : '';
  if (!html.trim()) {
    return { json: Object.assign(base, { ok: false, error: 'Empty response body' }) };
  }

  const title = extractTitle(html);
  const rawText = htmlToText(html);
  const cleanText = applyStrip(rawText, meta.strip || []);
  if (!cleanText) {
    return { json: Object.assign(base, { ok: false, error: 'No visible text found on the page' }) };
  }
  const text = cleanText.slice(0, MAX_CHARS);
  const prices = extractPrices(cleanText);

  return {
    json: Object.assign(base, {
      ok: true,
      title,
      prices,
      text,
      textHash: hashText(text),
      textLength: cleanText.length,
      truncated: cleanText.length > text.length,
      excerpt: text.slice(0, 180),
    }),
  };
});
