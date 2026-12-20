import tempfile
import unittest
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import generate_pocket_card_font as font_generator


class PocketCardFontTests(unittest.TestCase):
    def test_font_parser_preserves_codepoints_and_pads_short_glyphs(self):
        twelve_rows = "\n".join(["10001"] * 12)
        eleven_rows = "\n".join(["00100"] * 11)
        source = f"""let font = {{
    'A': `
{twelve_rows}`,
    '\\'': `
{eleven_rows}`,
}}
"""
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "font.js"
            path.write_text(source, encoding="utf-8")

            glyphs = dict(font_generator.read_font(path))

        self.assertEqual(glyphs[ord("A")], (0x11,) * 12)
        self.assertEqual(glyphs[ord("'")], (0x04,) * 11 + (0x00,))

    def test_header_includes_unicode_composition_data(self):
        glyphs = [
            (ord("?"), (0,) * 12),
            (ord("e"), (0,) * 12),
            (ord("é"), (0,) * 12),
        ]
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary) / "font.js"
            source.write_text("font fixture", encoding="utf-8")

            header = font_generator.render_header(source, glyphs)

        self.assertIn("{0x0065u, 0x0301u, 0x00e9u}", header)


if __name__ == "__main__":
    unittest.main()
