#!/usr/bin/env python3
"""Derive Signal's status ladder: the new mid rung, and wider dark-theme solids.

TASK-9, decision record docs/decisions/task-9-design-direction.md, modifications 1 and 3.
Spec 002 FR-005: adjacent rungs >= 1.4:1 luminance contrast, pale to solid >= 2.5:1, both themes.
Text on every fill >= 4.5:1 (FR-003).

Pale fills and light-theme solids keep their round-1 values. The script derives:
  - mid fills and mid text for the hues the state table puts on mid (ok, info, violet) plus neutral;
  - dark-theme solid fills (action, danger, warn), raised to widen the dark ladder.
Each derived colour keeps the hue of its family's round-1 icon colour (OKLCH) and is found by
searching OKLCH lightness for a target WCAG relative luminance. Chroma is reduced until in gamut.

Run: python3 docs/design/design-system/derive-ladder.py
Writes ladder.json and ladder-report.md next to this file. Exit 1 if any check fails.
"""
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))

# ---------- colour maths ----------
def hex_to_rgb(h):
    h = h.lstrip('#'); return [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
def rgb_to_hex(c):
    return '#' + ''.join(f'{round(max(0, min(1, v)) * 255):02x}' for v in c)
def lin(v): return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
def delin(v): return 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
def lum(h):
    r, g, b = (lin(v) for v in hex_to_rgb(h)); return 0.2126 * r + 0.7152 * g + 0.0722 * b
def ratio(a, b):
    la, lb = lum(a), lum(b); hi, lo = max(la, lb), min(la, lb); return (hi + 0.05) / (lo + 0.05)

def srgb_to_oklch(h):
    r, g, b = (lin(v) for v in hex_to_rgb(h))
    l = 0.4122214708*r + 0.5363325363*g + 0.0514459929*b
    m = 0.2119034982*r + 0.6806995451*g + 0.1073969566*b
    s = 0.0883024619*r + 0.2817188376*g + 0.6299787005*b
    l, m, s = (math.copysign(abs(x) ** (1/3), x) for x in (l, m, s))
    L = 0.2104542553*l + 0.7936177850*m - 0.0040720468*s
    A = 1.9779984951*l - 2.4285922050*m + 0.4505937099*s
    B = 0.0259040371*l + 0.7827717662*m - 0.8086757660*s
    return L, math.hypot(A, B), math.atan2(B, A)

def oklch_to_rgb(L, C, H):
    A, B = C * math.cos(H), C * math.sin(H)
    l = (L + 0.3963377774*A + 0.2158037573*B) ** 3
    m = (L - 0.1055613458*A - 0.0638541728*B) ** 3
    s = (L - 0.0894841775*A - 1.2914855480*B) ** 3
    r = 4.0767416621*l - 3.3077115913*m + 0.2309699292*s
    g = -1.2684380046*l + 2.6097574011*m - 0.3413193965*s
    b = -0.0041960863*l - 0.7034186147*m + 1.7076147010*s
    return [r, g, b]

def in_gamut(rgb): return all(-1e-4 <= v <= 1 + 1e-4 for v in rgb)

def at_luminance(base_hex, target, chroma_scale=1.0):
    """Colour with base's OKLCH hue, chroma scaled, whose WCAG luminance is ~target."""
    _, C0, H = srgb_to_oklch(base_hex)
    C = C0 * chroma_scale
    while True:
        lo, hi = 0.0, 1.0
        for _ in range(60):
            mid = (lo + hi) / 2
            rgb = oklch_to_rgb(mid, C, H)
            y = 0.2126*max(rgb[0],0) + 0.7152*max(rgb[1],0) + 0.0722*max(rgb[2],0)
            if y < target: lo = mid
            else: hi = mid
        rgb = oklch_to_rgb((lo + hi) / 2, C, H)
        if in_gamut(rgb) or C < 1e-3:
            return rgb_to_hex([delin(max(0, min(1, v))) for v in rgb])
        C *= 0.95

# ---------- inputs (round-1 option B values) ----------
PALE = {  # hue: (light bg, dark bg)
    'neutral': ('#e9ebf0', '#262a33'), 'ok': ('#d6f3e1', '#0f2e1f'),
    'info': ('#dde7fd', '#14254a'), 'violet': ('#ebe4fd', '#261a48'),
    'stale': ('#e2e9f1', '#1b2836'), 'dangerpale': ('#fde2de', '#3a1512'),
}
SOLID_LIGHT = {'action': '#2f55d4', 'danger': '#c42b1c', 'warn': '#b45309'}
SOLID_DARK_BASE = {'action': '#3a5fe0', 'danger': '#c3301f', 'warn': '#a84d08'}
HUE_BASE = {  # icon colours carry each family's hue
    'neutral': '#6f7584', 'ok': '#1a8a4e', 'info': '#2f55d4', 'violet': '#5530b0',
}
WHITE = '#ffffff'

# ---------- targets ----------
MID_L_LIGHT = 0.34   # band between pale (>= 0.79) and solid (<= 0.16)
MID_L_DARK = 0.066   # band between pale (<= 0.023) and solid (>= 0.16)
SOLID_L_DARK = 0.165 # raised from 0.137-0.145; white text still >= 4.5:1
MID_FG_L_LIGHT = 0.012
MID_FG_L_DARK = 0.62

out = {'light': {}, 'dark': {}}
for hue, base in HUE_BASE.items():
    out['light'][f'pill-{hue}-mid-bg'] = at_luminance(base, MID_L_LIGHT, 0.75)
    out['light'][f'pill-{hue}-mid-fg'] = at_luminance(base, MID_FG_L_LIGHT, 1.0)
    out['dark'][f'pill-{hue}-mid-bg'] = at_luminance(base, MID_L_DARK, 0.8)
    out['dark'][f'pill-{hue}-mid-fg'] = at_luminance(base, MID_FG_L_DARK, 0.45)
for hue, base in SOLID_DARK_BASE.items():
    out['dark'][f'pill-{hue}-bg'] = at_luminance(base, SOLID_L_DARK, 1.0)

# ---------- checks ----------
rows, fails = [], []
def check(kind, theme, a, b, got, need):
    ok = got >= need
    rows.append((kind, theme, a, b, got, need, ok))
    if not ok: fails.append(rows[-1])

for theme, ti in (('light', 0), ('dark', 1)):
    pales = {f'pill-{h}-bg': v[ti] for h, v in PALE.items()}
    mids = {k: v for k, v in out[theme].items() if k.endswith('-mid-bg')}
    solids = SOLID_LIGHT if theme == 'light' else {h: out['dark'][f'pill-{h}-bg'] for h in SOLID_DARK_BASE}
    solids = {f'pill-{h}-bg': v for h, v in solids.items()}
    # band gaps, worst case across every hue family
    for pn, p in pales.items():
        for mn, m in mids.items(): check('pale-mid', theme, pn, mn, ratio(p, m), 1.4)
        for sn, s in solids.items(): check('pale-solid', theme, pn, sn, ratio(p, s), 2.5)
    for mn, m in mids.items():
        for sn, s in solids.items(): check('mid-solid', theme, mn, sn, ratio(m, s), 1.4)
    # text on fills
    for hue in HUE_BASE:
        bg, fg = out[theme][f'pill-{hue}-mid-bg'], out[theme][f'pill-{hue}-mid-fg']
        check('text', theme, f'pill-{hue}-mid-fg', f'pill-{hue}-mid-bg', ratio(fg, bg), 4.5)
    for sn, s in solids.items():
        check('text', theme, 'white', sn, ratio(WHITE, s), 4.5)

with open(os.path.join(HERE, 'ladder.json'), 'w') as f:
    json.dump(out, f, indent=2); f.write('\n')

lum_rows = []
for theme, ti in (('light', 0), ('dark', 1)):
    for h, v in PALE.items(): lum_rows.append((theme, 'pale', f'pill-{h}-bg', v[ti]))
    for k, v in out[theme].items():
        if k.endswith('-mid-bg'): lum_rows.append((theme, 'mid', k, v))
    src = SOLID_LIGHT if theme == 'light' else {h: out['dark'][f'pill-{h}-bg'] for h in SOLID_DARK_BASE}
    for h, v in src.items(): lum_rows.append((theme, 'solid', f'pill-{h}-bg', v))

with open(os.path.join(HERE, 'ladder-report.md'), 'w') as f:
    f.write('# Signal status ladder — derived values\n\nGenerated by `derive-ladder.py`. Do not edit by hand.\n\n')
    f.write('## Fills by rung\n\n| Theme | Rung | Token | Hex | Luminance |\n|---|---|---|---|---|\n')
    for t, r, k, v in lum_rows: f.write(f'| {t} | {r} | `{k}` | {v} | {lum(v):.3f} |\n')
    f.write('\n## Derived tokens\n\n| Token | Light | Dark |\n|---|---|---|\n')
    for k in sorted(set(out['light']) | set(out['dark'])):
        f.write(f"| `{k}` | {out['light'].get(k, '(round-1 value kept)')} | {out['dark'].get(k, '—')} |\n")
    f.write('\n## Checks\n\n')
    for kind in ('pale-mid', 'mid-solid', 'pale-solid', 'text'):
        for theme in ('light', 'dark'):
            sel = [r for r in rows if r[0] == kind and r[1] == theme]
            worst = min(sel, key=lambda r: r[4])
            f.write(f'- **{kind}, {theme}:** {len(sel)} pairs, worst {worst[4]:.2f}:1 '
                    f'(`{worst[2]}` / `{worst[3]}`), minimum {worst[5]}:1 — {"pass" if all(r[6] for r in sel) else "FAIL"}\n')

print(json.dumps(out, indent=2))
for kind in ('pale-mid', 'mid-solid', 'pale-solid', 'text'):
    for theme in ('light', 'dark'):
        sel = [r for r in rows if r[0] == kind and r[1] == theme]
        w = min(sel, key=lambda r: r[4])
        print(f'{kind:10} {theme:5} worst {w[4]:.2f} need {w[5]}  {w[2]} / {w[3]}')
sys.exit(1 if fails else 0)
