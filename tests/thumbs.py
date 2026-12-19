"""Places the pictures from thumbs.mjs (thumbs-raw/<slug>.png) on the thumbnail background, 480 x 360, and saves
them as public/assets/img/thumb/<slug>.webp. Usage: python3 thumbs.py [slug ...]"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

W, H = 480, 360
OUT = Path(__file__).resolve().parent.parent / "public" / "assets" / "img" / "thumb"
RAW = Path(__file__).resolve().parent / "thumbs-raw"


def background():
    # the maroon of the other thumbnails: lighter at the top centre, darker towards the corners
    bg = Image.new("RGB", (W, H))
    px = bg.load()
    for y in range(H):
        for x in range(W):
            d = min(1.0, (((x - W / 2) / (W * 0.62)) ** 2 + ((y - 10) / (H * 1.05)) ** 2) ** 0.5)
            px[x, y] = tuple(round(a + (b - a) * d) for a, b in zip((64, 16, 32), (26, 11, 17)))
    return bg


def make(slug, bg):
    art = Image.open(RAW / f"{slug}.png").convert("RGBA")
    # as large as fits with a margin, keeping its shape
    box_w, box_h = W - 56, H - 48
    scale = min(box_w / art.width, box_h / art.height)
    art = art.resize((max(1, round(art.width * scale)), max(1, round(art.height * scale))), Image.LANCZOS)
    x, y = (W - art.width) // 2, (H - art.height) // 2
    out = bg.copy().convert("RGBA")
    # a soft shadow under the board, like the other thumbnails
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    if art.getchannel("A").getextrema()[0] < 250:   # a cut-out picture (thumbs.mjs CUTOUT): the shadow follows its shape
        shadow.paste((0, 0, 0, 120), (x + 4, y + 10), art.getchannel("A"))
    else:
        ImageDraw.Draw(shadow).rounded_rectangle([x + 4, y + 10, x + art.width + 4, y + art.height + 10], radius=14, fill=(0, 0, 0, 120))
    out = Image.alpha_composite(out, shadow.filter(ImageFilter.GaussianBlur(10)))
    out.alpha_composite(art, (x, y))
    out.convert("RGB").save(OUT / f"{slug}.webp", "WEBP", quality=84, method=6)
    print("made", slug)


if __name__ == "__main__":
    bg = background()
    slugs = sys.argv[1:] or sorted(p.stem for p in RAW.glob("*.png"))
    for s in slugs:
        make(s, bg)
