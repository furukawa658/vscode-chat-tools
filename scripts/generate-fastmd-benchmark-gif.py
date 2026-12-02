from pathlib import Path
import argparse
from PIL import Image, ImageDraw, ImageFont

WIDTH = 1200
HEIGHT = 630
BACKGROUND = "#f4f1ea"
INK = "#17202a"
MUTED = "#63707a"
DEFAULT = "#2a7f62"
FASTMD = "#d14f3f"
GRID = "#d6d2ca"


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = [
        Path("C:/Windows/Fonts/seguib.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size)


def frame(title: str, subtitle: str, default_ms: float, fastmd_ms: float) -> Image.Image:
    image = Image.new("RGB", (WIDTH, HEIGHT), BACKGROUND)
    draw = ImageDraw.Draw(image)
    title_font = font(50, True)
    subtitle_font = font(24)
    label_font = font(26, True)
    value_font = font(30, True)
    note_font = font(20)
    draw.text((70, 52), "FASTMD BENCHMARK", font=label_font, fill=FASTMD)
    draw.text((70, 102), title, font=title_font, fill=INK)
    draw.text((70, 166), subtitle, font=subtitle_font, fill=MUTED)

    chart_x = 340
    chart_width = 750
    maximum = max(default_ms, fastmd_ms) * 1.08
    for row, (label, value, color) in enumerate([
        ("VS Code default", default_ms, DEFAULT),
        ("Fastmd default", fastmd_ms, FASTMD),
    ]):
        y = 274 + row * 138
        draw.text((70, y + 18), label, font=label_font, fill=INK)
        draw.rounded_rectangle((chart_x, y, chart_x + chart_width, y + 72), radius=7, fill="#e5e1d9")
        filled = max(12, round(chart_width * value / maximum))
        draw.rounded_rectangle((chart_x, y, chart_x + filled, y + 72), radius=7, fill=color)
        draw.text((chart_x + 18, y + 16), f"{value:.1f} ms", font=value_font, fill="#ffffff")

    draw.line((70, 510, 1130, 510), fill=GRID, width=2)
    draw.text((70, 534), "VS Code 1.148.0 | Windows 11 | Intel Core Ultra 5 235U", font=note_font, fill=MUTED)
    draw.text((70, 570), "200 paragraphs, 12,288 bytes | median of 3 fresh profiles", font=note_font, fill=MUTED)
    return image


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate the Fastmd README benchmark GIF.")
    parser.add_argument("--default-first", type=float, required=True)
    parser.add_argument("--fastmd-first", type=float, required=True)
    parser.add_argument("--default-reopen", type=float, required=True)
    parser.add_argument("--fastmd-reopen", type=float, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    args.output.parent.mkdir(parents=True, exist_ok=True)
    frames = [
        frame("First open as the default editor", "Fresh VS Code profile, normal vscode.open", args.default_first, args.fastmd_first),
        frame("Close and reopen the same file", "Same profile, with Fastmd parsed-block cache reuse", args.default_reopen, args.fastmd_reopen),
    ]
    frames[0].save(
        args.output,
        save_all=True,
        append_images=frames[1:],
        duration=2400,
        loop=0,
        optimize=True,
    )
    print(f"generated {args.output}")


if __name__ == "__main__":
    main()
