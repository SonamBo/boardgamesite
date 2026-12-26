#!/usr/bin/env python3
"""Draws the still picture shown on a guide before its tutorial video is played:
  public/assets/img/video/<game>.webp   1280×720, for every game in src/videos.json

The art is the same as the game's link preview (make_share_images.py). The bottom left is left free for the
play button, which is part of the page. Run after adding a video, or with game names to redraw only those:
  python3 tools/make_video_stills.py hearts
"""
import io
import json
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

from make_share_images import ART, CSS, PUB, ROOT

VIDEOS = json.loads((ROOT / "src" / "videos.json").read_text(encoding="utf-8"))
OUT = PUB / "assets" / "img" / "video"

# Scale and centre the art in the free area on the right, whatever its own size
FIT = """() => {
  const box = { x: 590, y: 70, w: 640, h: 580 }, right = document.querySelector('.right');
  const rs = [...right.querySelectorAll('b, img')].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
  const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top));
  const w = Math.max(...rs.map((r) => r.right)) - l, h = Math.max(...rs.map((r) => r.bottom)) - t;
  const z = Math.min(box.w / w, box.h / h, 1.35), o = right.getBoundingClientRect();
  right.style.transformOrigin = '0 0';
  right.style.transform = `translate(${box.x + (box.w - w * z) / 2 - o.left - (l - o.left) * z}px, ${box.y + (box.h - h * z) / 2 - o.top - (t - o.top) * z}px) scale(${z})`;
}"""


def still(slug):
    title = VIDEOS[slug]["name"].removeprefix("How to Play ")
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{CSS}
body {{ width: 1280px; height: 720px; background: radial-gradient(circle at 70% 20%, #5B1529, #2A0E17 75%); }}
.right {{ position: absolute; inset: 60px 20px auto auto; width: 680px; height: 600px; background: none; overflow: visible; }}
.right::before {{ display: none; }}
.right > * {{ margin-left: 0 !important; }}
.say {{ position: absolute; left: 64px; top: 92px; width: 520px; font-family: Fredoka, sans-serif; }}
.say p {{ margin: 0; font-size: 40px; font-weight: 600; color: #F7B455; }}
.say b {{ display: block; margin-top: 6px; font-size: 92px; line-height: 1.02; font-weight: 700; color: #FFF7EC; }}
</style></head><body><div class="right">{ART[slug][1]()}</div><div class="say"><p>How to play</p><b>{title}</b></div></body></html>"""


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        tab = browser.new_page(viewport={"width": 1280, "height": 720})
        for slug in sys.argv[1:] or VIDEOS:
            page = OUT / f".{slug}.html"
            page.write_text(still(slug), encoding="utf-8")
            tab.goto(page.as_uri())
            tab.evaluate("document.fonts.ready")
            tab.evaluate(FIT)
            tab.wait_for_timeout(150)
            Image.open(io.BytesIO(tab.screenshot(type="png"))).convert("RGB").save(OUT / f"{slug}.webp", "WEBP", quality=82, method=6)
            page.unlink()
            print("drew", slug)
        browser.close()


if __name__ == "__main__":
    main()
