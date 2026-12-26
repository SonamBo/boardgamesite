#!/usr/bin/env python3
"""Builds the site's HTML pages into public/ from src/layout.html + src/pages/**/*.html.

Each page file starts with a few settings lines, then its content:

    <!-- title: About | BoardGameSite -->
    <!-- description: One sentence for Google and link previews. -->
    <!-- path: /about -->               (the page's address; "/" for home)
    <!-- out: about.html -->            (file written under public/)
    <!-- nav: about -->                 (optional: which menu item is highlighted)
    <!-- script: /assets/js/x.js -->    (optional: extra module script)
    <!-- sitemap: no -->                (optional: leave out of sitemap.xml)
    <!-- robots: noindex -->            (optional: ask search engines not to list the page)
    <!-- kind: game -->                 (optional: home, game, guide, article or category; adds the matching structured data)
    <!-- cat: strategy -->              (category pages: which category, see CATS in games.py)
    <!-- game: checkers -->             (game and guide pages: which game, see GAMES below)
    <!-- image: /assets/img/og/x.png --> (optional: link-preview image; game pages default to their game's)
    <!-- published: 2026-10-26 -->      (guide and article pages: first published date)
    <!-- verify: alldle-verify=CODE --> (optional: a site-ownership tag that only this page needs)

Inside a page's content:
    {{related:checkers}}   a "More games" strip: games in the same category first, then others
    {{cats}}               the category tiles with live game counts
    {{shelves}}            the home page's game shelves, one per category
    {{gamegrid:strategy}}  every game in a category as cards (category pages)
    {{course:chess}}       the learning path for a game: every lesson by unit, then the practice ladder
    {{learnpaths}}         the Learn page's learning-path cards (one per course)
    {{learncats}}          category tiles that jump to the Learn page's shelves
    {{learnshelves}}       the Learn page's shelves: a guide card for every game, by category
    {{articles}}           every article (src/pages/articles/*.html), newest first; {{articles:3}} for the newest 3
    {{cards:chess,go}}     game cards for the named games, in that order (for articles)
    <section class="faq"> with <h3>question</h3><p>answer</p> pairs also becomes FAQ structured data.

Courses: each src/courses/<game>.json (format in src/courses/README.md) becomes
    /learn/<game>/<lesson>   one page per lesson, with the interactive lesson and its text for search engines
    /assets/learn/<game>.json  the course data the lesson player loads
tools/check-courses.mjs checks every course against the game engines first.

The build also checks every page for SEO basics and stops with an error if something is wrong
(missing or duplicate titles, more than one <h1>, links to pages that don't exist, images without alt text).

Run:  python3 build.py
"""
import datetime
import html as htmllib
import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
SRC = ROOT / "src"
OUT = ROOT / "public"
SITE = "https://boardgamesite.com"
SITE_NAME = "BoardGameSite"
NAV_ITEMS = ["play", "daily", "learn", "dashboard", "about", "account"]
DEFAULT_IMAGE = "/assets/img/og.png"
YOUTUBE = "https://www.youtube.com/@Pixel-Art-Games-000"

# Every game and category lives in games.py.
sys.path.insert(0, str(ROOT))
from games import GAMES, CATS, players, in_cat  # noqa: E402

ORG = {
    "@type": "Organization",
    "@id": SITE + "/#org",
    "name": "Pixel Art Games",
    "url": SITE + "/",
    "logo": {"@type": "ImageObject", "url": SITE + "/assets/icons/icon-512.png", "width": 512, "height": 512},
    "sameAs": [YOUTUBE],
}

errors, warnings = [], []
layout = (SRC / "layout.html").read_text(encoding="utf-8")

# ---------- Module preloads ----------
# A page's scripts import other modules, which import more: the browser only finds each wave once the one
# before it has arrived, so a slow connection pays its delay three or four times over. Listing every module
# the page will need up front (<link rel="modulepreload">) lets the browser fetch them all at once.
# Only static imports are followed (import … from './x.js'); modules loaded with import() stay on demand.
_IMPORT_RE = re.compile(r"""(?:^|[;\n])\s*(?:import|export)\s[^'"`;]*?from\s*['"](\./[^'"]+\.js)['"]|(?:^|[;\n])\s*import\s*['"](\./[^'"]+\.js)['"]""")
_JS_DIR = OUT / "assets" / "js"
_deps_cache = {}
SOUND_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/></svg>'
def _module_deps(name):
    if name in _deps_cache:
        return _deps_cache[name]
    _deps_cache[name] = []
    try:
        text = (_JS_DIR / name).read_text(encoding="utf-8")
    except OSError:
        return []
    found = [a or b for a, b in _IMPORT_RE.findall(text)]
    _deps_cache[name] = [f[2:] for f in found]
    return _deps_cache[name]
def minify_css():
    """Writes a .min.css next to each stylesheet (comments and extra spaces taken out), which the built pages
    load. The readable files stay the ones to edit; the .min.css copies are made fresh by every build."""
    for src in list((OUT / "assets" / "css").rglob("*.css")):
        if src.name.endswith(".min.css"):
            continue
        t = src.read_text(encoding="utf-8")
        t = re.sub(r"/\*.*?\*/", "", t, flags=re.S)
        t = re.sub(r"\s+", " ", t)
        t = re.sub(r"\s*([{};])\s*", r"\1", t).strip()
        src.with_name(src.name[:-4] + ".min.css").write_text(t + "\n", encoding="utf-8")

def module_preloads(entries):
    seen, order = set(), []
    def walk(name):
        for d in _module_deps(name):
            if d not in seen:
                seen.add(d)
                order.append(d)
                walk(d)
    roots = [e.rsplit("/", 1)[-1] for e in entries if e.startswith("/assets/js/")]
    seen.update(roots)
    for r in roots:
        walk(r)
    return "".join(f'<link rel="modulepreload" href="/assets/js/{n}">\n' for n in order)
meta_re = re.compile(r"^<!--\s*([a-z0-9]+):\s*(.*?)\s*-->\s*$")

# ---------- Languages ----------
# English pages live in src/pages. Translations live in src/i18n/<lang>/pages, each naming its English
# page with <!-- alt: /play/chess -->; src/i18n/<lang>.json holds the layout words ("ui"), game names
# ("games") and the in-game words that assets/js/i18n.js swaps in at runtime ("runtime").
LANGS = {
    "en": {"name": "English", "locale": "en_US", "home": "/"},
    "es": {"name": "Español", "locale": "es_ES", "home": "/es"},
    "fr": {"name": "Français", "locale": "fr_FR", "home": "/fr"},
    "de": {"name": "Deutsch", "locale": "de_DE", "home": "/de"},
    "pt": {"name": "Português", "locale": "pt_BR", "home": "/pt"},
    "ru": {"name": "Русский", "locale": "ru_RU", "home": "/ru"},
}
I18N = {l: json.loads((SRC / "i18n" / f"{l}.json").read_text(encoding="utf-8")) for l in LANGS if l != "en"}
MISSING = set()


def T(lang, text):
    """A layout or card word in this page's language."""
    if lang == "en":
        return text
    got = I18N[lang]["ui"].get(text)
    if got is None:
        MISSING.add(f"{lang}: ui string {text!r}")
        return text
    return got


def gname(slug, lang, key="name"):
    g = GAMES[slug]
    if lang == "en":
        return g[key]
    t = I18N[lang]["games"].get(slug, {})
    if key not in t:
        MISSING.add(f"{lang}: games.{slug}.{key}")
        return g[key]
    return t[key]
today = datetime.date.today().isoformat()


def last_changed(path):
    """The date a source file last changed in git (today if it has uncommitted edits or no history)."""
    rel = str(path.relative_to(ROOT))
    try:
        dirty = subprocess.run(["git", "status", "--porcelain", "--", rel], cwd=ROOT, capture_output=True, text=True).stdout.strip()
        if dirty:
            return today
        out = subprocess.run(["git", "log", "-1", "--format=%cs", "--", rel], cwd=ROOT, capture_output=True, text=True).stdout.strip()
        return out or today
    except OSError:
        return today


def plain(fragment):
    """HTML fragment to plain text."""
    text = re.sub(r"<[^>]+>", "", fragment)
    return re.sub(r"\s+", " ", htmllib.unescape(text)).strip()


def url_for(path):
    return SITE + ("/" if path == "/" else path)


def cat_title(c):
    """A category as a heading: "Strategy games", "Card games", "Puzzles"."""
    t = CATS[c].get("noun", CATS[c]["name"].lower() + " games")
    return t[0].upper() + t[1:]


def crumbs_for(meta):
    path = meta["path"]
    if path == "/" or "noindex" in meta.get("robots", ""):
        return []
    lang = meta.get("lang", "en")
    if lang != "en":
        items = [(T(lang, "Home"), LANGS[lang]["home"])]
        if meta.get("game"):
            items.append((gname(meta["game"], lang), path))
        else:
            items.append((plain(meta["h1"]), path))
        return items
    items = [("Home", "/")]
    if path.startswith("/learn/"):
        items.append(("Learn", "/learn"))
    if path.startswith("/articles/"):
        items.append(("Articles", "/articles"))
    if path.startswith("/play/") and meta.get("game"):
        c = GAMES[meta["game"]]["cat"]
        items.append((cat_title(c), "/games/" + c))
    name = GAMES[meta["game"]]["name"] if meta.get("game") else plain(meta["h1"])
    if path.startswith("/learn/") and meta.get("game"):
        name = "How to play " + name
    if meta.get("lesson"):
        items.append((name, "/learn/" + meta["game"]))
        name = plain(meta["h1"])
    items.append((name, path))
    return items


def has_guide(slug):
    return (SRC / "pages" / "learn" / f"{slug}.html").exists()


def nearest(slugs, skip, k):
    """Up to k of slugs, nearest first around skip's place in the list (next, previous, two after, two before…).
    Each page then shows its own neighbours, so every game turns up in some "More games" strip."""
    if skip not in slugs:
        return [x for x in slugs if x != skip][:k]
    i, n, out = slugs.index(skip), len(slugs), []
    for d in range(1, n):
        for j in ((i + d) % n, (i - d) % n):
            if slugs[j] != skip and slugs[j] not in out:
                out.append(slugs[j])
    return out[:k]


def related_html(skip, lang="en"):
    if lang != "en":
        picks = nearest([s for s in I18N[lang]["games"] if s in TRANSLATED_GAMES[lang]], skip, 6)
        cards = "\n".join(f'    <a class="related-card card" href="/play/{s}">\n      <b>{gname(s, lang)}</b>\n      <span>{gname(s, lang, "blurb")}</span>\n    </a>' for s in picks)
        return ('<section class="related" aria-labelledby="related-h">\n'
                f'  <h2 id="related-h">{T(lang, "More games to play")}</h2>\n'
                '  <div class="related-grid">\n' + cards + "\n  </div>\n</section>")
    g0 = GAMES[skip]
    # games in the same category first, nearest to this one in the list; then the nearest games from other categories
    order = list(GAMES)
    same = nearest([x for x in order if GAMES[x]["cat"] == g0["cat"]], skip, 6)
    other = [x for x in nearest(order, skip, len(order)) if GAMES[x]["cat"] != g0["cat"]]
    picks = [(x, GAMES[x]) for x in (same + other)[:6]]
    cards = []
    for slug, g in picks:
        cards.append(
            f'    <a class="related-card card" href="/play/{slug}">\n'
            f'      <b>{g["name"]}</b>\n'
            f'      <span>{g["blurb"]}</span>\n'
            f'    </a>'
        )
    cat = g0["cat"]
    more = f'  <a class="link-green" href="/games/{cat}">All {CATS[cat].get("noun", CATS[cat]["name"].lower() + " games")}</a>\n'
    return (
        '<section class="related" aria-labelledby="related-h">\n'
        '  <h2 id="related-h">More games to play</h2>\n'
        '  <div class="related-grid">\n' + "\n".join(cards) + "\n  </div>\n" + more + "</section>"
    )


def game_card(slug, g, lazy=True, lang="en", desc=True):
    if lang != "en":
        name, card = gname(slug, lang), gname(slug, lang, "card")
        chips = "".join(f'<span class="chip">{T(lang, c)}</span>' for c in g["chips"])
        loading = ' loading="lazy"' if lazy else ""
        return f"""    <article class="game-card card">
      <a class="game-art" href="/play/{slug}" tabindex="-1" aria-hidden="true"><img src="/assets/img/thumb/{slug}.webp" alt="{name}" width="480" height="360"{loading}></a>
      <div class="game-body">
        <h3>{name}</h3>
{"        <p>" + card + "</p>\n" if desc else ""}        <div class="chips">{chips}</div>
        <a class="btn btn-green btn-block" href="/play/{slug}" aria-label="{T(lang, 'Play')} {name}">{T(lang, 'Play')}</a>
      </div>
    </article>"""
    chips = "".join(f'<span class="chip">{c}</span>' for c in g["chips"])
    learn = f'\n        <a class="learn-link" href="/learn/{slug}">How to play {g["name"]}</a>' if has_guide(slug) else ""
    loading = ' loading="lazy"' if lazy else ""
    return f"""    <article class="game-card card">
      <a class="game-art" href="/play/{slug}" tabindex="-1" aria-hidden="true"><img src="/assets/img/thumb/{slug}.webp" alt="{g["name"]} game" width="480" height="360"{loading}></a>
      <div class="game-body">
        <h3>{g["name"]}</h3>
{"        <p>" + g["card"] + "</p>\n" if desc else ""}        <div class="chips">{chips}</div>
        <a class="btn btn-green btn-block" href="/play/{slug}" aria-label="Play {g["name"]}">Play</a>{learn}
      </div>
    </article>"""


def count_label(n):
    return f"{n} game" if n == 1 else f"{n} games"


def cats_html():
    tiles = []
    for key, c in CATS.items():
        n = len(in_cat(key))
        label = f'<small class="live">{count_label(n)}</small>' if n else "<small>Coming soon</small>"
        tiles.append(
            # the icon is decoration: the name is right next to it (alt="" so it isn't read twice)
            f'    <a class="cat card" href="/games/{key}"><img src="/assets/img/{c["icon"]}" alt="" width="96" height="96">'
            f'<span><b>{c["name"]}</b>{label}</span></a>'
        )
    return '<div class="cats">\n' + "\n".join(tiles) + "\n  </div>"


def shelves_html():
    out = []
    first = True
    for key, c in CATS.items():
        if key == "multiplayer":
            continue
        games = in_cat(key)
        if not games:
            continue
        # every game in the category, in a row that scrolls sideways (only the first few pictures load straight away)
        cards = "\n".join(game_card(s, g, lazy=not first or i >= 4, desc=False) for i, (s, g) in enumerate(games))
        first = False
        more = f'<a class="link-green" href="/games/{key}">See all {count_label(len(games))}</a>'
        out.append(
            f'<div class="shelf" aria-labelledby="shelf-{key}">\n'
            f'  <div class="shelf-head"><h3 id="shelf-{key}">{c["name"]}</h3>{more}</div>\n'
            f'  <div class="games shelf-row">\n{cards}\n  </div>\n</div>'
        )
    return "\n".join(out)


def learn_paths_html():
    cards = []
    for game, c in sorted(COURSES.items(), key=lambda kv: list(GAMES).index(kv[0])):
        n = sum(len(u["lessons"]) for u in c["units"])
        cards.append(
            f'  <a class="lpc card" href="/learn/{game}/path" data-path-card="{game}" data-total="{n}">\n'
            f'    <img src="/assets/img/thumb/{game}.webp" alt="{c["name"]} lessons" width="480" height="360" loading="lazy">\n'
            f'    <span class="lpc-body"><b>{c["name"]}</b><small>{n} lessons · {"rules to rated games" if c.get("ladder") else "rules to strategy"}</small>\n'
            f'    <span class="lpc-bar" aria-hidden="true"><span></span></span><span class="btn btn-gold lpc-btn">Start learning</span></span>\n'
            f'  </a>')
    return '<div class="lpcs">\n' + "\n".join(cards) + "\n</div>"


def learn_cats_html():
    tiles = []
    for key, c in CATS.items():
        if key == "multiplayer":
            continue
        n = len([1 for s, g in in_cat(key) if has_guide(s)])
        tiles.append(f'    <a class="cat card" href="#learn-{key}"><img src="/assets/img/{c["icon"]}" alt="" width="96" height="96">'
                     f'<span><b>{c["name"]}</b><small class="live">{n} guides</small></span></a>')
    return '<div class="cats">\n' + "\n".join(tiles) + "\n  </div>"


def learn_shelves_html():
    out = []
    for key, c in CATS.items():
        if key == "multiplayer":
            continue
        cards = []
        for slug, g in in_cat(key):
            if not has_guide(slug):
                continue
            more = ' gt-more' if len(cards) >= 4 else ''
            path = f' <span class="gt-path">Learning path</span>' if slug in COURSES else ""
            cards.append(
                f'    <article class="gt card{more}">\n'
                f'      <a class="gt-art" href="/learn/{slug}" tabindex="-1" aria-hidden="true"><img src="/assets/img/thumb/{slug}.webp" alt="{g["name"]} guide" width="480" height="360" loading="lazy">{path}</a>\n'
                f'      <div class="gt-body"><h3><a href="/learn/{slug}">How to play {g["name"]}</a></h3><p>{g.get("tip", g["blurb"])}</p>\n'
                f'      <div class="gt-actions"><a class="btn btn-gold" href="/learn/{slug}" aria-label="Learn {g["name"]}">Learn</a><a class="btn btn-outline" href="/play/{slug}" aria-label="Play {g["name"]}">Play</a></div></div>\n'
                f'    </article>')
        out.append(f'<section class="shelf" id="learn-{key}" aria-labelledby="lshelf-{key}">\n'
                   f'  <div class="shelf-head"><h2 id="lshelf-{key}">{c["name"]}</h2><a class="link-green" href="/games/{key}">Play {c.get("noun", c["name"].lower() + " games")}</a></div>\n'
                   f'  <div class="gts">\n' + "\n".join(cards) + "\n  </div>\n"
                   + (f'  <button type="button" class="btn btn-outline gt-all" aria-expanded="false">See all {len(cards)} {c["name"].lower()} guides</button>\n' if len(cards) > 4 else "")
                   + "</section>")
    return "\n".join(out)


def cards_html(slugs, lang="en"):
    picks = [s.strip() for s in slugs.split(",")]
    for s in picks:
        if s not in GAMES:
            sys.exit(f"unknown game '{s}' in {{{{cards:...}}}}")
    return '<div class="games">\n' + "\n".join(game_card(s, GAMES[s], lazy=i > 3, lang=lang) for i, s in enumerate(picks)) + "\n</div>"


def articles_html(limit=None):
    items = []
    for f in (SRC / "pages" / "articles").glob("*.html"):
        meta, text = {}, f.read_text(encoding="utf-8")
        for line in text.splitlines():
            m = meta_re.match(line)
            if not m:
                break
            meta[m.group(1)] = m.group(2)
        h1 = re.search(r"<h1[^>]*>(.*?)</h1>", text, re.S)
        items.append((meta.get("published", ""), meta["path"], plain(h1.group(1)) if h1 else meta["title"], meta["description"]))
    items.sort(reverse=True)
    if limit:
        items = items[:limit]
    cards = [
        f'    <a class="related-card card" href="{p}">\n      <b>{htmllib.escape(t)}</b>\n      <span>{htmllib.escape(d)}</span>\n    </a>'
        for _, p, t, d in items
    ]
    return '<div class="related-grid">\n' + "\n".join(cards) + "\n  </div>"


def gamegrid_html(cat):
    if cat not in CATS:
        sys.exit(f"unknown category '{cat}'")
    games = in_cat(cat)
    if not games:
        return '<p class="text-2">The first games in this category are on their way.</p>'
    return '<div class="games">\n' + "\n".join(game_card(s, g) for s, g in games) + "\n</div>"


# ---------- Tutorial videos on the guides (src/videos.json; stills from tools/make_video_stills.py) ----------
VIDEOS = json.loads((SRC / "videos.json").read_text(encoding="utf-8"))


def video_html(game):
    """A still picture that is a plain link to YouTube; guide-video.js plays the video in its place when pressed.
    Nothing is loaded from YouTube before that."""
    if game not in VIDEOS:
        sys.exit(f"{{{{video:{game}}}}}: not in src/videos.json")
    v = VIDEOS[game]
    if not (OUT / "assets" / "img" / "video" / f"{game}.webp").exists():
        errors.append(f"src/videos.json: {game} has no still picture (run python3 tools/make_video_stills.py {game})")
    name, length = htmllib.escape(v["name"], quote=True), f"{v['seconds'] // 60}:{v['seconds'] % 60:02d}"
    return (f'<figure class="guide-video" id="video">\n'
            f'    <a class="gv-play" href="https://www.youtube.com/watch?v={v["id"]}" rel="noopener" data-video="{v["id"]}" data-game="{game}" data-name="{name}" aria-label="Play video: {name} ({length})">\n'
            f'      <img src="/assets/img/video/{game}.webp" alt="" width="1280" height="720" loading="lazy">\n'
            f'      <span class="gv-btn" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5l12 7-12 7z"/></svg>Play video <small>{length}</small></span>\n'
            f'    </a>\n'
            f'    <figcaption>Pressing play loads the video from YouTube.</figcaption>\n'
            f'  </figure>\n'
            f'  <script type="module" src="/assets/js/guide-video.js"></script>')


def video_data(game):
    v = VIDEOS[game]
    return {
        "@type": "VideoObject",
        "@id": f"{SITE}/learn/{game}#video",
        "name": v["name"],
        "description": v["description"],
        "thumbnailUrl": [f"{SITE}/assets/img/video/{game}.webp"],
        "uploadDate": v["uploaded"],
        "duration": f"PT{v['seconds'] // 60}M{v['seconds'] % 60}S",
        "embedUrl": f"https://www.youtube.com/embed/{v['id']}",
        "inLanguage": "en",
        "publisher": {"@id": SITE + "/#org"},
    }


def structured_data(meta, body, image, modified):
    page_url = url_for(meta["path"])
    lang = meta.get("lang", "en")
    graph = []
    kind = meta.get("kind")
    if kind == "home":
        graph.append(ORG)
        graph.append({
            "@type": "WebSite",
            "@id": SITE + "/#website",
            "name": SITE_NAME,
            "alternateName": "Board Game Site",
            "url": SITE + ("/" if lang == "en" else LANGS[lang]["home"] + "/"),
            "description": meta["description"],
            "inLanguage": lang,
            "publisher": {"@id": SITE + "/#org"},
        })
        graph.append({
            "@type": "ItemList",
            "name": "Free board games on " + SITE_NAME,
            "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "url": SITE + TRANSLATIONS.get(f"/play/{slug}", {}).get(lang, f"/play/{slug}"), "name": gname(slug, lang)}
                for i, slug in enumerate([s for s in GAMES if lang == "en" or s in TRANSLATED_GAMES[lang]])
            ],
        })
    elif kind == "game":
        g = GAMES[meta["game"]]
        graph.append({
            "@type": ["VideoGame", "WebApplication"],
            "@id": page_url + "#game",
            "name": gname(meta["game"], lang, "full"),
            "url": page_url,
            "description": meta["description"],
            "image": SITE + image,
            "genre": g["genre"],
            "gamePlatform": "Web browser",
            "applicationCategory": "GameApplication",
            "operatingSystem": "Any",
            "playMode": players(g),
            "inLanguage": lang,
            "isAccessibleForFree": True,
            "offers": {"@type": "Offer", "price": 0, "priceCurrency": "USD"},
            "publisher": {"@id": SITE + "/#org"},
        })
    elif kind == "category":
        graph.append({
            "@type": "ItemList",
            "name": cat_title(meta["cat"]) + " on " + SITE_NAME,
            "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "url": f"{SITE}/play/{slug}", "name": g["name"]}
                for i, (slug, g) in enumerate(in_cat(meta["cat"]))
            ],
        })
    elif kind in ("guide", "article"):
        graph.append({
            "@type": "Article",
            "@id": page_url + "#article",
            "headline": plain(meta["h1"]),
            "description": meta["description"],
            "image": SITE + image,
            "datePublished": meta.get("published", modified),
            "dateModified": modified,
            "inLanguage": lang,
            "author": {"@id": SITE + "/#org"},
            "publisher": {"@id": SITE + "/#org"},
            "mainEntityOfPage": page_url,
        })
    elif kind == "lesson":
        graph.append({
            "@type": ["Article", "LearningResource"],
            "@id": page_url + "#lesson",
            "headline": plain(meta["h1"]),
            "description": meta["description"],
            "image": SITE + image,
            "learningResourceType": "Interactive lesson",
            "educationalLevel": "Beginner",
            "teaches": "How to play " + GAMES[meta["game"]]["name"],
            "isAccessibleForFree": True,
            "dateModified": modified,
            "inLanguage": lang,
            "author": {"@id": SITE + "/#org"},
            "publisher": {"@id": SITE + "/#org"},
            "mainEntityOfPage": page_url,
        })
    if 'class="guide-video"' in body:
        graph.append(video_data(meta["game"]))
    if kind in ("game", "guide", "article", "lesson"):
        graph.append(ORG)   # the publisher the game/article points at

    crumbs = crumbs_for(meta)
    if crumbs:
        graph.append({
            "@type": "BreadcrumbList",
            "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "name": name, "item": url_for(p)}
                for i, (name, p) in enumerate(crumbs)
            ],
        })

    faq = re.search(r'<section class="faq"[^>]*>(.*?)</section>', body, re.S)
    if faq:
        pairs = re.findall(r"<h3[^>]*>(.*?)</h3>\s*((?:<p[^>]*>.*?</p>\s*)+)", faq.group(1), re.S)
        if pairs:
            graph.append({
                "@type": "FAQPage",
                "mainEntity": [
                    {"@type": "Question", "name": plain(q), "acceptedAnswer": {"@type": "Answer", "text": plain(a)}}
                    for q, a in pairs
                ],
            })
        else:
            errors.append(f'{meta["_file"]}: faq section has no <h3> + <p> pairs')

    if not graph:
        return ""
    data = {"@context": "https://schema.org", "@graph": graph}
    text = json.dumps(data, ensure_ascii=False, indent=1).replace("</", "<\\/")
    return f'<script type="application/ld+json">\n{text}\n</script>'


# ---------- Courses ----------
COURSES = {}
for f in sorted((SRC / "courses").glob("*.json")):
    c = json.loads(f.read_text(encoding="utf-8"))
    c["_path"] = f
    COURSES[c["game"]] = c


def course_lessons(game):
    return [(u, l) for u in COURSES[game]["units"] for l in u["lessons"]]


def course_html(game):
    """The learning path on a game's guide page. learn-path.js marks finished and recommended lessons."""
    if game not in COURSES:
        sys.exit(f"{{{{course:{game}}}}}: no src/courses/{game}.json")
    c = COURSES[game]
    stages = {"rules": "Rules", "check": "Rules check", "strategy": "Strategy"}
    total = len(course_lessons(game))
    out = [f'<section class="path" id="path" data-path="{game}" aria-labelledby="path-h">',
           f'  <h2 id="path-h">Learn {c["name"]} step by step</h2>',
           f'  <p class="text-2">{c["intro"]}</p>',
           f'  <div class="path-cta card"><img class="path-cta-fox" src="/assets/img/fox-point.webp" alt="" width="280" height="280"><div><b>Learn {c["name"]} step by step</b><span class="text-2">{total} hands-on lessons, unlock as you go{", then rated games" if c.get("ladder") else ""}.</span></div>'
           f'<a class="btn btn-gold btn-lg" href="/learn/{game}/path" data-path-cta>Start the {c["name"]} path</a></div>',
           f'  <div class="path-meter"><div class="lp-bar" aria-hidden="true"><span></span></div><span class="path-count muted">{total} lessons</span></div>',
           f'  <details class="path-all"><summary>See all {total} lessons</summary>']
    n = 0
    for u in c["units"]:
        items = []
        for l in u["lessons"]:
            n += 1
            items.append(f'      <li><a href="/learn/{game}/{l["slug"]}" data-lesson="{l["slug"]}"><span class="n">{n}</span>'
                         f'<span class="t">{htmllib.escape(l["title"])}</span></a></li>')
        out.append(f'  <div class="path-unit"><h3>{u["name"] if u["name"] == stages[u["stage"]] else stages[u["stage"]] + ": " + u["name"]}</h3><p>{u["blurb"]}</p>\n'
                   f'    <ol class="path-list">\n' + "\n".join(items) + "\n    </ol>\n  </div>")
    if c.get("ladder"):
        bots = []
        for b in c["ladder"]:
            n += 1
            bots.append(f'      <li><a href="{c["play"]}?bot={b["id"]}" data-bot="{b["id"]}"><span class="n">{n}</span>'
                        f'<span class="t">{b["name"]} · {b["rating"]}<small>{b["blurb"]}</small></span></a></li>')
        out.append('  <div class="path-unit"><h3>Practice ladder</h3><p>Beat each bot to climb. Every ladder game counts towards your BGS Rating, which starts at 800.</p>\n'
                   '    <ol class="path-list">\n' + "\n".join(bots) + "\n    </ol>\n  </div>")
    out.append("</details></section>")
    return "\n".join(out)


def lesson_pages():
    """One page per lesson: the interactive player, plus the lesson as text for readers and search engines."""
    made = []
    for game, c in COURSES.items():
        flat = course_lessons(game)
        for i, (u, l) in enumerate(flat):
            prev = flat[i - 1][1] if i else None
            nxt = flat[i + 1][1] if i + 1 < len(flat) else None
            num = u["lessons"].index(l) + 1
            read, faq = [], []
            for s in l["steps"]:
                if s["type"] == "choice":
                    faq.append(f'    <h3>{htmllib.escape(s["prompt"])}</h3>\n    <p>{htmllib.escape(s.get("explain") or s["options"][s["answer"]])}</p>')
                else:
                    read.append("    " + s["text"] + (f'\n    <p><em>Try it:</em> {htmllib.escape(s["prompt"])}</p>' if s.get("prompt") else ""))
            nav = []
            if prev:
                nav.append(f'<a class="btn btn-outline" href="/learn/{game}/{prev["slug"]}">← {htmllib.escape(prev["title"])}</a>')
            nav.append(f'<a class="btn btn-gold" href="/learn/{game}/{nxt["slug"]}">Next: {htmllib.escape(nxt["title"])} →</a>' if nxt
                       else f'<a class="btn btn-gold" href="{c["play"]}?bot={c["ladder"][0]["id"]}">Start the practice ladder →</a>' if c.get("ladder")
                       else f'<a class="btn btn-gold" href="{c["play"]}">Play {c["name"]} →</a>')
            body = f"""<article class="lesson-page">
  <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="/learn">Learn</a><span aria-hidden="true">/</span><a href="/learn/{game}">{c["name"]}</a><span aria-hidden="true">/</span><span aria-current="page">{htmllib.escape(u["name"])}</span></nav>
  <h1>{htmllib.escape(l["title"])}</h1>
  <p class="lede text-2">{htmllib.escape(l["summary"])} <span class="muted">{u["name"]} · lesson {num} of {len(u["lessons"])}.</span></p>
  <div id="lesson" data-course="{game}" data-lesson="{l["slug"]}"><noscript><p class="muted">The interactive board needs JavaScript. The lesson is written out below.</p></noscript></div>
  <details class="lesson-text" open>
  <summary>Read this lesson as text</summary>
  <section class="lesson-read page" aria-labelledby="read-h">
    <h2 id="read-h">The lesson in words</h2>
{chr(10).join(read)}
    <p>{l["wrap"]}</p>
  </section>
""" + (f"""  <section class="lesson-read page faq" aria-labelledby="faq-h">
    <h2 id="faq-h">Questions</h2>
{chr(10).join(faq)}
  </section>
""" if faq else "") + f"""  </details>
  <nav class="lesson-nav" aria-label="Lessons">{"".join(nav)}</nav>
  <p class="muted"><a href="/learn/{game}#path">See the whole {c["name"]} path</a> · <a href="{c["play"]}">Play {c["name"]} free</a></p>
</article>"""
            title = l["title"] + " | BoardGameSite"
            meta = {"_file": f"src/courses/{game}.json ({l['slug']})", "title": title, "description": l["summary"],
                    "path": f"/learn/{game}/{l['slug']}", "out": f"learn/{game}/{l['slug']}.html", "nav": "learn",
                    "script": "/assets/js/lesson.js", "kind": "lesson", "game": game, "lesson": l["slug"],
                    "h1": htmllib.escape(l["title"])}
            made.append((c["_path"], meta, body))
        # the app-style learning path for the game
        rows = "".join(f'<li><a href="/learn/{game}/{l["slug"]}">{htmllib.escape(l["title"])}</a></li>' for u, l in flat)
        body = f"""<div class="lpath" id="lpath" data-game="{game}">
  <h1 class="sr-only">{c["name"]} learning path</h1>
  <div class="lpath-bar"></div>
  <div class="lpath-intro">{video_html(game) if game in VIDEOS else ""}
    <p class="lpath-links"><a href="/learn/{game}">Rules and tips: the {c["name"]} guide</a><a href="{c["play"]}">Play {c["name"]}</a></p>
  </div>
  <div class="lpath-body"><noscript><ol>{rows}</ol></noscript></div>
</div>"""
        meta = {"_file": f"src/courses/{game}.json (path)", "title": f"Learn {c['name']}: Your Learning Path | BoardGameSite",
                "description": f"Your step-by-step {c['name']} learning path: rules, strategy and rated games.", "path": f"/learn/{game}/path",
                "out": f"learn/{game}/path.html", "nav": "learn", "script": "/assets/js/path.js", "robots": "noindex", "sitemap": "no",
                "game": game, "h1": f"{c['name']} learning path"}
        made.append((c["_path"], meta, body))
    return made


SOURCES = [(p, "en") for p in sorted((SRC / "pages").rglob("*.html"))]
for _l in I18N:
    SOURCES += [(p, _l) for p in sorted((SRC / "i18n" / _l / "pages").rglob("*.html"))]
# English path -> {lang: translated path}, read up front so links and cards can point at translations.
TRANSLATIONS, TRANSLATED_GAMES = {}, {l: set() for l in LANGS}
for _p, _l in SOURCES:
    if _l == "en":
        continue
    _m = dict(meta_re.match(x).groups() for x in _p.read_text(encoding="utf-8").splitlines()[:14] if meta_re.match(x))
    if "alt" not in _m:
        sys.exit(f"{_p}: translated pages need <!-- alt: /english/path -->")
    TRANSLATIONS.setdefault(_m["alt"], {"en": _m["alt"]})[_l] = _m["path"]
    if _m["alt"].startswith("/play/"):
        TRANSLATED_GAMES[_l].add(_m["alt"][6:])

pages = []
for page, lang in SOURCES:
    lines = page.read_text(encoding="utf-8").splitlines()
    meta = {"_file": str(page.relative_to(ROOT)), "lang": lang}
    while lines and meta_re.match(lines[0]):
        key, value = meta_re.match(lines[0]).groups()
        meta[key] = value
        lines.pop(0)
    missing = [k for k in ("title", "description", "path", "out") if k not in meta]
    if missing:
        sys.exit(f"{page.name}: missing {', '.join(missing)}")
    if meta.get("game") and meta["game"] not in GAMES:
        sys.exit(f"{page.name}: unknown game '{meta['game']}'")
    body = "\n".join(lines).strip()
    body = re.sub(r"\{\{related:([a-z0-9-]+)\}\}", lambda m: related_html(m.group(1), lang), body)
    body = re.sub(r"\{\{gamegrid:([a-z0-9-]+)\}\}", lambda m: gamegrid_html(m.group(1)), body)
    body = body.replace("{{cats}}", cats_html()).replace("{{shelves}}", shelves_html()).replace("{{gamecount}}", str(len(GAMES)))
    body = re.sub(r"\{\{video:([a-z0-9-]+)\}\}", lambda m: video_html(m.group(1)), body)
    body = re.sub(r"\{\{course:([a-z0-9-]+)\}\}", lambda m: course_html(m.group(1)), body)
    body = re.sub(r"\{\{cards:([a-z0-9,-]+)\}\}", lambda m: cards_html(m.group(1), lang), body)
    body = re.sub(r"\{\{articles(?::(\d+))?\}\}", lambda m: articles_html(int(m.group(1)) if m.group(1) else None), body)
    body = body.replace("{{learnpaths}}", learn_paths_html()).replace("{{learncats}}", learn_cats_html()).replace("{{learnshelves}}", learn_shelves_html())
    h1s = re.findall(r"<h1[^>]*>(.*?)</h1>", body, re.S)
    meta["h1"] = h1s[0] if h1s else meta["title"]
    if len(h1s) != 1:
        errors.append(f"{meta['_file']}: has {len(h1s)} <h1> headings (should be exactly 1)")
    pages.append((page, meta, body))
pages.extend(lesson_pages())

try:
    check = subprocess.run(["node", str(ROOT / "tools" / "check-courses.mjs")], cwd=ROOT, capture_output=True, text=True)
    print(check.stdout.strip())
    if check.returncode:
        sys.exit("Course check failed:\n" + check.stderr)
except FileNotFoundError:
    warnings.append("node not found: courses were not checked against the game engines")
(OUT / "assets" / "learn").mkdir(parents=True, exist_ok=True)
for game, c in COURSES.items():
    data = {k: v for k, v in c.items() if not k.startswith("_")}
    (OUT / "assets" / "learn" / f"{game}.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

minify_css()
titles, descriptions, sitemap, built_paths = {}, {}, [], set()
for page, meta, body in pages:
    image = meta.get("image") or (f"/assets/img/og/{meta['game']}.jpg" if meta.get("game") else DEFAULT_IMAGE)
    if not (OUT / image.lstrip("/")).exists():
        errors.append(f"{meta['_file']}: share image {image} not found (run python3 tools/make_share_images.py)")
    modified = last_changed(page)

    lang = meta.get("lang", "en")
    html = re.sub(r"\{\{t:([^}]+)\}\}", lambda m: T(lang, m.group(1)), layout)
    en_path = meta.get("alt", meta["path"])
    versions = TRANSLATIONS.get(en_path, {})
    html = html.replace("{{lang}}", lang).replace("{{oglocale}}", LANGS[lang]["locale"])
    alts = ""
    if len(versions) > 1 and "noindex" not in meta.get("robots", ""):
        alts = "".join(f'<link rel="alternate" hreflang="{l}" href="{url_for(p)}">\n' for l, p in sorted(versions.items()))
        alts += f'<link rel="alternate" hreflang="x-default" href="{url_for(versions["en"])}">'
    html = html.replace("{{hreflang}}", alts)
    switch = []
    for l, info in LANGS.items():
        target = versions.get(l) or info["home"]
        cur = ' aria-current="true"' if l == lang else ""
        switch.append(f'<a href="{target}" hreflang="{l}" lang="{l}"{cur}>{info["name"]}</a>')
    html = html.replace("{{langs}}", "".join(switch))
    if lang != "en":
        rt = I18N[lang].get("runtime", {})
        d = {"exact": dict(rt.get("common", {}).get("exact", {})), "patterns": list(rt.get("common", {}).get("patterns", []))}
        for scope in filter(None, [meta.get("game"), meta.get("i18n")]):
            d["exact"].update(rt.get(scope, {}).get("exact", {}))
            d["patterns"] = rt.get(scope, {}).get("patterns", []) + d["patterns"]
        payload = json.dumps(d, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
        html = html.replace("{{i18n}}", f'<script>window.BGS_I18N={payload}</script>\n<script src="/assets/js/i18n.js"></script>')
    else:
        html = html.replace("{{i18n}}", "")
    for item in NAV_ITEMS:
        html = html.replace("{{cur_%s}}" % item, 'aria-current="page"' if meta.get("nav") == item else "")
    script = meta.get("script")
    html = html.replace("{{scripts}}", f'<script type="module" src="{script}"></script>' if script else "")
    # Styles only some pages need live in their own files, after site.css: a game's own (named after its script,
    # assets/css/games/<script>.css) and the Learn pages' (learn.css)
    extra = []
    if script:
        own = "/assets/css/games/" + script.rsplit("/", 1)[-1].replace(".js", ".css")
        if (OUT / own.lstrip("/")).exists():
            extra.append(own)
    if meta.get("path", "").startswith("/learn") or meta.get("kind") == "lesson" or script in ("/assets/js/lesson.js", "/assets/js/learn-path.js", "/assets/js/path.js"):
        extra.append("/assets/css/learn.css")
    # pages load the minified copies (see minify_css)
    site_css = '<link rel="stylesheet" href="/assets/css/site.css">'
    html = html.replace(site_css, '<link rel="stylesheet" href="/assets/css/site.min.css">' + "".join(f'\n<link rel="stylesheet" href="{c[:-4]}.min.css">' for c in extra), 1)
    html = html.replace("{{preload}}", module_preloads(["/assets/js/site.js"] + ([script] if script else [])))
    robots = meta.get("robots", "max-image-preview:large")
    if meta.get("kind") == "category" and not in_cat(meta["cat"]):
        robots = "noindex"   # nothing to list yet
    html = html.replace("{{robots}}", robots)
    verify = ""
    if meta.get("verify"):
        name, code = meta["verify"].split("=", 1)
        verify = f'\n<meta name="{htmllib.escape(name, quote=True)}" content="{htmllib.escape(code, quote=True)}">'
    html = html.replace("{{verify}}", verify)
    html = html.replace("{{ogtype}}", "article" if meta.get("kind") in ("guide", "article", "lesson") else "website")
    html = html.replace("{{image}}", SITE + image)
    html = html.replace("{{imagealt}}", htmllib.escape(plain(meta["h1"]) + " on " + SITE_NAME, quote=True))
    html = html.replace("{{jsonld}}", structured_data(meta, body, image, modified))
    # Google shows the site name above each result, so a long title drops it to make room for the useful words
    title = meta["title"]
    if len(htmllib.unescape(title)) > 60:
        title = title.removesuffix(" | " + SITE_NAME)
    html = html.replace("{{title}}", title)
    html = html.replace("{{description}}", meta["description"])
    html = html.replace("{{path}}", "" if meta["path"] == "/" else meta["path"])
    html = html.replace("{{body}}", body)
    # the sound button shows its icon before the scripts arrive (sound.js swaps it if sound is off), so the
    # header isn't an empty box while the page loads
    html = re.sub(r'(<button[^>]*data-sound-toggle[^>]*>)</button>', r'\1' + SOUND_ICON + '</button>', html)
    if meta.get("kind") == "game":
        html = html.replace('<main class="content" id="main">', '<main class="content game-main" id="main">', 1)
        # the end-of-game picture stays hidden until the game ends: load it then, at the size it's shown
        html = html.replace('<img id="result-img" src="/assets/img/fox-trophy.webp"', '<img id="result-img" src="/assets/img/fox-trophy-sm.webp" loading="lazy"')
    html = re.sub(r" +>", ">", html)
    if lang != "en":
        # keep readers in their language wherever a translation exists
        def _swap(m):
            href = m.group(1)
            path, rest = re.match(r"([^#?]*)(.*)", href).groups()
            t = TRANSLATIONS.get(path or "/", {}).get(lang)
            return f'href="{t}{rest}"' if t else m.group(0)
        html = re.sub(r'href="(/[^"]*)"(?! hreflang)', _swap, html)
    if "{{" in html:
        errors.append(f"{meta['_file']}: unfilled placeholder {re.search(r'{{[^}]*}}', html).group(0)}")

    # SEO checks
    t, d = title, meta["description"]
    if "noindex" not in robots:
        if t in titles:
            errors.append(f"{meta['_file']}: same title as {titles[t]}")
        if d in descriptions:
            errors.append(f"{meta['_file']}: same description as {descriptions[d]}")
        titles[t], descriptions[d] = meta["_file"], meta["_file"]
        if len(htmllib.unescape(t)) > 65:
            warnings.append(f"{meta['_file']}: title is {len(htmllib.unescape(t))} characters; Google may cut it off after about 60")
        if not 40 <= len(d) <= 170:
            warnings.append(f"{meta['_file']}: description is {len(d)} characters; aim for 70–160")
    for tag in re.findall(r"<img\b[^>]*>", body):
        if not re.search(r'\salt="', tag):
            errors.append(f"{meta['_file']}: image without alt text: {tag[:80]}")

    target = OUT / meta["out"]
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(html, encoding="utf-8")
    built_paths.add(meta["path"])
    meta["_html"] = html
    if meta.get("sitemap") != "no" and "noindex" not in robots:
        sitemap.append((url_for(meta["path"]), modified, SITE + image if image != DEFAULT_IMAGE else None))
    print("built", target.relative_to(ROOT))

for slug in GAMES:
    if not (OUT / "assets" / "img" / "thumb" / f"{slug}.webp").exists():
        errors.append(f"games.py: {slug} has no thumbnail (run python3 tools/make_share_images.py)")

# Every internal link must point at a page or file that exists.
for page, meta, body in pages:
    for href in re.findall(r'href="(/[^"/][^"]*|/)"', meta["_html"]):
        path = href.split("#")[0].split("?")[0] or "/"
        if path in built_paths or (OUT / path.lstrip("/")).is_file():
            continue
        errors.append(f"{meta['_file']}: link to {href}, which doesn't exist")

(OUT / "sitemap.xml").write_text(
    '<?xml version="1.0" encoding="UTF-8"?>\n'
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n'
    + "".join(
        f"  <url><loc>{u}</loc><lastmod>{m}</lastmod>"
        + (f"<image:image><image:loc>{img}</image:loc></image:image>" if img else "")
        + "</url>\n"
        for u, m, img in sorted(sitemap, key=lambda x: (x[0] != SITE + "/", x[0]))
    )
    + "</urlset>\n",
    encoding="utf-8",
)
(OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {SITE}/sitemap.xml\n", encoding="utf-8")
print("built public/sitemap.xml, public/robots.txt")

errors += sorted(MISSING)
for w in warnings:
    print("warning:", w)
if errors:
    print("\nSEO check failed:", file=sys.stderr)
    for e in errors:
        print("  -", e, file=sys.stderr)
    sys.exit(1)
print(f"SEO check passed ({len(pages)} pages)")

# Do the pages agree with the games (levels, choices, lesson counts, in every language)?
sys.path.insert(0, str(ROOT / "tools"))
from check_content import check as check_content  # noqa: E402
conflicts, gaps = check_content()
if conflicts:
    print("\nContent check failed:", file=sys.stderr)
    for c in conflicts:
        print("  -", c, file=sys.stderr)
    sys.exit(1)
print(f"Content check passed ({len(gaps)} known gaps to do: python3 tools/check_content.py)")

# The game list for the browser (account page, syncing records). Generated: edit games.py instead.
games_js = [
    {"slug": s, "name": g["name"], "cat": g["cat"], "record": g["record"], "key": g["key"], **({"draws": False} if g.get("draws") is False else {})}
    for s, g in GAMES.items()
]
(OUT / "assets" / "js" / "games-data.js").write_text(
    "// Generated by build.py from games.py. Don't edit by hand.\n"
    "export const GAMES = " + json.dumps(games_js, ensure_ascii=False, indent=1) + ";\n",
    encoding="utf-8",
)

# A small outline of every course (each lesson's slug and title), so the home page can show "next lesson"
# without downloading a whole course's lesson data.
_outline = {}
for _f in sorted((OUT / "assets" / "learn").glob("*.json")):
    if _f.name == "outline.json":
        continue
    _c = json.loads(_f.read_text(encoding="utf-8"))
    if "units" in _c:
        _outline[_f.stem] = [[l["slug"], l.get("title", "")] for u in _c["units"] for l in u["lessons"]]
(OUT / "assets" / "learn" / "outline.json").write_text(json.dumps(_outline, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print("built public/assets/learn/outline.json")

# ---------- The site search: one list per language for assets/js/search.js, from the pages themselves ----------
def search_index(lang):
    conf = json.loads((SRC / "search.json").read_text(encoding="utf-8"))
    for slug in set(GAMES) ^ set(conf["also"]):
        errors.append(f"src/search.json: 'also' and games.py don't agree on {slug!r}")
    items = []

    def add(kind, path, title, line="", words="", game=None):
        here = TRANSLATIONS.get(path, {}).get(lang) if lang != "en" else path
        it = {"t": htmllib.unescape(title), "u": here or path, "k": kind}
        if line:
            it["d"] = htmllib.unescape(line)
        if words.strip():
            it["x"] = " ".join(dict.fromkeys(htmllib.unescape(words).split()))
        if game:
            it["g"] = game
        if not here:
            it["en"] = 1   # on a translated page: this one is in English
        items.append(it)

    def names(slug):   # everything the game is called, in this language and in English
        own = f'{gname(slug, lang)} {gname(slug, lang, "full")} ' if slug in TRANSLATED_GAMES[lang] and lang != "en" else ""
        own += conf["also_in"].get(lang, {}).get(slug, "") + " "
        return own + f'{GAMES[slug]["name"]} {GAMES[slug]["full"]} {conf["also"][slug]}'

    for slug, g in GAMES.items():
        mine = lang == "en" or slug in TRANSLATED_GAMES[lang]
        add("game", f"/play/{slug}", gname(slug, lang) if mine else g["name"], gname(slug, lang, "blurb") if mine else g["blurb"],
            f'{names(slug)} {" ".join(g["genre"])} {g["cat"]}', slug)
        if slug in COURSES:
            count = sum(len(u["lessons"]) for u in COURSES[slug]["units"])
            add("path", f"/learn/{slug}/path", f'{g["name"]} lessons', f"{count} short lessons, step by step", names(slug), slug)
        if slug in VIDEOS:
            v = VIDEOS[slug]
            add("video", f"/learn/{slug}#video", v["name"], v["description"], names(slug), slug)
    for _, m, _ in pages:
        if m.get("lang", "en") != "en":
            continue
        if m.get("kind") == "guide":
            add("guide", m["path"], plain(m["h1"]), GAMES[m["game"]]["tip"], names(m["game"]), m["game"])
        elif m.get("kind") == "category" and in_cat(m["cat"]):
            add("type", m["path"], plain(m["h1"]), ", ".join(g["name"] for _, g in in_cat(m["cat"])), m["cat"])
        elif m.get("kind") == "article":
            add("article", m["path"], plain(m["h1"]), m["description"])
        elif m.get("kind") == "lesson":
            add("lesson", m["path"], plain(m["h1"]), f'{GAMES[m["game"]]["name"]}: {m["description"]}', names(m["game"]), m["game"])
    for path, title, line, words in conf["pages"]:
        add("page", path, title, line, words)
    links = [i["u"] for i in items]
    pop = [TRANSLATIONS.get(f"/play/{g}", {}).get(lang) or f"/play/{g}" for g in conf["popular"]]
    for u in [u for u in links if u.split("#")[0] not in built_paths] + [p for p in pop if p not in links]:
        errors.append(f"search ({lang}): {u} is not a page")
    return {"ui": conf["ui"][lang], "pop": pop, "items": items}


(OUT / "assets" / "search").mkdir(exist_ok=True)
for _l in LANGS:
    (OUT / "assets" / "search" / f"{_l}.json").write_text(json.dumps(search_index(_l), ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
print("built public/assets/search")
