"""Render sanitized inline SVG article charts/diagrams to crisp 1600px PNGs (+ SVG sources & placements.json) for Brand Studio."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

WIDTH = 1600
PAD = 40


def sanitize_svg(raw: str) -> str:
    svg = str(raw or "").strip()
    svg = re.sub(r"<script\b[^>]*>[\s\S]*?</script>", "", svg, flags=re.IGNORECASE)
    svg = re.sub(r"<iframe\b[^>]*>[\s\S]*?</iframe>", "", svg, flags=re.IGNORECASE)
    svg = re.sub(r"\son\w+\s*=\s*(?:\"[^\"]*\"|'[^']*'|[^\s>]+)", "", svg, flags=re.IGNORECASE)
    svg = re.sub(r"javascript:", "", svg, flags=re.IGNORECASE)
    return svg


def wrap_html(svg: str) -> tuple[str, int]:
    vb = re.search(r'viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)', svg)
    w, h = (float(vb.group(1)), float(vb.group(2))) if vb else (640.0, 240.0)
    w = max(w, 100.0)
    h = max(h, 80.0)
    inner_w = WIDTH - 2 * PAD
    height = max(240, min(1400, round(inner_w * h / w) + 2 * PAD))
    doc = (
        '<!doctype html><html><head><meta charset="utf-8"><style>'
        'html,body{margin:0;padding:0;background:#ffffff;font-family:Inter,Arial,sans-serif;}'
        f'.frame{{width:{WIDTH}px;box-sizing:border-box;padding:{PAD}px;background:#ffffff;}}'
        '.frame svg{width:100%;height:auto;display:block;border-radius:12px;}'
        '</style></head><body>'
        f'<div class="frame">{svg}</div>'
        '</body></html>'
    )
    return doc, height


def launch_chromium(pw):
    last_err = None
    for ch in ("chrome", "msedge", None):
        try:
            return pw.chromium.launch(channel=ch) if ch else pw.chromium.launch()
        except Exception as err:
            last_err = err
    raise last_err


def main() -> int:
    raw_in = sys.stdin.read()
    payload = json.loads(raw_in or "{}")
    out_dir = Path(str(payload.get("outDir") or "")).resolve()
    diagrams = payload.get("diagrams") or []
    if not out_dir or not diagrams:
        print(json.dumps({"ok": True, "visualFiles": []}))
        return 0

    diag_dir = out_dir / "diagrams"
    diag_dir.mkdir(parents=True, exist_ok=True)
    results = []

    with sync_playwright() as pw:
        browser = launch_chromium(pw)
        try:
            for idx, item in enumerate(diagrams[:4]):
                svg = sanitize_svg(item.get("svg", ""))
                if "<svg" not in svg.lower():
                    continue
                fname = re.sub(r"[^a-z0-9._-]+", "-", str(item.get("file") or f"chart-{idx + 1}.png").lower()).strip("-")
                if not fname.endswith(".png"):
                    fname = f"{fname}.png"
                svg_name = f"{Path(fname).stem}.svg"
                target = diag_dir / fname
                svg_target = diag_dir / svg_name
                svg_target.write_text(svg, encoding="utf-8")
                html, height = wrap_html(svg)
                page = browser.new_page(viewport={"width": WIDTH, "height": height}, device_scale_factor=1)
                page.set_content(html, wait_until="load")
                page.screenshot(path=str(target), full_page=False)
                page.close()
                caption = str(item.get("caption") or item.get("title") or f"Visual diagram {idx + 1}").strip()
                alt = str(item.get("alt") or caption).strip()
                anchor_heading = str(item.get("anchorHeading") or "").strip()
                anchor = str(item.get("anchor") or "").strip()
                results.append({
                    "file": fname,
                    "svgFile": svg_name,
                    "relPath": f"./diagrams/{fname}",
                    "svgRelPath": f"./diagrams/{svg_name}",
                    "alt": alt,
                    "caption": caption,
                    "anchor": anchor,
                    "anchorHeading": anchor_heading,
                })
        finally:
            browser.close()

    if results:
        placements = [
            {
                "file": item["file"],
                "svg": item["svgFile"],
                "anchor": item["anchor"] or item["anchorHeading"],
                "alt": item["alt"],
                "caption": item["caption"],
            }
            for item in results
        ]
        (diag_dir / "placements.json").write_text(
            json.dumps(placements, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

    print(json.dumps({"ok": True, "visualFiles": results}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
