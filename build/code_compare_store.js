// ============================================================
//  Compare & Store — diff each snapshot against the last saved one
//  Code node · Run Once for All Items · JavaScript
//  Input : Extract Snapshot output (one item per page)
//  State : n8n workflow static data (no database, no spreadsheet)
//  Output: one item per page with type / shouldAlert / change details
// ============================================================
let cfg = {};
try { cfg = $('Config').first().json || {}; } catch (e) { cfg = {}; }
const store = $getWorkflowStaticData('global');
if (!store.pages || typeof store.pages !== 'object' || Array.isArray(store.pages)) store.pages = {};

const nowIso = ($now && $now.toISO) ? $now.toISO() : new Date().toISOString();
const notifyFirst = cfg.notifyOnFirstCheck === true;
const alertOnError = cfg.alertOnFetchError !== false; // default: on

function isIntLike(x) {
  return Math.abs(Number(x) - Math.round(Number(x))) < 1e-9;
}

function num(x) {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: isIntLike(x) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(Number(x));
}

// --- price changes ---------------------------------------------------------
function diffPrices(prevPrices, nextPrices) {
  const oldMap = new Map();
  (prevPrices || []).forEach((p) => { if (p && p.key) oldMap.set(p.key, p); });
  const newMap = new Map();
  (nextPrices || []).forEach((p) => { if (p && p.key) newMap.set(p.key, p); });

  const removed = [...oldMap.values()].filter((p) => !newMap.has(p.key));
  const added = [...newMap.values()].filter((p) => !oldMap.has(p.key));
  if (!removed.length && !added.length) return { changed: false, lines: [], direction: '' };

  const lines = [];
  let direction = '';
  if (removed.length === 1 && added.length === 1) {
    const a = removed[0];
    const b = added[0];
    let pct = '';
    if (a.currency === b.currency && Number(a.amount) > 0 && Number(a.amount) !== Number(b.amount)) {
      const p = ((Number(b.amount) - Number(a.amount)) / Number(a.amount)) * 100;
      pct = ' (' + (p > 0 ? '+' : '') + (Math.round(p * 10) / 10) + '%)';
      direction = p > 0 ? 'up' : 'down';
    } else if (a.currency === b.currency && Number(a.amount) !== Number(b.amount)) {
      direction = Number(b.amount) > Number(a.amount) ? 'up' : 'down';
    }
    lines.push(a.display + ' → ' + b.display + pct);
  } else {
    removed.forEach((p) => lines.push('− ' + p.display));
    added.forEach((p) => lines.push('+ ' + p.display));
    if (removed.length === 1 && added.length === 1) direction = '';
  }
  return { changed: true, lines, direction };
}

// --- text changes ----------------------------------------------------------
function diffText(oldText, newText) {
  const a = String(oldText || '');
  const b = String(newText || '');
  if (a === b) return { before: '', after: '' };
  const minLen = Math.min(a.length, b.length);
  let start = 0;
  while (start < minLen && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let end = 0;
  while (end < minLen - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;

  // small edits (a number, a word): show ~20 characters of context on both sides
  let left = start;
  let right = 0;
  if (a.length - end - start < 60 && b.length - end - start < 60) {
    left = Math.max(0, start - 20);
    right = Math.min(end, 20);
  }
  const lead = left > 0 ? '…' : '';
  const tail = end - right > 0 ? '…' : '';
  const cap = (s) => {
    const t = (s || '').replace(/\s+/g, ' ').trim();
    return t.length > 220 ? t.slice(0, 220).trim() + '…' : t;
  };
  const before = cap(lead + a.slice(left, a.length - end + right) + tail);
  const after = cap(lead + b.slice(left, b.length - end + right) + tail);
  return { before: before || '(nothing)', after: after || '(nothing)' };
}

// --- main loop -------------------------------------------------------------
const results = [];
const seenUrls = new Set();

for (const item of $input.all()) {
  const s = item.json || {};
  const url = String(s.url || '');
  if (!url) continue;
  seenUrls.add(url);

  const name = String(s.name || url);
  const prev = store.pages[url];
  const result = { name, url, checkedAt: nowIso };

  // ---- the fetch itself failed -------------------------------------------
  if (!s.ok) {
    const prevErrors = (prev && Number(prev.consecutiveErrors)) || 0;
    const consecutiveErrors = prevErrors + 1;
    const firstFailure = consecutiveErrors === 1;
    const entry = prev ? Object.assign({}, prev) : { name, url, hasSnapshot: false, firstSeen: nowIso, checks: 0 };
    entry.name = name;
    entry.lastChecked = nowIso;
    entry.consecutiveErrors = consecutiveErrors;
    entry.lastError = String(s.error || 'Unknown error').slice(0, 300);
    entry.lastStatusCode = Number(s.statusCode) || 0;
    store.pages[url] = entry;

    results.push(Object.assign(result, {
      type: 'fetch_error',
      shouldAlert: alertOnError && firstFailure,
      changed: false,
      error: entry.lastError,
      statusCode: entry.lastStatusCode,
      consecutiveErrors,
      hasSnapshot: entry.hasSnapshot === true,
    }));
    continue;
  }

  const nextPrices = Array.isArray(s.prices) ? s.prices : [];
  const nextText = typeof s.text === 'string' ? s.text : '';
  const nextHash = String(s.textHash || '');
  const nextTitle = String(s.title || '');
  const prevErrors = (prev && Number(prev.consecutiveErrors)) || 0;

  const nextEntry = {
    name,
    url,
    hasSnapshot: true,
    title: nextTitle,
    prices: nextPrices,
    textHash: nextHash,
    text: nextText,
    truncated: s.truncated === true,
    textLength: Number(s.textLength) || nextText.length,
    firstSeen: (prev && prev.firstSeen) || nowIso,
    lastChecked: nowIso,
    lastChanged: (prev && prev.lastChanged) || null,
    consecutiveErrors: 0,
    lastError: null,
    checks: ((prev && Number(prev.checks)) || 0) + 1,
  };

  // ---- first successful snapshot for this page ---------------------------
  if (!prev || prev.hasSnapshot !== true) {
    store.pages[url] = nextEntry;
    results.push(Object.assign(result, {
      type: 'baseline',
      shouldAlert: notifyFirst,
      changed: false,
      title: nextTitle,
      prices: nextPrices.map((p) => p.display),
      excerpt: String(s.excerpt || nextText.slice(0, 180)),
      recoveredFrom: prevErrors > 0 ? prevErrors : 0,
    }));
    continue;
  }

  // ---- compare against the previous snapshot -----------------------------
  const priceDiff = diffPrices(prev.prices || [], nextPrices);
  const textChanged = nextHash !== String(prev.textHash || '');
  const titleChanged = !!nextTitle && !!prev.title && nextTitle !== prev.title;
  const changed = priceDiff.changed || textChanged || titleChanged;

  let before = '';
  let after = '';
  if (textChanged) {
    const t = diffText(prev.text || '', nextText);
    before = t.before;
    after = t.after;
  }

  if (changed) nextEntry.lastChanged = nowIso;
  store.pages[url] = nextEntry;

  if (changed) {
    results.push(Object.assign(result, {
      type: 'changed',
      shouldAlert: true,
      changed: true,
      priceChanged: priceDiff.changed,
      priceDirection: priceDiff.direction || '',
      priceLines: priceDiff.lines,
      priceBefore: (prev.prices || []).map((p) => p.display),
      priceAfter: nextPrices.map((p) => p.display),
      textChanged,
      titleChanged,
      titleBefore: prev.title || '',
      titleAfter: nextTitle,
      diffBefore: before,
      diffAfter: after,
      title: nextTitle,
      excerpt: String(s.excerpt || nextText.slice(0, 180)),
      recoveredFrom: prevErrors > 0 ? prevErrors : 0,
    }));
  } else if (prevErrors > 0) {
    results.push(Object.assign(result, {
      type: 'recovered',
      shouldAlert: alertOnError,
      changed: false,
      title: nextTitle,
      failedChecks: prevErrors,
      prices: nextPrices.map((p) => p.display),
    }));
  } else {
    results.push(Object.assign(result, {
      type: 'unchanged',
      shouldAlert: false,
      changed: false,
      title: nextTitle,
      prices: nextPrices.map((p) => p.display),
    }));
  }
}

// forget snapshots for pages that were removed from the Watchlist
for (const url of Object.keys(store.pages)) {
  if (!seenUrls.has(url)) delete store.pages[url];
}
store.lastRunAt = nowIso;
store.watchlistSize = seenUrls.size;

return results.map((json) => ({ json }));
