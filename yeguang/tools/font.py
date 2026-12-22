"""把招牌和界面用到的字从完整字体里抽出来，生成体积很小的内嵌字体。改动文字后要重跑一次。

用法: python3 -I tools/font.py <@fontsource 目录>
字体来源（均为 SIL OFL 1.1）: dela-gothic-one, yuji-boku, zen-maru-gothic, zen-antique, noto-serif-sc
"""
import glob, io, os, re, sys
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rd = lambda p: ''.join(open(f, encoding='utf8').read() for f in glob.glob(ROOT + p, recursive=True))
strip = lambda s: re.sub(r'(?m)^[ \t]*//[^\n]*$', '', s)
han = lambda s: set(re.findall(r'[\u2190-\u27bf\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef·—…–⚡♪★]', s))
signs = han(strip(rd('/src/world/signs.js'))); ui = han(strip(rd('/src/game/*.js')) + rd('/src/style.css') + rd('/index.html') + strip(rd('/src/render/engine.js')) + strip(rd('/src/core/perf.js')) + strip(rd('/src/main.js')))
asc = {chr(c) for c in range(32, 127)}


def build(src, chars, family, out, weight):
    want = {ord(c) for c in chars}; parts = []
    key = lambda f: [int(x) if x.isdigit() else 999 for x in re.findall(r'-(\d+|[a-z]+)-%d-normal' % weight, f)]
    for f in sorted(glob.glob(f'{sys.argv[1]}/{src}/files/*-{weight}-normal.woff2'), key=key):
        font = TTFont(f); have = set(font.getBestCmap()) & want
        if not have:
            continue
        want -= have
        o = subset.Options(layout_features=[], hinting=False, notdef_outline=True, name_IDs=[], drop_tables=['GSUB', 'GPOS', 'GDEF', 'BASE', 'vhea', 'vmtx', 'VORG', 'DSIG', 'meta', 'STAT'], glyph_names=False)
        s = subset.Subsetter(o); s.populate(unicodes=have); s.subset(font); font.flavor = None; b = io.BytesIO(); font.save(b); b.seek(0); parts.append(b)
    font = Merger().merge(parts) if len(parts) > 1 else TTFont(parts[0])
    for r in list(font['name'].names):
        font['name'].names.remove(r)
    for i, v in ((0, 'Subset for the game; original font under SIL OFL 1.1'), (1, family), (2, 'Regular'), (4, family), (6, family.replace(' ', ''))):
        font['name'].setName(v, i, 3, 1, 0x409)
    font.flavor = 'woff2'; font.save(out); print(out, os.path.getsize(out), 'missing:', ''.join(sorted(chr(c) for c in want if c > 127)) or 'none')


A = ROOT + '/src/assets/'
build('dela-gothic-one', signs | asc, 'YG Dela', A + 'dela.woff2', 400)
build('yuji-boku', signs | asc, 'YG Yuji', A + 'yuji.woff2', 400)
build('zen-maru-gothic', signs | asc, 'YG Maru', A + 'maru.woff2', 700)
build('zen-antique', signs | asc, 'YG Antique', A + 'antique.woff2', 400)
build('noto-serif-sc', ui | asc, 'YG Serif', A + 'serif.woff2', 500)
