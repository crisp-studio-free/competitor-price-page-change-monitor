#!/usr/bin/env python3
"""Renders the listing images for the pack (all PNG, drawn with PIL at 2× and downsampled):

  assets/cover-1600x900.png        marketplace cover (16:9)
  assets/cover-1200x800.png        preview cover (3:2)
  assets/thumbnail-1200x900.png    grid thumbnail (4:3)
  assets/workflow-map-1600x900.png diagram built from the real workflow JSON
"""
import json
import math
import pathlib
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
ASSETS.mkdir(exist_ok=True)

FONT_DIR = "/usr/share/fonts/truetype/liberation/"
BOLD = FONT_DIR + "LiberationSans-Bold.ttf"
REG = FONT_DIR + "LiberationSans-Regular.ttf"
MONO = FONT_DIR + "LiberationMono-Regular.ttf"
MONO_B = FONT_DIR + "LiberationMono-Bold.ttf"

BG = (14, 16, 20)
CARD = (24, 27, 33)
CARD2 = (31, 35, 43)
LINE = (38, 43, 52)
BORDER = (48, 54, 64)
TEXT = (238, 241, 246)
MUTED = (152, 160, 172)
MINT = (94, 234, 176)
BLUE = (122, 162, 255)
AMBER = (245, 190, 90)
PINK = (245, 120, 170)
PURPLE = (180, 150, 255)
GREEN = (120, 220, 150)
RED = (255, 120, 120)

S = 2  # supersampling factor


class Canvas:
    """Draw in design-pixel coordinates; everything is rendered at S× and downsampled."""

    def __init__(self, W, H):
        self.img = Image.new("RGB", (W * S, H * S), BG)
        self.d = ImageDraw.Draw(self.img)

    def font(self, path, size):
        return ImageFont.truetype(path, max(1, int(round(size * S))))

    def text(self, xy, text, font, fill, anchor=None):
        if anchor:
            self.d.text((xy[0] * S, xy[1] * S), text, font=font, fill=fill, anchor=anchor)
        else:
            self.d.text((xy[0] * S, xy[1] * S), text, font=font, fill=fill)

    def textlength(self, text, font):
        return self.d.textlength(text, font=font) / S

    def rectangle(self, box, fill):
        self.d.rectangle([box[0] * S, box[1] * S, box[2] * S, box[3] * S], fill=fill)

    def rounded_rectangle(self, box, radius=0, fill=None, outline=None, width=1):
        self.d.rounded_rectangle(
            [box[0] * S, box[1] * S, box[2] * S, box[3] * S],
            radius=radius * S, fill=fill, outline=outline, width=max(1, int(round(width * S))),
        )

    def line(self, x0, y0, x1, y1, fill, width=1):
        self.d.line([x0 * S, y0 * S, x1 * S, y1 * S], fill=fill, width=max(1, int(round(width * S))))

    def polygon(self, pts, fill):
        self.d.polygon([(p[0] * S, p[1] * S) for p in pts], fill=fill)

    def finish(self, W, H, out_path):
        out = self.img.resize((W, H), Image.LANCZOS)
        out.save(out_path)
        print("wrote", out_path, out.size)


def fit(cv, text, path, size, max_w, floor=8):
    while size > floor:
        f = cv.font(path, size)
        if cv.textlength(text, f) <= max_w:
            return f
        size -= 1
    return cv.font(path, floor)


def rr(cv, box, r, fill=None, outline=None, width=1):
    cv.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=width)


def pill(cv, x, y, text, f, fg, bg=None, outline=None, padx=14, pady=7):
    tw = cv.textlength(text, f)
    w = tw + padx * 2
    h = f.size / S + pady * 2
    rr(cv, (x, y, x + w, y + h), h / 2, fill=bg, outline=outline, width=2)
    cv.text((x + padx, y + pady - h * 0.06), text, f, fg)
    return w, h


# ---------------------------------------------------------------------------
# Cover
# ---------------------------------------------------------------------------
ALERT_ROWS = [
    ("PRICE UP", RED, "$29/mo  →  $39/mo  (+34.5%)", "PulseDesk — Pro plan pricing"),
    ("PAGE CHANGED", BLUE, "“We no longer ship to PO boxes…”", "Northwind — Shipping policy"),
    ("PRICE DOWN", GREEN, "€49/mo  →  €45.50/mo  (-7.1%)", "EuroTracker — Pro plan"),
    ("FETCH FAILED", AMBER, "HTTP 403 — last good snapshot kept", "OldBlog — About"),
]


def render_cover(W, H, out_path):
    cv = Canvas(W, H)
    u = W / 1600.0
    m = W * 0.045

    # soft top glow band
    for i in range(46):
        a = 1 - i / 46
        col = (int(BG[0] + 4 * a), int(BG[1] + 22 * a), int(BG[2] + 14 * a))
        cv.rectangle((0, i * (H / 900) * 2, W, (i + 1) * (H / 900) * 2 + 1), col)

    # brand
    bs = 56 * u
    bx0, by0 = m, H * 0.06
    rr(cv, (bx0, by0, bx0 + bs, by0 + bs), 12 * u, fill=MINT)
    cv.text((bx0 + bs / 2, by0 + bs / 2 - 1), "CS", cv.font(BOLD, bs * 0.42), (10, 20, 16), anchor="mm")
    cv.text((bx0 + bs + 14 * u, by0 + 6 * u), "CRISP STUDIO", cv.font(BOLD, 17 * u), TEXT)
    cv.text((bx0 + bs + 14 * u, by0 + 30 * u), "n8n workflow · v1.0.0", cv.font(REG, 13 * u), MUTED)

    # top-right badge
    fbadge = cv.font(MONO_B, 12.5 * u)
    btxt = "IMPORT-READY JSON  ·  SETUP GUIDE"
    tw = cv.textlength(btxt, fbadge)
    bx = W - m - tw - 26 * u
    rr(cv, (bx, H * 0.065, W - m, H * 0.065 + 32 * u), 16 * u, outline=BORDER, width=2)
    cv.text((bx + 13 * u, H * 0.065 + 7 * u), btxt, fbadge, MUTED)

    # eyebrow
    ey = H * 0.165
    cv.text((m, ey), "SCHEDULE  →  FETCH  →  DIFF  →  TELEGRAM / SLACK", cv.font(MONO_B, 15 * u), MINT)

    # title
    cv.text((m - 2 * u, ey + 28 * u), "Competitor Price &", cv.font(BOLD, 74 * u), TEXT)
    cv.text((m - 2 * u, ey + 108 * u), "Page Change Monitor", cv.font(BOLD, 74 * u), TEXT)

    # paragraph
    py = ey + 210 * u
    fs = 21 * u
    cv.text((m, py), "Checks your competitor pages every hour, extracts every price and the visible text,", cv.font(REG, fs), MUTED)
    cv.text((m, py + fs * 1.5), "and alerts you in Telegram or Slack the moment something changes.", cv.font(REG, fs), MUTED)

    # chips
    cy = py + fs * 1.5 + 38 * u
    x = m
    fchip = cv.font(BOLD, 13 * u)
    for txt, fg in [("Price diff %", RED), ("Text diff", BLUE), ("Telegram · Slack", PINK), ("No database", GREEN)]:
        w, h = pill(cv, x, cy, txt, fchip, fg, bg=CARD2, outline=BORDER)
        x += w + 10 * u

    # feature bullets
    by = cy + 60 * u
    fbullet = cv.font(REG, 17 * u)
    bullets = [
        "Edit one Watchlist list — one { name, url } per competitor page",
        "Strip noise per page (view counters, “updated 4 minutes ago”)",
        "One warning when a page starts failing, one note when it recovers",
        "State lives in n8n workflow static data — no Sheets, no API key",
    ]
    for i, b in enumerate(bullets):
        yy = by + i * 30 * u
        cv.rounded_rectangle((m, yy + 6 * u, m + 8 * u, yy + 14 * u), radius=2 * u, fill=MINT)
        cv.text((m + 20 * u, yy), b, fbullet, MUTED)

    # bottom note
    cv.text((m, H - 50 * u), "11 nodes · 1 trigger · 1 credential · built and tested on n8n 1.123.111", cv.font(REG, 13.5 * u), MUTED)

    # ---- right: alert card ----
    cx = W * 0.61
    cw = W - cx - m
    cy0 = H * 0.14
    ch = H - cy0 - H * 0.065
    rr(cv, (cx, cy0, cx + cw, cy0 + ch), 22 * u, fill=CARD, outline=BORDER, width=2)

    pd = 24 * u
    cv.text((cx + pd, cy0 + pd), "ALERT FEED  ·  TELEGRAM OR SLACK", cv.font(MONO_B, 12 * u), MINT)
    cv.text((cx + pd, cy0 + pd + 20 * u), "Only what changed", cv.font(BOLD, 27 * u), TEXT)
    cv.text((cx + pd, cy0 + pd + 58 * u), "hourly check · plain text, no dashboards to learn", cv.font(REG, 12.5 * u), MUTED)

    ry = cy0 + pd + 96 * u
    row_h = (ch - (ry - cy0) - pd) / len(ALERT_ROWS)
    for i, (cat, col, line, who) in enumerate(ALERT_ROWS):
        y = ry + i * row_h
        if i:
            cv.line(cx + pd, y - 8 * u, cx + cw - pd, y - 8 * u, LINE, 2)
        fpill = cv.font(MONO_B, 10 * u)
        pw = cv.textlength(cat, fpill) + 16 * u
        rr(cv, (cx + pd, y + 4 * u, cx + pd + pw, y + 24 * u), 6 * u, fill=None, outline=col, width=2)
        cv.text((cx + pd + 8 * u, y + 7 * u), cat, fpill, col)
        frow = fit(cv, line, BOLD, 15.5 * u, cw - pd * 2)
        cv.text((cx + pd, y + 30 * u), line, frow, TEXT)
        cv.text((cx + pd, y + 52 * u), who, cv.font(REG, 12 * u), MUTED)

    cv.finish(W, H, out_path)


# ---------------------------------------------------------------------------
# Workflow map — drawn from the real workflow JSON
# ---------------------------------------------------------------------------
NODE_COLOR = {
    "n8n-nodes-base.scheduleTrigger": MINT,
    "n8n-nodes-base.set": MUTED,
    "n8n-nodes-base.code": PURPLE,
    "n8n-nodes-base.httpRequest": BLUE,
    "n8n-nodes-base.if": AMBER,
    "n8n-nodes-base.telegram": PINK,
    "n8n-nodes-base.slack": PINK,
}


def render_workflow_map(W, H, out_path):
    wf = json.loads((ROOT / "workflow" / "competitor-price-page-change-monitor.json").read_text(encoding="utf-8"))
    cv = Canvas(W, H)
    u = W / 1600.0

    cv.text((40 * u, 32 * u), "WORKFLOW MAP", cv.font(MONO_B, 14 * u), MINT)
    cv.text((40 * u, 56 * u), "Competitor Price & Page Change Monitor", cv.font(BOLD, 30 * u), TEXT)
    cv.text((W - 40 * u, 46 * u), "11 functional nodes · 1 trigger · 1 credential", cv.font(REG, 15 * u), MUTED, anchor="ra")

    # design coordinates: 1600 x 900
    boxes = {
        "Every Hour": (40, 135, 150, 62),
        "Config": (220, 135, 100, 62),
        "Watchlist": (355, 135, 125, 62),
        "Fetch Pages": (510, 135, 145, 62),
        "Extract Snapshot": (685, 135, 175, 62),
        "Compare & Store": (890, 135, 175, 62),
        "Should alert?": (1095, 135, 125, 62),
        "Compose Alert": (1250, 135, 160, 62),
        "Send to Telegram?": (1300, 330, 175, 62),
        "Telegram: Send Alert": (1050, 500, 200, 62),
        "Slack: Send Alert": (1350, 500, 190, 62),
    }
    sx, sy = W / 1600.0, H / 900.0

    def X(v): return v * sx
    def Y(v): return v * sy

    byname = {n["name"]: n for n in wf["nodes"]}

    for name, (x, y, w, h) in boxes.items():
        n = byname[name]
        x0, y0, x1, y1 = X(x), Y(y), X(x + w), Y(y + h)
        col = NODE_COLOR.get(n["type"], MUTED)
        rr(cv, (x0, y0, x1, y1), 12 * u, fill=CARD, outline=BORDER, width=2)
        rr(cv, (x0, y0, x0 + 7 * u, y1), 3 * u, fill=col)
        f1 = fit(cv, name, BOLD, 14.5 * u, (x1 - x0) - 26 * u)
        cv.text((x0 + 16 * u, y0 + 9 * u), name, f1, TEXT)
        sub = n["type"].replace("n8n-nodes-base.", "")
        cv.text((x0 + 16 * u, y0 + 34 * u), sub, cv.font(MONO, 10.5 * u), MUTED)

    def arrow(pts, col=MUTED):
        p2 = [(X(a), Y(b)) for a, b in pts]
        for i in range(len(p2) - 1):
            cv.line(p2[i][0], p2[i][1], p2[i + 1][0], p2[i + 1][1], col, 3)
        (x0, y0), (x1, y1) = p2[-2], p2[-1]
        ang = math.atan2(y1 - y0, x1 - x0)
        L = 11 * u
        a1, a2 = ang + 2.55, ang - 2.55
        cv.polygon([(x1, y1), (x1 + L * math.cos(a1), y1 + L * math.sin(a1)), (x1 + L * math.cos(a2), y1 + L * math.sin(a2))], col)

    # section labels
    cv.text((40 * u, 104 * u), "HOURLY RUN  (edit the schedule on the trigger)", cv.font(MONO_B, 11.5 * u), MINT)
    cv.text((1095 * u, 300 * u), "ALERT PATH", cv.font(MONO_B, 11.5 * u), MINT)

    # row-1 arrows (left → right)
    arrow([(190, 166), (220, 166)])
    arrow([(320, 166), (355, 166)])
    arrow([(480, 166), (510, 166)])
    arrow([(655, 166), (685, 166)])
    arrow([(860, 166), (890, 166)])
    arrow([(1065, 166), (1095, 166)])
    arrow([(1220, 166), (1250, 166)])
    # Compose Alert → Send to Telegram?
    arrow([(1330, 197), (1330, 260), (1388, 260), (1388, 330)])
    # true → Telegram, false → Slack
    arrow([(1388, 392), (1388, 440), (1150, 440), (1150, 500)], AMBER)
    arrow([(1440, 392), (1440, 500)], AMBER)
    cv.text((1396 * sx, 430 * sy), "true", cv.font(MONO_B, 10.5 * u), AMBER)
    cv.text((1448 * sx, 440 * sy), "false", cv.font(MONO_B, 10.5 * u), AMBER)
    # Should alert? false exit note
    cv.text((1095 * sx, 206 * sy), "false → no message sent", cv.font(MONO, 10.5 * u), MUTED)

    # notes under the boxes
    cv.text((40 * u, 232 * u), "Watchlist: your pages   ·   Config: channel, chat ID, timezone, notify flags, maxTextChars   ·   Fetch Pages: HTTP GET text, 20s timeout, 2 retries",
            cv.font(REG, 12.5 * u), MUTED)
    cv.text((40 * u, 256 * u), "Extract Snapshot: strips scripts/styles, decodes entities, applies per-page strip regexes, finds currency amounts ($ € £ ¥ KRW INR / USD EUR …), hashes the text",
            cv.font(REG, 12.5 * u), MUTED)
    cv.text((40 * u, 280 * u), "Compare & Store: diffs prices / text / title against the snapshot in workflow static data · 1st failure → 1 warning · repeated failure → silent · recovery → 1 note",
            cv.font(REG, 12.5 * u), MUTED)

    # credentials legend
    ly = 640
    cv.text((40 * u, ly * sy), "CREDENTIALS", cv.font(MONO_B, 11.5 * u), MINT)
    creds = [
        ("Telegram API (bot token)", "Telegram: Send Alert — create a bot with @BotFather", PINK),
        ("Slack API (bot token or OAuth2)", "Slack: Send Alert — invite the bot to #price-alerts", PINK),
        ("No database, no Sheets, no AI key", "Snapshots live in n8n workflow static data", GREEN),
    ]
    cw_card = (W - 80 * u - 2 * 14 * u) / 3
    for i, (name, where, col) in enumerate(creds):
        cx0 = 40 * u + i * (cw_card + 14 * u)
        rr(cv, (cx0, (ly + 24) * sy, cx0 + cw_card, (ly + 96) * sy), 10 * u, fill=CARD2, outline=BORDER, width=2)
        rr(cv, (cx0, (ly + 24) * sy, cx0 + 6 * u, (ly + 96) * sy), 3 * u, fill=col)
        cv.text((cx0 + 16 * u, (ly + 34) * sy), name, cv.font(BOLD, 13 * u), TEXT)
        fw = fit(cv, where, REG, 11.5 * u, cw_card - 28 * u)
        cv.text((cx0 + 16 * u, (ly + 58) * sy), where, fw, MUTED)

    cv.text((40 * u, 770 * sy), "Pick ONE channel in Config → alertChannel:  telegram  or  slack.  The other node is skipped automatically.",
            cv.font(REG, 13 * u), MUTED)
    cv.text((40 * u, 796 * sy), "Validated on n8n 1.123.111: CLI import OK · node schema OK · 155 offline assertions · 6 production-mode webhook runs on a real n8n instance.",
            cv.font(REG, 13 * u), MUTED)
    cv.text((40 * u, 822 * sy), "Live Telegram / Slack sending is not tested here — you connect your own bot / app.",
            cv.font(REG, 13 * u), MUTED)

    cv.finish(W, H, out_path)


if __name__ == "__main__":
    render_cover(1600, 900, ASSETS / "cover-1600x900.png")
    render_cover(1200, 800, ASSETS / "cover-1200x800.png")
    render_cover(1200, 900, ASSETS / "thumbnail-1200x900.png")
    render_workflow_map(1600, 900, ASSETS / "workflow-map-1600x900.png")
