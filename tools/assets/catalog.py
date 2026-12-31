"""The decor catalogue and the model(s) behind each entry, read from decor.service.ts."""
import re
from pathlib import Path

UI = Path(__file__).resolve().parents[2]
SOURCE = UI / 'src/app/core/decor/decor.service.ts'


def items():
    text = SOURCE.read_text()
    found = re.findall(r"id: '([a-z]\d+)',.*?category: '(\w+)',\s*imagePath: 'assets/decor/(?:v2/)?\w+/(\w+)_SE\.png'", text, re.S)
    result = [dict(id=i, category=c, name=n) for i, c, n in found]
    return result
