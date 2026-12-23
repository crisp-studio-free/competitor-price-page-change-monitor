#!/usr/bin/env node
/**
 * test_code_nodes.js — offline unit tests for the four n8n Code node scripts.
 * No n8n needed: a tiny mock supplies the n8n globals ($input, $(), $now,
 * $getWorkflowStaticData) and feeds the sample pages from samples/sample-pages.json.
 *
 *   node build/test_code_nodes.js
 *
 * Exits 0 on success and prints a short summary. Also rewrites
 * samples/sample-alerts.md and samples/sample-snapshots.json so the docs
 * always match the code.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const watchSrc = read('build/code_watchlist.js');
const extractSrc = read('build/code_extract_snapshot.js');
const compareSrc = read('build/code_compare_store.js');
const composeSrc = read('build/code_compose_alert.js');
const fixtures = JSON.parse(read('samples/sample-pages.json'));
const PAGES = fixtures.pages;
const NEW_PAGE = fixtures.new_page_day2;
const byKey = Object.fromEntries(PAGES.map((p) => [p.key, p]));

// ---------------------------------------------------------------------------
// n8n runtime mocks
// ---------------------------------------------------------------------------
const FIXED_ISO = '2026-12-24T01:00:00.000Z'; // 10:00 KST
const FIXED_NOW = { toISO: () => FIXED_ISO, zoneName: 'Asia/Seoul' };

function runCode(src, items, { named = {}, now = FIXED_NOW, staticData = null } = {}) {
  const fn = new Function('$input', '$now', '$', '$getWorkflowStaticData', src);
  const $input = { all: () => items, item: items[0] };
  const $ = (name) => {
    if (!(name in named)) throw new Error('node not found: ' + name);
    const list = named[name];
    return { all: () => list, first: () => list[0], item: list[0] };
  };
  return fn($input, now, $, () => staticData || {});
}

function watchWith(entries) {
  const literal = JSON.stringify(entries, null, 2);
  const src = watchSrc.replace(/const WATCHLIST = \[[\s\S]*?\n\];/, 'const WATCHLIST = ' + literal + ';');
  if (src === watchSrc) throw new Error('could not replace WATCHLIST literal');
  return src;
}

const CONFIG = {
  alertChannel: 'telegram',
  telegramChatId: '123456789',
  slackChannel: '#price-alerts',
  timezone: 'Asia/Seoul',
  notifyOnFirstCheck: true,
  alertOnFetchError: true,
  maxTextChars: 4000,
};
const cfgItem = (over) => [{ json: Object.assign({}, CONFIG, over || {}) }];

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------
let passed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) passed++;
  else failures.push(msg);
}
function eq(actual, expected, msg) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) passed++;
  else failures.push(`${msg} — expected ${e}, got ${a}`);
}
function throws(fn, re, msg) {
  try { fn(); failures.push(msg + ' — expected an error, none was thrown'); }
  catch (e) { if (re.test(String(e.message))) passed++; else failures.push(`${msg} — error message did not match ${re}: ${e.message}`); }
}

// ---------------------------------------------------------------------------
// 1. Watchlist
// ---------------------------------------------------------------------------
const entries1 = [byKey.pulse, byKey.northwind, byKey.lumen, byKey.oldblog, byKey.euro]
  .map((p) => ({ name: p.name, url: p.url, ...(p.strip.length ? { strip: p.strip } : {}) }));
const watchItems = runCode(watchWith(entries1), []);
eq(watchItems.length, 5, 'Watchlist: one item per page');
eq(watchItems[0].json.name, 'PulseDesk — Pro plan pricing', 'Watchlist: name kept');
eq(watchItems[0].json.url, 'https://pulsedesk.example/pricing', 'Watchlist: url kept');
eq(watchItems[0].json.strip, [], 'Watchlist: strip defaults to []');
eq(watchItems[2].json.strip.length, 2, 'Watchlist: strip patterns kept');
eq(runCode(watchWith([{ name: 'A', url: 'https://a.example/' }, { name: 'A again', url: 'https://a.example/' }]), []).length, 1, 'Watchlist: duplicate url dropped');

throws(() => runCode(watchWith([]), []), /empty/, 'Watchlist: empty list throws');
throws(() => runCode(watchWith([{ name: '', url: 'https://a.example' }]), []), /name/, 'Watchlist: empty name throws');
throws(() => runCode(watchWith([{ name: 'A', url: 'ftp://a.example' }]), []), /must start with http/, 'Watchlist: non-http url throws');
throws(() => runCode(watchWith([{ name: 'A', url: 'https://a.example', strip: ['([unclosed'] }]), []), /regular expression/, 'Watchlist: bad strip regex throws');
eq(runCode(watchWith([{ name: 'A', url: 'https://a.example', strip: 'noise \\d+' }]), [])[0].json.strip, ['noise \\d+'], 'Watchlist: single strip string becomes an array');

// ---------------------------------------------------------------------------
// 2. Extract Snapshot
// ---------------------------------------------------------------------------
function fetchItem(page, day) {
  const d = page[day];
  return { json: { data: d.html, statusCode: d.statusCode, headers: {}, statusMessage: 'OK' } };
}

const day1Fetch = entries1.map((e, i) => fetchItem(PAGES[i], 'day1'));
const extract1 = runCode(extractSrc, day1Fetch, {
  named: { Watchlist: watchItems, Config: cfgItem() },
});
const x0 = extract1[0].json;
const x1 = extract1[1].json;
const x2 = extract1[2].json;
const x3 = extract1[3].json;
const x4 = extract1[4].json;

eq(extract1.length, 5, 'Extract: one snapshot per page');
eq(x0.ok, true, 'Extract: ok true');
eq(x0.title, 'Pricing — PulseDesk', 'Extract: <title> read');
eq(x0.prices.map((p) => p.display), ['$0/mo', '$29/mo', '$79/mo'], 'Extract: monthly prices ($0, $29, $79)');
ok(x0.text.includes('Simple pricing for every team'), 'Extract: visible text kept');
ok(!x0.text.includes('window.dataLayer') && !x0.text.includes('color:#333'), 'Extract: script and style removed');
ok(x0.text.includes('© 2026 PulseDesk Inc.'), 'Extract: &copy; entity decoded');
ok(x0.text.includes('·'), 'Extract: middot entity kept');
eq(x0.textHash.length, 16, 'Extract: 16-char text hash');

eq(x1.prices.map((p) => p.display), ['$75'], 'Extract: shipping threshold $75 detected');
ok(x1.text.includes('3–5 business days'), 'Extract: en dash kept');
eq(x2.title, 'LumenCRM — Simple CRM for small teams', 'Extract: second title');
eq(x2.prices.map((p) => p.display), ['$19/user'], 'Extract: $19/user parsed, /month left out of unit');
ok(!x2.prices.some((p) => p.display.includes('999')), 'Extract: price inside <script> ignored');
ok(!x2.text.includes('people are viewing') && !x2.text.includes('Updated'), 'Extract: strip patterns removed noise');
ok(x2.text.includes('Close more deals'), 'Extract: stripped text still has real content');
ok(!x2.text.includes('Please enable JavaScript'), 'Extract: <noscript> removed');
eq(x4.prices.map((p) => p.display), ['€49/mo'], 'Extract: EU price 49,00 € / month → €49/mo');
eq(x4.prices[0].amount, 49, 'Extract: EU amount 49');
eq(x4.prices[0].currency, 'EUR', 'Extract: EU currency EUR');
ok(x4.text.includes('49,00 €'), 'Extract: &nbsp; decoded inside EU price');
eq(x3.prices, [], 'Extract: no price on the About page');

// price formats
function priceFormats(html) {
  const w = runCode(watchWith([{ name: 'T', url: 'https://t.example/' }]), []);
  const out = runCode(extractSrc, [{ json: { data: html, statusCode: 200 } }], { named: { Watchlist: w, Config: cfgItem() } });
  return out[0].json.prices;
}
const pf = priceFormats('<html><head><title>T</title></head><body>' +
  '<p>Was $1,299.00 now $1,199.00</p><p>EU €1.299,00 and 29,99 €</p><p>KR ₩29,000 and 29,000원</p>' +
  '<p>Code USD 49 per seat, 29.00 USD, JPY 2,980, £19.99/mo, C$10, ₹1,299</p><p>Annual $990/yr ($82.50 month)</p></body></html>');
const pfMap = Object.fromEntries(pf.map((p) => [p.key, p]));
ok(pfMap['USD|1299.00|'] && pfMap['USD|1199.00|'], 'Extract: $1,299.00 / $1,199.00 parsed');
ok(pfMap['EUR|1299.00|'] && pfMap['EUR|29.99|'], 'Extract: €1.299,00 and 29,99 € parsed');
ok(pfMap['KRW|29000.00|'] && pf.some((p) => p.display === '₩29,000'), 'Extract: ₩29,000 and 29,000원 parsed to one key');
ok(pfMap['USD|49.00|'] && pfMap['USD|29.00|'], 'Extract: USD 49 and 29.00 USD parsed');
ok(pfMap['JPY|2980.00|'], 'Extract: JPY 2,980 parsed');
ok(pfMap['GBP|19.99|mo'], 'Extract: £19.99/mo parsed with unit');
ok(pfMap['CAD|10.00|'], 'Extract: C$10 parsed as CAD');
ok(pfMap['INR|1299.00|'], 'Extract: ₹1,299 parsed');
ok(pfMap['USD|990.00|yr'], 'Extract: $990/yr parsed with /yr unit');
ok(pf.some((p) => p.display === '£19.99/mo'), 'Extract: display keeps unit');
ok(!pf.some((p) => p.display.includes('1,299.00/mo')), 'Extract: bare parenthesised amount without currency ignored');

// error shapes
function extractOne(resp, raw) {
  const w = runCode(watchWith([{ name: 'T', url: 'https://t.example/' }]), []);
  return runCode(extractSrc, [{ json: resp }], { named: { Watchlist: w, Config: cfgItem() } })[0].json;
}
const e403 = extractOne({ data: '<h1>403 Forbidden</h1>', statusCode: 403 });
eq(e403.ok, false, 'Extract: HTTP 403 is not ok');
eq(e403.error, 'HTTP 403', 'Extract: HTTP 403 error text');
const eErr = extractOne({ error: 'connect ECONNREFUSED 1.2.3.4:443' });
eq(eErr.ok, false, 'Extract: network error is not ok');
ok(eErr.error.includes('ECONNREFUSED'), 'Extract: network error message kept');
eq(extractOne({ data: '   ', statusCode: 200 }).error, 'Empty response body', 'Extract: empty body');
eq(extractOne({ data: '<html><head><script>var a=1;</script></head><body></body></html>', statusCode: 200 }).error, 'No visible text found on the page', 'Extract: no visible text');

// long page truncation and hash sensitivity
const longHtml = '<html><head><title>Long</title></head><body><p>' + 'alpha beta gamma '.repeat(500) + '</p></body></html>';
const longSnap = extractOne({ data: longHtml, statusCode: 200 });
eq(longSnap.text.length, 4000, 'Extract: text cut at maxTextChars');
eq(longSnap.truncated, true, 'Extract: truncated flag');
eq(longSnap.textLength > 4000, true, 'Extract: full length recorded');
const shortA = extractOne({ data: '<html><head><title>T</title></head><body><p>Price $10 today</p></body></html>', statusCode: 200 });
const shortB = extractOne({ data: '<html><head><title>T</title></head><body><p>Price $11 today</p></body></html>', statusCode: 200 });
const shortC = extractOne({ data: '<html><head><title>T</title></head><body><p>Price $10 today</p></body></html>', statusCode: 200 });
ok(shortA.textHash !== shortB.textHash, 'Extract: hash changes when text changes');
eq(shortA.textHash, shortC.textHash, 'Extract: hash is deterministic');

// ---------------------------------------------------------------------------
// 3. Compare & Store (4 phases, one shared static-data store)
// ---------------------------------------------------------------------------
const store = {};
function phase(fetchItems, watchList, configOver) {
  const cfgNode = cfgItem(configOver);
  const snaps = runCode(extractSrc, fetchItems, { named: { Watchlist: watchList, Config: cfgNode } });
  return runCode(compareSrc, snaps, { named: { Config: cfgNode }, staticData: store });
}

// --- phase 1: all baselines ---
const p1 = phase(day1Fetch, watchItems);
eq(p1.length, 5, 'Compare P1: one result per page');
eq(p1.map((r) => r.json.type), ['baseline', 'baseline', 'baseline', 'baseline', 'baseline'], 'Compare P1: all baseline');
eq(p1.map((r) => r.json.shouldAlert), [true, true, true, true, true], 'Compare P1: notifyOnFirstCheck true alerts');
eq(p1[0].json.prices, ['$0/mo', '$29/mo', '$79/mo'], 'Compare P1: baseline lists prices');
eq(Object.keys(store.pages).length, 5, 'Compare P1: 5 snapshots stored');
eq(store.pages['https://pulsedesk.example/pricing'].checks, 1, 'Compare P1: checks = 1');
eq(store.pages['https://pulsedesk.example/pricing'].hasSnapshot, true, 'Compare P1: hasSnapshot set');

// --- phase 2: changes, noise-only, fetch error, new page ---
const entries2 = [byKey.pulse, byKey.northwind, byKey.lumen, byKey.oldblog, NEW_PAGE, byKey.euro]
  .map((p) => ({ name: p.name, url: p.url, ...(p.strip.length ? { strip: p.strip } : {}) }));
const watch2 = runCode(watchWith(entries2), []);
const fetch2 = [
  fetchItem(byKey.pulse, 'day2'),
  fetchItem(byKey.northwind, 'day2'),
  fetchItem(byKey.lumen, 'day2'),
  fetchItem(byKey.oldblog, 'day2'),
  fetchItem(NEW_PAGE, 'day2'),
  fetchItem(byKey.euro, 'day2'),
];
const p2 = phase(fetch2, watch2);
const r = Object.fromEntries(p2.map((i) => [i.json.url, i.json]));
eq(p2.length, 6, 'Compare P2: one result per page');
eq(r['https://pulsedesk.example/pricing'].type, 'changed', 'Compare P2: PulseDesk changed');
eq(r['https://pulsedesk.example/pricing'].priceChanged, true, 'Compare P2: PulseDesk price changed');
eq(r['https://pulsedesk.example/pricing'].priceDirection, 'up', 'Compare P2: PulseDesk price direction up');
eq(r['https://pulsedesk.example/pricing'].priceLines, ['$29/mo → $39/mo (+34.5%)'], 'Compare P2: PulseDesk price line with percent');
eq(r['https://pulsedesk.example/pricing'].textChanged, true, 'Compare P2: PulseDesk text changed too');
ok(r['https://pulsedesk.example/pricing'].diffBefore === '5 seats · priority support' || r['https://pulsedesk.example/pricing'].diffBefore.includes('29'), 'Compare P2: PulseDesk diff before mentions 29');
ok(r['https://pulsedesk.example/pricing'].diffAfter.includes('39'), 'Compare P2: PulseDesk diff after mentions 39');
eq(r['https://pulsedesk.example/pricing'].shouldAlert, true, 'Compare P2: PulseDesk alerts');

eq(r['https://northwind.example/shipping'].type, 'changed', 'Compare P2: Northwind changed');
eq(r['https://northwind.example/shipping'].priceChanged, false, 'Compare P2: Northwind price unchanged');
eq(r['https://northwind.example/shipping'].textChanged, true, 'Compare P2: Northwind text changed');
ok(r['https://northwind.example/shipping'].diffBefore.includes('business days.'), 'Compare P2: added sentence shows the context it was added after');
ok(r['https://northwind.example/shipping'].diffAfter.includes('We no longer ship to PO boxes or military addresses.'), 'Compare P2: added sentence shown');
ok(r['https://northwind.example/shipping'].diffAfter.startsWith('…'), 'Compare P2: ellipsis marks trimmed context');

eq(r['https://lumencrm.example/'].type, 'unchanged', 'Compare P2: LumenCRM noise-only stays unchanged');
eq(r['https://lumencrm.example/'].shouldAlert, false, 'Compare P2: unchanged does not alert');
eq(store.pages['https://lumencrm.example/'].checks, 2, 'Compare P2: checks incremented');

eq(r['https://oldblog.example/about'].type, 'fetch_error', 'Compare P2: OldBlog fetch error');
eq(r['https://oldblog.example/about'].shouldAlert, true, 'Compare P2: first fetch failure alerts');
eq(r['https://oldblog.example/about'].consecutiveErrors, 1, 'Compare P2: consecutiveErrors 1');
eq(r['https://oldblog.example/about'].hasSnapshot, true, 'Compare P2: previous snapshot kept');
eq(store.pages['https://oldblog.example/about'].text, 'About us\nWe have written about productivity tools since 2019.', 'Compare P2: old snapshot text untouched after error');

eq(r['https://newco.example/pricing'].type, 'baseline', 'Compare P2: NewCo baseline');
eq(r['https://newco.example/pricing'].shouldAlert, true, 'Compare P2: NewCo baseline alerts (notifyOnFirstCheck)');
eq(r['https://newco.example/pricing'].prices, ['$15/mo'], 'Compare P2: NewCo price');

eq(r['https://eurotracker.example/pro'].type, 'changed', 'Compare P2: EuroTracker changed');
eq(r['https://eurotracker.example/pro'].priceDirection, 'down', 'Compare P2: EuroTracker price direction down');
eq(r['https://eurotracker.example/pro'].priceLines, ['€49/mo → €45.50/mo (-7.1%)'], 'Compare P2: EuroTracker price line');
eq(Object.keys(store.pages).length, 6, 'Compare P2: 6 snapshots stored');

// --- phase 3: repeated failure stays quiet, another text edit alerts ---
const fetch3 = [
  fetchItem(byKey.pulse, 'day2'),
  fetchItem(byKey.northwind, 'day3'),
  fetchItem(byKey.lumen, 'day2'),
  fetchItem(byKey.oldblog, 'day2'),
  fetchItem(NEW_PAGE, 'day2'),
  fetchItem(byKey.euro, 'day2'),
];
const p3 = phase(fetch3, watch2);
const r3 = Object.fromEntries(p3.map((i) => [i.json.url, i.json]));
eq(r3['https://oldblog.example/about'].type, 'fetch_error', 'Compare P3: OldBlog still failing');
eq(r3['https://oldblog.example/about'].consecutiveErrors, 2, 'Compare P3: consecutiveErrors 2');
eq(r3['https://oldblog.example/about'].shouldAlert, false, 'Compare P3: repeated failure does not re-alert');
eq(r3['https://northwind.example/shipping'].type, 'changed', 'Compare P3: Northwind edited again');
ok(r3['https://northwind.example/shipping'].diffBefore.includes('PO boxes'), 'Compare P3: diff before has old wording');
ok(r3['https://northwind.example/shipping'].diffAfter.includes('APO or FPO'), 'Compare P3: diff after has new wording');
eq(r3['https://pulsedesk.example/pricing'].type, 'unchanged', 'Compare P3: PulseDesk unchanged now');

// --- phase 4: recovery + removed page pruned + config flips ---
const fetch4 = [
  fetchItem(byKey.pulse, 'day2'),
  fetchItem(byKey.northwind, 'day3'),
  fetchItem(byKey.lumen, 'day2'),
  fetchItem(byKey.oldblog, 'day1'),
  fetchItem(byKey.euro, 'day2'),
];
const p4 = phase(fetch4, runCode(watchWith(entries1), [])); // NewCo removed from the watchlist
const r4 = Object.fromEntries(p4.map((i) => [i.json.url, i.json]));
eq(r4['https://oldblog.example/about'].type, 'recovered', 'Compare P4: OldBlog recovered');
eq(r4['https://oldblog.example/about'].failedChecks, 2, 'Compare P4: 2 failed checks reported');
eq(r4['https://oldblog.example/about'].shouldAlert, true, 'Compare P4: recovery alerts');
eq(store.pages['https://oldblog.example/about'].consecutiveErrors, 0, 'Compare P4: error counter reset');
ok(!store.pages['https://newco.example/pricing'], 'Compare P4: removed page snapshot pruned');
eq(Object.keys(store.pages).length, 5, 'Compare P4: 5 snapshots remain');

// --- config flips ---
const store2 = {};
const cfgOff = cfgItem({ notifyOnFirstCheck: false, alertOnFetchError: false });
const snapA = runCode(extractSrc, [fetchItem(byKey.pulse, 'day1')], { named: { Watchlist: runCode(watchWith([byKey.pulse]), []), Config: cfgOff } });
const base1 = runCode(compareSrc, snapA, { named: { Config: cfgOff }, staticData: store2 });
eq(base1[0].json.type, 'baseline', 'Compare: baseline when notifyOnFirstCheck false');
eq(base1[0].json.shouldAlert, false, 'Compare: baseline quiet when notifyOnFirstCheck false');
const errSnap = runCode(extractSrc, [fetchItem(byKey.oldblog, 'day2')], { named: { Watchlist: runCode(watchWith([byKey.oldblog]), []), Config: cfgOff } });
const errRes = runCode(compareSrc, errSnap, { named: { Config: cfgOff }, staticData: store2 });
eq(errRes[0].json.type, 'fetch_error', 'Compare: fetch error with alertOnFetchError false');
eq(errRes[0].json.shouldAlert, false, 'Compare: fetch error quiet when alertOnFetchError false');

// --- multi-price and removed-price diffs ---
const store3 = {};
function pairPhase(cfgNode, watchList, fetchA, fetchB) {
  const sA = runCode(extractSrc, fetchA, { named: { Watchlist: watchList, Config: cfgNode } });
  runCode(compareSrc, sA, { named: { Config: cfgNode }, staticData: store3 });
  const sB = runCode(extractSrc, fetchB, { named: { Watchlist: watchList, Config: cfgNode } });
  return runCode(compareSrc, sB, { named: { Config: cfgNode }, staticData: store3 })[0].json;
}
const wMulti = runCode(watchWith([{ name: 'Multi', url: 'https://m.example/' }]), []);
const cfgNode = cfgItem();
const multiRes = pairPhase(cfgNode, wMulti,
  [{ json: { data: '<html><head><title>M</title></head><body><p>$29/mo</p><p>$79/mo</p></body></html>', statusCode: 200 } }],
  [{ json: { data: '<html><head><title>M</title></head><body><p>$39/mo</p><p>$99/mo</p></body></html>', statusCode: 200 } }]);
eq(multiRes.type, 'changed', 'Compare: multi-price change detected');
eq(multiRes.priceLines, ['− $29/mo', '− $79/mo', '+ $39/mo', '+ $99/mo'], 'Compare: multi-price diff lines');
eq(multiRes.priceDirection, '', 'Compare: multi-price direction blank');

Object.keys(store3).forEach((k) => delete store3[k]);
const removedPriceRes = pairPhase(cfgNode, wMulti,
  [{ json: { data: '<html><head><title>M</title></head><body><p>Now $29/mo forever</p></body></html>', statusCode: 200 } }],
  [{ json: { data: '<html><head><title>M</title></head><body><p>Pricing coming soon</p></body></html>', statusCode: 200 } }]);
eq(removedPriceRes.priceLines, ['− $29/mo'], 'Compare: removed price line');
eq(removedPriceRes.priceChanged, true, 'Compare: removed price counts as price change');

// title-only change
Object.keys(store3).forEach((k) => delete store3[k]);
const titleRes = pairPhase(cfgNode, wMulti,
  [{ json: { data: '<html><head><title>Old title</title></head><body><p>Hello there</p></body></html>', statusCode: 200 } }],
  [{ json: { data: '<html><head><title>New title</title></head><body><p>Hello there</p></body></html>', statusCode: 200 } }]);
eq(titleRes.type, 'changed', 'Compare: title change detected');
eq(titleRes.titleChanged, true, 'Compare: titleChanged true');
eq(titleRes.textChanged, false, 'Compare: body text unchanged');
eq(titleRes.titleBefore, 'Old title', 'Compare: titleBefore');
eq(titleRes.titleAfter, 'New title', 'Compare: titleAfter');
eq(titleRes.priceChanged, false, 'Compare: price unchanged on title edit');

// ---------------------------------------------------------------------------
// 4. Compose Alert
// ---------------------------------------------------------------------------
function compose(result, configOver) {
  const cfgNode2 = cfgItem(configOver);
  return runCode(composeSrc, [{ json: result }], { named: { Config: cfgNode2 } }).json;
}

const cPriceUp = compose(r['https://pulsedesk.example/pricing']);
eq(cPriceUp.alertChannel, 'telegram', 'Compose: channel telegram from Config');
ok(cPriceUp.telegramText.startsWith('📈 <b>Price up</b> — <b>PulseDesk — Pro plan pricing</b>'), 'Compose: price-up header');
ok(cPriceUp.telegramText.includes('<b>Price</b>\n<code>$29/mo → $39/mo (+34.5%)</code>'), 'Compose: price block HTML');
ok(cPriceUp.telegramText.includes('<b>Changed text</b>'), 'Compose: changed-text block');
ok(cPriceUp.telegramText.includes('before: ') && cPriceUp.telegramText.includes('after: '), 'Compose: before/after lines');
ok(cPriceUp.telegramText.includes('<a href="https://pulsedesk.example/pricing">Open page</a>'), 'Compose: telegram page link');
ok(cPriceUp.telegramText.includes('checked 2026-12-24 10:00 (Asia/Seoul)'), 'Compose: checked time in configured timezone');
ok(cPriceUp.slackText.startsWith('📈 *Price up* — *PulseDesk — Pro plan pricing*'), 'Compose: slack header');
ok(cPriceUp.slackText.includes('*Price*\n`$29/mo → $39/mo (+34.5%)`'), 'Compose: slack price block');
ok(cPriceUp.slackText.includes('<https://pulsedesk.example/pricing|Open page>'), 'Compose: slack link');
ok(!cPriceUp.telegramText.includes('*'), 'Compose: telegram text has no slack bold markers');

const cText = compose(r['https://northwind.example/shipping']);
ok(cText.telegramText.startsWith('🔔 <b>Page changed</b> — <b>Northwind Supply — Shipping policy</b>'), 'Compose: text-change header');
ok(!cText.telegramText.includes('<b>Price</b>'), 'Compose: no price block for text-only change');
ok(cText.telegramText.includes('after: ') && cText.telegramText.includes('We no longer ship to PO boxes or military addresses.'), 'Compose: added sentence shown');

const cPriceDown = compose(r['https://eurotracker.example/pro']);
ok(cPriceDown.telegramText.startsWith('📉 <b>Price down</b>'), 'Compose: price-down header');
ok(cPriceDown.telegramText.includes('€49/mo → €45.50/mo (-7.1%)'), 'Compose: price-down line');

const cBase = compose(r['https://newco.example/pricing']);
ok(cBase.telegramText.startsWith('✅ <b>Monitoring started</b> — <b>NewCo — Pricing</b>'), 'Compose: baseline header');
ok(cBase.telegramText.includes('<b>Prices seen:</b> $15/mo'), 'Compose: baseline prices');
ok(cBase.telegramText.includes('First snapshot saved.'), 'Compose: baseline explanation');

const cErr = compose(r['https://oldblog.example/about']);
ok(cErr.telegramText.startsWith('⚠️ <b>Fetch failed</b> — <b>OldBlog — About</b>'), 'Compose: fetch error header');
ok(cErr.telegramText.includes('<b>Error:</b> HTTP 403'), 'Compose: fetch error detail');
ok(cErr.telegramText.includes('Reachable again'), 'Compose: fetch error mentions recovery message');

const cRec = compose(r4['https://oldblog.example/about']);
ok(cRec.telegramText.startsWith('✅ <b>Reachable again</b> — <b>OldBlog — About</b>'), 'Compose: recovered header');
ok(cRec.telegramText.includes('after 2 failed checks'), 'Compose: recovered count');
ok(cRec.telegramText.includes('Nothing on the page changed.'), 'Compose: recovered no-change note');

const cSlack = compose(r['https://pulsedesk.example/pricing'], { alertChannel: ' Slack ' });
eq(cSlack.alertChannel, 'slack', 'Compose: channel slack (trimmed, lowercased)');

const cEsc = compose({
  type: 'changed', name: 'A <b>&amp; Co</b>', url: 'https://x.example/?a=1&b=2', checkedAt: FIXED_ISO,
  priceChanged: false, textChanged: true, titleChanged: false, diffBefore: '<script>x</script>', diffAfter: '5 < 6 & 7 > 3',
});
ok(cEsc.telegramText.includes('A &lt;b&gt;&amp;amp; Co&lt;/b&gt;'), 'Compose: HTML escaped in telegram name');
ok(cEsc.telegramText.includes('href="https://x.example/?a=1&amp;b=2"'), 'Compose: & escaped in telegram href');
ok(cEsc.telegramText.includes('after: 5 &lt; 6 &amp; 7 &gt; 3'), 'Compose: HTML escaped in diff');
ok(cEsc.slackText.includes('A &lt;b&gt;&amp;amp; Co&lt;/b&gt;'), 'Compose: escaped in slack text');
ok(cEsc.slackText.includes('<https://x.example/?a=1&amp;b=2|Open page>'), 'Compose: & escaped in slack link');

const cTz = compose({ type: 'changed', name: 'TZ', url: 'https://x.example/', checkedAt: '2026-12-24T01:00:00.000Z', textChanged: true, diffBefore: 'a', diffAfter: 'b' }, { timezone: 'Europe/Berlin' });
ok(cTz.telegramText.includes('checked 2026-12-24 02:00 (Europe/Berlin)'), 'Compose: Europe/Berlin time');
const cTz2 = compose({ type: 'changed', name: 'TZ', url: 'https://x.example/', checkedAt: '2026-12-24T01:00:00.000Z', textChanged: true, diffBefore: 'a', diffAfter: 'b' }, { timezone: 'America/New_York' });
ok(cTz2.telegramText.includes('checked 2026-12-23 20:00 (America/New_York)'), 'Compose: America/New_York previous day');
const cTzBad = compose({ type: 'changed', name: 'TZ', url: 'https://x.example/', checkedAt: 'not-a-date', textChanged: true, diffBefore: 'a', diffAfter: 'b' }, { timezone: 'Nowhere/Bad' });
ok(cTzBad.telegramText.includes('checked not-a-date'), 'Compose: invalid date falls back safely');

const cLong = compose({ type: 'changed', name: 'L', url: 'https://x.example/', checkedAt: FIXED_ISO, textChanged: true, diffBefore: 'a'.repeat(500), diffAfter: 'b'.repeat(500) });
ok(cLong.telegramText.length <= 3900 && cLong.slackText.length <= 3900, 'Compose: length capped at 3900');

// ---------------------------------------------------------------------------
// Write sample outputs
// ---------------------------------------------------------------------------
const sampleAlerts = [
  '<!-- Generated by build/test_code_nodes.js from the sample pages — do not edit by hand. -->',
  '# Sample alerts',
  '',
  'The messages below were produced by the `Compose Alert` Code node from the fixtures in `samples/sample-pages.json`.',
  '',
  '## 1. Price up (Telegram, HTML)',
  '```html', cPriceUp.telegramText, '```',
  '## 1b. Price up (Slack, mrkdwn)',
  '```', cPriceUp.slackText, '```',
  '## 2. Price down — euro price (Telegram)',
  '```html', cPriceDown.telegramText, '```',
  '## 3. Text change, same price (Telegram)',
  '```html', cText.telegramText, '```',
  '## 4. Baseline — first check of a new page (Telegram)',
  '```html', cBase.telegramText, '```',
  '## 5. Fetch failed (Telegram)',
  '```html', cErr.telegramText, '```',
  '## 6. Reachable again (Telegram)',
  '```html', cRec.telegramText, '```',
  '',
].join('\n');
fs.writeFileSync(path.join(ROOT, 'samples', 'sample-alerts.md'), sampleAlerts, 'utf8');

const snapshotSummary = extract1.map((i) => ({
  name: i.json.name,
  url: i.json.url,
  title: i.json.title,
  ok: i.json.ok,
  prices: (i.json.prices || []).map((p) => p.display),
  textHash: i.json.textHash,
  textExcerpt: (i.json.text || '').slice(0, 240),
}));
fs.writeFileSync(path.join(ROOT, 'samples', 'sample-snapshots.json'), JSON.stringify(snapshotSummary, null, 2) + '\n', 'utf8');

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
console.log(`assertions passed: ${passed}`);
if (failures.length) {
  console.error(`✗ FAIL — ${failures.length} assertion(s):`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('✓ PASS — all Code node assertions passed; samples/sample-alerts.md and samples/sample-snapshots.json rewritten');
