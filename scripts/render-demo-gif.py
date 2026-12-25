import glob
import os
import sys

from PIL import Image


FRAME_DURATION_MS = 6000


def render(frame_directory: str, output_path: str) -> None:
    paths = sorted(glob.glob(os.path.join(frame_directory, "frame-*.png")))
    if not paths:
        raise RuntimeError(f"No frames found in {frame_directory}")

    frames = [Image.open(path).convert("P", palette=Image.Palette.ADAPTIVE) for path in paths]
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    frames[0].save(
        output_path,
        save_all=True,
        append_images=frames[1:],
        duration=FRAME_DURATION_MS,
        loop=0,
        optimize=True,
    )
    total_seconds = len(frames) * FRAME_DURATION_MS / 1000
    print(f"wrote {output_path} ({total_seconds:.0f}s, {len(frames)} frames)")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: render-demo-gif.py <frame-directory> <output.gif>")
    render(sys.argv[1], sys.argv[2])
