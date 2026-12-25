#!/usr/bin/env python3
"""Draws each game's pictures:
  public/assets/img/og/<game>.jpg      1200×630 link preview (WhatsApp, X, Facebook, Slack, Discord, Google Discover)
  public/assets/img/thumb/<game>.webp  480×360 card picture on the home and category pages, for games that
                                       tests/thumbs.mjs doesn't photograph from the real board


Re-run after adding a game (add its art function and an entry in ART below) or changing the brand colours.
Run with game names to redraw only those:  python3 tools/make_share_images.py chess mancala

Needs Playwright with Chromium:  pip install playwright && playwright install chromium
Run:  python3 tools/make_share_images.py
"""
import io
import pathlib
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from games import GAMES  # noqa: E402

PUB = ROOT / "public"
OUT = PUB / "assets" / "img" / "og"
THUMBS = PUB / "assets" / "img" / "thumb"
GO_IMG = (PUB / "assets" / "img" / "go").as_uri()   # Go board and stone pictures, the same as the game page

GOLD, IVORY, MERLOT = "#CFAA62", "#EFE6D8", "#8A2443"


CROWN = '<svg viewBox="0 0 24 24"><path d="M3 18h18l-1.6-10.5-4.6 4.2L12 4.5 9.2 11.7 4.6 7.5z"/></svg>'


def ck_board(gold, black, kings=()):
    """The Checkers board as on the site; squares 0-63 from the top left. The same positions as tests/thumbs.mjs."""
    cells = []
    for i in range(64):
        side = "g" if i in gold else "d" if i in black else ""
        piece = f'<i class="pc {side}">{CROWN if i in kings else ""}</i>' if side else ""
        cells.append(f'<b class="{"d" if ((i >> 3) + (i & 7)) % 2 else "l"}">{piece}</b>')
    return f'<div class="grid8 ck">{"".join(cells)}</div>'


HEX_IMG = (PUB / "assets" / "img" / "hex").as_uri()
C4_IMG = (PUB / "assets" / "img" / "c4").as_uri()
IMG = (PUB / "assets" / "img").as_uri()


def checkers():
    # A mid-game position: a gold king, and a jump coming up.
    return ck_board({3, 40, 42, 46, 49, 51, 53, 58, 62}, {1, 7, 8, 12, 14, 17, 21, 26, 33}, {3})


def russian_checkers():
    # A flying gold king on the long diagonal.
    return ck_board({35, 44, 46, 51, 53, 56, 58, 60, 62}, {1, 3, 5, 7, 10, 12, 14, 19, 23, 24}, {35})


def brazilian_checkers():
    # The law of the majority: a gold man about to take three black pieces in one capture.
    return ck_board({42, 46, 51, 53, 56, 58, 60, 62}, {1, 3, 5, 7, 12, 14, 17, 19, 33})


def reversi():
    gold = {19, 27, 28, 29, 35, 36, 43, 20, 44, 37}
    ivory = {18, 26, 34, 42, 21, 30, 45, 52}
    cells = []
    for i in range(64):
        piece = '<i class="pc g"></i>' if i in gold else '<i class="pc d"></i>' if i in ivory else ""
        cells.append(f"<b>{piece}</b>")
    return f'<div class="grid8 rv">{"".join(cells)}</div>'


def four():
    # rows top to bottom, 7 columns; b = black, w = white (the same position as the game card, tests/thumbs.mjs)
    rows = [".......", ".......", "...w...", "..wbw..", ".wbbw.b", ".bwwb.b"]
    return '<div class="c4">' + "".join(f'<b class="{ch if ch != "." else ""}"></b>' for row in rows for ch in row) + "</div>"


def tic_tac_toe():
    X = '<svg viewBox="0 0 100 100"><path d="M24 24l52 52M76 24L24 76" fill="none" stroke="#E0832B" stroke-width="13" stroke-linecap="round"/></svg>'
    O = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="28" fill="none" stroke="#3A2418" stroke-width="13"/></svg>'
    grid = "XO.OX...X"
    cells = "".join(f'<b class="{"w" if i in (0, 4, 8) else ""} {ch.lower() if ch != "." else ""}">{X if ch == "X" else O if ch == "O" else ""}</b>' for i, ch in enumerate(grid))
    return f'<div class="ttt">{cells}</div>'


def solitaire():
    cards = [("A", "♠", False), ("K", "♥", True), ("Q", "♣", False), ("J", "♦", True), ("10", "♠", False)]
    out = []
    for n, (rank, suit, red) in enumerate(cards):
        rot = -16 + n * 8
        out.append(
            f'<div class="card {"red" if red else ""}" style="transform: rotate({rot}deg) translateY({abs(n - 2) * 14}px)">'
            f"<span>{rank}<br>{suit}</span><em>{suit}</em></div>"
        )
    return f'<div class="fan">{"".join(out)}</div>'


def sudoku():
    g = "53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79"
    cells = []
    for i, ch in enumerate(g):
        r, c = divmod(i, 9)
        cls = []
        if c in (2, 5):
            cls.append("er")
        if r in (2, 5):
            cls.append("eb")
        if i in (2, 12, 30):
            cls.append("mine")
        val = ch if ch != "." else ("4" if i == 2 else "7" if i == 12 else "9" if i == 30 else "")
        if i == 40:
            cls.append("sel")
        cells.append(f'<b class="{" ".join(cls)}">{val}</b>')
    return f'<div class="sdk">{"".join(cells)}</div>'


def mines():
    rows = [
        "1110001..",
        "1F21112..",
        "12F22F1..",
        "0123F21..",
        "001F21...",
        "00111....",
    ]
    cells = []
    for row in rows:
        for ch in row:
            if ch == ".":
                cells.append("<b></b>")
            elif ch == "F":
                cells.append('<b class="fl"><svg viewBox="0 0 24 24"><path d="M7 21V4"/><path d="M7 4h10l-2.5 4L17 12H7" fill="#5C1830"/></svg></b>')
            elif ch == "0":
                cells.append('<b class="o"></b>')
            else:
                cells.append(f'<b class="o n{ch}">{ch}</b>')
    return f'<div class="mn">{"".join(cells)}</div>'


def slide_merge():
    vals = [2, 0, 4, 2, 0, 8, 16, 4, 4, 32, 128, 8, 2, 256, 1024, 2048]
    cells = "".join(f'<b class="v{v}">{v or ""}</b>' for v in vals)
    return f'<div class="mg">{cells}</div>'


def sliding_tiles():
    order = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 12, 13, 14, 11, 15]
    return '<div class="st">' + "".join(f'<b class="{"gap" if v == 0 else "home" if v == i + 1 else ""}">{v or ""}</b>' for i, v in enumerate(order)) + "</div>"


def picture_logic():
    # the cat from public/assets/js/picture-logic-pictures.js
    pic = "#........#/##......##/##########/##########/#.######.#/#.######.#/##########/####..####/.########./..######..".replace("#", "1").split("/")
    cells = "".join(f'<b class="{"on" if v == "1" else ""}"></b>' for row in pic for v in row)
    return f'<div class="pl">{cells}</div>'


def tile_match():
    icons = ['<circle cx="12" cy="12" r="7"/>', '<path d="M12 2.5l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8 6.2 20l1.4-6.4-4.9-4.4 6.5-.7z"/>',
             '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>', '<path d="M12 20.5s-7.6-4.6-9.2-9C1.6 8 3.6 4.5 7 4.5c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.4 0 5.4 3.5 4.2 7-1.6 4.4-9.2 9-9.2 9z"/>',
             '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>', '<path d="M12 3c3.5 5 6.5 8.4 6.5 12A6.5 6.5 0 0 1 5.5 15C5.5 11.4 8.5 8 12 3z"/>']
    inks = ["#8A2443", "#8C6A24", "#2E5F5A"]
    tiles = []
    spots = [(0, 0, 0), (1, 0, 0), (2, 0, 0), (3, 0, 0), (0, 1, 0), (1, 1, 0), (2, 1, 0), (3, 1, 0), (0, 2, 0), (1, 2, 0), (2, 2, 0), (3, 2, 0),
             (0.5, 0.5, 1), (1.5, 0.5, 1), (2.5, 0.5, 1), (0.5, 1.5, 1), (1.5, 1.5, 1), (2.5, 1.5, 1), (1, 1, 2), (2, 1, 2)]
    for k, (x, y, z) in enumerate(spots):
        ic = icons[3] if k in (18, 19) else icons[k % len(icons)]  # the selected pair matches
        ink = inks[0] if k in (18, 19) else inks[k % 3]
        sel = " sel" if k in (18, 19) else ""
        tiles.append(f'<i class="t{sel}" style="left:{x * 92 - z * 8}px;top:{y * 116 - z * 8}px;z-index:{z * 10 + k}"><svg viewBox="0 0 24 24" fill="{ink}">{ic}</svg></i>')
    return f'<div class="tm">{"".join(tiles)}</div>'


def peg_solitaire():
    # a game under way: white pegs (c) can jump, black ones (p) can't, as on the page
    rows = ["  ppp  ", "  p..  ", "pcp..pc", "p.pcppp", "pppccpp", "  ppp  ", "  ppp  "]
    cell = {" ": "<b></b>", ".": '<b class="h"><i></i></b>', "p": '<b class="h"><i class="p"></i></b>', "c": '<b class="h"><i class="c"></i></b>'}
    return f'<div class="pg">{"".join(cell[ch] for row in rows for ch in row)}</div>'


def light_switch():
    on = {1, 5, 6, 7, 11, 13, 17, 18, 19, 23}
    return '<div class="ls">' + "".join(f'<b class="{"on" if i in on else ""}"></b>' for i in range(25)) + "</div>"


def box_pusher():
    rows = ["#######", "#  .  #", "# $$  #", "#.@ $.#", "#  *  #", "#######"]
    out = []
    for row in rows:
        for ch in row:
            cls = {"#": "w", " ": "f", ".": "f g", "$": "f b", "*": "f g b h", "@": "f p"}[ch]
            out.append(f'<b class="{cls}"></b>')
    return f'<div class="bx">{"".join(out)}</div>'


def tower_of_hanoi():
    def peg(discs):
        d = "".join(f'<i style="width:{40 + w * 14}%" class="{"m" if w % 2 else ""}"></i>' for w in discs)   # a disc's colour goes with its size
        return f'<div class="peg"><div class="stk">{d}</div></div>'
    return f'<div class="hn">{peg([4, 3])}{peg([1])}{peg([2])}</div>'


def _tiles(word, cls="", hi=()):
    return "".join(f'<b class="{cls}{" h" if i in hi else ""}">{ch}</b>' for i, ch in enumerate(word))


def word_guess():
    rows = [("crane", "00022"), ("stone", "20222"), ("shone", "22222")]
    out = []
    for w, m in rows:
        out.append('<div class="wgr">' + "".join(f'<b class="m{k}">{ch}</b>' for ch, k in zip(w, m)) + "</div>")
    out.append('<div class="wgr">' + "<b></b>" * 5 + "</div>")
    return f'<div class="wgb">{"".join(out)}</div>'


def letter_hive():
    letters = ["t", "r", "i", "b", "y", "l", "e"]
    pos = [(0, 0), (0, -1.04), (0.9, -0.52), (0.9, 0.52), (0, 1.04), (-0.9, 0.52), (-0.9, -0.52)]
    hexes = "".join(f'<b class="{"c" if k == 0 else ""}" style="transform:translate({x * 120}px,{y * 120}px)">{ch}</b>' for k, (ch, (x, y)) in enumerate(zip(letters, pos)))
    return f'<div class="hive">{hexes}</div>'


def word_grid():
    g = "stal" "redo" "ning" "quep"
    cells = "".join(f'<b class="{"h" if i in (4, 5, 6, 7) else ""}">{("qu" if ch == "q" else ch)}</b>' for i, ch in enumerate(g))
    return f'<div class="wgd">{cells}</div>'


def word_search():
    rows = ["zebratk", "oaplion", "mkoalae", "otterxg", "hpandaw", "sharkpi"]
    cells = "".join(f"<b>{ch}</b>" for r in rows for ch in r)
    return f'<div class="wsa"><div class="wsg">{cells}</div><i style="left:16px;top:16px;width:252px"></i><i style="left:172px;top:68px;width:200px"></i><i style="left:16px;top:172px;width:252px;background:rgba(95,163,154,.55)"></i></div>'


def letter_tiles():
    board = [
        "......",
        ".play.",
        "..u...",
        ".quiz.",
        "..c...",
        "..k...",
    ]
    vals = {"p": 3, "l": 1, "a": 1, "y": 4, "u": 2, "q": 10, "i": 1, "z": 10, "c": 3, "k": 5}
    cells = []
    for r, row in enumerate(board):
        for c, ch in enumerate(row):
            if ch == ".":
                bon = {(0, 0): "tw", (0, 5): "dl", (2, 4): "dw", (5, 0): "dl", (5, 5): "tw", (4, 4): "tl"}.get((r, c), "")
                cells.append(f'<b class="e {bon}"></b>')
            else:
                cells.append(f'<b class="t">{ch}<small>{vals[ch]}</small></b>')
    return f'<div class="ltb">{"".join(cells)}</div>'


def hangman():
    return ('<div class="hgm"><svg viewBox="0 0 200 220" width="300" height="330"><path d="M20 210h120M50 210V20h90v24" fill="none" stroke="#A57B4F" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'
            '<g fill="none" stroke="#EFE6D8" stroke-width="6" stroke-linecap="round"><circle cx="140" cy="62" r="18"/><path d="M140 80v58M140 96l-26 22M140 96l26 22"/></g></svg>'
            '<div class="slots">' + "".join(f"<b>{ch}</b>" for ch in "ga_d_n") + "</div></div>")


def cryptogram():
    pairs = [("t", "x"), ("h", "q"), ("e", "m"), (" ", " "), ("p", "b"), ("e", "m"), ("n", "z")]
    cells = "".join('<i class="sp"></i>' if p == " " else f'<b><span>{p if k < 3 else ""}</span><small>{c}</small></b>' for k, (p, c) in enumerate(pairs))
    return f'<div class="cgm">{cells}</div>'


def word_ladder():
    rows = [("cold", -1), ("cord", 2), ("card", 1), ("ward", 0), ("warm", 3)]
    out = "".join('<div class="lr">' + "".join(f'<b class="{"h" if i == k else ""}">{ch}</b>' for i, ch in enumerate(w)) + "</div>" for w, k in rows)
    return f'<div class="lad">{out}</div>'


def unscramble():
    return ('<div class="uns"><div class="row">' + _tiles("rbiad") + '</div><div class="arrow">↓</div><div class="row ans">' + _tiles("braid") + "</div></div>")


def word_chain():
    words = [("apple", "p1"), ("eagle", "p2"), ("elephant", "p1"), ("tiger", "p2")]
    return '<div class="chn">' + "".join(f'<b class="{c}">{w[:-1]}<u>{w[-1]}</u></b>' for w, c in words) + "</div>"


def _die(v, cls=""):
    pips = {1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]}[v]
    return f'<b class="dd {cls}">' + "".join(f'<i class="{"on" if k in pips else ""}"></i>' for k in range(9)) + "</b>"


def five_dice():
    return '<div class="dset">' + "".join(_die(v, "lift" if k in (0, 2, 4) else "") for k, v in enumerate([6, 6, 6, 6, 5])) + '</div>'


def backgammon():
    pts = "".join(f'<i class="tri {"a" if k % 2 else "b"} {"up" if k >= 6 else ""}" style="left:{(k % 6) * 56 + 14}px"></i>' for k in range(12))
    ck = ""
    for (x, n, top, cls) in [(14, 5, True, "g"), (182, 3, True, "w"), (14, 5, False, "w"), (294, 2, False, "g"), (238, 3, False, "g")]:
        for k in range(n):
            ck += f'<u class="{cls}" style="left:{x + 4}px;{"top" if top else "bottom"}:{10 + k * 46}px"></u>'
    return f'<div class="bgb">{pts}{ck}<div class="dpair">{_die(6)}{_die(3)}</div></div>'


def ludo():
    return ('<div class="lud"><i class="q r"></i><i class="q g"></i><i class="q y"></i><i class="q b"></i>'
            '<i class="ctr"></i><u class="t r" style="left:60px;top:60px"></u><u class="t g" style="left:300px;top:60px"></u>'
            '<u class="t y" style="left:300px;top:300px"></u><u class="t b" style="left:60px;top:300px"></u></div>')


def hot_dice():
    return '<div class="dset six">' + "".join(_die(v, "lift" if v in (1, 5) else "") for v in [1, 5, 3, 1, 6, 2]) + '</div>'


def snakes_and_ladders():
    cells = "".join(f'<b class="{"d" if (r + c) % 2 else ""}"></b>' for r in range(6) for c in range(6))
    return ('<div class="snl">' + cells + '<svg viewBox="0 0 360 360"><g stroke="#8B5E34" stroke-width="8" stroke-linecap="round"><line x1="70" y1="320" x2="160" y2="110"/><line x1="100" y1="330" x2="190" y2="120"/>'
            + "".join(f'<line x1="{70 + 90 * t + 2}" y1="{320 - 210 * t}" x2="{100 + 90 * t - 2}" y2="{330 - 210 * t}" stroke-width="6"/>' for t in [0.15, 0.3, 0.45, 0.6, 0.75, 0.9])
            + '</g><path d="M300 60 C 200 120, 330 200, 240 300" fill="none" stroke="#8A2443" stroke-width="22" stroke-linecap="round"/><path d="M300 60 C 200 120, 330 200, 240 300" fill="none" stroke="#CFAA62" stroke-width="5" stroke-dasharray="10 14" stroke-linecap="round"/>'
            '<circle cx="300" cy="60" r="18" fill="#8A2443"/><circle cx="294" cy="55" r="3.5" fill="#fff"/><circle cx="307" cy="55" r="3.5" fill="#fff"/></svg></div>')


def liars_dice():
    return ('<div class="liar"><div class="cup"></div><div class="dset">' + "".join(_die(v) for v in [5, 5, 1, 3, 5]) + '</div><p class="bidtag">Five 5s?</p></div>')


def dice_poker():
    return '<div class="dset poker">' + "".join(_die(v, "lift") for v in [4, 4, 4, 2, 2]) + '<p class="bidtag">Full house</p></div>'


def shut_the_box():
    t = "".join(f'<b class="{"shut" if n in (1, 3, 7, 9) else ""}">{"" if n in (1, 3, 7, 9) else n}</b>' for n in range(1, 10))
    return f'<div class="stb"><div class="tiles">{t}</div><div class="dpair">{_die(4)}{_die(2)}</div></div>'


def pig():
    return f'<div class="pigart">{_die(6, "big")}<p class="bidtag">+6 this turn</p></div>'


def ship_captain_crew():
    return ('<div class="dset scc">' + "".join(_die(v, "lift") for v in [6, 5, 4]) + "".join(_die(v) for v in [6, 5]) + '<p class="bidtag">Cargo 11</p></div>')


def _card(r, s, cls="", style=""):
    red = s in (1, 2)
    sym = '<svg viewBox="0 0 24 24"><use href="#s%d"/></svg>' % s
    return f'<b class="cd {"red" if red else ""} {cls}" style="{style}"><i>{r}</i>{sym}</b>'


_SUITS = ('<svg width="0" height="0" style="position:absolute"><symbol id="s0" viewBox="0 0 24 24"><path d="M12 2C9 6 3 9.5 3 14a4.5 4.5 0 0 0 7.6 3.2c-.3 1.9-1 3.3-2.6 4.8h8c-1.6-1.5-2.3-2.9-2.6-4.8A4.5 4.5 0 0 0 21 14c0-4.5-6-8-9-12z"/></symbol>'
          '<symbol id="s1" viewBox="0 0 24 24"><path d="M12 21.5s-7.6-4.8-9.7-9.4C.7 8.5 2.7 4 6.7 4c2.3 0 3.8 1.3 5.3 3.2C13.5 5.3 15 4 17.3 4c4 0 6 4.5 4.4 8.1-2.1 4.6-9.7 9.4-9.7 9.4z"/></symbol>'
          '<symbol id="s2" viewBox="0 0 24 24"><path d="M12 1.5l8.5 10.5L12 22.5 3.5 12z"/></symbol>'
          '<symbol id="s3" viewBox="0 0 24 24"><path d="M12 2.5a4.3 4.3 0 0 0-3.7 6.5A4.3 4.3 0 1 0 10.6 16c-.3 2.3-1.1 4-2.8 5.5h8.4c-1.7-1.5-2.5-3.2-2.8-5.5a4.3 4.3 0 1 0 2.3-7A4.3 4.3 0 0 0 12 2.5z"/></symbol></svg>')


def _cols(cols, dy=36, w=92):
    out = ""
    for i, col in enumerate(cols):
        for k, (r, s) in enumerate(col):
            out += _card(r, s, "back" if r == "" else "", f"left:{i * (w + 10)}px;top:{k * dy}px")
    return out


def freecell():
    cols = [[("K", 0), ("Q", 1), ("J", 3)], [("9", 2), ("8", 0), ("7", 1)], [("5", 3), ("4", 2)], [("A", 1)]]
    return f'<div class="cdt">{_SUITS}{_cols(cols)}</div>'


def spider():
    cols = [[("", 0), ("", 0), ("10", 0), ("9", 0)], [("", 0), ("K", 1), ("Q", 1)], [("", 0), ("", 0), ("", 0), ("6", 0)], [("", 0), ("8", 1), ("7", 1)]]
    return f'<div class="cdt">{_SUITS}{_cols(cols, dy=30)}</div>'


def hearts():
    fan = [("Q", 0), ("A", 1), ("K", 1), ("10", 1), ("5", 1)]
    return '<div class="cdt fan">' + _SUITS + "".join(_card(r, s, "", f"left:{k * 62}px;transform:rotate({(k - 2) * 8}deg)") for k, (r, s) in enumerate(fan)) + "</div>"


def spades():
    fan = [("A", 0), ("K", 0), ("Q", 0), ("J", 0), ("10", 0)]
    return '<div class="cdt fan">' + _SUITS + "".join(_card(r, s, "", f"left:{k * 62}px;transform:rotate({(k - 2) * 8}deg)") for k, (r, s) in enumerate(fan)) + "</div>"


def gin_rummy():
    row = [("7", 0), ("7", 1), ("7", 3), ("4", 2), ("5", 2), ("6", 2)]
    return '<div class="cdt row">' + _SUITS + "".join(_card(r, s, "meld", f"left:{k * 70 + (24 if k > 2 else 0)}px") for k, (r, s) in enumerate(row)) + "</div>"


def crazy_eights():
    return '<div class="cdt c8">' + _SUITS + _card("8", 0, "", "left:120px;top:10px;transform:rotate(-8deg)") + _card("8", 1, "", "left:190px;top:4px;transform:rotate(6deg)") + _card("", 0, "back", "left:0;top:20px") + "</div>"


def tripeaks():
    out = ""
    for p, x in enumerate([60, 220, 380]):
        out += _card("", 0, "back", f"left:{x}px;top:0")
    for k, (r, s) in enumerate([("6", 1), ("7", 0), ("8", 2), ("9", 3), ("10", 1), ("J", 0)]):
        out += _card(r, s, "", f"left:{k * 80}px;top:64px")
    return '<div class="cdt peaks">' + _SUITS + out + "</div>"


def pyramid():
    out = ""
    cards = [[("K", 0)], [("6", 1), ("7", 3)], [("4", 2), ("9", 0), ("Q", 1)]]
    for r, row in enumerate(cards):
        for i, (rk, s) in enumerate(row):
            out += _card(rk, s, "lift" if (rk, s) in (("6", 1), ("7", 3)) else "", f"left:{(1 - r / 2 + i) * 96 + 40}px;top:{r * 64}px")
    return '<div class="cdt pyr">' + _SUITS + out + "</div>"


def golf():
    cols = [[("4", 0), ("J", 1), ("5", 3)], [("Q", 2), ("2", 0), ("6", 1)], [("9", 3), ("K", 0), ("7", 2)], [("3", 1), ("8", 0), ("8", 2)]]
    return f'<div class="cdt">{_SUITS}{_cols(cols, dy=40)}</div>'


_PZ = {
    "r": '<path d="M11 8h4v3h3V8h4v3h3V8h4v6l-3 2v12l3 3H11l3-3V16l-3-2z"/><path d="M9 34h22v3H9z"/>',
    "b": '<path d="M20 5c-5 4-8 9-8 13 0 4 3 6 8 6s8-2 8-6c0-4-3-9-8-13z"/><path d="M15 25h10l2 6H13z"/><circle cx="20" cy="4.5" r="2"/><path d="M9 34h22v3H9z"/>',
    "k": '<path d="M18.5 3h3v4h4v3h-4v4h-3v-4h-4V7h4z"/><path d="M12 16c3-2 13-2 16 0l-2 15H14z"/><path d="M9 34h22v3H9z"/>',
    "q": '<path d="M9 13l4 11 3-12 4 11 4-11 3 12 4-11-2 18H11z"/><circle cx="9" cy="12" r="2"/><circle cx="16" cy="10.5" r="2"/><circle cx="24" cy="10.5" r="2"/><circle cx="31" cy="12" r="2"/><circle cx="20" cy="9" r="2"/><path d="M9 34h22v3H9z"/>',
    "n": '<path d="M13 31c0-6 3-9 6-12-2 0-5 1-7 3l-2-3c3-5 6-9 6-12l2 2c5 0 11 4 12 13l1 9z"/><path d="M9 34h22v3H9z"/>',
    "p": '<circle cx="20" cy="12" r="5"/><path d="M15.5 17h9l2.5 13h-14z"/><path d="M9 34h22v3H9z"/>',
}


def chess():
    # Scholar's mate, on the real board: the queen on f7 has just given checkmate
    rows = ["r.bqkb.r", "pppp.Qpp", "..n..n..", "....p...", "..B.P...", "........", "PPPP.PPP", "RNB.K.NR"]
    cells = ""
    for r, row in enumerate(rows):
        for c, ch in enumerate(row):
            inner = ""
            if ch != ".":
                fill, stroke, w = ("#FFFFFF", "#1A1A1A", 1.9) if ch.isupper() else ("#1C1C1C", "#F4EBDC", 1.1)
                inner = f'<svg viewBox="0 0 40 40" fill="{fill}" stroke="{stroke}" stroke-width="{w}">{_PZ[ch.lower()]}</svg>'
            cells += f'<b class="{"d" if (r + c) % 2 else ""}{" x" if (r, c) == (1, 5) else ""}">{inner}</b>'
    return f'<div class="chb">{cells}</div>'


def go():
    # The game page's 9×9 board picture, with the stones on its points
    stones = {(1, 2): "b", (2, 2): "w", (2, 3): "b", (3, 2): "b", (2, 1): "b", (3, 3): "w", (4, 3): "w", (3, 4): "w", (1, 3): "w", (4, 2): "b"}
    cells = "".join(f'<b class="{stones.get((r - 2, c - 2), "")}"></b>' for r in range(9) for c in range(9))
    return f'<div class="gob">{cells}</div>'


def mancala():
    # 48 seeds, as in every game
    pit = lambda n: '<b>' + "".join("<i></i>" for _ in range(n)) + "</b>"
    tops, bots, stores = [4, 5, 0, 6, 1, 3], [2, 4, 0, 1, 5, 0], (8, 9)
    assert sum(tops) + sum(bots) + sum(stores) == 48
    top, bot = ("".join(pit(n) for n in row) for row in (tops, bots))
    return f'<div class="mcb"><u class="st">{"<i></i>" * stores[0]}</u><div class="rows"><div>{top}</div><div>{bot}</div></div><u class="st">{"<i></i>" * stores[1]}</u></div>'


def five_in_a_row():
    # the real 15x15 board; black has five on the diagonal
    black, white = {(5, 5), (6, 6), (7, 7), (8, 8), (9, 9)}, {(5, 6), (6, 5), (7, 6), (8, 7), (5, 8)}
    at = lambda k: 26 + k * 28
    out = "".join(f'<path d="M{at(k)} 26V418M26 {at(k)}H418" stroke="#4A2A12" stroke-width="1.2"/>' for k in range(15))
    out += "".join(f'<circle cx="{at(c)}" cy="{at(r)}" r="3.4" fill="#4A2A12"/>' for r, c in ((3, 3), (3, 11), (11, 3), (11, 11)))
    for pts, kind in ((black, "black"), (white, "white")):
        out += "".join(f'<image href="{GO_IMG}/stone-{kind}.webp" x="{at(c) - 14}" y="{at(r) - 14}" width="28" height="28"/>' for r, c in pts)
    return f'<div class="gmb"><svg viewBox="0 0 444 444">{out}</svg></div>'


def nine_mens_morris():
    # the board of the site (morris-board.js), with the same game as the card (tests/thumbs.mjs)
    xy = [[0,0],[3,0],[6,0],[1,1],[3,1],[5,1],[2,2],[3,2],[4,2],[0,3],[1,3],[2,3],[4,3],[5,3],[6,3],[2,4],[3,4],[4,4],[1,5],[3,5],[5,5],[0,6],[3,6],[6,6]]
    pieces = "120112211020100001020200"
    out = ""
    for (x, y), v in zip(xy, pieces):
        out += f'<circle cx="{x}" cy="{y}" r=".1" fill="#4A2A12"/>'
        if v != "0":
            out += (f'<circle cx="{x}" cy="{y}" r=".365" fill="{"#1A1A1A" if v == "1" else "#5B4632"}"/>'
                    f'<image href="{GO_IMG}/stone-{"black" if v == "1" else "white"}.webp" x="{x - .38}" y="{y - .38}" width=".76" height=".76"/>')
    return ('<svg class="nmb" viewBox="-0.72 -0.72 7.44 7.44"><g fill="none" stroke="#4A2A12" stroke-width=".055"><rect x="0" y="0" width="6" height="6"/><rect x="1" y="1" width="4" height="4"/>'
            '<rect x="2" y="2" width="2" height="2"/><path d="M3 0V2M3 4V6M0 3H2M4 3H6"/></g>' + out + '</svg>')


def dots_and_boxes():
    # the board of the site (dots-board.js): walnut lines, and a stone in each box won
    g, o = 70, 20
    on = [("h", 0, 0), ("h", 0, 1), ("v", 0, 0), ("v", 0, 1), ("h", 1, 0), ("v", 0, 2), ("h", 1, 1), ("h", 2, 2), ("v", 1, 3), ("v", 1, 2), ("h", 1, 2), ("v", 2, 1), ("h", 3, 0)]
    line = lambda t, r, c, a: f'<line x1="{c * g + o}" y1="{r * g + o}" x2="{(c + (t == "h")) * g + o}" y2="{(r + (t == "v")) * g + o}" {a}/>'
    out = "".join(line(t, r, c, 'stroke="#4A2A12" stroke-opacity=".3" stroke-width="1.5"') for t in "hv" for r in range(4 if t == "h" else 3) for c in range(3 if t == "h" else 4))
    for r, c, who in ((0, 0, "black"), (0, 1, "black"), (1, 2, "white")):
        x, y = c * g + o, r * g + o
        out += (f'<rect x="{x}" y="{y}" width="{g}" height="{g}" fill="{"#4A2A12" if who == "black" else "#FFF3DC"}" fill-opacity="{.42 if who == "black" else .62}"/>'
                f'<image href="{GO_IMG}/stone-{who}.webp" x="{x + 14}" y="{y + 14}" width="42" height="42"/>')
    out += "".join(line(t, r, c, 'stroke="#4A2A12" stroke-width="6" stroke-linecap="round"') for t, r, c in on)
    out += "".join(f'<circle cx="{c * g + o}" cy="{r * g + o}" r="6.5" fill="#2A1509"/>' for r in range(4) for c in range(4))
    return f'<svg class="dbb" viewBox="0 0 250 250">{out}</svg>'


def hex():
    # the real 7x7 board with its four edges: black has joined the top and bottom
    import math
    n, w, h = 7, 44, 38.1
    black = {(0, 4), (1, 3), (2, 3), (3, 2), (4, 2), (5, 1), (6, 1)}
    white = {(1, 5), (2, 1), (3, 3), (3, 4), (4, 0), (5, 3)}
    x0, y0 = 62, 58
    out = ""
    for r in range(n):
        for c in range(n):
            x, y = x0 + (c + r / 2) * w, y0 + r * h
            pts = " ".join(f"{x + 25.4 * math.cos(math.pi / 6 + k * math.pi / 3):.1f},{y + 25.4 * math.sin(math.pi / 6 + k * math.pi / 3):.1f}" for k in range(6))
            fill = "#1A1A1A" if (r, c) in black else "#FFFFFF" if (r, c) in white else "#D9A15E"
            out += f'<polygon points="{pts}" fill="{fill}" stroke="#4A2A12" stroke-width="2"/>'
    bar = lambda x1, y1, x2, y2, col, rim: f'<path d="M{x1:.0f} {y1:.0f}L{x2:.0f} {y2:.0f}" stroke="{rim}" stroke-width="11" stroke-linecap="round"/><path d="M{x1:.0f} {y1:.0f}L{x2:.0f} {y2:.0f}" stroke="{col}" stroke-width="8" stroke-linecap="round"/>'
    bx, by, wide = (n - 1) / 2 * w, (n - 1) * h, (n - 1) * w
    out += bar(x0 - 10, y0 - 34, x0 + wide + 10, y0 - 34, "#1A1A1A", "#F3E3C8") + bar(x0 + bx - 10, y0 + by + 34, x0 + bx + wide + 10, y0 + by + 34, "#1A1A1A", "#F3E3C8")
    out += bar(x0 - 34, y0 - 8, x0 + bx - 34, y0 + by - 0, "#FFFFFF", "#FFFFFF") + bar(x0 + wide + 34, y0, x0 + bx + wide + 34, y0 + by + 8, "#FFFFFF", "#FFFFFF")
    return f'<svg class="hxb" viewBox="0 0 520 345"><rect x="3" y="3" width="514" height="339" rx="12" fill="#5A3018" stroke="#3A1E0D" stroke-width="5"/>{out}</svg>'


# Each game's tagline (on the share image) and art.
ART = {
    "solitaire": ("Classic Klondike.", solitaire),
    "checkers": ("Jump. Crown. Win.", checkers),
    "russian-checkers": ("Kings that fly.", russian_checkers),
    "brazilian-checkers": ("Take the biggest capture.", brazilian_checkers),
    "reversi": ("Flip the board.", reversi),
    "four-in-a-row": ("Line up four.", four),
    "tic-tac-toe": ("Three in a row.", tic_tac_toe),
    "sudoku": ("One to nine.", sudoku),
    "mines": ("Clear the field.", mines),
    "slide-merge": ("Reach 2048.", slide_merge),
    "sliding-tiles": ("Back in order.", sliding_tiles),
    "picture-logic": ("Reveal the picture.", picture_logic),
    "tile-match": ("Match the pairs.", tile_match),
    "peg-solitaire": ("Leave just one.", peg_solitaire),
    "light-switch": ("Lights out.", light_switch),
    "box-pusher": ("Push, never pull.", box_pusher),
    "tower-of-hanoi": ("Move the tower.", tower_of_hanoi),
    "word-guess": ("Six guesses.", word_guess),
    "letter-hive": ("Seven letters.", letter_hive),
    "word-grid": ("Link the letters.", word_grid),
    "word-search": ("Find them all.", word_search),
    "letter-tiles": ("Build the board.", letter_tiles),
    "hangman": ("Guess the word.", hangman),
    "cryptogram": ("Crack the code.", cryptogram),
    "word-ladder": ("One letter at a time.", word_ladder),
    "unscramble": ("Sort the letters.", unscramble),
    "word-chain": ("Keep it going.", word_chain),
    "five-dice": ("Fill the scorecard.", five_dice),
    "backgammon": ("Race them home.", backgammon),
    "ludo": ("Four counters home.", ludo),
    "hot-dice": ("Push your luck.", hot_dice),
    "snakes-and-ladders": ("Up and down.", snakes_and_ladders),
    "liars-dice": ("Call the bluff.", liars_dice),
    "dice-poker": ("Best hand wins.", dice_poker),
    "shut-the-box": ("Shut all nine.", shut_the_box),
    "pig": ("Know when to stop.", pig),
    "ship-captain-crew": ("Six, five, four.", ship_captain_crew),
    "freecell": ("Every card face up.", freecell),
    "spider": ("King down to Ace.", spider),
    "hearts": ("Dodge the Queen.", hearts),
    "spades": ("Spades are trumps.", spades),
    "gin-rummy": ("Knock or go gin.", gin_rummy),
    "crazy-eights": ("Eights are wild.", crazy_eights),
    "tripeaks": ("Clear the peaks.", tripeaks),
    "pyramid": ("Make thirteen.", pyramid),
    "golf": ("Low score wins.", golf),
    "chess": ("Checkmate the king.", chess),
    "go": ("Surround and capture.", go),
    "mancala": ("Sow and capture.", mancala),
    "five-in-a-row": ("Five in a line.", five_in_a_row),
    "nine-mens-morris": ("Make a mill.", nine_mens_morris),
    "dots-and-boxes": ("Close the box.", dots_and_boxes),
    "hex": ("Join your sides.", hex),
}

IMG_URI = (PUB / "assets" / "img").as_uri()   # board and piece pictures, the same as the game pages

CSS = f"""
@font-face {{ font-family: 'Nunito'; src: url('{(PUB / "assets/fonts/nunito-latin.woff2").as_uri()}') format('woff2'); font-weight: 200 1000; }}
@font-face {{ font-family: 'Fredoka'; src: url('{(PUB / "assets/fonts/fredoka-latin.woff2").as_uri()}') format('woff2'); font-weight: 300 700; }}
* {{ box-sizing: border-box; margin: 0; }}
body {{ width: 1200px; height: 630px; overflow: hidden; background: #110D0E; color: #F5EFE7; font-family: 'Nunito', sans-serif; }}
.wrap {{ position: relative; width: 1200px; height: 630px; display: flex; }}
.left {{ width: 560px; padding: 70px 0 0 72px; display: flex; flex-direction: column; }}
.brand {{ display: flex; align-items: center; gap: 22px; }}
.brand img {{ width: 84px; height: 84px; border-radius: 18px; }}
.brand span {{ font-family: 'Fredoka', serif; font-size: 46px; }}
h1 {{ font-family: 'Fredoka', serif; font-weight: 400; font-size: 100px; line-height: 1; margin-top: 92px; letter-spacing: -0.01em; }}
h1.long {{ font-size: 84px; }}
.tag {{ font-family: 'Fredoka', serif; font-size: 60px; line-height: 1.05; color: {GOLD}; margin-top: 8px; }}
.sub {{ font-size: 27px; color: #C6BBB3; margin-top: 30px; }}
.url {{ font-size: 19px; letter-spacing: .06em; color: {GOLD}; position: absolute; left: 75px; bottom: 74px; }}
.right {{ position: absolute; right: 0; top: 0; width: 640px; height: 630px; display: grid; place-items: center;
  background: radial-gradient(120% 90% at 70% 40%, #5C1830 0%, #3D0F1F 45%, #1A0D11 80%, #110D0E 100%); }}
.right::before {{ content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, #110D0E 0%, rgba(17,13,14,0) 22%); }}
.grid8 {{ display: grid; grid-template-columns: repeat(8, 52px); grid-template-rows: repeat(8, 52px); padding: 14px; border-radius: 14px;
  background: #17110F; box-shadow: 0 30px 60px rgba(0,0,0,.55), 0 0 0 1px #2E2528; transform: rotate(-4deg); margin-left: 40px; }}
.grid8 b {{ display: grid; place-items: center; }}
.ck b.l {{ background: #EFE6D8; }} .ck b.d {{ background: #946642; }}
/* the pieces and crowns of the Checkers board on the site */
.ck .pc.g {{ background: radial-gradient(circle at 50% 42%, #E6C88A 0 46%, #CFAA62 47% 100%); box-shadow: inset 0 -4px 0 #97793A, 0 0 0 2px #2B1C0E, 0 4px 6px rgba(0,0,0,.35); }}
.ck .pc.d {{ background: radial-gradient(circle at 50% 42%, #343434 0 46%, #1E1E1E 47% 100%); box-shadow: inset 0 -4px 0 #0A0A0A, 0 0 0 2px #EFE6D8, 0 4px 6px rgba(0,0,0,.35); }}
.ck .pc svg {{ width: 56%; height: 56%; fill: #3A2406; }} .ck .pc.d svg {{ fill: #E6C88A; }}
.rv {{ gap: 2px; background: #4A2A12; grid-template-columns: repeat(8, 51px); grid-template-rows: repeat(8, 51px); }}
.rv b {{ background: #D9A15E; }}
.rv .pc.g {{ background: radial-gradient(circle at 38% 32%, #6A6A6A, #1C1C1C 55%, #050505); box-shadow: 0 3px 4px rgba(42,22,6,.5); }}
.rv .pc.d {{ background: radial-gradient(circle at 40% 35%, #FFFFFF, #E3DBCE 85%); box-shadow: 0 0 0 1.5px #5B4632, 0 3px 4px rgba(42,22,6,.5); }}
.pc {{ width: 76%; height: 76%; border-radius: 50%; display: grid; place-items: center; font-style: normal; font-size: 22px; color: #2A1D0A; }}
.pc.g {{ background: radial-gradient(circle at 35% 30%, #E6C88A, {GOLD} 55%, #97793A); box-shadow: 0 3px 0 #6E5626, 0 6px 10px rgba(0,0,0,.4); }}
.pc.d {{ background: radial-gradient(circle at 35% 30%, #4C544E, #262A27 60%, #141614); box-shadow: 0 0 0 2px #4C544E inset, 0 3px 0 #0B0C0B, 0 6px 10px rgba(0,0,0,.5); }}
.pc.v {{ background: radial-gradient(circle at 35% 30%, #FFFFFF, {IVORY} 55%, #BFB3A2); box-shadow: 0 3px 0 #8C8273, 0 6px 10px rgba(0,0,0,.4); }}
.pc.k::after {{ content: ""; width: 52%; height: 52%; border-radius: 50%; border: 3px solid #6E5626; }}
.ttt {{ display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(3, 1fr); width: 404px; height: 404px; box-sizing: border-box; gap: 8.1%; padding: 44.8px 47.9px 47.4px 44.3px; border-radius: 5.1%; background: url("{IMG_URI}/tic-tac-toe/tray.webp") center / 100% 100% no-repeat; }}
.ttt b {{ background: url("{IMG_URI}/tic-tac-toe/tile.webp") center / 100% 100% no-repeat; border-radius: 7.9%; }}
.ttt b.w {{ box-shadow: 0 0 0 4px #E0A23B, 0 0 16px rgba(224,162,59,.75); }}
.ttt b.x {{ background-image: url("{IMG_URI}/tic-tac-toe/tile-x.webp"); }} .ttt b.o {{ background-image: url("{IMG_URI}/tic-tac-toe/tile-o.webp"); }}
.ttt svg {{ display: none; }}
/* the Four in a Row board of the site */
.c4 {{ display: grid; grid-template-columns: repeat(7, 62px); grid-template-rows: repeat(6, 62px); gap: 6px; padding: 14px; margin-left: 70px; border-radius: 12px;
  background: url("{HEX_IMG}/pine.webp") center / 100% 100% #D29A5A; box-shadow: 0 0 0 2px #4C230D, 0 0 0 12px #7B4A29, 0 0 0 13px #60371B, 0 30px 60px rgba(0,0,0,.45); }}
.c4 b {{ background: url("{C4_IMG}/hole.svg") center / 100% no-repeat; }}
.c4 b.b {{ background: url("{C4_IMG}/black.svg") center / 100% no-repeat, url("{C4_IMG}/hole.svg") center / 100% no-repeat; }}
.c4 b.w {{ background: url("{C4_IMG}/white.svg") center / 100% no-repeat, url("{C4_IMG}/hole.svg") center / 100% no-repeat; }}
.fan {{ position: relative; width: 470px; height: 380px; margin-left: 80px; }}
.card {{ position: absolute; left: calc(50% - 95px); top: 40px; width: 190px; height: 266px; border-radius: 16px; background: #FBF8F3;
  color: #110D0E; box-shadow: 0 20px 40px rgba(0,0,0,.5); transform-origin: 50% 140%; padding: 14px 16px; }}
.card span {{ display: block; font-weight: 700; font-size: 30px; line-height: 1; text-align: center; width: 30px; }}
.card em {{ position: absolute; inset: 0; display: grid; place-items: center; font-style: normal; font-size: 110px; }}
.card.red {{ color: {MERLOT}; }}

.sdk {{ display: grid; grid-template-columns: repeat(9, 50px); grid-template-rows: repeat(9, 50px); gap: 1px; padding: 4px; background: #45383C;
  border-radius: 12px; box-shadow: 0 0 0 4px {MERLOT}, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.sdk b {{ background: #1F191B; display: grid; place-items: center; font: 700 26px 'Nunito'; color: #F5EFE7; }}
.sdk b.er {{ margin-right: 3px; }} .sdk b.eb {{ margin-bottom: 3px; }}
.sdk b.mine {{ font: 400 34px 'Fredoka'; color: #E3C37F; }}
.sdk b.sel {{ background: {MERLOT}; }}
.mn {{ display: grid; grid-template-columns: repeat(9, 54px); grid-template-rows: repeat(6, 54px); gap: 3px; padding: 8px; border-radius: 14px;
  background: #6B4024; box-shadow: 0 0 0 5px #6B4024, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.mn b {{ border-radius: 6px; background: linear-gradient(180deg, #E9BC80, #DBA25C); box-shadow: inset 0 -4px 0 #B97F3E; display: grid; place-items: center; font: 700 28px 'Nunito'; }}
.mn b.o {{ background: #FFFBF3; box-shadow: none; }}
.mn b svg {{ width: 70%; height: 70%; fill: none; stroke: #4F1428; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }}
.mn .n1 {{ color: #1D4F91; }} .mn .n2 {{ color: #1E7436; }} .mn .n3 {{ color: #C0281C; }}
.mg {{ display: grid; grid-template-columns: repeat(4, 96px); grid-template-rows: repeat(4, 96px); gap: 12px; padding: 12px; border-radius: 18px;
  background: #3D0F1F; box-shadow: 0 0 0 6px #17110F, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.mg b {{ border-radius: 10px; background: #2C0A16; display: grid; place-items: center; font: 700 38px 'Nunito'; color: #3A2A2E; }}
.mg .v2 {{ background: {IVORY}; }} .mg .v4 {{ background: #E6D3B3; }} .mg .v8 {{ background: #D9A273; color: #3A2418; }}
.mg .v16 {{ background: #D08A63; color: #2A1508; }} .mg .v32 {{ background: #B85C4F; color: #FFF8EE; }}
.mg .v128 {{ background: {GOLD}; color: #2A1D0A; font-size: 32px; }} .mg .v256 {{ background: #E6C88A; color: #2A1D0A; font-size: 32px; }}
.mg .v1024 {{ background: #F27C35; color: #2A1306; font-size: 26px; }} .mg .v2048 {{ background: #EE6B1F; color: #2A1306; font-size: 26px; box-shadow: 0 0 0 3px {GOLD}, 0 0 24px rgba(207,170,98,.5); }}
.st {{ display: grid; grid-template-columns: repeat(4, 100px); grid-template-rows: repeat(4, 100px); gap: 6px; padding: 10px; border-radius: 18px;
  background: #2C0A16; box-shadow: 0 0 0 8px #17110F, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.st b {{ border-radius: 12px; background: linear-gradient(180deg, #F7F0E4, {IVORY}); box-shadow: inset 0 -6px 0 #CDBFA8; display: grid; place-items: center;
  font: 400 52px 'Fredoka'; color: #4A2A14; }}
.st b.home {{ background: linear-gradient(180deg, #EDC67E, #E2B565); box-shadow: inset 0 -6px 0 #B9883A; }}
.st b.gap {{ background: transparent; box-shadow: none; }}
.pl {{ display: grid; grid-template-columns: repeat(10, 42px); grid-template-rows: repeat(10, 42px); gap: 2px; padding: 4px; background: #C9BBA6; border-radius: 10px;
  box-shadow: 0 0 0 6px {MERLOT}, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.pl b {{ background: {IVORY}; }} .pl b.on {{ background: #6B2A17; }}
.tm {{ position: relative; width: 470px; height: 380px; margin-left: 60px; margin-top: 40px; }}
.tm .t {{ position: absolute; width: 86px; height: 110px; border-radius: 10px; background: linear-gradient(160deg, #FFFBF3, #EFE4D2);
  box-shadow: 2px 2px 0 #D6C8B0, 4px 4px 0 #C4B496, 6px 6px 0 #A8977A, 8px 10px 14px rgba(0,0,0,.5); display: grid; place-items: center; }}
.tm .t svg {{ width: 62%; height: 62%; }}
.tm .t.sel {{ background: linear-gradient(160deg, #FFF3D3, #E6C88A); box-shadow: 2px 2px 0 #D6C8B0, 4px 4px 0 #C4B496, 6px 6px 0 #A8977A, 0 0 0 4px {GOLD}, 8px 10px 14px rgba(0,0,0,.5); }}
.pg {{ display: grid; grid-template-columns: repeat(7, 58px); grid-template-rows: repeat(7, 58px); gap: 2px; padding: 38px; border-radius: 50%; margin-left: 30px;
  background: url("{HEX_IMG}/pine.webp") center / cover #D29A5A; box-shadow: 0 0 0 2px #4C230D, 0 0 0 12px #7B4A29, 0 0 0 13px #60371B, 0 30px 60px rgba(0,0,0,.45); }}
.pg b {{ display: grid; place-items: center; }}
.pg b.h {{ background: url("{C4_IMG}/hole.svg") center / 100% no-repeat; }}
.pg b.h i {{ width: 100%; height: 100%; }}
.pg b.h i.p {{ background: url("{C4_IMG}/black.svg") center / 100% no-repeat; }}
.pg b.h i.c {{ background: url("{C4_IMG}/white.svg") center / 100% no-repeat; }}
.ls {{ display: grid; grid-template-columns: repeat(5, 76px); grid-template-rows: repeat(5, 76px); gap: 12px; padding: 18px; border-radius: 20px; transform: rotate(-3deg); margin-left: 40px;
  background: url("{HEX_IMG}/pine.webp") center / cover #D29A5A; box-shadow: 0 0 0 9px #5A2F16, 0 30px 60px rgba(0,0,0,.45); }}
.ls b {{ border-radius: 22%; background: radial-gradient(circle at 50% 60%, #2B2422, #1A1514 55%, #0D0A09); box-shadow: inset 0 5px 7px rgba(0,0,0,.85), 0 0 0 2px #7A4324; }}
.ls b.on {{ background: radial-gradient(circle at 50% 42%, #FFFFFF, #FFFBEA 34%, #FFE9A6 70%, #F7C452); box-shadow: inset 0 -5px 0 #D99A2B, 0 0 0 2px #7A4324, 0 0 18px rgba(255,226,140,.85); }}
.bx {{ display: grid; grid-template-columns: repeat(7, 62px); grid-template-rows: repeat(6, 62px); transform: rotate(-3deg); margin-left: 40px; filter: drop-shadow(0 30px 40px rgba(0,0,0,.55)); }}
.bx b {{ position: relative; }}
.bx .w {{ background: #4A2A13; }}
.bx .w::before {{ content: ""; position: absolute; inset: 0 3px 3px 0; border-radius: 4px; background: linear-gradient(180deg, #683E21, #7D4E2C 34%); box-shadow: inset 0 1px 0 rgba(255,240,215,.18); }}
.bx .f {{ background: #EADBC0; box-shadow: inset 0 0 0 .5px rgba(90,56,32,.35); }}
.bx .g::after {{ content: ""; position: absolute; inset: 22%; border-radius: 50%; border: 4px solid {MERLOT}; background: radial-gradient(circle, {MERLOT} 0 28%, transparent 32%); }}
.bx .b::before {{ content: ""; position: absolute; inset: 7%; border-radius: 12%; background: linear-gradient(160deg, #D9964E, #B26F2C); box-shadow: inset 0 0 0 4px #74421A, 0 4px 6px rgba(0,0,0,.35); z-index: 1; }}
.bx .b::after {{ content: ""; position: absolute; inset: 29%; border: 3px solid #74421A; border-radius: 4px; background: none; z-index: 2; }}
.bx .h::before {{ background: linear-gradient(160deg, #4E9B74, #2F7355); box-shadow: inset 0 0 0 4px #1B4A36, 0 4px 6px rgba(0,0,0,.35); }}
.bx .h::after {{ inset: 26%; border: 0; border-radius: 0; background: #FFFFFF; clip-path: polygon(14% 52%, 0 66%, 40% 100%, 100% 22%, 86% 8%, 38% 70%); }}
.bx .p::before {{ content: ""; position: absolute; inset: 0; background: url("{IMG}/fox-face-laugh.webp") center / contain no-repeat; }}
.hn {{ display: grid; grid-template-columns: repeat(3, 160px); gap: 10px; height: 300px; padding: 24px 16px 0; border-radius: 20px; margin-left: 50px;
  background: radial-gradient(ellipse at 50% 20%, #5C1830, #3D0F1F 85%); box-shadow: 0 0 0 6px #17110F, 0 30px 60px rgba(0,0,0,.55); }}
.hn .peg {{ position: relative; display: flex; align-items: flex-end; justify-content: center; }}
.hn .peg::before {{ content: ""; position: absolute; bottom: 0; left: 50%; width: 12px; height: 88%; transform: translateX(-50%); border-radius: 6px 6px 0 0; background: linear-gradient(90deg, #6B4A2E, #A57B4F, #6B4A2E); }}
.hn .peg::after {{ content: ""; position: absolute; bottom: 0; left: 4%; right: 4%; height: 14px; border-radius: 6px 6px 0 0; background: linear-gradient(#A57B4F, #6B4A2E); }}
.hn .stk {{ position: relative; z-index: 1; width: 100%; display: flex; flex-direction: column-reverse; align-items: center; gap: 3px; padding-bottom: 14px; }}
.hn .stk i {{ display: block; height: 28px; border-radius: 999px; background: linear-gradient(180deg, #E6C88A, {GOLD} 60%, #97793A); }}
.hn .stk i.m {{ background: linear-gradient(180deg, #B0405F, #EE6B1F 60%, #B84E0E); }}   /* the orange discs on the page */

.wgb {{ display: flex; flex-direction: column; gap: 10px; margin-left: 40px; transform: rotate(-3deg); }}
.wgr {{ display: flex; gap: 10px; }}
.wgr b {{ width: 76px; height: 76px; border-radius: 10px; border: 3px solid #45383C; display: grid; place-items: center; font: 700 40px 'Nunito'; text-transform: uppercase; color: #F5EFE7; }}
.wgr b.m0 {{ background: #292124; border-color: #292124; color: #C6BBB3; }} .wgr b.m1 {{ background: {MERLOT}; border-color: {MERLOT}; }} .wgr b.m2 {{ background: {GOLD}; border-color: {GOLD}; color: #2A1D0A; }}
.hive {{ position: relative; width: 420px; height: 400px; margin-left: 40px; }}
.hive b {{ position: absolute; left: calc(50% - 69px); top: calc(50% - 60px); width: 138px; height: 120px; clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
  background: linear-gradient(180deg, #F7F0E4, {IVORY}); color: {MERLOT}; display: grid; place-items: center; font: 700 50px 'Nunito'; text-transform: uppercase; }}
.hive b.c {{ background: linear-gradient(180deg, #E6C88A, {GOLD}); color: #2A1D0A; }}
.wgd {{ display: grid; grid-template-columns: repeat(4, 96px); gap: 12px; transform: rotate(-3deg); margin-left: 40px; }}
.wgd b {{ height: 96px; border-radius: 16px; background: linear-gradient(180deg, #F7F0E4, {IVORY}); box-shadow: inset 0 -6px 0 #CDBFA8, 0 8px 14px rgba(0,0,0,.4);
  display: grid; place-items: center; font: 700 48px 'Nunito'; color: {MERLOT}; text-transform: capitalize; }}
.wgd b.h {{ background: linear-gradient(180deg, #E6C88A, {GOLD}); color: #2A1D0A; box-shadow: inset 0 -6px 0 #97793A, 0 8px 14px rgba(0,0,0,.4); }}
.wsa {{ position: relative; margin-left: 40px; transform: rotate(-3deg); }}
.wsg {{ display: grid; grid-template-columns: repeat(7, 52px); grid-auto-rows: 52px; padding: 12px; border-radius: 14px; background: {IVORY}; box-shadow: 0 0 0 6px {MERLOT}, 0 30px 60px rgba(0,0,0,.55); }}
.wsg b {{ display: grid; place-items: center; font: 700 30px 'Nunito'; text-transform: uppercase; color: #2A1D20; }}
.wsa i {{ position: absolute; height: 44px; border-radius: 22px; background: rgba(207,170,98,.55); }}
.ltb {{ display: grid; grid-template-columns: repeat(6, 70px); grid-auto-rows: 70px; gap: 4px; padding: 10px; border-radius: 14px; background: #2C0A16; box-shadow: 0 0 0 6px #17110F, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.ltb b {{ border-radius: 6px; position: relative; }}
.ltb .e {{ background: #4F1428; }} .ltb .dl {{ background: #4B6C8A; }} .ltb .tl {{ background: #2F4E73; }} .ltb .dw {{ background: #B0405F; }} .ltb .tw {{ background: #C8742F; }}
.ltb .t {{ background: linear-gradient(180deg, #FBF3E2, #EBDDC2); box-shadow: inset 0 -4px 0 #CDBFA8; display: grid; place-items: center; font: 700 38px 'Nunito'; text-transform: uppercase; color: #2A1D20; }}
.ltb .t small {{ position: absolute; right: 6px; bottom: 4px; font-size: 14px; }}
.hgm {{ display: flex; flex-direction: column; align-items: center; gap: 10px; margin-left: 40px; }}
.hgm .slots {{ display: flex; gap: 10px; }}
.hgm .slots b {{ width: 52px; height: 60px; border-bottom: 5px solid {GOLD}; display: grid; place-items: center; font: 700 40px 'Nunito'; text-transform: uppercase; color: #F5EFE7; }}
.cgm {{ display: flex; gap: 8px; padding: 34px 30px; border-radius: 16px; background: {IVORY}; box-shadow: 0 0 0 6px {MERLOT}, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.cgm b {{ width: 56px; display: flex; flex-direction: column; align-items: center; gap: 6px; }}
.cgm b span {{ width: 100%; height: 66px; border-bottom: 4px solid #8E7E6C; display: grid; place-items: center; font: 700 44px 'Nunito'; text-transform: uppercase; color: {MERLOT}; }}
.cgm b small {{ font: 700 22px 'Nunito'; text-transform: uppercase; color: #6E6158; }}
.cgm i.sp {{ width: 26px; }}
.lad {{ display: flex; flex-direction: column; gap: 10px; align-items: center; margin-left: 40px; }}
.lad .lr {{ display: flex; gap: 10px; }}
.lad b {{ width: 66px; height: 66px; border-radius: 10px; background: linear-gradient(180deg, #F7F0E4, {IVORY}); box-shadow: inset 0 -5px 0 #CDBFA8; display: grid; place-items: center; font: 700 36px 'Nunito'; text-transform: uppercase; color: #3D0F1F; }}
.lad b.h {{ background: linear-gradient(180deg, #E6C88A, {GOLD}); color: #2A1D0A; box-shadow: inset 0 -5px 0 #97793A; }}
.uns {{ display: flex; flex-direction: column; align-items: center; gap: 18px; margin-left: 40px; }}
.uns .row {{ display: flex; gap: 12px; }}
.uns .row b {{ width: 80px; height: 80px; border-radius: 12px; background: linear-gradient(180deg, #F7F0E4, {IVORY}); box-shadow: inset 0 -6px 0 #CDBFA8, 0 8px 14px rgba(0,0,0,.4); display: grid; place-items: center; font: 700 44px 'Nunito'; text-transform: uppercase; color: {MERLOT}; }}
.uns .row:first-child b:nth-child(odd) {{ transform: rotate(-7deg) translateY(6px); }} .uns .row:first-child b:nth-child(even) {{ transform: rotate(6deg); }}
.uns .ans b {{ background: linear-gradient(180deg, #E6C88A, {GOLD}); color: #2A1D0A; box-shadow: inset 0 -6px 0 #97793A, 0 8px 14px rgba(0,0,0,.4); }}
.uns .arrow {{ font-size: 46px; color: {GOLD}; }}
.chn {{ display: flex; flex-direction: column; gap: 14px; width: 440px; margin-left: 40px; }}
.chn b {{ padding: 14px 24px; border-radius: 22px; font: 700 36px 'Nunito'; text-transform: uppercase; letter-spacing: .04em; }}
.chn b.p1 {{ align-self: flex-start; background: {GOLD}; color: #2A1D0A; border-bottom-left-radius: 6px; }}
.chn b.p2 {{ align-self: flex-end; background: {IVORY}; color: #3D0F1F; border-bottom-right-radius: 6px; }}
.chn u {{ text-underline-offset: 6px; }}

.dd {{ display: inline-grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(3, 1fr); width: 96px; height: 96px; padding: 14px; border-radius: 22px;
  background: radial-gradient(circle at 35% 28%, #E6C88A, {GOLD} 60%, #97793A); box-shadow: inset 0 -7px 0 rgba(0,0,0,.18), 0 12px 20px rgba(0,0,0,.45); }}
.dd i {{ width: 72%; aspect-ratio: 1; margin: auto; border-radius: 50%; }} .dd i.on {{ background: #2A1D0A; }}
.dd.lift {{ transform: translateY(-14px); box-shadow: 0 0 0 4px {IVORY}, 0 16px 24px rgba(0,0,0,.5); }}
.dd.big {{ width: 200px; height: 200px; padding: 30px; border-radius: 44px; }}
.dset {{ display: flex; gap: 16px; align-items: center; flex-wrap: wrap; justify-content: center; width: 560px; margin-left: 30px; }}
.dset.six {{ width: 400px; }}
.bidtag {{ width: 100%; text-align: center; font: 400 54px 'Fredoka'; color: #E6C88A; margin-top: 14px; }}
.bgb {{ position: relative; width: 352px; height: 300px; background: #3D0F1F; border: 14px solid #17110F; border-radius: 12px; margin-left: 40px; box-shadow: 0 30px 60px rgba(0,0,0,.55); }}
.bgb .tri {{ position: absolute; top: 0; width: 0; height: 0; border-left: 24px solid transparent; border-right: 24px solid transparent; border-top: 130px solid #E4D4B8; }}
.bgb .tri.b {{ border-top-color: #8E2C48; }}
.bgb .tri.up {{ top: auto; bottom: 0; border-top: 0; border-bottom: 130px solid #8E2C48; }} .bgb .tri.up.b {{ border-bottom-color: #E4D4B8; }}
.bgb u {{ position: absolute; width: 40px; height: 40px; border-radius: 50%; box-shadow: inset 0 0 0 5px rgba(0,0,0,.2), 0 3px 4px rgba(0,0,0,.5); }}
.bgb u.g {{ background: {GOLD}; }} .bgb u.w {{ background: #F4ECDE; }}
.bgb .dpair {{ position: absolute; right: -60px; top: 100px; display: flex; flex-direction: column; gap: 10px; }}
.bgb .dd {{ width: 70px; height: 70px; padding: 10px; border-radius: 16px; }}
.lud {{ position: relative; width: 400px; height: 400px; background: #F7F0E4; border-radius: 16px; box-shadow: 0 0 0 8px #17110F, 0 30px 60px rgba(0,0,0,.55); overflow: hidden; margin-left: 30px; }}
.lud .q {{ position: absolute; width: 160px; height: 160px; }}
.lud .q.r {{ left: 0; top: 0; background: #B0405F; }} .lud .q.g {{ right: 0; top: 0; background: #4E9A8F; }}
.lud .q.y {{ right: 0; bottom: 0; background: #CFAA62; }} .lud .q.b {{ left: 0; bottom: 0; background: #5B83B5; }}
.lud .ctr {{ position: absolute; left: 160px; top: 160px; width: 80px; height: 80px; background: conic-gradient(#4E9A8F 0 25%, #CFAA62 0 50%, #5B83B5 0 75%, #B0405F 0); transform: rotate(45deg) scale(.72); }}
.lud .t {{ position: absolute; width: 40px; height: 40px; border-radius: 50%; border: 6px solid #F7F0E4; box-shadow: 0 4px 6px rgba(0,0,0,.4); }}
.lud .t.r {{ background: #B0405F; }} .lud .t.g {{ background: #4E9A8F; }} .lud .t.y {{ background: #CFAA62; }} .lud .t.b {{ background: #5B83B5; }}
.snl {{ position: relative; display: grid; grid-template-columns: repeat(6, 60px); width: 360px; border-radius: 12px; overflow: hidden; box-shadow: 0 0 0 8px #17110F, 0 30px 60px rgba(0,0,0,.55); margin-left: 40px; }}
.snl b {{ height: 60px; background: #EFE6D8; }} .snl b.d {{ background: #E2D2BA; }}
.snl svg {{ position: absolute; inset: 0; width: 360px; height: 360px; }}
.liar {{ display: flex; flex-direction: column; align-items: center; gap: 10px; margin-left: 30px; }}
.liar .cup {{ width: 170px; height: 130px; background: linear-gradient(90deg, #5E3A22, #8B5E34 50%, #5E3A22); clip-path: polygon(14% 0, 86% 0, 100% 100%, 0 100%); border-radius: 8px; }}
.liar .dset {{ width: 560px; margin: 0; }}
.liar .dd {{ width: 84px; height: 84px; padding: 12px; }}
.stb {{ display: flex; flex-direction: column; align-items: center; gap: 30px; margin-left: 30px; }}
.stb .tiles {{ display: flex; gap: 8px; padding: 16px; border-radius: 12px; background: linear-gradient(#6B4A2E, #4A3220); box-shadow: 0 20px 40px rgba(0,0,0,.5); }}
.stb .tiles b {{ width: 46px; height: 86px; border-radius: 6px; background: linear-gradient(#FBF3E2, #E4D4B8); display: grid; place-items: center; font: 400 40px 'Fredoka'; color: {MERLOT}; box-shadow: inset 0 -5px 0 #C7B596; }}
.stb .tiles b.shut {{ background: #3A2818; box-shadow: none; height: 86px; transform: scaleY(.25) translateY(130px); }}
.stb .dpair {{ display: flex; gap: 18px; }}
.pigart {{ display: flex; flex-direction: column; align-items: center; margin-left: 30px; }}

.cdt {{ position: relative; width: 420px; height: 300px; margin-left: 50px; zoom: 1.35; }}
.cd {{ position: absolute; width: 92px; height: 128px; border-radius: 10px; background: #FBF8EF; border: 1px solid #CFC6AE; box-shadow: 0 6px 12px rgba(0,0,0,.4); color: #1C1F1D; }}
.cd.red {{ color: #C23B22; }}
.cd i {{ position: absolute; left: 8px; top: 4px; font: 700 26px 'Nunito'; font-style: normal; }}
.cd svg {{ position: absolute; left: 50%; top: 56%; width: 46px; height: 46px; transform: translate(-50%, -50%); fill: currentColor; }}
.cd.back {{ background: repeating-linear-gradient(45deg, {MERLOT} 0 8px, #5E1530 8px 16px); border: 4px solid #F3EBD6; }}
.cd.back i, .cd.back svg {{ display: none; }}
.cd.meld {{ box-shadow: inset 0 -6px 0 {GOLD}, 0 6px 12px rgba(0,0,0,.4); }}
.cd.lift {{ box-shadow: 0 0 0 4px {GOLD}, 0 10px 16px rgba(0,0,0,.45); }}
.cdt.fan {{ height: 220px; margin-top: 60px; }}
.cdt.row {{ height: 160px; margin-top: 80px; }}
.cdt.c8 {{ height: 170px; margin-top: 60px; }}
.cdt.peaks {{ height: 200px; margin-top: 60px; }}
.cdt.pyr {{ height: 260px; margin-top: 30px; }}

.chb {{ zoom: 1.2; display: grid; grid-template-columns: repeat(8, 47px); border-radius: 4px; overflow: hidden; background: url("{IMG_URI}/hex/pine.webp") center / 100% 100% #D9A15E; box-shadow: 0 0 0 10px #17110F, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.chb b {{ height: 47px; background: rgba(255,236,205,.5); display: grid; place-items: center; }} .chb b.d {{ background: rgba(110,62,32,.78); }}
.chb b.x {{ box-shadow: inset 0 0 0 3px #E8590C; }}
.chb svg {{ width: 43px; height: 43px; stroke-linejoin: round; }}
.gob {{ display: grid; grid-template-columns: repeat(9, 1fr); width: 420px; aspect-ratio: 1; box-sizing: border-box; padding: 7.143%; border-radius: 3.6%; background: url("{GO_IMG}/board.webp") center / 100% 100% no-repeat; box-shadow: 0 0 0 6px #17110F, 0 30px 60px rgba(0,0,0,.55); transform: rotate(-3deg); margin-left: 40px; }}
.gob b {{ aspect-ratio: 1; }}
.gob b.b {{ background: url("{GO_IMG}/stone-black.webp") center / 100% no-repeat; }}
.gob b.w {{ background: url("{GO_IMG}/stone-white.webp") center / 100% no-repeat; }}
.mcb {{ display: flex; gap: 13.6px; width: 606px; height: 191px; box-sizing: border-box; padding: 27.7px 25px 29px 23.7px; border-radius: 8.5% / 27%; background: url("{IMG_URI}/mancala/board.webp") center / 100% 100% no-repeat; box-shadow: 0 0 0 5px #3A2818, 0 30px 60px rgba(0,0,0,.55); margin-left: 20px; transform: scale(.95); }}
.mcb .rows {{ display: flex; flex-direction: column; gap: 17.6px; }}
.mcb .rows div {{ display: flex; gap: 12.1px; }}
.mcb b, .mcb u {{ width: 58.5px; height: 58.5px; border-radius: 50%; display: flex; flex-wrap: wrap; align-content: center; justify-content: center; gap: 1px; padding: 7px; box-sizing: border-box; }}
.mcb u {{ width: 59.3px; height: 133px; border-radius: 40px; margin: 0; background: none; box-shadow: none; transform: none; flex: none; padding: 10px 6px; }}   /* u.st: clear the .st rules above */
.mcb i {{ width: 13px; height: 13px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #F0DEB4, #B5926A); }}
.mcb b:nth-child(2n) i {{ background: radial-gradient(circle at 35% 30%, #D8E8E0, #7FA598); }}
.gmb {{ width: 444px; height: 444px; border-radius: 8px; overflow: hidden; transform: rotate(-3deg); margin-left: 40px; box-shadow: 0 0 0 8px #17110F, 0 30px 60px rgba(0,0,0,.55); background: url("{IMG_URI}/hex/pine.webp") center / 100% 100% #D9A15E; }}
.gmb svg {{ width: 100%; height: 100%; display: block; }}
.nmb {{ width: 360px; height: 360px; margin-left: 40px; background: url("{HEX_IMG}/pine.webp") center / 100% 100% #D9A15E; border-radius: 10px; box-shadow: 0 0 0 2px #4F2C17, 0 0 0 11px #7B4A2A, 0 0 0 12px #4F2C17, 0 30px 60px rgba(0,0,0,.45); }}
.dbb {{ width: 330px; height: 330px; margin-left: 40px; transform: rotate(-3deg); background: url("{HEX_IMG}/pine.webp") center / 100% 100% #D9A15E; border-radius: 10px; box-shadow: 0 0 0 2px #4F2C17, 0 0 0 11px #7B4A2A, 0 0 0 12px #4F2C17, 0 30px 60px rgba(0,0,0,.45); }}
.hxb {{ width: 540px; height: 358px; margin-left: 0; filter: drop-shadow(0 20px 30px rgba(0,0,0,.5)); }}
"""


# The link previews use the site's light "Cosy Den" look: cream page, dark brown text, orange tagline, wooden frames
# around the boards, and the fox. Applied on top of CSS for the 1200×630 pictures only.
OG_CSS = """
body { background: #FFF7EC; color: #3A2418; font-family: 'Nunito', sans-serif; }
.brand span { font-family: 'Fredoka', sans-serif; font-weight: 600; font-size: 44px; color: #3A2418; }
h1 { font-family: 'Fredoka', sans-serif; font-weight: 600; font-size: 92px; line-height: 1.02; margin-top: 64px; color: #3A2418; }
h1.long { font-size: 74px; }
h1.xlong { font-size: 62px; }
.tag { font-family: 'Fredoka', sans-serif; font-weight: 600; font-size: 54px; color: #EE6B1F; margin-top: 10px; }
.sub { font-size: 27px; font-weight: 600; color: #5C4232; margin-top: 26px; max-width: 320px; }
.left { height: 630px; padding-bottom: 70px; }
.url { font-weight: 800; color: #B4520F; letter-spacing: .08em; }
.left .url { position: static; margin-top: auto; padding-top: 18px; }
/* boards that the site now shows light */
.sdk { background: #DDC3A2; box-shadow: 0 0 0 5px #6B4024, 0 30px 60px rgba(120,70,30,.28); }
.sdk b { background: #FFFBF3; color: #2E1B10; }
.sdk b.mine { color: #1D4F91; }
.sdk b.sel { background: #F29A4A; }
.wgr b { border-color: #DDBF9F; color: #3A2418; }
.wgr b.m0 { background: #FBECDD; border-color: #FBECDD; color: #5C4232; }
.wgr b.m1 { background: #EE6B1F; border-color: #EE6B1F; color: #FFFFFF; }
.bidtag { color: #B4520F; font-weight: 600; }
.hgm .slots b { color: #3A2418; border-bottom-color: #B4520F; }
.right { background: radial-gradient(80% 75% at 62% 48%, #FFFFFF 0%, #FFF3E4 45%, #FBE3CC 100%); }
.right::before { background: linear-gradient(90deg, #FFF7EC 0%, rgba(255,247,236,0) 24%); }
.ogfox { position: absolute; left: 404px; bottom: -4px; width: 180px; height: 180px; object-fit: contain; z-index: 2; filter: drop-shadow(0 10px 16px rgba(120,70,30,.25)); }
"""


def og_css():
    # dark frames become the site's wood, and shadows warm and soft on the cream page
    return CSS.replace("#17110F", "#6B4A2E").replace("rgba(0,0,0,.55)", "rgba(120,70,30,.28)").replace("rgba(0,0,0,.5)", "rgba(120,70,30,.26)") + OG_CSS


def page(name, tag, art):
    long = " xlong" if len(name) > 13 and " " not in name else " long" if len(name) > 8 else ""
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{og_css()}</style></head><body>
<div class="wrap">
  <div class="right">{art()}</div>
  <div class="left">
    <div class="brand"><img src="{(PUB / 'assets/img/logo.webp').as_uri()}" alt=""><span>BoardGameSite</span></div>
    <h1 class="{long.strip()}">{name}</h1>
    <p class="tag">{tag}</p>
    <p class="sub">Play free in your browser. No download.</p>
    <p class="url">BOARDGAMESITE.COM</p>
  </div>
  <img class="ogfox" src="{(PUB / 'assets/img/fox-wink.webp').as_uri()}" alt="">
</div></body></html>"""


def home_page():
    # public/assets/img/og.png: the picture for the home page and every page without its own
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{og_css()}
.right {{ padding: 40px 40px 40px 0; }}
.right img.hero {{ position: relative; z-index: 1; width: 600px; height: 450px; object-fit: cover; border-radius: 28px; box-shadow: 0 0 0 8px #6B4A2E, 0 30px 60px rgba(120,70,30,.3); transform: rotate(-2deg); }}
h1 {{ font-size: 68px; margin-top: 56px; max-width: 450px; }}
.sub {{ max-width: 380px; }}
</style></head><body>
<div class="wrap">
  <div class="right"><img class="hero" src="{(PUB / 'assets/img/hero-fox.webp').as_uri()}" alt=""></div>
  <div class="left">
    <div class="brand"><img src="{(PUB / 'assets/img/logo.webp').as_uri()}" alt=""><span>BoardGameSite</span></div>
    <h1>Board games, ready when you are.</h1>
    <p class="sub">50 free games to play and learn in your browser.</p>
    <p class="url">BOARDGAMESITE.COM</p>
  </div>
</div></body></html>"""


def thumb(art):
    # The art panel on its own, 640×480, saved at 480×360.
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>{CSS}
body {{ width: 640px; height: 480px; }}
.right {{ position: static; width: 640px; height: 480px; }}
.right::before {{ display: none; }}
.right > * {{ margin-left: 0 !important; transform: scale(.74); }}
.right > .grid8 {{ transform: scale(.74) rotate(-4deg); }}
</style></head><body><div class="right">{art()}</div></body></html>"""


def photographed():
    # games whose card picture is a photo of the real board (tests/thumbs.mjs): never overwritten by a drawing
    import re
    src = (ROOT / "tests" / "thumbs.mjs").read_text(encoding="utf-8")
    block = src[src.index("export const SHOTS = {"):]
    block = block[:block.index("};")]
    return set(re.findall(r"['\"]?([a-z][a-z-]*)['\"]?\s*:", block))


def main():
    # --og-only: redraw the link previews (and og.png) but leave the home-page card pictures as they are
    og_only = "--og-only" in sys.argv
    real = photographed()
    only = set(a for a in sys.argv[1:] if not a.startswith("--"))
    missing = [s for s in GAMES if s not in ART and (not only or s in only)]
    if missing:
        sys.exit("No art for: " + ", ".join(missing))
    OUT.mkdir(parents=True, exist_ok=True)
    THUMBS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        tab = browser.new_page(viewport={"width": 1200, "height": 630})
        small = browser.new_page(viewport={"width": 640, "height": 480})
        for slug, (tag, art) in ART.items():
            if only and slug not in only:
                continue
            name = GAMES[slug]["name"]
            html_file = OUT / f".{slug}.html"
            html_file.write_text(page(name, tag, art), encoding="utf-8")
            tab.goto(html_file.as_uri())
            tab.evaluate("document.fonts.ready")
            tab.wait_for_timeout(150)
            tab.screenshot(path=str(OUT / f"{slug}.jpg"), type="jpeg", quality=86)
            if og_only or slug in real:
                html_file.unlink()
                print("drew", slug)
                continue
            html_file.write_text(thumb(art), encoding="utf-8")
            small.goto(html_file.as_uri())
            small.evaluate("document.fonts.ready")
            small.wait_for_timeout(100)
            img = Image.open(io.BytesIO(small.screenshot(type="png"))).convert("RGB").resize((480, 360), Image.LANCZOS)
            img.save(THUMBS / f"{slug}.webp", "WEBP", quality=82, method=6)
            html_file.unlink()
            print("drew", slug)
        if not only or "home" in only:
            home = OUT / ".home.html"
            home.write_text(home_page(), encoding="utf-8")
            tab.goto(home.as_uri())
            tab.evaluate("document.fonts.ready")
            tab.wait_for_timeout(300)
            tab.screenshot(path=str(PUB / "assets/img/og.png"), type="png")
            home.unlink()
            print("drew og.png")
        browser.close()


if __name__ == "__main__":
    main()
