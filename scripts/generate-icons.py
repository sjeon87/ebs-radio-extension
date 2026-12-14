#!/usr/bin/env python3
"""Generate crisp anti-aliased PNG icons for the EBS Radio extension."""

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "icons"
SIZES = (16, 32, 48, 128)
BASE_SIZE = 512


def lerp(a: float, b: float, t: float) -> int:
    return int(round(a + (b - a) * t))


def create_gradient_bg(size: int) -> Image.Image:
    """Create a diagonal deep-blue to teal rounded-square gradient background."""
    bg = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    grad = Image.new("RGBA", (size, size), (0, 0, 0, 255))
    px = grad.load()

    # Deep royal blue (#1d4ed8) -> vibrant teal (#0f766e)
    c1 = (24, 68, 198)
    c2 = (13, 138, 126)

    for y in range(size):
        for x in range(size):
            t = (x + y) / (2.0 * (size - 1))
            r = lerp(c1[0], c2[0], t)
            g = lerp(c1[1], c2[1], t)
            b = lerp(c1[2], c2[2], t)
            px[x, y] = (r, g, b, 255)

    mask = Image.new("L", (size, size), 0)
    mask_draw = ImageDraw.Draw(mask)
    margin = int(size * 0.04)
    radius = int(size * 0.23)
    mask_draw.rounded_rectangle(
        [margin, margin, size - 1 - margin, size - 1 - margin],
        radius=radius,
        fill=255,
    )

    bg.paste(grad, (0, 0), mask)

    # Subtle top-left gloss highlight
    highlight = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(highlight)
    hdraw.ellipse(
        [-int(size * 0.1), -int(size * 0.25), int(size * 0.85), int(size * 0.55)],
        fill=(255, 255, 255, 26),
    )
    highlight_masked = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    highlight_masked.paste(highlight, (0, 0), mask)
    return Image.alpha_composite(bg, highlight_masked)


def draw_radio_symbol(canvas: Image.Image) -> Image.Image:
    """Draw a clean broadcast wave + core emblem that remains sharp at 16px."""
    size = canvas.width
    cx, cy = size // 2, int(size * 0.54)
    draw = ImageDraw.Draw(canvas)

    # Outer broadcast arcs (symmetric left & right)
    white = (255, 255, 255, 255)
    soft_white = (232, 248, 255, 235)
    accent = (253, 224, 71, 255)  # Warm golden broadcast dot

    arc_width_outer = max(1, int(size * 0.072))
    arc_width_inner = max(1, int(size * 0.072))

    # Outer arcs
    r2 = int(size * 0.30)
    bbox2 = [cx - r2, cy - r2, cx + r2, cy + r2]
    draw.arc(bbox2, start=132, end=228, fill=soft_white, width=arc_width_outer)
    draw.arc(bbox2, start=-48, end=48, fill=soft_white, width=arc_width_outer)

    # Inner arcs
    r1 = int(size * 0.185)
    bbox1 = [cx - r1, cy - r1, cx + r1, cy + r1]
    draw.arc(bbox1, start=130, end=230, fill=white, width=arc_width_inner)
    draw.arc(bbox1, start=-50, end=50, fill=white, width=arc_width_inner)

    # Center tower / dot
    dot_r = int(size * 0.078)
    draw.ellipse([cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r], fill=accent)

    # Tower stem below dot
    stem_w = max(1, int(size * 0.056))
    stem_top = cy + dot_r - int(size * 0.01)
    stem_bot = int(size * 0.80)
    draw.rounded_rectangle(
        [cx - stem_w // 2, stem_top, cx + stem_w // 2, stem_bot],
        radius=stem_w // 2,
        fill=white,
    )

    # Subtle live indicator pill at top
    pill_w = int(size * 0.24)
    pill_h = int(size * 0.056)
    pill_y = int(size * 0.16)
    draw.rounded_rectangle(
        [cx - pill_w // 2, pill_y, cx + pill_w // 2, pill_y + pill_h],
        radius=pill_h // 2,
        fill=(255, 255, 255, 190),
    )

    return canvas


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    master = draw_radio_symbol(create_gradient_bg(BASE_SIZE))

    for size in SIZES:
        resized = master.resize((size, size), Image.Resampling.LANCZOS)
        out_path = ICONS_DIR / f"icon{size}.png"
        resized.save(out_path, format="PNG")
        print(f"Generated {out_path} ({size}x{size})")


if __name__ == "__main__":
    main()
