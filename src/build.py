"""Builds ../index.html from template.html, inlining every asset as a data URI.

The display font (PP Formula Condensed Bold) is licensed and is not committed.
Put your licensed copy at src/fonts/PPFormulaCondensed-Bold.otf before building.
Run: python3 src/build.py
"""
import base64, glob, json, os, sys

S = os.path.dirname(os.path.abspath(__file__))
A = os.path.join(S, 'assets')
b64 = lambda p: base64.b64encode(open(p, 'rb').read()).decode()
uri = lambda p, m: 'data:%s;base64,%s' % (m, b64(os.path.join(A, p)))

fonts = glob.glob(os.path.join(S, 'fonts', '*Formula*.otf'))
if not fonts:
    sys.exit('Missing font: put PPFormulaCondensed-Bold.otf in src/fonts/ (it is gitignored).')

t = open(os.path.join(S, 'template.html')).read()
imgs = {os.path.basename(f)[:-4]: 'data:image/png;base64,' + b64(f)
        for f in sorted(glob.glob(os.path.join(A, 'stickers', '*.png')))}
LR, LW = uri('logo.png', 'image/png'), uri('logo-white.png', 'image/png')
tokens = {
    '{{FONT}}': b64(fonts[0]), '{{IMGMAP}}': json.dumps(imgs),
    '{{CUR}}': uri('cur.png', 'image/png'), '{{CURP}}': uri('curp.png', 'image/png'),
    '{{GRAIN1}}': uri('grain/g1.jpg', 'image/jpeg'), '{{GRAIN2}}': uri('grain/g3.jpg', 'image/jpeg'),
    '{{GRAIN3}}': uri('grain/g4.jpg', 'image/jpeg'), '{{GRAINI}}': uri('grain/inv.jpg', 'image/jpeg'),
    '{{TITLE}}': 'Second Chance Sweethearts',
    '{{NAVLOGO}}': f'<img src="{LR}" alt="Sweethearts">',
    '{{HEROLOGO}}': f'<img class="herologo rv" src="{LR}" alt="Sweethearts">',
    '{{MARKW}}': f'<img src="{LW}" alt="Sweethearts">', '{{MARKR}}': f'<img src="{LR}" alt="Sweethearts">',
}
h = t
for k, v in tokens.items():
    h = h.replace(k, v)
for k, v in imgs.items():
    h = h.replace('{{IMG:%s}}' % k, v)
assert '{{' not in h, h[h.index('{{'):h.index('{{') + 40]
h = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
     + h.replace('<nav id="nav">', '</head><body>\n<nav id="nav">', 1) + '</body></html>')
out = os.path.join(S, '..', 'index.html')
open(out, 'w').write(h)
print(os.path.normpath(out), len(h) // 1024, 'KB')
