"""Generate outlined SVG masters and vector PDFs. Run from repository root.

Requires fonttools, reportlab, svglib; pass the DM Sans variable TTF path.
PNG exports: node scripts/export-brand.mjs
"""
import sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from svglib.svglib import svg2rlg
from reportlab.graphics import renderPDF

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'frontend/public-site/public/brand'
FONT = TTFont(sys.argv[1])


def lettering(text, x, baseline, size, weight, tracking=0):
    font = instantiateVariableFont(FONT, {'wght': weight, 'opsz': 14}, inplace=False)
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    scale = size / font['head'].unitsPerEm
    paths = []
    for char in text:
        glyph = glyphs[cmap[ord(char)]]
        pen = SVGPathPen(glyphs)
        glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
        paths.append(pen.getCommands())
        x += glyph.width * scale + tracking
    return '<path d="' + ' '.join(paths) + '"/>'


def mark(ink, accent):
    # 96-unit square, 4-unit grid; paired radii define a 12-unit cradle.
    return (f'<g fill="{ink}"><circle cx="48" cy="29" r="13"/>'
            '<path d="M16 48H28C28 59.046 36.954 68 48 68S68 59.046 68 48H80'
            'C80 65.673 65.673 80 48 80S16 65.673 16 48Z"/></g>'
            + (f'<circle cx="48" cy="29" r="9" fill="{accent}"/>' if accent else ''))


def svg(width, title, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} 96" '
            f'width="{width}" height="96" role="img" aria-labelledby="title desc">\n'
            f'<title id="title">{title}</title>\n'
            '<desc id="desc">An original geometric sun above an open cradle, suggesting rise and care.</desc>\n'
            f'{body}\n</svg>\n')


for variant, ink, accent in [('color', '#235E4A', '#F4E846'),
                             ('black', '#000000', None), ('white', '#FFFFFF', None)]:
    symbol = mark(ink, accent)
    for kind, width, body in [('mark', 96, symbol), ('wordmark', 400, symbol +
            f'<g fill="{ink}">' + lettering('Solomon Rise & Care', 104, 44, 27, 650, -.25) +
            lettering('ASSOCIATION', 105, 70, 15, 550, 2) + '</g>')]:
        target = OUT / f'srnc-{kind}-{variant}.svg'
        target.write_text(svg(width, 'Solomon Rise &amp; Care Association', body), encoding='utf-8')
        renderPDF.drawToFile(svg2rlg(str(target)), str(target.with_suffix('.pdf')))

(ROOT / 'frontend/public-site/public/favicon.svg').write_text(
    svg(96, 'SR&amp;C', mark('#235E4A', '#F4E846')), encoding='utf-8')
# Solid square bleed; the artwork is scaled to fit inside the central 80% diameter safe circle.
(ROOT / 'frontend/staff/public/field/icon.svg').write_text(svg(96, 'SR&amp;C Field Desk',
    '<rect width="96" height="96" fill="#235E4A"/>'
    '<g transform="translate(9.6 9.6) scale(.8)">' + mark('#FFFFFF', '#F4E846') + '</g>'),
    encoding='utf-8')
