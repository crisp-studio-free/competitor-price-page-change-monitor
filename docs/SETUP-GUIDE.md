# Competitor Price & Page Change Monitor — Setup Guide

This guide takes you from the downloaded JSON to live hourly alerts in about 10–15 minutes.
You need an n8n instance (Cloud or self-hosted 1.x) and either a Telegram bot or a Slack app.

---

## 1. What you are building

Every hour the workflow:

1. reads your **Watchlist** of pages,
2. fetches each page as HTML and turns it into clean text + a list of prices,
3. compares it with the snapshot saved in the workflow's **static data**,
4. sends **one alert** (Telegram or Slack) for each page that changed.

On the very first check a page has no snapshot yet, so the workflow saves a **baseline** and sends
a "Monitoring started" message (turn this off with `notifyOnFirstCheck` if you prefer silence).
If a page starts failing (403, 404, timeout) you get **one** "Fetch failed" message; while it
keeps failing you hear nothing; when it loads again you get **one** "Reachable again" message.

---

## 2. Import the workflow

1. In n8n open **Workflows** → **Add workflow** menu → **Import from File…**
2. Choose `workflow/competitor-price-page-change-monitor.json`.
3. The canvas opens with 11 nodes and 5 sticky notes. Sticky notes are only instructions — they do
   not run.

---

## 3. Fill in the Config node

Click **Config** and edit these seven values:

| Field | What to put | Example |
| --- | --- | --- |
| `alertChannel` | `telegram` or `slack` — the one you want to use | `telegram` |
| `telegramChatId` | Your Telegram chat ID (see step 4A) | `123456789` |
| `slackChannel` | Slack channel name, with `#` (see step 4B) | `#price-alerts` |
| `timezone` | Zone shown in the "checked …" time of each alert | `Asia/Seoul` |
| `notifyOnFirstCheck` | `true` = send one "Monitoring started" message per new page | `true` |
| `alertOnFetchError` | `true` = one "Fetch failed" + one "Reachable again" per outage | `true` |
| `maxTextChars` | Characters of page text that are compared and stored (200–20000) | `4000` |

You only need the values for the channel you choose. The other channel's field can stay as it is.

---

## 4A. Telegram in 3 minutes

1. In Telegram open **@BotFather** → send `/newbot` → pick a name and a username ending in `bot`.
2. BotFather replies with a token like `123456789:AAH…`. Keep it out of screenshots and chat.
3. In n8n open **Credentials → Add credential → Telegram API** and paste the token as the
   **Access Token**. Name it e.g. `PriceWatch Telegram` and save.
4. Open the **Telegram: Send Alert** node and pick that credential.
5. Send any message (e.g. `hi`) to your new bot from your own Telegram account.
6. Find your **chat ID**: open this URL in a browser, replacing `<TOKEN>` with the token:
   `https://api.telegram.org/bot<TOKEN>/getUpdates`
   Look for `"chat":{"id":123456789, …}` — that number is your `telegramChatId`.
   - For a **group**: add the bot to the group, send a message in the group, open the same URL and
     copy the negative ID (for example `-1001234567890`).
   - For a **channel**: add the bot as an admin, post in the channel, then read the `-100…` ID the
     same way.
7. Paste the ID into **Config → `telegramChatId`** and set **`alertChannel`** to `telegram`.

If you message the bot from a brand-new account and `getUpdates` is empty, send the message again
and reload the URL — Telegram keeps updates for 24 hours.

---

## 4B. Slack in 3 minutes

1. In n8n open **Credentials → Add credential → Slack API** (OAuth2 or a bot token from your
   Slack app with `chat:write` and `channels:read`). Save it as e.g. `PriceWatch Slack`.
2. In Slack invite the bot to the channel: `/invite @your-bot` in `#price-alerts`.
3. Open the **Slack: Send Alert** node and pick that credential.
4. In **Config** set `slackChannel` to the channel name with `#` (e.g. `#price-alerts`) and
   `alertChannel` to `slack`.

Both alert nodes are already wired. The **Send to Telegram?** node routes to Telegram when
`alertChannel` is `telegram` and to Slack otherwise; the unused node is skipped.

---

## 5. Edit the Watchlist

Open the **Watchlist** Code node. Replace the two example entries with your own pages:

```
const WATCHLIST = [
  { name: "Competitor A — Pricing", url: "https://competitor-a.com/pricing" },
  { name: "Competitor B — Pro plan", url: "https://competitor-b.com/pro", strip: ["\\d+ (people|others) (are )?viewing", "Updated .* ago"] },
];
```

- `name` — free text; it is the label in every alert.
- `url` — full address, must start with `https://` (or `http://`).
- `strip` — optional list of regular expressions. Matching text is removed **before** comparing,
  so a view counter or a clock does not trigger a "Page changed" alert. Write backslashes twice
  inside the JS string (`"\\d+"` becomes the regex `\d+`).

Rules the node checks for you (a clear error appears if broken): at least one entry, every entry
has a name and an http(s) URL, every `strip` pattern is a valid regular expression. Duplicate URLs
are skipped (the first entry wins).

Practical tips:

- Keep it to about 25 pages. Each page stores up to `maxTextChars` characters of text.
- Open a page in a private/incognito window first: if you cannot see it without logging in, the
  workflow cannot fetch it either.
- If a page shows a cookie banner or a date that changes, add it to `strip` for that page.
  Examples: `"Prices? as of .*"`, `"\\d+ (items|left) in stock"`, `"Today.*"`.
- The first check of each page only saves a baseline. Add pages any time — each new page gets its
  own baseline (and a "Monitoring started" message if `notifyOnFirstCheck` is on).

---

## 6. Choose how often to run

Open **Every Hour** (Schedule Trigger). The default rule is **Hours → every 1 hour at minute 0**.
You can change it to, for example, every 15 minutes or once a day at 09:00. Keep it reasonable:
these are someone else's servers.

---

## 7. Test once, then activate

1. Click **Execute workflow**. The first run creates baselines; depending on `notifyOnFirstCheck`
   you will see "Monitoring started" alerts in the **Mock/real channel** you configured (or none).
   - Inspect **Compare & Store** output: each page shows `baseline`, `changed`, `unchanged`,
     `fetch_error` or `recovered`.
   - Inspect **Telegram: Send Alert** / **Slack: Send Alert** input: that is the exact message.
2. When it looks right, toggle the workflow **Active** (top right).
3. Important: n8n saves workflow **static data** (the snapshots) only for **active** workflows
   after a successful production run. A manual "Execute workflow" run uses the last saved snapshot
   but does not persist its changes — that is normal n8n behaviour.
4. The first scheduled production run takes the real baseline (again), then changes are detected
   from the following run onward.

To test a real alert quickly: let it run once (baseline), then pick a page whose price or text you
can influence (or temporarily point `strip` at a different phrase), wait for the next scheduled run,
and check your channel.

---

## 8. Reading the alerts

Price change:

```
Price up — PulseDesk — Pro plan pricing

Price
$29/mo → $39/mo (+34.5%)

Changed text
before: …support Pro $29/month 5 seats · pr…
after: …support Pro $39/month 5 seats · pr…

Open page · checked 2026-12-24 10:00 (Asia/Seoul)
```

Text change with the same price:

```
Page changed — Northwind Supply — Shipping policy

Changed text
before: …takes 3–5 business days.
after: …takes 3–5 business days. We no longer ship to PO boxes or military addresses.

Open page · checked 2026-12-24 10:00 (Asia/Seoul)
```

Other messages: **Monitoring started** (baseline with prices seen and page title),
**Fetch failed** (error and status code), **Reachable again** (how many checks failed).
Each message starts with a small status icon: a check mark for Monitoring started and Reachable again, a bell for Page changed, arrows for Price up / Price down and a warning sign for Fetch failed.
The full set is in `samples/sample-alerts.md`.

---

## 9. Where snapshots are stored

**Compare & Store** writes to n8n's workflow static data (`$getWorkflowStaticData('global')`)
under `pages.<url>`: title, parsed prices, text hash, up to `maxTextChars` of text, first/last
check times, checks count and error counter. Nothing leaves n8n except the HTTP GET to the page and
the message to your chosen channel.

- No database, spreadsheet, or API key to set up.
- Removing a URL from the Watchlist deletes its snapshot on the next run.
- To reset everything, deactivate the workflow, run it once after deleting all but one page, or
  create a fresh copy of the workflow.

---

## 10. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| No alert on the first run | First check is a baseline. Set `notifyOnFirstCheck` to `true` to see "Monitoring started" messages. |
| Alert worked in test, none later | The workflow must be **Active**; manual test runs do not persist static data. |
| Telegram: "chat not found" | Wrong `telegramChatId` (send a message to the bot first), or the bot is not a member/admin of the group/channel. |
| Telegram: "Bad Request: can't parse entities" | The page text contained characters Telegram rejects. Update the Telegram node to the latest n8n version; the workflow escapes `& < >` already. |
| Slack: "not_in_channel" | Invite the bot to the channel with `/invite @bot`. |
| Every page says "fetch_error" | The pages block non-browser requests (403/Cloudflare) or need login. Try another public page. |
| Prices show as "Page changed" but no "Price" block | The number has no currency symbol or code next to it. Only `$29`, `€49,00`, `29,000 KRW`, `USD 49` … are parsed as prices. |
| A "Page changed" alert arrives on every run | A part of the page changes each time (timestamp, counter, rotating banner). Add a `strip` regex for that text in the Watchlist. |
| A page change was missed | The change may be beyond `maxTextChars` (raise it, max 20000), inside a `<script>`, or the page renders its content with JavaScript. |
| "Fetch failed" every hour | Only the first failure alerts; repeated failures are silent until the page recovers. |

---

## 11. File list

- `workflow/competitor-price-page-change-monitor.json` — import this into n8n
- `docs/SETUP-GUIDE.md` / `.pdf` — this guide
- `samples/` — sample pages, sample alerts, sample snapshots
- `assets/` — cover, thumbnail, workflow map
- `build/` — the scripts used to build and test the workflow (for reference)

Built with AI assistance; validated with the automated tests and n8n runs described in the README.
