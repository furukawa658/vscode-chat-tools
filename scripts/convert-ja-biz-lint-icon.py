from pathlib import Path

from PIL import Image

source = Path("extensions/ja-biz-lint/icon-source.jpg")
target = Path("extensions/ja-biz-lint/icon.png")

with Image.open(source) as image:
    converted = image.convert("RGB").resize((512, 512), Image.Resampling.LANCZOS)
    converted.save(target, "PNG", optimize=True)

print(f"wrote {target}")
