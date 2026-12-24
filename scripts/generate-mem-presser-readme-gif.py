from pathlib import Path
import argparse
from PIL import Image, ImageDraw, ImageFont

WIDTH = 1200
HEIGHT = 630
BACKGROUND = "#10141c"
PANEL = "#1b2230"
INK = "#f8fafc"
MUTED = "#a7b0c0"
TEAL = "#35d0ba"
ORANGE = "#ffb15a"
GRID = "#354052"


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    candidates = [
        Path("C:/Windows/Fonts/seguisb.ttf" if bold else "C:/Windows/Fonts/segoeui.ttf"),
        Path("C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return ImageFont.truetype(str(candidate), size)
    return ImageFont.load_default(size)


def format_gib(value: int) -> str:
    return f"{value / 1024 / 1024 / 1024:.2f} GB"


def base_canvas() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    image = Image.new("RGB", (WIDTH, HEIGHT), BACKGROUND)
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((46, 42, 1154, 588), radius=12, fill=PANEL, outline=GRID, width=2)
    return image, draw


def status_frame(before_bytes: int, process_count: int) -> Image.Image:
    image, draw = base_canvas()
    draw.text((86, 78), "MEMPRESSOR  /  MEASURED SESSION", font=font(20, True), fill=TEAL)
    draw.text((86, 126), "VS Code working set is high", font=font(48, True), fill=INK)
    draw.text((86, 192), "The trim run measured this current-window VS Code process tree.", font=font(23), fill=MUTED)
    draw.rounded_rectangle((86, 260, 1114, 424), radius=9, fill="#121823")
    draw.text((122, 294), "BEFORE", font=font(22, True), fill=ORANGE)
    draw.text((122, 336), format_gib(before_bytes), font=font(68, True), fill=INK)
    draw.text((670, 306), f"{process_count} selected processes", font=font(26, True), fill=INK)
    draw.text((670, 352), "Scope: current VS Code window", font=font(22), fill=MUTED)
    draw.rounded_rectangle((86, 458, 624, 522), radius=7, fill=TEAL)
    draw.text((112, 478), "Click status bar to trim inactive pages", font=font(21, True), fill=BACKGROUND)
    return image


def result_frame(before_bytes: int, after_bytes: int, reclaimed_bytes: int, successful: int, process_count: int, denied: int) -> Image.Image:
    image, draw = base_canvas()
    draw.text((86, 78), "MEMPRESSOR  /  IMMEDIATE RESULT", font=font(20, True), fill=TEAL)
    draw.text((86, 126), "Working set trimmed without reloading", font=font(48, True), fill=INK)
    draw.text((86, 192), "Values come from one real Windows trim operation.", font=font(23), fill=MUTED)
    draw.text((86, 274), "BEFORE", font=font(20, True), fill=MUTED)
    draw.text((86, 306), format_gib(before_bytes), font=font(46, True), fill=INK)
    draw.text((86, 376), "AFTER", font=font(20, True), fill=MUTED)
    draw.text((86, 408), format_gib(after_bytes), font=font(46, True), fill=INK)
    draw.rounded_rectangle((600, 266, 1114, 454), radius=9, fill="#0f302c", outline=TEAL, width=2)
    draw.text((638, 302), "REPORTED RETURNED", font=font(20, True), fill=TEAL)
    draw.text((638, 348), format_gib(reclaimed_bytes), font=font(58, True), fill=INK)
    draw.text((638, 414), f"{successful}/{process_count} processes | {denied} denied", font=font(22), fill=MUTED)
    return image


def caveat_frame(after_status_bytes: int) -> Image.Image:
    image, draw = base_canvas()
    draw.text((86, 78), "MEMPRESSOR  /  READ THIS PART", font=font(20, True), fill=TEAL)
    draw.text((86, 126), "It is a working-set trim, not a guarantee", font=font(48, True), fill=INK)
    draw.text((86, 212), "Windows can page active data back as soon as VS Code needs it.", font=font(28), fill=INK)
    draw.text((86, 264), "Frequent or aggressive trimming can add page faults and short pauses.", font=font(25), fill=MUTED)
    draw.rounded_rectangle((86, 334, 1114, 456), radius=9, fill="#121823", outline=GRID, width=2)
    draw.text((122, 370), "A follow-up status scan measured", font=font(22), fill=MUTED)
    draw.text((122, 410), format_gib(after_status_bytes), font=font(38, True), fill=ORANGE)
    draw.text((86, 500), "Start with manual mode. Enable automation only if the trade-off fits your workload.", font=font(23, True), fill=INK)
    return image


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate the Mempressor README evidence GIF.")
    parser.add_argument("--before", type=int, required=True)
    parser.add_argument("--after", type=int, required=True)
    parser.add_argument("--reclaimed", type=int, required=True)
    parser.add_argument("--follow-up", type=int, required=True)
    parser.add_argument("--process-count", type=int, required=True)
    parser.add_argument("--successful", type=int, required=True)
    parser.add_argument("--denied", type=int, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    if args.reclaimed != max(0, args.before - args.after):
        raise SystemExit("reclaimed must equal before - after")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    frames = [
        status_frame(args.before, args.process_count),
        result_frame(args.before, args.after, args.reclaimed, args.successful, args.process_count, args.denied),
        caveat_frame(args.follow_up),
    ]
    frames[0].save(args.output, save_all=True, append_images=frames[1:], duration=[2100, 2600, 2600], loop=0, optimize=True)
    print(f"generated {args.output}")


if __name__ == "__main__":
    main()
