"""把界面用到的汉字从完整字体里抽出来，生成体积很小的内嵌字体。

用法: python3 -I tools/font.py <霞鹜文楷 files 目录> <马善政 files 目录>
字体来源: npm 包 lxgw-wenkai-webfont 与 @fontsource/ma-shan-zheng（均为 SIL OFL 1.1）。
"""
import glob, io, os, re, sys
from fontTools import subset
from fontTools.merge import Merger
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
text = ''.join(open(f, encoding='utf8').read() for f in glob.glob(ROOT + '/src/**/*.js', recursive=True) + glob.glob(ROOT + '/src/**/*.css', recursive=True) + [ROOT + '/index.html'])
han = set(re.findall(r'[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef·—…–]', text))
ascii_ = {chr(c) for c in range(32, 127)}


def build(files, chars, family, out):
    want = {ord(c) for c in chars}
    parts = []
    for f in files:
        font = TTFont(f)
        have = set(font.getBestCmap()) & want
        if not have:
            continue
        want -= have
        o = subset.Options(layout_features=[], hinting=False, notdef_outline=True, name_IDs=[], drop_tables=['GSUB', 'GPOS', 'GDEF', 'BASE', 'vhea', 'vmtx', 'VORG', 'DSIG', 'meta', 'STAT'], glyph_names=False)
        s = subset.Subsetter(o); s.populate(unicodes=have); s.subset(font)
        font.flavor = None; b = io.BytesIO(); font.save(b); b.seek(0); parts.append(b)
    font = Merger().merge(parts) if len(parts) > 1 else TTFont(parts[0])
    for r in list(font['name'].names):
        font['name'].names.remove(r)
    for i, v in ((0, 'Subset for the game; original font under SIL OFL 1.1'), (1, family), (2, 'Regular'), (4, family), (6, family.replace(' ', ''))):
        font['name'].setName(v, i, 3, 1, 0x409)
    font.flavor = 'woff2'; font.save(out)
    miss = ''.join(sorted(chr(c) for c in want if c > 127))
    print(out, os.path.getsize(out), 'bytes', len(chars), 'chars', 'missing:', miss or 'none')


kai, ms = sys.argv[1], sys.argv[2]
key = lambda f: int(re.search(r'(\d+)\D*$', os.path.basename(f)).group(1))
build(sorted(glob.glob(kai + '/lxgwwenkai-regular-subset-*.woff2'), key=key), han | ascii_, 'DH Kai', ROOT + '/src/assets/dh-kai.woff2')
brush = set('灯海守落霞千灯星河惊涛寒夜破晓暂泊章节设置天门')
build(sorted(glob.glob(ms + '/*-400-normal.woff2')), brush, 'DH Brush', ROOT + '/src/assets/dh-brush.woff2')
