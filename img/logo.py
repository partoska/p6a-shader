#!/usr/bin/env python3
#
# p6a-shader - Runs image scripts (shaders) on photos in a sandbox.
# Copyright (C) 2026 Fabrika Charvat s.r.o.
# Developed by Partoska Laboratory team, <https://lab.partoska.com>
#
# This source code is licensed under the MIT license found in the
# LICENSE file in the root directory of this source tree.
#
# Draws the p6a-shader logo: img/logo.svg (app-icon tile) and img/logo-mark.svg
# (the card alone). Run from the repository root: python3 img/logo.py img
# The PNG sizes are renders of these SVGs (sharp, from node_modules).
import math, sys

OUT = sys.argv[1]

# ---- the photo inside the card: a synthwave sunset over hills (local coords)
PW = 476  # photo window side

def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

def hexc(c):
    return "#%02X%02X%02X" % c

def h2t(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

SKY = [(0.0, h2t("#1E1B4B")), (0.45, h2t("#7C3AED")), (0.78, h2t("#F472B6")), (1.0, h2t("#FDBA74"))]
HORIZON = 300
SUN = (236, 226, 104)
SUN_TOP, SUN_BOT = h2t("#FEF08A"), h2t("#FB923C")
HILLS = [  # (base y, amplitude, frequency, phase, color)
    (318, 26, 1.6, 0.6, h2t("#9D174D")),
    (360, 22, 2.3, 2.2, h2t("#581C87")),
    (412, 16, 3.1, 4.0, h2t("#2E1065")),
]

def hill_y(h, u):
    y0, amp, f, ph, _ = h
    return y0 + math.sin(u / PW * f * math.pi + ph) * amp

def sky(v):
    t = min(max(v / HORIZON, 0), 1)
    for (a, ca), (b, cb) in zip(SKY, SKY[1:]):
        if t <= b:
            return lerp(ca, cb, (t - a) / (b - a))
    return SKY[-1][1]

def scene(u, v):
    c = sky(v)
    sx, sy, r = SUN
    if (u - sx) ** 2 + (v - sy) ** 2 <= r * r:
        c = lerp(SUN_TOP, SUN_BOT, (v - (sy - r)) / (2 * r))
    for h in HILLS:
        if v >= hill_y(h, u):
            c = h[4]
    return c

# The shader's palette: the scene posterized to five inks.
PALETTE = [h2t(x) for x in ("#1E1B4B", "#6D28D9", "#EC4899", "#FB923C", "#FEF3C7")]

def lum(c):
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

def posterize(c):
    l = lum(c) / 255
    return PALETTE[min(int(l * len(PALETTE) * 1.15), len(PALETTE) - 1)]

def hill_path(h):
    pts = [f"{u},{hill_y(h, u):.1f}" for u in range(0, PW + 1, 8)]
    return f'<path d="M0,{PW} L{" L".join(pts)} L{PW},{PW} Z" fill="{hexc(h[4])}"/>'

# The sweep: right of the line from (A, 0) to (B, PW) is already shaded.
A, B = 318, 150

def shaded(u, v):
    return u > A + (B - A) * v / PW

def photo():
    out = []
    out.append(f'<rect width="{PW}" height="{PW}" fill="url(#sky)"/>')
    sx, sy, r = SUN
    out.append(f'<circle cx="{sx}" cy="{sy}" r="{r}" fill="url(#sun)"/>')
    # sun stripes, the classic retro cut
    for i, (y, hgt) in enumerate([(244, 8), (266, 11), (290, 14)]):
        out.append(f'<rect x="{sx - r}" y="{y}" width="{2 * r}" height="{hgt}" fill="url(#sky)"/>')
    for h in HILLS:
        out.append(hill_path(h))
    # pixel cells over the shaded part
    cell, gap = 28, 3
    n = math.ceil(PW / cell)
    back, inks = [], {}
    for j in range(n):
        for i in range(n):
            cx, cy = i * cell + cell / 2, j * cell + cell / 2
            if shaded(cx, cy):
                x, y, w = i * cell, j * cell, cell - gap
                back.append(f"M{x},{y}h{cell}v{cell}h-{cell}Z")
                ink = hexc(posterize(scene(cx, cy)))
                inks.setdefault(ink, []).append(f"M{x + gap / 2:g},{y + gap / 2:g}h{w}v{w}h-{w}Z")
    out.append(f'<path fill="#120A2A" d="{"".join(back)}"/>')
    for ink, d in inks.items():
        out.append(f'<path fill="{ink}" d="{"".join(d)}"/>')
    # the scan line where the shader is working right now
    out.append(f'<line x1="{A}" y1="-10" x2="{B}" y2="{PW + 10}" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="34"/>')
    out.append(f'<line x1="{A}" y1="-10" x2="{B}" y2="{PW + 10}" stroke="#FFFFFF" stroke-width="7"/>')
    return "".join(out)

# ---- SHADER in a 5x7 pixel font
FONT = {
    "S": [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
    "H": ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "A": [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    "D": ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
    "E": ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
    "R": ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
}

def word(text, px, x0, y0, fill, rx):
    out = []
    for k, ch in enumerate(text):
        for row, line in enumerate(FONT[ch]):
            for col, bit in enumerate(line):
                if bit == "#":
                    x = x0 + (k * 6 + col) * px
                    y = y0 + row * px
                    out.append(f"M{x},{y}h{px}v{px}h-{px}Z")
    # One path, so the pixels of a letter merge without hairline seams.
    return f'<path fill="{fill}" d="{"".join(out)}"/>'

# ---- the card
CW, CH = 540, 650
INSET = (CW - PW) // 2

def card():
    x0, y0 = -CW // 2, -CH // 2
    px = 13
    tw = (6 * 6 - 1) * px
    ty = y0 + INSET + PW + (CH - INSET - PW - 7 * px) // 2
    return "".join([
        # shadow, then the card
        f'<rect x="{x0 + 16}" y="{y0 + 22}" width="{CW}" height="{CH}" rx="18" fill="#3B0A2A" fill-opacity="0.38"/>',
        f'<rect x="{x0}" y="{y0}" width="{CW}" height="{CH}" rx="18" fill="#FFFBF3"/>',
        f'<g transform="translate({x0 + INSET} {y0 + INSET})" clip-path="url(#window)">{photo()}</g>',
        f'<rect x="{x0 + INSET}" y="{y0 + INSET}" width="{PW}" height="{PW}" fill="none" stroke="#1E1B4B" stroke-opacity="0.12" stroke-width="2"/>',
        word("SHADER", px, -tw // 2 + 4, ty + 4, "#F9A8D4", 0),  # offset print, like bikini's shadow
        word("SHADER", px, -tw // 2, ty, "url(#ink)", 0),
    ])

def sparkle(cx, cy, r, op=1.0):
    k = r * 0.22
    d = (f"M{cx},{cy - r} C{cx + k},{cy - k} {cx + k},{cy - k} {cx + r},{cy} "
         f"C{cx + k},{cy + k} {cx + k},{cy + k} {cx},{cy + r} "
         f"C{cx - k},{cy + k} {cx - k},{cy + k} {cx - r},{cy} "
         f"C{cx - k},{cy - k} {cx - k},{cy - k} {cx},{cy - r} Z")
    return f'<path d="{d}" fill="#FFFFFF" fill-opacity="{op}"/>'

DEFS = f"""<defs>
<linearGradient id="brand" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#C084FC"/>
  <stop offset="0.55" stop-color="#EC4899"/>
  <stop offset="1" stop-color="#EF4444"/>
</linearGradient>
<radialGradient id="glow" cx="0.28" cy="0.2" r="0.75">
  <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.28"/>
  <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
</radialGradient>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="{HORIZON}" gradientUnits="userSpaceOnUse">
{"".join(f'  <stop offset="{o}" stop-color="{hexc(c)}"/>' + chr(10) for o, c in SKY)}</linearGradient>
<linearGradient id="sun" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="{hexc(SUN_TOP)}"/>
  <stop offset="1" stop-color="{hexc(SUN_BOT)}"/>
</linearGradient>
<linearGradient id="ink" x1="0" y1="0" x2="1" y2="0">
  <stop offset="0" stop-color="#6D28D9"/>
  <stop offset="1" stop-color="#DB2777"/>
</linearGradient>
<clipPath id="window"><rect width="{PW}" height="{PW}"/></clipPath>
<clipPath id="tile"><rect x="100" y="100" width="824" height="824" rx="186" ry="186"/></clipPath>
</defs>"""

CARD = f'<g transform="translate(512 506) rotate(-7)">{card()}</g>'
SPARKLES = sparkle(822, 222, 46) + sparkle(214, 846, 30, 0.85) + sparkle(866, 330, 18, 0.7)

logo = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
<title>p6a-shader</title>
{DEFS}
<g clip-path="url(#tile)">
<rect x="100" y="100" width="824" height="824" fill="url(#brand)"/>
<rect x="100" y="100" width="824" height="824" fill="url(#glow)"/>
</g>
{CARD}
{SPARKLES}
</svg>
"""

mark = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="132 116 780 780" width="1024" height="1024">
<title>p6a-shader</title>
{DEFS}
{CARD}
{sparkle(842, 198, 40).replace('#FFFFFF', 'url(#brand)')}
{sparkle(196, 836, 26).replace('#FFFFFF', 'url(#brand)')}
</svg>
"""

open(f"{OUT}/logo.svg", "w").write(logo)
open(f"{OUT}/logo-mark.svg", "w").write(mark)
