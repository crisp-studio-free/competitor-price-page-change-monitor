#!/usr/bin/env python3
"""Builds workflow/competitor-price-page-change-monitor.json for Automation Workflows.

The n8n workflow JSON is assembled here so node ids are stable and the four
Code node scripts stay in separate, readable files (build/code_*.js).
Run from anywhere:  python3 build/build_workflow.py
"""
import json
import pathlib
import uuid

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
OUT = ROOT / "workflow" / "competitor-price-page-change-monitor.json"

NS = uuid.UUID("8d4b6f2e-3c71-4a92-b5e6-0f7a9c1d2e34")


def nid(name: str) -> str:
    return str(uuid.uuid5(NS, name))


def read_code(filename: str) -> str:
    return (BUILD / filename).read_text(encoding="utf-8")


watch_code = read_code("code_watchlist.js")
extract_code = read_code("code_extract_snapshot.js")
compare_code = read_code("code_compare_store.js")
compose_code = read_code("code_compose_alert.js")

nodes = []


def node(name, type_, type_version, position, parameters, **extra):
    n = {
        "parameters": parameters,
        "id": nid(name),
        "name": name,
        "type": type_,
        "typeVersion": type_version,
        "position": list(position),
    }
    n.update(extra)
    nodes.append(n)
    return n


def sticky(name, position, width, height, content, color=4):
    return node(
        name,
        "n8n-nodes-base.stickyNote",
        1,
        position,
        {"content": content, "height": height, "width": width, "color": color},
    )


def if_condition(name, position, cond_id, left_value, operator, right_value="", options=None):
    opts = {"caseSensitive": True, "leftValue": "", "typeValidation": "strict", "version": 2}
    if options:
        opts.update(options)
    return node(
        name,
        "n8n-nodes-base.if",
        2.2,
        position,
        {
            "conditions": {
                "options": opts,
                "conditions": [
                    {
                        "id": nid(cond_id),
                        "leftValue": left_value,
                        "rightValue": right_value,
                        "operator": operator,
                    }
                ],
                "combinator": "and",
            },
            "options": {},
        },
    )


# --- Trigger -----------------------------------------------------------------
node(
    "Every Hour",
    "n8n-nodes-base.scheduleTrigger",
    1.2,
    [0, 0],
    {
        "rule": {
            "interval": [
                {"field": "hours", "hoursInterval": 1, "triggerAtMinute": 0}
            ]
        }
    },
)

# --- Config ------------------------------------------------------------------
node(
    "Config",
    "n8n-nodes-base.set",
    3.4,
    [260, 0],
    {
        "assignments": {
            "assignments": [
                {
                    "id": nid("cfg-alertChannel"),
                    "name": "alertChannel",
                    "value": "telegram",
                    "type": "string",
                },
                {
                    "id": nid("cfg-telegramChatId"),
                    "name": "telegramChatId",
                    "value": "REPLACE_WITH_YOUR_TELEGRAM_CHAT_ID",
                    "type": "string",
                },
                {
                    "id": nid("cfg-slackChannel"),
                    "name": "slackChannel",
                    "value": "#price-alerts",
                    "type": "string",
                },
                {
                    "id": nid("cfg-timezone"),
                    "name": "timezone",
                    "value": "UTC",
                    "type": "string",
                },
                {
                    "id": nid("cfg-notifyOnFirstCheck"),
                    "name": "notifyOnFirstCheck",
                    "value": True,
                    "type": "boolean",
                },
                {
                    "id": nid("cfg-alertOnFetchError"),
                    "name": "alertOnFetchError",
                    "value": True,
                    "type": "boolean",
                },
                {
                    "id": nid("cfg-maxTextChars"),
                    "name": "maxTextChars",
                    "value": 4000,
                    "type": "number",
                },
            ]
        },
        "includeOtherFields": True,
        "options": {},
    },
)

# --- Watchlist ---------------------------------------------------------------
node(
    "Watchlist",
    "n8n-nodes-base.code",
    2,
    [520, 0],
    {"mode": "runOnceForAllItems", "language": "javaScript", "jsCode": watch_code},
)

# --- Fetch Pages -------------------------------------------------------------
node(
    "Fetch Pages",
    "n8n-nodes-base.httpRequest",
    4.2,
    [800, 0],
    {
        "method": "GET",
        "url": "={{ $json.url }}",
        "sendHeaders": True,
        "headerParameters": {
            "parameters": [
                {
                    "name": "User-Agent",
                    "value": "Mozilla/5.0 (compatible; CrispStudio-PriceWatch/1.0)",
                },
                {
                    "name": "Accept",
                    "value": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                },
                {"name": "Accept-Language", "value": "en-US,en;q=0.9"},
            ]
        },
        "options": {
            "timeout": 20000,
            "response": {
                "response": {
                    "responseFormat": "text",
                    "fullResponse": True,
                    "neverError": True,
                }
            },
        },
    },
    onError="continueRegularOutput",
    retryOnFail=True,
    maxTries=2,
    waitBetweenTries=2000,
)

# --- Extract Snapshot --------------------------------------------------------
node(
    "Extract Snapshot",
    "n8n-nodes-base.code",
    2,
    [1080, 0],
    {"mode": "runOnceForAllItems", "language": "javaScript", "jsCode": extract_code},
)

# --- Compare & Store ---------------------------------------------------------
node(
    "Compare & Store",
    "n8n-nodes-base.code",
    2,
    [1360, 0],
    {"mode": "runOnceForAllItems", "language": "javaScript", "jsCode": compare_code},
)

# --- Should alert? -----------------------------------------------------------
if_condition(
    "Should alert?",
    [1640, 0],
    "cond-should-alert",
    "={{ $json.shouldAlert === true }}",
    {"type": "boolean", "operation": "true", "singleValue": True},
)

# --- Compose Alert -----------------------------------------------------------
node(
    "Compose Alert",
    "n8n-nodes-base.code",
    2,
    [1920, 0],
    {
        "mode": "runOnceForEachItem",
        "language": "javaScript",
        "jsCode": compose_code,
    },
)

# --- Which channel? ------------------------------------------------------------
if_condition(
    "Send to Telegram?",
    [2200, 0],
    "cond-channel",
    "={{ $json.alertChannel }}",
    {"type": "string", "operation": "equals"},
    right_value="telegram",
)

# --- Telegram ------------------------------------------------------------------
node(
    "Telegram: Send Alert",
    "n8n-nodes-base.telegram",
    1.2,
    [2480, -120],
    {
        "resource": "message",
        "operation": "sendMessage",
        "chatId": "={{ $('Config').first().json.telegramChatId }}",
        "text": "={{ $json.telegramText }}",
        "additionalFields": {
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
            "appendAttribution": False,
        },
    },
)

# --- Slack ---------------------------------------------------------------------
node(
    "Slack: Send Alert",
    "n8n-nodes-base.slack",
    2.4,
    [2480, 140],
    {
        "resource": "message",
        "operation": "post",
        "select": "channel",
        "channelId": {
            "__rl": True,
            "value": "={{ $('Config').first().json.slackChannel }}",
            "mode": "name",
        },
        "messageType": "text",
        "text": "={{ $json.slackText }}",
        "otherOptions": {},
    },
)

# --- Sticky notes ---------------------------------------------------------------
sticky(
    "Note: Overview",
    [-40, -520],
    1120,
    330,
    "## Competitor Price & Page Change Monitor\n"
    "**Flow:** every hour the workflow fetches the pages in your **Watchlist**, extracts the visible text and every "
    "currency amount, and compares the fresh snapshot with the last one stored in n8n's workflow static data. "
    "When a price or the page text changes, one alert goes to **Telegram** or **Slack**.\n\n"
    "**No database, no spreadsheet, no API key** — state lives in the workflow's static data.\n"
    "**Setup:** edit the **Watchlist** node (pages), fill in **Config** (channel, chat ID, timezone), connect one "
    "credential (Telegram bot or Slack), run once, then activate. First check of each page saves the baseline silently.\n"
    "**Not tested live:** you need your own Telegram bot / Slack app.",
    color=4,
)

sticky(
    "Note: Config",
    [260, -300],
    760,
    320,
    "### ⚙️ Config — edit these 7 values\n"
    "- **alertChannel**: `telegram` or `slack`\n"
    "- **telegramChatId**: your Telegram chat ID (message the bot once, then open "
    "`https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id`) — or a group/channel ID like `-1001234567890`\n"
    "- **slackChannel**: Slack channel name the bot is invited to, e.g. `#price-alerts`\n"
    "- **timezone**: zone used for the “checked” time in alerts, e.g. `Asia/Seoul`, `Europe/Berlin`, `America/New_York`\n"
    "- **notifyOnFirstCheck**: `true` sends one “Monitoring started” message per new page (good for testing)\n"
    "- **alertOnFetchError**: `true` sends one “Fetch failed” message when a page starts failing, and one “Reachable again” when it recovers\n"
    "- **maxTextChars**: how many characters of page text are compared and kept (default 4000)",
    color=5,
)

sticky(
    "Note: Watchlist",
    [520, -260],
    700,
    300,
    "### ✏️ Watchlist — edit THIS list\n"
    "Open the **Watchlist** Code node and replace the two example entries with your competitor pages:\n"
    "```\n{ name: \"Competitor A — Pricing\", url: \"https://competitor-a.com/pricing\" },\n"
    "```\n"
    "- Prices are detected when a number sits next to a currency symbol or code: `$29`, `€49,00`, `29,000원`, `£19.99/mo`, `USD 49`.\n"
    "- Use **strip** for text that changes on every visit (view counters, “updated 3 minutes ago”):\n"
    "  `strip: [\"\\\\d+ (people|others) (are )?viewing\", \"Updated .* ago\"]`\n"
    "- First check of a page only saves its baseline — no alert unless *notifyOnFirstCheck* is on.",
    color=5,
)

sticky(
    "Note: State",
    [1360, -340],
    760,
    320,
    "### 🗄️ Where snapshots are kept\n"
    "- **Compare & Store** writes the snapshot (text, hash, parsed prices, timestamps) into the workflow's "
    "**static data** (`$getWorkflowStaticData('global')`) under `pages.<url>`.\n"
    "- Static data is kept for **active** workflows after each successful production run. Manual test runs "
    "(\"Execute workflow\") start from the saved production state; their changes are not persisted — that is normal n8n behaviour.\n"
    "- Removing a URL from the Watchlist also removes its snapshot on the next run.\n"
    "- Keep the Watchlist to ~25 pages: each page stores up to *maxTextChars* characters of text.",
    color=6,
)

sticky(
    "Note: Alerts",
    [1920, -360],
    880,
    340,
    "### 🔔 What an alert looks like\n"
    "**📉 Price down — Competitor A · Pro plan**\n"
    "`$39/mo → $29/mo (-25.6%)`\n"
    "**Changed text**\n"
    "before: …old wording around the change…\n"
    "after: …new wording around the change…\n"
    "Open page · checked 2026-12-24 10:00 (Asia/Seoul)\n\n"
    "**Other message types:** ✅ Monitoring started (baseline) · ⚠️ Fetch failed (once, when a page starts failing) · "
    "✅ Reachable again (once, when it recovers).\n"
    "**Channel:** *Send to Telegram?* routes to the **Telegram: Send Alert** node when `alertChannel` is `telegram`, "
    "otherwise to **Slack: Send Alert**. The Telegram bot / Slack app must be able to message that chat/channel.",
    color=3,
)

# ---------------------------------------------------------------------------
# Connections
# ---------------------------------------------------------------------------
def main(dst: str, idx: int = 0):
    return {"node": dst, "type": "main", "index": idx}


connections = {
    "Every Hour": {"main": [[main("Config")]]},
    "Config": {"main": [[main("Watchlist")]]},
    "Watchlist": {"main": [[main("Fetch Pages")]]},
    "Fetch Pages": {"main": [[main("Extract Snapshot")]]},
    "Extract Snapshot": {"main": [[main("Compare & Store")]]},
    "Compare & Store": {"main": [[main("Should alert?")]]},
    "Should alert?": {"main": [[main("Compose Alert")], []]},
    "Compose Alert": {"main": [[main("Send to Telegram?")]]},
    "Send to Telegram?": {"main": [[main("Telegram: Send Alert")], [main("Slack: Send Alert")]]},
}

workflow = {
    "name": "Competitor Price & Page Change Monitor — Telegram / Slack Alerts",
    "nodes": nodes,
    "pinData": {},
    "connections": connections,
    "active": False,
    "settings": {"executionOrder": "v1"},
    "versionId": "c41f7e28-9a15-4c3d-8b62-2f6d0e1a7b94",
    "meta": {"templateCredsSetupCompleted": False},
    "tags": [],
}

OUT.write_text(json.dumps(workflow, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"wrote {OUT} — {len(nodes)} nodes, {len(connections)} connection entries")
