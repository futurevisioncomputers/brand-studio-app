"""Animated teaching visuals for Brand Studio articles (fix 53).

Reads on stdin:
  {"outDir": "...", "markdown": "...", "motions": [{...spec, "anchorHeading": "## ...", "caption": "..."}],
   "colors": {"primary": "#...", "accent": "#..."}, "checkOnly": false}

Each spec follows the plugin contract (nerdit-chapter-generator/references/motion.md, styles journey, data,
story, bands) or this file's `chart` style (bars or lines that grow, numbers from the article's sources).
The set is checked first:
  - every number, code fragment and table value must appear in the article text ("traceable");
  - one visual per style (so at most one story and one bands), at most 4 in all;
  - a story sits only before the article's first section;
  - each visual names a "## " heading of the article.
A visual that breaks a rule is refused with its reason; the rest are kept.

Sites that copy the article run no page scripts, so each kept spec is played in headless Chrome and saved as
  - an animated GIF, 960 px wide, looping, at most 12 s and 3 MB (it plays as a normal image everywhere);
  - a 1600 px PNG of the finished frame (sites that refuse GIFs, Pinterest, share cards, reduced motion).

Prints {"ok", "visualFiles", "refused", "error"?}. ok is false when fewer than 2 visuals are kept.
"""
from __future__ import annotations

import io
import json
import os
import re
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
PLUGIN_ROOT = Path(os.environ.get("NERDIT_PLUGIN_ROOT") or HERE.parents[3] / "nerdit-plugin-json-generator")
CHAPTER = PLUGIN_ROOT / "skills" / "nerdit-chapter-generator"
sys.path.insert(0, str(CHAPTER / "scripts"))

import motion  # noqa: E402  (the plugin's closed lists and spec checks)

ARTICLE_STYLES = ("journey", "data", "story", "bands", "chart")
MIN_VISUALS, MAX_VISUALS = 2, 4
GIF_WIDTH, PNG_WIDTH = 960, 1600
MAX_GIF_MS, MAX_GIF_BYTES = 12_000, 3 * 1024 * 1024
FINAL_HOLD_MS = 2_000
CAPTION_WORDS = 20
EXTRA_KEYS = ("anchorHeading", "caption", "position")
NUMBER = motion.NUMBER


# ---------------------------------------------------------------- checks

def article_text(markdown: str) -> str:
    """The article as plain text for the traceable test (Markdown marks removed, spaces joined)."""
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", markdown)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[*`#>|]", " ", text)  # keeps "_": names like sales_report.py must still match
    return " ".join(text.split())


def headings(markdown: str) -> list[str]:
    return [m.group(0).strip() for m in re.finditer(r"^##\s+.+$", markdown, re.M)]


def _chart_problems(spec: dict) -> list[str]:
    p = []
    if spec.get("kind") not in ("bar", "line"):
        p.append('chart kind must be "bar" or "line"')
    if not isinstance(spec.get("title"), str) or not spec["title"].strip() or len(spec["title"]) > 90:
        p.append("chart needs a title (at most 90 characters)")
    labels = spec.get("labels")
    if not isinstance(labels, list) or not 2 <= len(labels) <= 8 or not all(isinstance(x, str) and x.strip() for x in labels):
        p.append("chart labels: 2 to 8 words")
        labels = []
    series = spec.get("series")
    if not isinstance(series, list) or not 1 <= len(series) <= 3:
        p.append("chart series: 1 to 3")
        series = []
    for s in series:
        vals = s.get("values") if isinstance(s, dict) else None
        if not isinstance(s, dict) or not isinstance(s.get("name"), str) or not s["name"].strip():
            p.append("each chart series needs a name")
        if not isinstance(vals, list) or len(vals) != len(labels) or not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in vals):
            p.append("each chart series needs one number per label")
    if len(json.dumps(spec)) > motion.MAX_SPEC_BYTES:
        p.append(f"spec is over {motion.MAX_SPEC_BYTES} bytes")
    return p


def _chart_strict(spec: dict) -> list[str]:
    items = []
    for s in spec.get("series") or []:
        for v in s.get("values") or []:
            items.append(motion.number_text(v))
    for t in [spec.get("title", ""), spec.get("unit", ""), *(spec.get("labels") or []), *[s.get("name", "") for s in spec.get("series") or []]]:
        items.extend(NUMBER.findall(str(t)))
    return items


def strict_items(spec: dict) -> list[str]:
    return _chart_strict(spec) if spec.get("style") == "chart" else motion.strict_items(spec)


def untraceable(spec: dict, text: str) -> list[str]:
    numbers = {n.replace(",", "") for n in NUMBER.findall(text)}
    missing = []
    for item in strict_items(spec):
        is_number = NUMBER.fullmatch(str(item)) is not None
        found = str(item).replace(",", "") in numbers if is_number else " ".join(str(item).split()) in text
        if not found:
            missing.append(str(item))
    return missing


def check_set(motions: list, markdown: str) -> tuple[list[dict], list[dict]]:
    """Returns (kept, refused). Kept specs carry anchorHeading, caption and position ("before" or "after")."""
    text = article_text(markdown)
    heads = headings(markdown)
    first = heads[0] if heads else None
    kept: list[dict] = []
    refused: list[dict] = []
    used_styles: set[str] = set()
    for i, raw in enumerate(motions if isinstance(motions, list) else []):
        vid = f"motion-{i + 1}"
        if not isinstance(raw, dict):
            refused.append({"id": vid, "reason": "not a JSON object"})
            continue
        style = raw.get("style")
        spec = {k: v for k, v in raw.items() if k not in EXTRA_KEYS}
        anchor = " ".join(str(raw.get("anchorHeading") or "").split())
        caption = " ".join(str(raw.get("caption") or "").split())
        reasons: list[str] = []
        if style not in ARTICLE_STYLES:
            reasons.append(f"style {style!r} is not one of {', '.join(ARTICLE_STYLES)}")
        else:
            reasons += _chart_problems(spec) if style == "chart" else motion.validate_spec(spec)
        if style in used_styles:
            reasons.append(f"a second {style} visual: one article uses each style at most once")
        if anchor not in heads:
            reasons.append(f"anchorHeading {anchor!r} is not a ## heading of the article")
        if style == "story" and anchor != first:
            reasons.append("a story goes only before the article's first section")
        if not caption or len(caption.split()) > CAPTION_WORDS or len(re.findall(r"[.!?](?:\s|$)", caption)) > 1:
            reasons.append(f"caption must be one sentence of at most {CAPTION_WORDS} words")
        if not reasons:
            missing = untraceable(spec, text)
            if missing:
                reasons.append("not in the article text: " + ", ".join(repr(m) for m in missing[:5]))
        if not reasons and len(kept) >= MAX_VISUALS:
            reasons.append(f"at most {MAX_VISUALS} visuals per article")
        if reasons:
            refused.append({"id": vid, "style": style, "reason": "; ".join(reasons)})
            continue
        used_styles.add(style)
        kept.append({
            "id": vid,
            "spec": spec,
            "anchorHeading": anchor,
            "caption": caption,
            "position": "before" if style == "story" else "after",
        })
    return kept, refused


# ---------------------------------------------------------------- page

def _read(name: str) -> str:
    return (CHAPTER / "references" / name).read_text(encoding="utf-8")


CHART_JS = r"""
(function () {
  function svgEl(tag, attrs) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function txt(tag, attrs, s) { var e = svgEl(tag, attrs); e.textContent = s; return e; }
  var block = document.querySelector('.article-chart');
  if (!block) return;
  var spec = JSON.parse(block.querySelector('script').textContent);
  var colors = ['var(--nb)', 'var(--green)', 'var(--orange)'];
  var W = 900, H = 420, L = 70, R = 20, T = 70, B = 70;
  var all = []; spec.series.forEach(function (s) { all = all.concat(s.values); });
  var max = Math.max.apply(null, all.concat([0])) || 1;
  var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'img', 'aria-label': spec.label || spec.title });
  svg.appendChild(txt('text', { x: L, y: 32, 'font-size': 22, 'font-weight': 800, fill: 'var(--tx)' }, spec.title));
  if (spec.unit) svg.appendChild(txt('text', { x: L, y: 56, 'font-size': 15, fill: 'var(--tx-m)' }, spec.unit));
  svg.appendChild(svgEl('line', { x1: L, y1: H - B, x2: W - R, y2: H - B, stroke: 'var(--bd)', 'stroke-width': 2 }));
  var n = spec.labels.length, slot = (W - L - R) / n, steps = [];
  var legendX = W - R;
  spec.series.slice().reverse().forEach(function (s, ri) {
    var si = spec.series.length - 1 - ri;
    var t = txt('text', { x: legendX, y: 32, 'text-anchor': 'end', 'font-size': 15, 'font-weight': 700, fill: colors[si] }, s.name);
    svg.appendChild(t); legendX -= Math.max(90, s.name.length * 9 + 24);
  });
  spec.labels.forEach(function (lab, i) {
    svg.appendChild(txt('text', { x: L + slot * i + slot / 2, y: H - B + 28, 'text-anchor': 'middle', 'font-size': 15, fill: 'var(--tx)' }, lab));
  });
  var y = function (v) { return H - B - (v / max) * (H - T - B); };
  if (spec.kind === 'bar') {
    var bw = Math.min(56, (slot - 16) / spec.series.length);
    spec.labels.forEach(function (lab, i) {
      var group = [];
      spec.series.forEach(function (s, si) {
        var x = L + slot * i + slot / 2 - (bw * spec.series.length) / 2 + bw * si;
        var r = svgEl('rect', { x: x + 2, width: bw - 4, y: H - B, height: 0, rx: 4, fill: colors[si] });
        r.style.transition = 'y .45s ease-out, height .45s ease-out';
        var v = txt('text', { x: x + bw / 2, y: y(s.values[i]) - 8, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 800, fill: colors[si], opacity: 0 }, String(s.values[i]));
        v.style.transition = 'opacity .3s ease-out .3s';
        svg.appendChild(r); svg.appendChild(v);
        group.push(function () { r.setAttribute('y', y(s.values[i])); r.setAttribute('height', H - B - y(s.values[i])); v.setAttribute('opacity', 1); });
      });
      steps.push(function () { group.forEach(function (f) { f(); }); });
    });
  } else {
    spec.labels.forEach(function (lab, i) {
      var group = [];
      spec.series.forEach(function (s, si) {
        var cx = L + slot * i + slot / 2, cy = y(s.values[i]);
        if (i > 0) {
          var px = L + slot * (i - 1) + slot / 2, py = y(s.values[i - 1]);
          var len = Math.hypot(cx - px, cy - py);
          var ln = svgEl('line', { x1: px, y1: py, x2: cx, y2: cy, stroke: colors[si], 'stroke-width': 4, 'stroke-linecap': 'round', 'stroke-dasharray': len, 'stroke-dashoffset': len });
          ln.style.transition = 'stroke-dashoffset .45s ease-out';
          svg.appendChild(ln);
          group.push(function () { ln.setAttribute('stroke-dashoffset', 0); });
        }
        var c = svgEl('circle', { cx: cx, cy: cy, r: 7, fill: colors[si], opacity: 0 });
        var v = txt('text', { x: cx, y: cy - 14, 'text-anchor': 'middle', 'font-size': 15, 'font-weight': 800, fill: colors[si], opacity: 0 }, String(s.values[i]));
        c.style.transition = v.style.transition = 'opacity .3s ease-out .25s';
        svg.appendChild(c); svg.appendChild(v);
        group.push(function () { c.setAttribute('opacity', 1); v.setAttribute('opacity', 1); });
      });
      steps.push(function () { group.forEach(function (f) { f(); }); });
    });
  }
  var stage = document.createElement('div'); stage.className = 'nm-root'; stage.appendChild(svg);
  block.appendChild(stage);
  var index = 0, m = steps.length;
  var count = document.createElement('span'); count.className = 'nm-count'; block.appendChild(count);
  function render() { count.textContent = 'Step ' + index + ' of ' + m; }
  function next() { if (index < m) { steps[index](); index++; render(); } }
  var nb = document.createElement('button'); nb.setAttribute('data-nm', 'next'); nb.onclick = next; nb.hidden = true; block.appendChild(nb);
  var bb = document.createElement('button'); bb.setAttribute('data-nm', 'back'); bb.hidden = true; block.appendChild(bb);
  window.__chartJumpEnd = function () { while (index < m) next(); };
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { stage.classList.add('nm-instant'); window.__chartJumpEnd(); }
  else { next(); }
  block.setAttribute('data-motion-ready', '1');
})();
"""


def page_html(spec: dict, colors: dict) -> str:
    primary = colors.get("primary") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(colors.get("primary") or "")) else None
    accent = colors.get("accent") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(colors.get("accent") or "")) else None
    tokens = (f"--nb:{primary};" if primary else "") + (f"--green:{accent};" if accent else "")
    raw = json.dumps(spec, ensure_ascii=False).replace("<", "\\u003c")
    if spec.get("style") == "chart":
        block = f'<div class="article-chart"><script type="application/json">{raw}</script></div>'
        script = CHART_JS
    else:
        block = (
            f'<div class="nerdit-motion" data-style="{spec["style"]}">'
            f'<script type="application/json" class="nerdit-motion-spec">{raw}</script></div>'
        )
        script = _read("nerdit-motion.js")
    return (
        '<!doctype html><html><head><meta charset="utf-8"><style>'
        + _read("css8.css") + _read("css9-simple.css")
        + "</style><style>"
        + "html,body{margin:0;padding:0;background:#ffffff}"
        + f".nerdit-wrapper{{{tokens}width:{GIF_WIDTH}px;margin:0;padding:0;box-sizing:border-box}}"
        + ".nerdit-wrapper .nerdit-motion,.article-chart{margin:0}"
        + ".nerdit-wrapper .nerdit-motion .nm-controls,.article-chart .nm-count{display:none}"
        + ".article-chart .nm-root{background:var(--white);border:1px solid var(--bd);border-radius:14px;padding:.8rem}"
        # Journey is drawn top to bottom in every width: a centred column keeps the 960 px frame from looking empty.
        + ".nerdit-wrapper .nerdit-motion[data-style=journey] .nm-root{max-width:620px;margin:0 auto}"
        + "</style></head><body>"
        + f'<div class="nerdit-wrapper">{block}</div>'
        + f"<script>{script}</script></body></html>"
    )


# ---------------------------------------------------------------- recording

def launch_chromium(pw):
    last_err = None
    for ch in ("chrome", "msedge", None):
        try:
            return pw.chromium.launch(channel=ch) if ch else pw.chromium.launch()
        except Exception as err:  # noqa: BLE001
            last_err = err
    raise last_err


def _block(page):
    return page.locator(".nerdit-motion, .article-chart").first


def _ready(page) -> None:
    page.wait_for_selector("[data-motion-ready], [data-motion-error]", timeout=10_000)
    err = page.locator("[data-motion-error]")
    if err.count():
        raise ValueError("the engine could not draw it: " + str(err.first.get_attribute("data-motion-error")))


def _step_count(page) -> int:
    m = re.search(r"of\s+(\d+)", page.locator(".nm-count").first.text_content() or "")
    return int(m.group(1)) if m else 1


def record_gif(browser, spec: dict, colors: dict, out: Path) -> dict:
    from PIL import Image

    ctx = browser.new_context(viewport={"width": GIF_WIDTH, "height": 900}, device_scale_factor=1, reduced_motion="no-preference")
    page = ctx.new_page()
    page.set_content(page_html(spec, colors))
    _ready(page)
    # Take the wheel before autoplay: a press means the player never plays by itself.
    page.evaluate("() => { const b = document.querySelector('[data-nm=back]'); if (b) b.click(); }")
    m = _step_count(page)
    per_ms = min(1_200, (MAX_GIF_MS - FINAL_HOLD_MS) / max(m, 1))
    frames: list[tuple[bytes, int]] = []
    block = _block(page)
    page.wait_for_timeout(500)
    frames.append((block.screenshot(), int(per_ms)))
    for _ in range(1, m):
        page.evaluate("() => document.querySelector('[data-nm=next]').click()")
        start = time.monotonic()
        last = start
        shots = []
        while (time.monotonic() - start) * 1000 < min(per_ms, 700):
            page.wait_for_timeout(90)
            png = block.screenshot()
            now = time.monotonic()
            shots.append([png, int((now - last) * 1000)])
            last = now
        rest = int(per_ms - (last - start) * 1000)
        if shots:
            shots[-1][1] += max(0, rest)
        frames.extend((s[0], max(20, s[1])) for s in shots)
    final = block.screenshot()
    frames.append((final, FINAL_HOLD_MS))
    ctx.close()

    images = [Image.open(io.BytesIO(b)).convert("RGB") for b, _ in frames]
    durations = [d for _, d in frames]
    width = images[0].width
    if width != GIF_WIDTH:
        images = [im.resize((GIF_WIDTH, round(im.height * GIF_WIDTH / im.width))) for im in images]
    h = max(im.height for im in images)
    images = [im if im.height == h else _pad(im, h) for im in images]
    palette = images[-1].quantize(colors=128, method=Image.Quantize.MEDIANCUT)
    while True:
        frames_p = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in images]
        buf = io.BytesIO()
        frames_p[0].save(buf, format="GIF", save_all=True, append_images=frames_p[1:], duration=durations, loop=0, optimize=True, disposal=1)
        if buf.tell() <= MAX_GIF_BYTES or len(images) <= 3:
            break
        # Too big: drop every other in-between frame (keep the first and the last), adding its time to the one kept.
        keep_i, keep_d = [images[0]], [durations[0]]
        for k in range(1, len(images) - 1):
            if k % 2:
                keep_i.append(images[k]); keep_d.append(durations[k])
            else:
                keep_d[-1] += durations[k]
        keep_i.append(images[-1]); keep_d.append(durations[-1])
        images, durations = keep_i, keep_d
    if buf.tell() > MAX_GIF_BYTES:
        raise ValueError(f"the GIF is {buf.tell()} bytes; at most {MAX_GIF_BYTES}")
    total = sum(durations)
    if total > MAX_GIF_MS:
        raise ValueError(f"the GIF runs {total} ms; at most {MAX_GIF_MS}")
    out.write_bytes(buf.getvalue())
    return {"width": GIF_WIDTH, "durationMs": total, "bytes": buf.tell(), "frames": len(images)}


def _pad(im, h):
    from PIL import Image

    canvas = Image.new("RGB", (im.width, h), (255, 255, 255))
    canvas.paste(im, (0, 0))
    return canvas


def record_png(browser, spec: dict, colors: dict, out: Path) -> dict:
    from PIL import Image

    ctx = browser.new_context(viewport={"width": GIF_WIDTH, "height": 900}, device_scale_factor=PNG_WIDTH / GIF_WIDTH, reduced_motion="reduce")
    page = ctx.new_page()
    page.set_content(page_html(spec, colors))
    _ready(page)
    page.wait_for_timeout(300)
    png = _block(page).screenshot()
    ctx.close()
    im = Image.open(io.BytesIO(png)).convert("RGB")
    if im.width != PNG_WIDTH:
        im = im.resize((PNG_WIDTH, round(im.height * PNG_WIDTH / im.width)))
    im.save(out, format="PNG", optimize=True)
    return {"width": PNG_WIDTH, "height": im.height}


def render(kept: list[dict], out_dir: Path, colors: dict) -> tuple[list[dict], list[dict]]:
    from playwright.sync_api import sync_playwright

    motion_dir = out_dir / "motion"
    motion_dir.mkdir(parents=True, exist_ok=True)
    files, failed = [], []
    with sync_playwright() as pw:
        browser = launch_chromium(pw)
        try:
            for item in kept:
                spec, vid = item["spec"], item["id"]
                try:
                    gif = record_gif(browser, spec, colors, motion_dir / f"{vid}.gif")
                    png = record_png(browser, spec, colors, motion_dir / f"{vid}.png")
                except Exception as err:  # noqa: BLE001
                    failed.append({"id": vid, "style": spec.get("style"), "reason": str(err)[:300]})
                    continue
                files.append({
                    "file": f"{vid}.gif",
                    "relPath": f"./motion/{vid}.gif",
                    "still": f"./motion/{vid}.png",
                    "style": spec["style"],
                    "alt": str(spec.get("label") or item["caption"]),
                    "caption": item["caption"],
                    "anchorHeading": item["anchorHeading"],
                    "position": item["position"],
                    "gif": gif,
                    "png": png,
                })
        finally:
            browser.close()
    return files, failed


def main() -> int:
    payload = json.loads(sys.stdin.read() or "{}")
    markdown = str(payload.get("markdown") or "")
    kept, refused = check_set(payload.get("motions") or [], markdown)
    if payload.get("checkOnly"):
        print(json.dumps({"ok": len(kept) >= MIN_VISUALS, "kept": [k["id"] for k in kept], "refused": refused}))
        return 0
    out_dir = Path(str(payload.get("outDir") or "")).resolve()
    files: list[dict] = []
    if kept and str(payload.get("outDir") or ""):
        files, failed = render(kept, out_dir, payload.get("colors") or {})
        refused += failed
    result = {"ok": len(files) >= MIN_VISUALS, "visualFiles": files, "refused": refused}
    if len(files) < MIN_VISUALS:
        result["error"] = f"{len(files)} animated visuals passed; an article needs at least {MIN_VISUALS}."
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
