// ============================================================
//  Compose Alert — write one message for Telegram (HTML) and one for Slack
//  Code node · Run Once for Each Item · JavaScript
//  Input : Compare & Store items that passed the "Should alert?" check
//  Output: telegramText, slackText, alertChannel (from Config)
// ============================================================
const item = $input.item.json;
let cfg = {};
try { cfg = $('Config').first().json || {}; } catch (e) { cfg = {}; }

const channel = String(cfg.alertChannel || 'telegram').trim().toLowerCase() === 'slack' ? 'slack' : 'telegram';
const tz = String(cfg.timezone || ($now && $now.zoneName) || 'UTC');
const LIMIT = 3900;

function escHtml(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(s) {
  return escHtml(s).replace(/"/g, '&quot;');
}
function escSlack(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function cap(s, n) {
  const t = String(s || '');
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function formatTime(iso, zone) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso || '');
    const parts = {};
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    for (const p of fmt.formatToParts(d)) parts[p.type] = p.value;
    return parts.year + '-' + parts.month + '-' + parts.day + ' ' + parts.hour + ':' + parts.minute + ' (' + zone + ')';
  } catch (e) {
    return String(iso || '');
  }
}

const type = String(item.type || 'changed');
const name = String(item.name || item.url || 'Page');
const url = String(item.url || '');
const timeText = formatTime(item.checkedAt, tz);

let emoji = '🔔';
let label = 'Page changed';
if (type === 'baseline') { emoji = '✅'; label = 'Monitoring started'; }
else if (type === 'fetch_error') { emoji = '⚠️'; label = 'Fetch failed'; }
else if (type === 'recovered') { emoji = '✅'; label = 'Reachable again'; }
else if (type === 'changed') {
  if (item.priceChanged && item.priceDirection === 'up') { emoji = '📈'; label = 'Price up'; }
  else if (item.priceChanged && item.priceDirection === 'down') { emoji = '📉'; label = 'Price down'; }
  else if (item.priceChanged) { emoji = '💰'; label = 'Price changed'; }
  else if (item.titleChanged && !item.textChanged) { emoji = '🔔'; label = 'Page title changed'; }
  else { emoji = '🔔'; label = 'Page changed'; }
}

const priceLines = Array.isArray(item.priceLines) ? item.priceLines.map(String) : [];
const pricesSeen = Array.isArray(item.prices) ? item.prices.map(String) : [];

// ---------------------------------------------------------------------------
// Telegram (HTML parse mode)
// ---------------------------------------------------------------------------
const tg = [];
tg.push(emoji + ' <b>' + escHtml(label) + '</b> — <b>' + escHtml(name) + '</b>');
tg.push('');

if (type === 'changed') {
  if (item.priceChanged && priceLines.length) {
    tg.push('<b>Price</b>');
    tg.push(...priceLines.map((l) => '<code>' + escHtml(l) + '</code>'));
    tg.push('');
  }
  if (item.titleChanged) {
    tg.push('<b>Title</b>');
    tg.push(escHtml(item.titleBefore) + ' → ' + escHtml(item.titleAfter));
    tg.push('');
  }
  if (item.textChanged && (item.diffBefore || item.diffAfter)) {
    tg.push('<b>Changed text</b>');
    tg.push('before: ' + escHtml(item.diffBefore));
    tg.push('after: ' + escHtml(item.diffAfter));
    tg.push('');
  }
  if (item.recoveredFrom) {
    tg.push('(after ' + Number(item.recoveredFrom) + ' failed check' + (Number(item.recoveredFrom) === 1 ? '' : 's') + ')');
    tg.push('');
  }
  tg.push('<a href="' + escAttr(url) + '">Open page</a> · checked ' + escHtml(timeText));
} else if (type === 'baseline') {
  tg.push('First snapshot saved. You will get an alert here when the price or the page text changes.');
  if (pricesSeen.length) tg.push('<b>Prices seen:</b> ' + escHtml(pricesSeen.join(' · ')));
  if (item.title) tg.push('<b>Title:</b> ' + escHtml(item.title));
  if (item.excerpt) tg.push('<b>Page text:</b> ' + escHtml(cap(item.excerpt, 160)));
  if (item.recoveredFrom) tg.push('(the page had failed ' + Number(item.recoveredFrom) + ' check' + (Number(item.recoveredFrom) === 1 ? '' : 's') + ' before this)');
  tg.push('');
  tg.push('<a href="' + escAttr(url) + '">Open page</a> · checked ' + escHtml(timeText));
} else if (type === 'fetch_error') {
  tg.push('<b>Error:</b> ' + escHtml(item.error || 'the page could not be loaded'));
  if (item.hasSnapshot === false) {
    tg.push('There is no saved snapshot for this page yet. It will be watched as soon as it loads.');
  } else {
    tg.push('The last good snapshot is kept. When the page loads again you will get one "Reachable again" message.');
  }
  if (item.statusCode && String(item.error || '').indexOf(String(item.statusCode)) === -1) {
    tg.push('<b>HTTP status:</b> ' + escHtml(String(item.statusCode)));
  }
  tg.push('');
  tg.push('<a href="' + escAttr(url) + '">Open page</a> · checked ' + escHtml(timeText));
} else if (type === 'recovered') {
  const n = Number(item.failedChecks) || 1;
  tg.push('The page loaded normally again after ' + n + ' failed check' + (n === 1 ? '' : 's') + '. Nothing on the page changed.');
  if (pricesSeen.length) tg.push('<b>Prices now:</b> ' + escHtml(pricesSeen.join(' · ')));
  tg.push('');
  tg.push('<a href="' + escAttr(url) + '">Open page</a> · checked ' + escHtml(timeText));
}

// ---------------------------------------------------------------------------
// Slack (mrkdwn)
// ---------------------------------------------------------------------------
const sl = [];
sl.push(emoji + ' *' + escSlack(label) + '* — *' + escSlack(name) + '*');
sl.push('');

if (type === 'changed') {
  if (item.priceChanged && priceLines.length) {
    sl.push('*Price*');
    sl.push(...priceLines.map((l) => '`' + escSlack(l) + '`'));
    sl.push('');
  }
  if (item.titleChanged) {
    sl.push('*Title*');
    sl.push(escSlack(item.titleBefore) + ' → ' + escSlack(item.titleAfter));
    sl.push('');
  }
  if (item.textChanged && (item.diffBefore || item.diffAfter)) {
    sl.push('*Changed text*');
    sl.push('before: ' + escSlack(item.diffBefore));
    sl.push('after: ' + escSlack(item.diffAfter));
    sl.push('');
  }
  if (item.recoveredFrom) {
    sl.push('(after ' + Number(item.recoveredFrom) + ' failed check' + (Number(item.recoveredFrom) === 1 ? '' : 's') + ')');
    sl.push('');
  }
  sl.push('<' + escSlack(url) + '|Open page> · checked ' + escSlack(timeText));
} else if (type === 'baseline') {
  sl.push('First snapshot saved. You will get an alert here when the price or the page text changes.');
  if (pricesSeen.length) sl.push('*Prices seen:* ' + escSlack(pricesSeen.join(' · ')));
  if (item.title) sl.push('*Title:* ' + escSlack(item.title));
  if (item.excerpt) sl.push('*Page text:* ' + escSlack(cap(item.excerpt, 160)));
  if (item.recoveredFrom) sl.push('(the page had failed ' + Number(item.recoveredFrom) + ' check' + (Number(item.recoveredFrom) === 1 ? '' : 's') + ' before this)');
  sl.push('');
  sl.push('<' + escSlack(url) + '|Open page> · checked ' + escSlack(timeText));
} else if (type === 'fetch_error') {
  sl.push('*Error:* ' + escSlack(item.error || 'the page could not be loaded'));
  if (item.hasSnapshot === false) {
    sl.push('There is no saved snapshot for this page yet. It will be watched as soon as it loads.');
  } else {
    sl.push('The last good snapshot is kept. When the page loads again you will get one "Reachable again" message.');
  }
  if (item.statusCode && String(item.error || '').indexOf(String(item.statusCode)) === -1) {
    sl.push('*HTTP status:* ' + escSlack(String(item.statusCode)));
  }
  sl.push('');
  sl.push('<' + escSlack(url) + '|Open page> · checked ' + escSlack(timeText));
} else if (type === 'recovered') {
  const n = Number(item.failedChecks) || 1;
  sl.push('The page loaded normally again after ' + n + ' failed check' + (n === 1 ? '' : 's') + '. Nothing on the page changed.');
  if (pricesSeen.length) sl.push('*Prices now:* ' + escSlack(pricesSeen.join(' · ')));
  sl.push('');
  sl.push('<' + escSlack(url) + '|Open page> · checked ' + escSlack(timeText));
}

return {
  json: {
    name,
    url,
    type,
    alertChannel: channel,
    checkedAt: item.checkedAt,
    telegramText: cap(tg.join('\n'), LIMIT),
    slackText: cap(sl.join('\n'), LIMIT),
    telegramLength: cap(tg.join('\n'), LIMIT).length,
    slackLength: cap(sl.join('\n'), LIMIT).length,
  },
};
