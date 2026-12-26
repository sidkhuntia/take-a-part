# The condensed heavy cut of Anek used for titles and covers (public/fonts/tight-*.woff2).
# It only ever sets the names on the shelf, so each script file keeps just those letters:
# run this again after adding a book or an author.
#   uv run --with fonttools --with brotli --with uharfbuzz python tools/fonts.py
# It ends by shaping every name with the trimmed file and the whole one, and stops if they differ.
import hashlib, io, re, subprocess, unicodedata, urllib.request
import uharfbuzz as hb
from fontTools.ttLib import TTFont

UA = {'User-Agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'}
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read()
# our file name -> (Google family, the subset to take)
FAMILIES = {'latin': ('Latin', 'latin'), 'devanagari': ('Devanagari', 'devanagari'), 'odia': ('Odia', 'oriya'), 'bengali': ('Bangla', 'bengali'),
            'tamil': ('Tamil', 'tamil'), 'telugu': ('Telugu', 'telugu'), 'gujarati': ('Gujarati', 'gujarati'), 'kannada': ('Kannada', 'kannada'),
            'malayalam': ('Malayalam', 'malayalam'), 'gurmukhi': ('Gurmukhi', 'gurmukhi')}

src = open('public/js/shelf.js').read()
strings = re.findall(r"^  \['\w+', '\w+', '([^']+)'", src, re.M) + re.findall(r"native: '([^']+)'", src)
# a two-part vowel sign is shaped from its halves, so those have to be kept as well
text = ''.join(strings) + unicodedata.normalize('NFD', ''.join(strings)) + 'OzTM ,.-\u200c\u200d\u25cc'

def shaped(data, string):
    plain = TTFont(io.BytesIO(data))
    plain.flavor = None
    raw = io.BytesIO()
    plain.save(raw)
    font = hb.Font(hb.Face(raw.getvalue()))
    buf = hb.Buffer()
    buf.add_str(string)
    buf.guess_segment_properties()
    hb.shape(font, buf)
    out = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        e = font.get_glyph_extents(info.codepoint)
        out.append((pos.x_advance, pos.x_offset, pos.y_offset, e.x_bearing, e.y_bearing, e.width, e.height))
    return out

# the same shapes in the same places; spacing may move by a hair, where a kerning class was trimmed
def same(a, b):
    return len(a) == len(b) and all(x[1:] == y[1:] and abs(x[0] - y[0]) <= 40 for x, y in zip(a, b))

for name, (family, subset) in FAMILIES.items():
    sheet = get(f'https://fonts.googleapis.com/css2?family=Anek+{family}:wdth,wght@80,800').decode()
    block = dict(re.findall(r'/\* ([\w-]+) \*/\s*(@font-face \{.*?\})', sheet, re.S))[subset]
    out = f'public/fonts/tight-{name}.woff2'
    whole = get(re.search(r'url\((https:[^)]+)\)', block)[1])
    open(out, 'wb').write(whole)
    if name != 'latin':
        subprocess.run(['pyftsubset', out, f'--text={text}', '--layout-features=*', '--flavor=woff2', f'--output-file={out}.tmp'], check=True)
        subprocess.run(['mv', f'{out}.tmp', out], check=True)
        cmap = TTFont(io.BytesIO(whole)).getBestCmap()
        mine = [s for s in strings if all(ord(c) in cmap or c == ' ' for c in s)]
        trimmed = open(out, 'rb').read()
        wrong = [s for s in mine if not same(shaped(whole, s), shaped(trimmed, s))]
        if wrong:
            raise SystemExit(f'{out} draws these differently from the whole font: {wrong}')
        print(out, f'{len(mine)} names shape the same')

# fonts are cached for a year, so a changed file needs a new address
css = open('public/style.css').read()
for name in FAMILIES:
    digest = hashlib.sha256(open(f'public/fonts/tight-{name}.woff2', 'rb').read()).hexdigest()[:8]
    css = re.sub(rf'/fonts/tight-{name}\.woff2(\?v=\w+)?\)', f'/fonts/tight-{name}.woff2?v={digest})', css)
open('public/style.css', 'w').write(css)
