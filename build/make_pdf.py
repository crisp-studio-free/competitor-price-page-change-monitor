#!/usr/bin/env python3
"""Builds docs/SETUP-GUIDE.pdf from docs/SETUP-GUIDE.md (reportlab, A4).

Run:  python3 build/make_pdf.py
"""
import pathlib
import re

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (Image, Paragraph, Preformatted, Spacer, Table, TableStyle)

ROOT = pathlib.Path(__file__).resolve().parent.parent
MD = ROOT / "docs" / "SETUP-GUIDE.md"
PDF = ROOT / "docs" / "SETUP-GUIDE.pdf"
COVER = ROOT / "assets" / "cover-1600x900.png"

INK = colors.HexColor("#16181D")
MUTED = colors.HexColor("#5A6270")
LINE = colors.HexColor("#D5DAE2")
CODEBG = colors.HexColor("#F2F4F7")
ACCENT = colors.HexColor("#1E7A5E")

styles = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=21, leading=26, textColor=INK, spaceAfter=4)
H2 = ParagraphStyle("H2", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=14.5, leading=19, textColor=INK, spaceBefore=12, spaceAfter=4)
H3 = ParagraphStyle("H3", parent=styles["Heading3"], fontName="Helvetica-Bold", fontSize=11.5, leading=15, textColor=INK, spaceBefore=8, spaceAfter=2)
BODY = ParagraphStyle("Body", parent=styles["BodyText"], fontName="Helvetica", fontSize=9.6, leading=13.6, textColor=INK, spaceAfter=4)
SMALL = ParagraphStyle("Small", parent=BODY, fontSize=8.4, leading=11.6, textColor=MUTED)
BUL = ParagraphStyle("Bul", parent=BODY, leftIndent=12, bulletIndent=3, spaceAfter=2.5)
CODE = ParagraphStyle("Code", parent=styles["Code"], fontName="Courier", fontSize=7.8, leading=10.2, textColor=INK, backColor=CODEBG, borderPadding=(4, 4, 4, 4), spaceBefore=3, spaceAfter=6)
CELL = ParagraphStyle("Cell", parent=BODY, fontSize=8.3, leading=11.2, spaceAfter=0)
CELLB = ParagraphStyle("CellB", parent=CELL, fontName="Helvetica-Bold")


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def inline(s):
    """Escape html then apply **bold**, *italic* and `code` markdown (code spans are protected first)."""
    s = esc(s)
    codes = []

    def stash(m):
        codes.append(m.group(1))
        return "\x00%d\x00" % (len(codes) - 1)

    s = re.sub(r"`([^`]+)`", stash, s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"(?<!\*)\*([^*\n]+?)\*(?!\*)", r"<i>\1</i>", s)
    return re.sub(r"\x00(\d+)\x00", lambda m: '<font name="Courier" size="8.6">' + codes[int(m.group(1))] + '</font>', s)


def para(text, style=BODY):
    return Paragraph(inline(text), style)


def build():
    story = []
    if COVER.exists():
        from PIL import Image as PILImage
        w, h = PILImage.open(COVER).size
        iw = 170 * mm
        story.append(Image(str(COVER), width=iw, height=iw * h / w))
        story.append(Spacer(1, 6 * mm))

    lines = MD.read_text(encoding="utf-8").splitlines()
    i = 0
    while i < len(lines):
        ln = lines[i]

        if ln.strip().startswith("```"):
            i += 1
            block = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                block.append(lines[i].lstrip(" ").replace("\t", "    "))
                i += 1
            i += 1  # closing fence
            text = "\n".join(block)
            # wrap long lines
            wrapped = []
            for b in text.split("\n"):
                while len(b) > 100:
                    wrapped.append(b[:100])
                    b = b[100:]
                wrapped.append(b)
            story.append(Preformatted("\n".join(wrapped), CODE))
            continue

        if ln.startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:\-|]+\|?\s*$", lines[i + 1]):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                if not re.match(r"^\|[\s:\-|]+\|?\s*$", lines[i]):
                    cells = [c.strip() for c in lines[i].strip().strip("|").split("|")]
                    rows.append(cells)
                i += 1
            ncol = max(len(r) for r in rows)
            data = []
            for ri, r in enumerate(rows):
                r = r + [""] * (ncol - len(r))
                data.append([Paragraph(inline(c), CELLB if ri == 0 else CELL) for c in r])
            avail = 170 * mm
            if ncol == 2:
                widths = [avail * 0.26, avail * 0.74]
            elif ncol == 3:
                widths = [avail * 0.16, avail * 0.34, avail * 0.50]
            else:
                widths = [avail / ncol] * ncol
            t = Table(data, colWidths=widths, repeatRows=1)
            t.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#EEF1F5")),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
                ("BOX", (0, 0), (-1, -1), 0.5, LINE),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ]))
            story.append(Spacer(1, 2 * mm))
            story.append(t)
            story.append(Spacer(1, 3 * mm))
            continue

        if ln.startswith("# "):
            story.append(para(ln[2:], H1))
        elif ln.startswith("## "):
            story.append(para(ln[3:], H2))
        elif ln.startswith("### "):
            story.append(para(ln[4:], H3))
        elif ln.startswith("> "):
            story.append(Paragraph(inline(ln[2:]), ParagraphStyle("Quote", parent=BODY, leftIndent=10, textColor=MUTED, borderPadding=(0, 0, 0, 0))))
        elif re.match(r"^\s*[-*]\s+", ln):
            txt = re.sub(r"^\s*[-*]\s+", "", ln)
            story.append(Paragraph(inline(txt), BUL, bulletText="•"))
        elif re.match(r"^\s*\d+\.\s+", ln):
            txt = re.sub(r"^\s*(\d+)\.\s+", r"\1. ", ln)
            story.append(Paragraph(inline(txt), BUL))
        elif ln.strip() == "":
            story.append(Spacer(1, 1.6 * mm))
        elif ln.startswith("---"):
            story.append(Spacer(1, 2 * mm))
        else:
            story.append(para(ln))
        i += 1

    from reportlab.platypus import SimpleDocTemplate
    doc = SimpleDocTemplate(str(PDF), pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
                            topMargin=16 * mm, bottomMargin=16 * mm,
                            title="Competitor Price & Page Change Monitor — Setup Guide",
                            author="Crisp Studio")

    def footer(canvas, doc_):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(MUTED)
        canvas.drawString(20 * mm, 9 * mm, "Competitor Price & Page Change Monitor — Setup Guide · Crisp Studio")
        canvas.drawRightString(A4[0] - 20 * mm, 9 * mm, "Page %d" % doc_.page)
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    print("wrote", PDF, PDF.stat().st_size, "bytes")


if __name__ == "__main__":
    build()
