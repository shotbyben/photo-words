"""Prepares the letters. Run once after changing FONTS; the results are committed.

fonts/files/*.ttf    the fonts to install for Photoshop. Fixed weight, renamed "... PW" so they never clash with other copies.
fonts/panel.json     small copies for the panel's preview (base64 woff2)
fonts/outlines.json  letter shapes, for words that are bent along a curve
fonts/fonts.json     the list: id, name, PostScript name, Hebrew partner

Fonts in private/fonts (not in the repository) are added in the same way, into private/built."""
import base64, io, json, os, re, sys, urllib.parse, urllib.request
from concurrent.futures import ProcessPoolExecutor
from fontTools import subset
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from fontTools.ttLib.removeOverlaps import removeOverlaps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# id | Google Fonts name | Hebrew partners, best first
FONTS = [l.split('|') for l in '''marcellus|Marcellus|bellefair
abril-fatface|Abril Fatface|frank-ruhl-bold
bodoni-moda-black-italic|Bodoni Moda:ital,wght@1,900|frank-ruhl-bold
luxurious-script|Luxurious Script|chef-kisses-script,solitreo
monsieur-la-doulaise|Monsieur La Doulaise|chef-kisses-script,solitreo
tinos-bold|Tinos:wght@700|
hanken-grotesk-extrabold|Hanken Grotesk:wght@800|rubik-black
gasoek-one|Gasoek One|rubik-black
archivo-expanded-black|Archivo:wdth,wght@125,900|rubik-black
instrument-serif|Instrument Serif|bellefair
instrument-serif-italic|Instrument Serif:ital@1|bellefair
instrument-sans-semibold|Instrument Sans:wght@600|heebo-medium
geist-mono-medium|Geist Mono:wght@500|heebo-medium
caprasimo|Caprasimo|suez-one
chango|Chango|rubik-black
spicy-rice|Spicy Rice|suez-one
knewave|Knewave|chef-kisses-black,playpen-hebrew-extrabold
reenie-beanie|Reenie Beanie|chef-kisses-bold,gveret-levin
covered-by-your-grace|Covered By Your Grace|chef-kisses-bold,gveret-levin
libre-barcode-39-text|Libre Barcode 39 Text|heebo-medium
antonio-bold|Antonio:wght@700|karantina-bold
sofia-sans-extra-condensed-black|Sofia Sans Extra Condensed:wght@900|karantina-bold
gloock|Gloock|frank-ruhl-bold
federo|Federo|bellefair
urbanist-extrabold-italic|Urbanist:ital,wght@1,800|rubik-black
urbanist-extralight|Urbanist:wght@200|heebo-medium
league-spartan-black|League Spartan:wght@900|rubik-black
yellowtail|Yellowtail|chef-kisses-script,solitreo
mr-dafoe|Mr Dafoe|chef-kisses-script,solitreo
sofia-sans-extra-condensed-light-italic|Sofia Sans Extra Condensed:ital,wght@1,300|heebo-medium
cormorant-italic|Cormorant:ital,wght@1,500|bellefair
anton|Anton|karantina-bold
bellefair|Bellefair|
frank-ruhl-bold|Frank Ruhl Libre:wght@700|
rubik-black|Rubik:wght@900|
heebo-medium|Heebo:wght@500|
suez-one|Suez One|
karantina-bold|Karantina:wght@700|
solitreo|Solitreo|
gveret-levin|Gveret Levin|
playpen-hebrew-extrabold|Playpen Sans Hebrew:wght@800|'''.split('\n')]
# Japanese fonts, and which of them goes with which design font (ja_for)
JAPANESE = [l.split('|') for l in '''noto-sans-jp-black|Noto Sans JP:wght@900|rubik-black
dela-gothic-one|Dela Gothic One|rubik-black
zen-kaku-gothic-medium|Zen Kaku Gothic New:wght@500|heebo-medium
shippori-mincho-medium|Shippori Mincho:wght@500|bellefair
kaisei-decol-bold|Kaisei Decol:wght@700|frank-ruhl-bold
yuji-boku|Yuji Boku|solitreo
yusei-magic|Yusei Magic|gveret-levin'''.split('\n')]
JA = {'shippori-mincho-medium': 'marcellus bellefair instrument-serif instrument-serif-italic cormorant-italic federo', 'kaisei-decol-bold': 'abril-fatface bodoni-moda-black-italic gloock caprasimo frank-ruhl-bold suez-one tinos-bold',
      'yuji-boku': 'luxurious-script monsieur-la-doulaise yellowtail mr-dafoe solitreo chef-kisses-script', 'yusei-magic': 'knewave reenie-beanie covered-by-your-grace gveret-levin playpen-hebrew-extrabold chef-kisses-bold chef-kisses-black',
      'dela-gothic-one': 'chango spicy-rice gasoek-one league-spartan-black archivo-expanded-black', 'zen-kaku-gothic-medium': 'instrument-sans-semibold geist-mono-medium heebo-medium urbanist-extralight sofia-sans-extra-condensed-light-italic libre-barcode-39-text'}
ja_for = lambda id: id if id in {r[0] for r in JAPANESE} else next((k for k, v in JA.items() if id in v.split()), 'noto-sans-jp-black')
# kana, punctuation and the 2,965 most used kanji (JIS level 1) for the panel; the fonts to install have all of theirs
KANJI = sorted({*range(0x3000, 0x3100), *range(0xFF01, 0xFF60), *(ord(bytes([a, b]).decode('euc_jp')) for a in range(0xB0, 0xD0) for b in range(0xA1, 0xFF) if not (a == 0xCF and b > 0xD3))})
CHARS = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x20AC, 0x20AA, 0x2013, 0x2014, 0x2018, 0x2019, 0x201A, 0x201C, 0x201D, 0x201E, 0x2022, 0x2026, *range(0x5D0, 0x5EB), 0x5BE, 0x5F3, 0x5F4]
get = lambda url: urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/4.0'}), timeout=60).read()  # an old browser is given plain .ttf


class Outline(BasePen):  # SVG-like list of numbers, 1000 to the em, y down
    def __init__(self, gs, k): super().__init__(gs); self.k, self.d = k, []
    def p(self, *q): return ' '.join(f'{round(x * self.k)} {round(-y * self.k)}' for x, y in q)
    def _moveTo(self, a): self.d.append('M' + self.p(a))
    def _lineTo(self, a): self.d.append('L' + self.p(a))
    def _curveToOne(self, a, b, c): self.d.append('C' + self.p(a, b, c))
    def _qCurveToOne(self, a, b): self.d.append('Q' + self.p(a, b))
    def _closePath(self): self.d.append('Z')


def make(id, data, name, out, ja=False):
    chars = [*CHARS, *KANJI] if ja else CHARS; font = TTFont(io.BytesIO(data)); note = {n: font['name'].getDebugName(n) for n in (0, 13, 14)}
    if len(font.getGlyphOrder()) < 4000 and 'glyf' in font: removeOverlaps(font, ignoreErrors=True)
    elif ja: m = font.getBestCmap(); removeOverlaps(font, glyphNames=sorted({m[c] for c in chars if c in m}), ignoreErrors=True)
    ps = 'PW-' + ''.join(w.capitalize() for w in id.split('-')); full = name + ' PW'; t = font['name']; t.names = [r for r in t.names if r.nameID in (0, 13, 14)]
    for n, v in {1: full, 2: 'Regular', 3: ps, 4: full, 5: 'Version 1.0', 6: ps}.items(): t.setName(v, n, 3, 1, 0x409); t.setName(v, n, 1, 0, 0)
    for tab in ('STAT', 'fvar', 'gvar', 'avar', 'MVAR', 'HVAR', 'DSIG'):
        if tab in font: del font[tab]
    font['OS/2'].usWeightClass = 400; font['OS/2'].fsSelection = font['OS/2'].fsSelection & ~0b100001 | 0b1000000; font['head'].macStyle = 0
    os.makedirs(out, exist_ok=True); font.save(f'{out}/{ps}.ttf')
    cmap, gs, k = font.getBestCmap(), font.getGlyphSet(), 1000 / font['head'].unitsPerEm; shapes = {}
    heb = 0x5D0 in cmap
    for c in chars:
        if c in cmap and not 0x100 <= c < 0x180:
            pen = Outline(gs, k); gs[cmap[c]].draw(pen); shapes[chr(c)] = ''.join(pen.d)
    o = subset.Options(); o.layout_features = ['kern', 'liga', 'calt', 'clig', 'mark', 'mkmk', 'ccmp']; o.flavor = 'woff2'; o.name_IDs = []; o.notdef_outline = True
    s = subset.Subsetter(o); s.populate(unicodes=chars); s.subset(font); font.flavor = 'woff2'; b = io.BytesIO(); font.save(b)
    return dict(id=id, name=name, postScript=ps, hasHebrew=heb, **(dict(hasJapanese=True) if ja else {}), japanese=ja_for(id), _woff=base64.b64encode(b.getvalue()).decode(), _shapes=shapes, _note=note)

def google(row):
    id, spec, heb = row; ja = row in JAPANESE; css = get('https://fonts.googleapis.com/css2?family=' + urllib.parse.quote(spec, safe=':@,;')).decode()
    name = ' '.join(w.capitalize() for w in id.split('-')) if ':' in spec else spec
    r = make(id, get(re.search(r'url\((\S+?\.ttf)\)', css)[1]), name, ROOT + '/fonts/files', ja); r['hebrew'] = [h for h in heb.split(',') if h]; r['_family'] = spec.split(':')[0]; return r

def write(rows, out):
    """The Japanese letters are large, so they go in their own files, and the panel loads them after it has started."""
    rows = sorted(rows, key=lambda r: r['id']); ja = [r for r in rows if r.get('hasJapanese')]; all_, rows = rows, [r for r in rows if r not in ja]; J = lambda n, d: open(f'{out}/{n}', 'w').write(json.dumps(d, ensure_ascii=False, separators=(',', ':')) + '\n')
    J('panel.json', {r['id']: r['_woff'] for r in rows}); J('outlines.json', {r['id']: r['_shapes'] for r in rows})
    open(f'{out}/fonts.json', 'w').write('[\n' + ',\n'.join('  ' + json.dumps({k: v for k, v in r.items() if k[0] != '_'}, ensure_ascii=False) for r in all_) + '\n]\n')
    if ja: J('panel-ja.json', {r['id']: r['_woff'] for r in ja}); J('outlines-ja.json', {r['id']: r['_shapes'] for r in ja if r['id'] in ('noto-sans-jp-black', 'dela-gothic-one')})

if __name__ == '__main__':
    if 'private' not in sys.argv:
        with ProcessPoolExecutor() as ex: rows = list(ex.map(google, FONTS + JAPANESE))
        write(rows, ROOT + '/fonts'); lines = ['# Fonts', '', 'All fonts come from Google Fonts. The copies here have one fixed weight and a new name ("... PW"), and keep the licence of the original.', '']
        for r in sorted(rows, key=lambda r: r['id']): lines += [f"- **{r['name']}** ({r['_family']}): {(r['_note'][0] or '').strip()} {(r['_note'][13] or '').strip()} {r['_note'][14] or ''}".rstrip()]
        open(ROOT + '/fonts/LICENSES.md', 'w').write('\n'.join(lines) + '\n'); print(len(rows), 'fonts')
    src = ROOT + '/private/fonts'
    if os.path.isdir(src):  # files named <id>.ttf
        rows = [make(f[:-4], open(f'{src}/{f}', 'rb').read(), ' '.join(w.capitalize() for w in f[:-4].split('-')), ROOT + '/private/built/files') for f in sorted(os.listdir(src)) if f.endswith('.ttf')]
        for r in rows: r['hebrew'] = []
        write(rows, ROOT + '/private/built'); print(len(rows), 'private fonts')
