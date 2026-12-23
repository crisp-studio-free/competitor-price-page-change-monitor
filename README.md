# Competitor Price & Page Change Monitor — n8n Workflow

An importable **n8n** workflow that checks a list of competitor (or any) web pages every hour,
extracts every price and the visible text, and sends **one alert to Telegram or Slack** when
something changes — a price goes up or down, a sentence is added or removed, or the page title
changes. It also tells you once when a page starts failing and once when it is reachable again.

No database, no Google Sheet, no AI key: the snapshot of each page is kept in n8n's own
**workflow static data**. You connect one credential — a Telegram bot or a Slack app.

---

## What's in this pack

| File | What it is |
| --- | --- |
| `workflow/competitor-price-page-change-monitor.json` | The importable n8n workflow — 11 functional nodes + 5 sticky notes |
| `docs/SETUP-GUIDE.md` · `docs/SETUP-GUIDE.pdf` | Step-by-step setup (10–15 minutes) |
| `samples/sample-pages.json` | Six sample pages (Day 1 / Day 2 HTML) used by the tests |
| `samples/sample-alerts.md` | Real output of the Compose Alert node for every message type |
| `samples/sample-snapshots.json` | What Extract Snapshot produces for the sample pages |
| `assets/` | Cover images, thumbnail and the workflow map |

---

## How it works

```
Every Hour ─▶ Config ─▶ Watchlist ─▶ Fetch Pages ─▶ Extract Snapshot ─▶ Compare & Store ─▶ Should alert? ─true─▶ Compose Alert ─▶ Send to Telegram? ─true─▶ Telegram: Send Alert
 (schedule)   (7 values) (your URLs)  (HTTP GET)     (text + prices)     (diff vs. snapshot)   (If)                       (message)          (If)        └false─▶ Slack: Send Alert
```

1. **Every Hour** (Schedule Trigger) — runs on the hour. Change it to any interval you like.
2. **Config** (Edit Fields) — the seven values you edit: `alertChannel` (`telegram` or `slack`),
   `telegramChatId`, `slackChannel`, `timezone`, `notifyOnFirstCheck`, `alertOnFetchError`,
   `maxTextChars`.
3. **Watchlist** (Code) — the list of pages to watch. One `{ name, url }` per page, plus an optional
   `strip` list of regular expressions for text that changes on every load.
4. **Fetch Pages** (HTTP Request) — GETs each URL as text (20 s timeout, 2 retries, redirects
   followed). A 4xx/5xx answer is recorded as a fetch failure instead of stopping the run.
5. **Extract Snapshot** (Code) — removes scripts, styles, `<svg>`, `<noscript>` and tags, decodes
   HTML entities, applies your `strip` patterns, reads the `<title>`, finds every currency amount
   next to a currency symbol or code, and hashes the cleaned text.
6. **Compare & Store** (Code) — compares each snapshot with the one saved in the workflow's
   **static data**: price list (multiset), text hash, and title. It also builds a short
   before/after snippet around the exact changed characters.
7. **Should alert?** (If) — only pages with a real change (or the allowed edge cases below) go on.
8. **Compose Alert** (Code) — writes the message twice: Telegram HTML and Slack mrkdwn.
9. **Send to Telegram?** (If) → **Telegram: Send Alert** or **Slack: Send Alert**.

### Message types

| Type | When | Alert? |
| --- | --- | --- |
| ✅ Monitoring started | First successful check of a page (baseline saved) | Only if `notifyOnFirstCheck` is `true` (default) |
| 📈 Price up / 📉 Price down / 💰 Price changed | Parsed price list differs from the last snapshot | Yes, with a % change when one price is replaced by one price |
| 🔔 Page changed | Visible text or `<title>` changed, prices unchanged | Yes, with a before/after snippet |
| (nothing) | Same prices, same text (noise removed by `strip`) | No |
| ⚠️ Fetch failed | First failed fetch (HTTP 4xx/5xx, timeout, DNS…) | Yes once per outage, if `alertOnFetchError` is `true` (default) |
| (silent) | The same page keeps failing | No — no repeat spam |
| ✅ Reachable again | The page loads after one or more failed checks | Yes once, if `alertOnFetchError` is `true` |

---

## Requirements

- **n8n 1.x** (Cloud or self-hosted; built and tested on **1.123.111**)
- **Telegram bot** *or* **Slack app** — one of them:
  - Telegram: create a bot with @BotFather, add the `Telegram API` credential in n8n, copy your chat ID into `Config.telegramChatId`
  - Slack: add a `Slack API` credential in n8n, invite the bot to the channel, put the channel name in `Config.slackChannel`
- Publicly reachable pages (no login) — this workflow fetches the page like a visitor without a browser

No real credentials are included — the workflow ships without credentials so n8n asks you to pick yours.

---

## Quick start (full detail in `docs/SETUP-GUIDE.md`)

1. In n8n: **Workflows → Import from File** → choose `workflow/competitor-price-page-change-monitor.json`.
2. Open **Config** and set `alertChannel` (`telegram` or `slack`), your chat ID / channel, and
   `timezone` (e.g. `Asia/Seoul`, `Europe/Berlin`, `America/New_York` — it only changes the
   "checked" time shown in alerts).
3. Open **Watchlist** and replace the two example entries with your pages:
   ```js
   const WATCHLIST = [
     { name: "Competitor A — Pricing", url: "https://competitor-a.com/pricing" },
     { name: "Competitor B — Pro plan", url: "https://competitor-b.com/pro", strip: ["\\d+ (people|others) (are )?viewing", "Updated .* ago"] },
   ];
   ```
4. Connect the credential on **Telegram: Send Alert** (or **Slack: Send Alert**) and run
   **Execute workflow** once. On the first run every page is a new baseline, so you see
   "✅ Monitoring started" messages (or nothing if you turn `notifyOnFirstCheck` off).
5. **Activate** the workflow. From then on it checks hourly and stores snapshots in its static data.

---

## Prices it understands

A number counts as a price when a currency symbol or code sits right next to it:

`$29` · `$1,299.00` · `€1.299,00` · `29,99 €` · `£19.99/mo` · `₩29,000` · `29,000원` · `¥2,980` ·
`₹1,299` · `C$10` · `USD 49` · `29.00 USD` · `JPY 2,980` · `$990/yr`

- The unit suffix `/mo`, `/month`, `/yr`, `/year`, `/user`, `/seat`, `/license` (and `월`, `개월`, `년`) is kept as part of the price, so `$29/mo → $39/yr` is not confused.
- Amounts are normalised (`€1.299,00` = 1299 EUR) and compared by value, so a formatting-only change does not alert.
- Plain numbers with no currency next to them are ignored (they are still covered by the text-change alert).

---

## Verified before shipping

- `python3 -m json.tool` — valid JSON.
- Node-schema check against `n8n-nodes-base` (n8n 1.123.111): all 7 functional node types and their
  `typeVersion`s are supported; required parameters present; connections valid; every `{{ }}`
  expression balanced; every Code node compiles (`build/validate_workflow.js`).
- Imported with n8n's own CLI (`n8n import:workflow`) into a clean n8n 1.123.111 instance.
- **155 offline assertions** (`build/test_code_nodes.js`) on the four Code nodes: every price format
  above, entity decoding, script/style/noscript removal, strip regexes, hashing, baseline → change →
  repeat-failure → recovery flows, multi-price and removed-price diffs, title-only edits, HTML/Slack
  escaping, timezone formatting, message length cap.
- **6 production-mode runs on a real n8n 1.123.111 server** (`build/make_harness.py` → two test
  workflows with a Webhook Trigger, using the real Config, If and Code nodes and the sample pages):
  - 6 baselines → 6 alerts ·
  - price up `$29/mo → $39/mo (+34.5%)`, text edit, noise-only page (quiet), HTTP 403 (1 alert), price down `€49/mo → €45.50/mo (-7.1%)` → 4 alerts ·
  - repeated 403 stays quiet, another text edit → 1 alert ·
  - the 403 page recovers → 1 "Reachable again" alert ·
  - Config `alertChannel = slack` → alerts routed to the Slack branch.
  - n8n's workflow static data was confirmed persisted in the database between the runs (checks = 4 per page).
- **Not tested live**: the actual Telegram / Slack delivery and page fetching from the public
  internet need your bot / channel and any sites you choose. The setup guide ends with a 2-minute live check.

## Known limits (honest)

- **JavaScript-rendered pages**: Fetch Pages reads the HTML the server sends. If prices only appear
  after JavaScript runs in a browser, the workflow will not see them.
- **Login-gated pages** and sites that block bots (Cloudflare challenges, 403) are not supported — a
  403 shows up as one "Fetch failed" alert.
- **Static data is saved for active workflows only.** Manual test runs ("Execute workflow") run
  against the last saved production snapshot and do not persist their changes — that is n8n's
  documented behaviour for static data. Activate the workflow and let the schedule run.
- **One snapshot per URL**, up to `maxTextChars` characters (default 4,000; max 20,000). A change
  beyond that window is not detected. Keep the Watchlist around 25 pages or fewer.
- The text comparison is a common-prefix / common-suffix diff with ±20 characters of context — it
  shows where the change is, not a word-level redline.
- HTML is flattened to text; layout or CSS-only changes do not alert. `<title>` is compared separately.
- Removing a URL from the Watchlist also deletes its snapshot on the next run (re-adding it starts
  from a new baseline).
- Baseline is the first successful check; the workflow does not remember price history beyond the
  last snapshot (your Telegram/Slack channel is the history).
- Price detection covers currency-adjacent numbers only (list above). If a page shows bare numbers
  under a "USD" heading, they are not parsed as prices.

## License

One purchase covers one n8n workspace (and the projects you run for your own business or clients).
You may edit the workflow freely. You may not resell or redistribute the workflow JSON, the guide or
a lightly modified copy as a template, bundle or freebie. See `LICENSE.md`.

This pack and its documentation were prepared with AI assistance and checked by the automated tests
and n8n runs described above.
