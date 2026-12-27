#!/usr/bin/env python3
"""
Replace default Capacitor launcher icons and splash screens with the real
JEE Main CBT icon (#0F2942 dark navy with crisp white JEE + teal pill bar).
"""
import os
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw
except ImportError:
    print("Pillow not installed; install with: pip install pillow", file=sys.stderr)
    sys.exit(1)

RES_DIR = Path("android/app/src/main/res")
SOURCE_ICON = Path("web-src/public/pwa-512x512.png")
NAVY_BG = (15, 41, 66, 255)      # #0F2942
PAPER_BG = (245, 243, 238, 255)  # #F5F3EE (warm-paper canvas)

if not SOURCE_ICON.exists():
    print(f"Source icon not found: {SOURCE_ICON}", file=sys.stderr)
    sys.exit(1)

src = Image.open(SOURCE_ICON).convert("RGBA")

# Legacy square & round launcher icon sizes
LAUNCHER_SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

# Adaptive icon foreground canvas sizes (108dp base)
FOREGROUND_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}

def make_rounded_square(img: Image.Image, size: int) -> Image.Image:
    resized = img.resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    radius = int(size * 0.22)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(resized, (0, 0), mask)
    return out

def make_circle(img: Image.Image, size: int) -> Image.Image:
    resized = img.resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(resized, (0, 0), mask)
    return out

def make_foreground(img: Image.Image, size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    # Keep logo safely inside the central 66% adaptive icon safe zone
    inner = int(size * 0.68)
    resized = img.resize((inner, inner), Image.Resampling.LANCZOS)
    offset = (size - inner) // 2
    canvas.paste(resized, (offset, offset), resized)
    return canvas

def make_splash(img: Image.Image, width: int, height: int) -> Image.Image:
    canvas = Image.new("RGBA", (width, height), PAPER_BG)
    badge_size = int(min(width, height) * 0.26)
    badge = make_rounded_square(img, badge_size)
    offset_x = (width - badge_size) // 2
    offset_y = (height - badge_size) // 2
    canvas.paste(badge, (offset_x, offset_y), badge)
    return canvas

# 1. Update mipmap launcher icons
for folder, size in LAUNCHER_SIZES.items():
    target_dir = RES_DIR / folder
    target_dir.mkdir(parents=True, exist_ok=True)
    make_rounded_square(src, size).save(target_dir / "ic_launcher.png")
    make_circle(src, size).save(target_dir / "ic_launcher_round.png")

for folder, size in FOREGROUND_SIZES.items():
    target_dir = RES_DIR / folder
    target_dir.mkdir(parents=True, exist_ok=True)
    make_foreground(src, size).save(target_dir / "ic_launcher_foreground.png")

# 2. Set adaptive icon background color to #0F2942
values_dir = RES_DIR / "values"
values_dir.mkdir(parents=True, exist_ok=True)
(values_dir / "ic_launcher_background.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<resources>\n'
    '    <color name="ic_launcher_background">#0F2942</color>\n'
    '</resources>\n',
    encoding="utf-8",
)

# 3. Replace Capacitor's default blue X splash drawable XML/PNGs
for splash_path in RES_DIR.rglob("splash.png"):
    with Image.open(splash_path) as existing:
        w, h = existing.size
    make_splash(src, w, h).save(splash_path)
    print(f"Replaced splash: {splash_path} ({w}x{h})")

# Remove default Capacitor vector foreground if present so adaptive icon uses our PNG foreground
for xml_fg in RES_DIR.glob("drawable*/ic_launcher_foreground.xml"):
    xml_fg.unlink()
    print(f"Removed default vector foreground: {xml_fg}")

# Ensure mipmap-anydpi-v26 references our #0F2942 background and PNG foreground
anydpi = RES_DIR / "mipmap-anydpi-v26"
anydpi.mkdir(parents=True, exist_ok=True)
adaptive_xml = (
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
    '    <background android:drawable="@color/ic_launcher_background" />\n'
    '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
    '</adaptive-icon>\n'
)
(anydpi / "ic_launcher.xml").write_text(adaptive_xml, encoding="utf-8")
(anydpi / "ic_launcher_round.xml").write_text(adaptive_xml, encoding="utf-8")

# Create a crisp Android 12+ splash icon drawable
drawable_dir = RES_DIR / "drawable"
drawable_dir.mkdir(parents=True, exist_ok=True)
splash_icon_size = 288
splash_badge = make_rounded_square(src, int(splash_icon_size * 0.66))
splash_canvas = Image.new("RGBA", (splash_icon_size, splash_icon_size), (0, 0, 0, 0))
off = (splash_icon_size - splash_badge.width) // 2
splash_canvas.paste(splash_badge, (off, off), splash_badge)
splash_canvas.save(drawable_dir / "ic_splash_jee.png")

print("Successfully replaced all Android launcher icons and splash assets with JEE Main CBT branding.")
