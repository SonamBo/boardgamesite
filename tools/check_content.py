"""Do the pages agree with the games? Run by build.py, so a conflict stops the build; or on its own:
    python3 tools/check_content.py

  - "three levels" / "four levels" (and the same in every language) matches the levels the game offers
  - a level the game offers is explained where the FAQ explains the levels
  - a translated page offers the same choices (opponent, side, level) as the English one
  - the lesson counts on the Teachers page match the courses
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGES = ROOT / "src" / "pages"
I18N = ROOT / "src" / "i18n"
# how each language says "<number> levels"
WORDS = {
    "en": r"\b(two|three|four|five) levels\b",
    "de": r"\b(zwei|drei|vier|fünf) Stufen\b",
    "es": r"\b(dos|tres|cuatro|cinco) niveles\b",
    "fr": r"\b(deux|trois|quatre|cinq) niveaux\b",
    "pt": r"\b(dois|três|quatro|cinco) níveis\b",
}
NUM = {w: n for ws, n in (("two zwei dos deux dois", 2), ("three drei tres trois três", 3),
                          ("four vier cuatro quatre quatro", 4), ("five fünf cinco cinq", 5)) for w in ws.split()}


# Known gaps in games that haven't had their audit yet: listed on every run, but they don't stop the build.
# Take a game off the list when it's fixed.
TODO = {"checkers", "russian-checkers", "brazilian-checkers", "four-in-a-row", "dots-and-boxes", "ludo", "go", "word-chain", "backgammon", "liars-dice"}


def choices(html):
    """The buttons that set the game up: {'level': [...], 'side': [...], 'opponent': [...]}"""
    return {k: sorted(set(re.findall(rf'<button[^>]*\bdata-{k}="([^"]+)"', html))) for k in ("level", "side", "opponent")}


def check():
    """(conflicts that stop the build, known gaps still to do)"""
    sys.path.insert(0, str(ROOT))
    import games
    table = next(v for v in vars(games).values() if isinstance(v, dict) and "chess" in v and "hex" in v)
    bad = []

    def levels_said(where, text, lang, have):
        for word in re.findall(WORDS[lang], text, re.I):
            if have and NUM[word.lower()] != have:
                bad.append(f"{where}: says “{word}” levels, but the game has {have}")

    for slug, g in table.items():
        page = PAGES / f"{slug}.html"
        if not page.exists():
            continue
        html = page.read_text(encoding="utf-8")
        ch = choices(html)
        n = len(ch["level"])
        levels_said(f"src/pages/{slug}.html", html, "en", n)
        levels_said(f"games.py, {slug}", g.get("card", "") + " " + g.get("blurb", ""), "en", n)
        faq = html[html.rfind('class="faq"'):] if 'class="faq"' in html else ""
        if re.search(r"\bEasy\b", faq) and re.search(r"\bHard\b", faq):
            for lv in ch["level"]:
                if not re.search(rf"\b{lv.capitalize()}\b", faq):
                    bad.append(f"src/pages/{slug}.html: the FAQ explains the levels but not {lv.capitalize()}")
        for lang in WORDS:
            if lang == "en":
                continue
            card = json.loads((I18N / f"{lang}.json").read_text(encoding="utf-8"))["games"].get(slug, {})
            levels_said(f"src/i18n/{lang}.json, {slug}", card.get("card", ""), lang, n)
            tr = I18N / lang / "pages" / f"{slug}.html"
            if not tr.exists():
                continue
            t = tr.read_text(encoding="utf-8")
            levels_said(f"src/i18n/{lang}/pages/{slug}.html", t, lang, n)
            for k, v in choices(t).items():
                if v != ch[k]:
                    bad.append(f"src/i18n/{lang}/pages/{slug}.html: offers {k} {v or 'none'}, the English page {ch[k] or 'none'}")

    teachers = (PAGES / "teachers.html").read_text(encoding="utf-8")
    for f in sorted((ROOT / "src" / "courses").glob("*.json")):
        c = json.loads(f.read_text(encoding="utf-8"))
        m = re.search(rf'href="/learn/{c["game"]}/path">[^<]*</a>\s*\((\d+)\)', teachers)
        have = sum(len(u["lessons"]) for u in c["units"])
        if m and int(m[1]) != have:
            bad.append(f"src/pages/teachers.html: {c['name']} ({m[1]}), but the course has {have} lessons")
    gap = lambda p: any(f"/{g}.html" in p for g in TODO) and ("offers side" in p or "offers level" in p or "the FAQ explains" in p)
    return [p for p in bad if not gap(p)], [p for p in bad if gap(p)]


if __name__ == "__main__":
    problems, todo = check()
    for p in todo:
        print("to do   ", p)
    for p in problems:
        print("CONFLICT", p)
    print(f"{len(problems)} conflict(s)" if problems else "Content check passed: the pages agree with the games")
    sys.exit(1 if problems else 0)
