from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

WIDTH = 1200
HEIGHT = 675
BACKGROUND = (244, 247, 245)
INK = (23, 59, 53)
MUTED = (82, 100, 95)
GREEN = (25, 126, 91)
RED = (212, 87, 60)
PANEL = (255, 255, 255)
LINE = (219, 227, 223)

root = Path(__file__).resolve().parents[1]
output = root / "extensions" / "shintoghi" / "media" / "agent-guardians-demo.gif"
output.parent.mkdir(parents=True, exist_ok=True)


def font(size: int, bold: bool = False):
    candidates = [
        "C:/Windows/Fonts/meiryob.ttc" if bold else "C:/Windows/Fonts/meiryo.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            pass
    return ImageFont.load_default()


def base(stage: int, title: str):
    image = Image.new("RGB", (WIDTH, HEIGHT), BACKGROUND)
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((46, 46, 1154, 629), 18, fill=PANEL, outline=INK, width=3)
    draw.text((92, 82), "AGENT GUARDIANS", font=font(20, True), fill=GREEN)
    draw.text((92, 118), title, font=font(44, True), fill=INK)
    for index, label in enumerate(["01 Audit", "02 Enforce", "03 Evidence"]):
        x = 92 + index * 310
        color = GREEN if index + 1 <= stage else LINE
        draw.ellipse((x, 184, x + 34, 218), fill=color)
        draw.text((x + 48, 184), label, font=font(22, index + 1 == stage), fill=INK if index + 1 <= stage else MUTED)
        if index < 2:
            draw.line((x + 210, 201, x + 290, 201), fill=LINE, width=4)
    return image, draw


def audit_frame():
    image, draw = base(1, "Agent requested a secret-bearing file")
    draw.rounded_rectangle((92, 258, 1108, 524), 10, fill=(248, 250, 249), outline=LINE, width=2)
    draw.text((126, 292), "TOOL", font=font(18, True), fill=MUTED)
    draw.text((126, 324), "read_file", font=font(30, True), fill=INK)
    draw.text((126, 384), "PATH", font=font(18, True), fill=MUTED)
    draw.text((126, 416), ".env.production", font=font(32, True), fill=INK)
    draw.rounded_rectangle((808, 302, 1062, 448), 10, fill=(237, 246, 242), outline=GREEN, width=2)
    draw.text((844, 336), "AGENT", font=font(17, True), fill=GREEN)
    draw.text((844, 374), "READ REQUEST", font=font(25, True), fill=INK)
    draw.text((92, 566), "Generic file tools can otherwise bypass Secret Guard.", font=font(22), fill=MUTED)
    return image


def enforce_frame():
    image, draw = base(2, "Agent Guardians denied the tool call")
    draw.rounded_rectangle((92, 260, 1108, 530), 10, fill=(255, 247, 244), outline=RED, width=3)
    draw.ellipse((126, 306, 202, 382), fill=RED)
    draw.line((150, 332, 178, 360), fill=(255, 255, 255), width=6)
    draw.line((178, 332, 150, 360), fill=(255, 255, 255), width=6)
    draw.text((234, 302), "BLOCKED BY HOOK", font=font(24, True), fill=RED)
    draw.text((234, 356), "Likely secret file: .env.production", font=font(29, True), fill=INK)
    draw.text((234, 414), "Use secret_read_file or review an explicit allowlist entry.", font=font(22), fill=MUTED)
    draw.text((92, 566), "The denial includes a reason. No secret value enters agent context.", font=font(22), fill=MUTED)
    return image


def evidence_frame():
    image, draw = base(3, "Evidence stays local and aggregate")
    draw.text((92, 278), "3", font=font(104, True), fill=RED)
    draw.text((92, 378), "operations blocked", font=font(24), fill=MUTED)
    draw.line((374, 266, 374, 520), fill=LINE, width=3)
    rows = [("Secret-file reads", "1"), ("Destructive commands", "1"), ("Repeated failures", "1")]
    for index, (label, count) in enumerate(rows):
        y = 286 + index * 82
        draw.text((438, y), label, font=font(27), fill=INK)
        draw.text((1010, y), count, font=font(34, True), anchor="ra", fill=INK)
    draw.text((92, 566), "Export an SVG defense report without prompts, arguments, or secret values.", font=font(22), fill=MUTED)
    return image


frames = [audit_frame(), enforce_frame(), evidence_frame()]
frames[0].save(output, save_all=True, append_images=frames[1:], duration=[4000, 4000, 7000], loop=0, optimize=True)
print(output)
