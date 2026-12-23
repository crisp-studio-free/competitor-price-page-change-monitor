#!/usr/bin/env python3
"""Builds the production-mode test harnesses for the packed workflow.

Two test-only n8n workflows are generated. Each one runs the REAL Config Set
node, the REAL Code nodes and the REAL If nodes from the shipped workflow,
with the sample pages in samples/sample-pages.json mocked instead of live HTTP
requests. They are started through a Webhook Trigger so n8n executes them as
production runs and persists the workflow static data written by
"Compare & Store" between calls:

  build/harness_telegram.json   id awpack2tg0000001   path /webhook/aw-pack2-harness-tg
      call 1  all 6 pages first check           -> 6 baselines
      call 2  price up, text edit, noise-only, 403, price down -> 4 alerts
      call 3  repeated 403 (silent) + 1 text edit -> 1 alert
      call 4  the 403 page loads again          -> 1 "Reachable again" alert

  build/harness_slack.json      id awpack2sl0000001  path /webhook/aw-pack2-harness-slack
      Config alertChannel = slack
      call 1  two pages first check             -> 2 baselines
      call 2  both prices change                -> 2 Slack alerts

Run:  python3 build/make_harness.py
"""
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"

watch_code = (BUILD / "code_watchlist.js").read_text(encoding="utf-8")
extract_code = (BUILD / "code_extract_snapshot.js").read_text(encoding="utf-8")
compare_code = (BUILD / "code_compare_store.js").read_text(encoding="utf-8")
compose_code = (BUILD / "code_compose_alert.js").read_text(encoding="utf-8")
fixtures = json.loads((ROOT / "samples" / "sample-pages.json").read_text(encoding="utf-8"))
pages = {p["key"]: p for p in fixtures["pages"]}
newco = fixtures["new_page_day2"]
pages["newco"] = newco
shipped = json.loads((ROOT / "workflow" / "competitor-price-page-change-monitor.json").read_text(encoding="utf-8"))
shipped_nodes = {n["name"]: n for n in shipped["nodes"]}


def entry(p):
    e = {"name": p["name"], "url": p["url"]}
    if p.get("strip"):
        e["strip"] = p["strip"]
    return e


def fetch(p, day):
    d = p[day]
    return {"data": d["html"], "statusCode": d["statusCode"], "statusMessage": "OK" if d["statusCode"] == 200 else "Error", "headers": {"content-type": "text/html"}}


def watchlist_code(entries):
    literal = "const WATCHLIST = " + json.dumps(entries, ensure_ascii=False, indent=2) + ";"
    code = re.sub(
        r"const WATCHLIST = \[[\s\S]*?\n\];",
        lambda m: literal,  # lambda: no backslash-escape processing on the replacement
        watch_code,
        count=1,
    )
    assert code != watch_code
    return code


def phase_fetch_code(phases):
    """A mock of the HTTP Request node output. The phase counter lives in the same
    workflow static data the Compare node writes, so it advances on every production run."""
    return (
        "// Harness mock — same shape as the HTTP Request node output (text, full response, neverError).\n"
        "// Each production run takes the next phase from the workflow static data.\n"
        "const PHASES = " + json.dumps(phases, ensure_ascii=False, indent=2) + ";\n"
        "const store = $getWorkflowStaticData('global');\n"
        "const phase = Math.min(Number(store.__harnessPhase || 0), PHASES.length - 1);\n"
        "store.__harnessPhase = phase + 1;\n"
        "return PHASES[phase].map((r) => ({ json: r }));\n"
    )


def copy_shipped(name, position, patch=None):
    n = json.loads(json.dumps(shipped_nodes[name]))
    n["position"] = position
    if patch:
        patch(n)
    return n


def build_harness(kind):
    if kind == "telegram":
        wf_id = "awpack2tg0000001"  # n8n only persists static data for ids of 16 chars or fewer
        path = "aw-pack2-harness-tg"
        channel = "telegram"
        entries = [entry(pages[k]) for k in ["pulse", "northwind", "lumen", "oldblog", "newco", "euro"]]
        newco_html = fetch(newco, "day2")
        phases = [
            [fetch(pages["pulse"], "day1"), fetch(pages["northwind"], "day1"), fetch(pages["lumen"], "day1"), fetch(pages["oldblog"], "day1"), newco_html, fetch(pages["euro"], "day1")],
            [fetch(pages["pulse"], "day2"), fetch(pages["northwind"], "day2"), fetch(pages["lumen"], "day2"), fetch(pages["oldblog"], "day2"), newco_html, fetch(pages["euro"], "day2")],
            [fetch(pages["pulse"], "day2"), fetch(pages["northwind"], "day3"), fetch(pages["lumen"], "day2"), fetch(pages["oldblog"], "day2"), newco_html, fetch(pages["euro"], "day2")],
            [fetch(pages["pulse"], "day2"), fetch(pages["northwind"], "day3"), fetch(pages["lumen"], "day2"), fetch(pages["oldblog"], "day1"), newco_html, fetch(pages["euro"], "day2")],
        ]
    elif kind == "slack":
        wf_id = "awpack2sl0000001"
        path = "aw-pack2-harness-slack"
        channel = "slack"
        entries = [entry(pages["pulse"]), entry(pages["euro"])]
        phases = [
            [fetch(pages["pulse"], "day1"), fetch(pages["euro"], "day1")],
            [fetch(pages["pulse"], "day2"), fetch(pages["euro"], "day2")],
        ]
    else:
        raise SystemExit("unknown harness kind")

    config_node = copy_shipped("Config", [300, 0])

    def patch_config(n):
        for a in n["parameters"]["assignments"]["assignments"]:
            if a["name"] == "alertChannel":
                a["value"] = channel
            if a["name"] == "telegramChatId":
                a["value"] = "123456789"
            if a["name"] == "timezone":
                a["value"] = "Asia/Seoul"

    patch_config(config_node)
    should_alert = copy_shipped("Should alert?", [1520, 0])
    compose_node = copy_shipped("Compose Alert", [1800, 0])
    send_tg = copy_shipped("Send to Telegram?", [2100, 0])

    def code_node(name, code, pos, node_id, mode="runOnceForAllItems"):
        return {
            "parameters": {"mode": mode, "language": "javaScript", "jsCode": code},
            "id": node_id,
            "name": name,
            "type": "n8n-nodes-base.code",
            "typeVersion": 2,
            "position": pos,
        }

    def pass_node(name, pos, node_id):
        return code_node(name, "return $input.all().map((i) => ({ json: i.json }));\n", pos, node_id)

    nodes = [
        {
            "parameters": {
                "httpMethod": "POST",
                "path": path,
                "responseMode": "onReceived",
                "options": {},
            },
            "id": "harness-webhook",
            "name": "Harness Webhook",
            "type": "n8n-nodes-base.webhook",
            "typeVersion": 2.1,
            "position": [0, 0],
            "webhookId": "awpack2-harness-" + kind,
        },
        config_node,
        code_node("Watchlist", watchlist_code(entries), [550, 0], "harness-watchlist"),
        code_node("Mock Fetch Pages", phase_fetch_code(phases), [800, 0], "harness-fetch"),
        code_node("Extract Snapshot", extract_code, [1050, 0], "harness-extract"),
        code_node("Compare & Store", compare_code, [1300, 0], "harness-compare"),
        should_alert,
        compose_node,
        send_tg,
        pass_node("Mock: Telegram Sent", [2380, -120], "harness-tg"),
        pass_node("Mock: Slack Sent", [2380, 140], "harness-slack"),
        pass_node("No alert this run", [1800, 220], "harness-noalert"),
    ]

    def main(dst, idx=0):
        return {"node": dst, "type": "main", "index": idx}

    connections = {
        "Harness Webhook": {"main": [[main("Config")]]},
        "Config": {"main": [[main("Watchlist")]]},
        "Watchlist": {"main": [[main("Mock Fetch Pages")]]},
        "Mock Fetch Pages": {"main": [[main("Extract Snapshot")]]},
        "Extract Snapshot": {"main": [[main("Compare & Store")]]},
        "Compare & Store": {"main": [[main("Should alert?")]]},
        "Should alert?": {"main": [[main("Compose Alert")], [main("No alert this run")]]},
        "Compose Alert": {"main": [[main("Send to Telegram?")]]},
        "Send to Telegram?": {"main": [[main("Mock: Telegram Sent")], [main("Mock: Slack Sent")]]},
    }

    workflow = {
        "id": wf_id,
        "name": "HARNESS (%s) - Competitor Price & Page Change Monitor" % kind,
        "nodes": nodes,
        "pinData": {},
        "connections": connections,
        "active": False,
        "settings": {"executionOrder": "v1", "timezone": "Asia/Seoul"},
        "versionId": ("d0e1f2a3-4b5c-4d6e-8f70-9a1b2c3d4e51" if kind == "telegram" else "d0e1f2a3-4b5c-4d6e-8f70-9a1b2c3d4e52"),
        "meta": {},
        "tags": [],
    }
    out = BUILD / ("harness_%s.json" % kind)
    out.write_text(json.dumps(workflow, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("wrote", out)


if __name__ == "__main__":
    build_harness("telegram")
    build_harness("slack")
