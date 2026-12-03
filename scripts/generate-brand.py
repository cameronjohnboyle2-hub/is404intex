"""Export vector PDFs from the checked-in SR&C SVG masters."""
# For design handoff.

from pathlib import Path

from reportlab.graphics import renderPDF
from svglib.svglib import svg2rlg


BRAND = Path(__file__).resolve().parents[1] / "frontend/public-site/public/brand"


def main():
    for kind in ("mark", "wordmark"):
        for variant in ("color", "black", "white"):
            source = BRAND / f"srnc-{kind}-{variant}.svg"
            drawing = svg2rlg(str(source))
            if drawing is None:
                raise ValueError(f"Could not read {source}")
            renderPDF.drawToFile(drawing, str(source.with_suffix(".pdf")), autoSize=1)


if __name__ == "__main__":
    main()
