"""Article cover layout for the AI cover backup (owner 2026-12-14).

The image AI draws the picture only, with no words. This script adds, on a light page:
the exact article title, the brand logo once (top-left, white rounded chip) and the brand
footer flush at the bottom (FV: branches line over the website; NerdIT: NERDIT.IN).

Usage: python cover_compose.py --picture P --title T --brand futurevision|nerdit --out O
"""
from __future__ import annotations

import argparse
import os
import sys

from PIL import Image, ImageDraw, ImageFont

W, H = 1600, 900
PIC_H = 650
PAGE = (250, 249, 245)
BRANDS = {
    "futurevision": {
        "ink": (31, 92, 69),  # FV green #1f5c45
        "footer": ["3 SURAT CENTRES • VESU • CITYLIGHT • PAL", "futurevisioncomputers.com"],
        "globe": True,
    },
    "nerdit": {
        "ink": (91, 26, 143),  # NerdIT purple #5b1a8f
        "footer": ["NERDIT.IN"],
        "globe": False,
    },
}
HERE = os.path.dirname(os.path.abspath(__file__))
PLUGIN_BRANDS = os.path.normpath(os.path.join(HERE, "..", "..", "..", "..", "brand-studio-plugin", "brands"))
BOLD_FONTS = ["DejaVuSans-Bold.ttf", "segoeuib.ttf", "arialbd.ttf"]


def bold(size: int) -> ImageFont.FreeTypeFont:
    for name in BOLD_FONTS:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


def cover_fill(img: Image.Image, w: int, h: int) -> Image.Image:
    """Crop the centre and resize so the picture fills w x h."""
    sw, sh = img.size
    scale = max(w / sw, h / sh)
    nw, nh = max(w, round(sw * scale)), max(h, round(sh * scale))
    img = img.resize((nw, nh), Image.LANCZOS)
    left, top = (nw - w) // 2, (nh - h) // 2
    return img.crop((left, top, left + w, top + h))


def wrap(draw: ImageDraw.ImageDraw, text: str, font, max_w: int) -> list[str]:
    lines: list[str] = []
    cur = ""
    for word in text.split():
        trial = f"{cur} {word}".strip()
        if draw.textlength(trial, font=font) <= max_w or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def fit_title(draw, title: str, max_w: int, max_h: int):
    """Largest size from 88 down to 60 px that fits in 2 lines. The exact title is never cut:
    a very long title goes below 60 px (down to 40) instead."""
    for size in list(range(88, 59, -2)) + list(range(58, 39, -2)):
        font = bold(size)
        lines = wrap(draw, title, font, max_w)
        line_h = round(size * 1.15)
        if len(lines) <= 2 and line_h * len(lines) <= max_h:
            return font, lines, line_h
        if size < 60 and len(lines) <= 3 and line_h * len(lines) <= max_h:
            return font, lines, line_h
    font = bold(40)
    return font, wrap(draw, title, font, max_w), 46


def draw_globe(draw, cx: int, cy: int, r: int, color):
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), outline=color, width=2)
    draw.ellipse((cx - r // 2, cy - r, cx + r // 2, cy + r), outline=color, width=2)
    draw.line((cx - r, cy, cx + r, cy), fill=color, width=2)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--picture", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--brand", required=True, choices=sorted(BRANDS))
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    brand = BRANDS[a.brand]
    ink = brand["ink"]

    canvas = Image.new("RGB", (W, H), PAGE)
    pic = Image.open(a.picture).convert("RGB")
    canvas.paste(cover_fill(pic, W, PIC_H), (0, 0))
    draw = ImageDraw.Draw(canvas)

    # Footer strip, flush at the bottom: one or two centred lines in white on the brand colour.
    foot_font = bold(26)
    foot_line_h = 36
    foot_h = 22 + foot_line_h * len(brand["footer"])
    foot_top = H - foot_h
    draw.rectangle((0, foot_top, W, H), fill=ink)
    y = foot_top + 11
    for i, line in enumerate(brand["footer"]):
        tw = draw.textlength(line, font=foot_font)
        globe = brand["globe"] and i == len(brand["footer"]) - 1
        x = (W - tw - (34 if globe else 0)) / 2
        if globe:
            draw_globe(draw, int(x + 12), y + foot_line_h // 2 - 2, 12, (255, 255, 255))
            x += 34
        draw.text((x, y), line, font=foot_font, fill=(255, 255, 255))
        y += foot_line_h

    # Title band between the picture and the footer, exact title, centred.
    accent_h = 8
    draw.rectangle((0, PIC_H, W, PIC_H + accent_h), fill=ink)
    band_top, band_bottom = PIC_H + accent_h, foot_top
    font, lines, line_h = fit_title(draw, " ".join(a.title.split()), W - 120, band_bottom - band_top - 16)
    y = band_top + (band_bottom - band_top - line_h * len(lines)) / 2
    for line in lines:
        tw = draw.textlength(line, font=font)
        draw.text(((W - tw) / 2, y), line, font=font, fill=ink)
        y += line_h

    # The logo, once: top-left on a white rounded chip.
    logo_path = os.path.join(PLUGIN_BRANDS, a.brand, "logo.png")
    if os.path.exists(logo_path):
        logo = Image.open(logo_path).convert("RGBA")
        lh = 56
        logo = logo.resize((max(1, round(logo.width * lh / logo.height)), lh), Image.LANCZOS)
        pad = 14
        chip = (32, 28, 32 + logo.width + pad * 2, 28 + lh + pad * 2)
        draw.rounded_rectangle(chip, radius=18, fill=(255, 255, 255))
        canvas.paste(logo, (chip[0] + pad, chip[1] + pad), logo)

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    canvas.save(a.out, "PNG")
    return 0


if __name__ == "__main__":
    sys.exit(main())
