from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

WIDTH = 1348
HEIGHT = 800
BACKGROUND = "#ffffff"
INK = "#1f2328"
MUTED = "#57606a"
BORDER = "#d0d7de"
ACCENT = "#2188e6"
SELECTED = "#eef7ff"


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    regular = Path("C:/Windows/Fonts/segoeui.ttf")
    strong = Path("C:/Windows/Fonts/seguib.ttf")
    linux_regular = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
    linux_bold = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")
    for candidate in [strong if bold else regular, linux_bold if bold else linux_regular]:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size=size)


def center_text(draw: ImageDraw.ImageDraw, box: tuple[int, int, int, int], text: str, face: ImageFont.FreeTypeFont, fill: str) -> None:
    bounds = draw.textbbox((0, 0), text, font=face)
    width = bounds[2] - bounds[0]
    height = bounds[3] - bounds[1]
    x = (box[0] + box[2] - width) / 2
    y = (box[1] + box[3] - height) / 2 - bounds[1]
    draw.text((x, y), text, font=face, fill=fill)


def checkbox(draw: ImageDraw.ImageDraw, x: int, y: int, selected: bool) -> None:
    box = (x, y, x + 40, y + 44)
    draw.rounded_rectangle(box, radius=4, fill=BORDER if selected else "#fafbfc", outline=BORDER, width=2)
    if selected:
        draw.rounded_rectangle(box, radius=4, fill=ACCENT, outline=ACCENT)
        draw.line((x + 11, y + 22, x + 18, y + 31), fill="#ffffff", width=4)
        draw.line((x + 17, y + 31, x + 31, y + 12), fill="#ffffff", width=4)


def main() -> None:
    output = Path(__file__).resolve().parents[1] / "extensions" / "fastmd" / "media" / "readme" / "selection-command-bar.png"
    image = Image.new("RGB", (WIDTH, HEIGHT), BACKGROUND)
    draw = ImageDraw.Draw(image)

    draw.rectangle((0, 0, WIDTH, 94), fill="#f6f8fa", outline=BORDER)
    draw.rounded_rectangle((25, 20, 72, 68), radius=5, fill="#1378d1")
    draw.text((40, 23), "F", font=font(34, True), fill="#ffffff")
    draw.text((86, 28), "Fastmd", font=font(28, True), fill=INK)
    draw.text((204, 34), "Synced", font=font(22), fill=MUTED)
    for x, text in [(386, "B"), (428, "I"), (470, "</>"), (568, "Find"), (672, "Focus"), (786, "Present")]:
        draw.text((x, 34), text, font=font(24, text == "B"), fill=INK)
    center_text(draw, (1100, 18, 1290, 70), "+ Add block", font(26, True), "#ffffff")
    draw.rounded_rectangle((1094, 16, 1296, 72), radius=5, fill=ACCENT)
    center_text(draw, (1094, 16, 1296, 72), "+ Add block", font(26, True), "#ffffff")

    draw.text((76, 151), "Write and structure service proposals without fighting raw Markdown.", font=font(22), fill=MUTED)

    checkbox(draw, 94, 232, False)
    draw.text((156, 239), "Service Proposal", font=font(48, True), fill=INK)

    blocks = [
        (318, "The challenge users face"),
        (404, "Keep important parts visible, then move the block as one unit."),
        (488, "Select sections, transform type, move, duplicate, and delete them together."),
    ]
    for index, (y, text) in enumerate(blocks):
        draw.rounded_rectangle((76, y, 1204, y + 86), radius=12, fill=SELECTED, outline=ACCENT, width=2)
        checkbox(draw, 94, y + 20, True)
        draw.text((156, y + 24), text, font=font(30 if index == 0 else 22, index == 0), fill=INK)

    checkbox(draw, 94, 594, False)
    draw.text((156, 606), "Keep normal Markdown as the source of truth, then change structure visually.", font=font(22), fill=INK)

    draw.rounded_rectangle((36, 682, 1312, 770), radius=12, fill="#f6f8fa", outline="#80b7ef", width=2)
    draw.text((62, 708), "3 blocks selected", font=font(22), fill=INK)
    draw.rounded_rectangle((282, 698, 538, 754), radius=6, fill="#ffffff", outline=BORDER, width=2)
    draw.text((302, 709), "Change type", font=font(22), fill=INK)
    draw.text((500, 709), "v", font=font(20), fill=INK)
    draw.text((1000, 708), "↑", font=font(28), fill=INK)
    draw.text((1060, 708), "↓", font=font(28), fill=INK)
    draw.text((1125, 708), "▣", font=font(24), fill=INK)
    draw.text((1184, 704), "×", font=font(30), fill=INK)
    draw.text((1240, 711), "Esc", font=font(22), fill=INK)

    output.parent.mkdir(parents=True, exist_ok=True)
    image.save(output, optimize=True)
    print(f"generated {output}")


if __name__ == "__main__":
    main()
