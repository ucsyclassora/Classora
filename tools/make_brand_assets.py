#!/usr/bin/env python3
"""Generate every Classora brand asset from ONE source logo (the owner's glass logo, square JPG/PNG).

Usage:  python3 tools/make_brand_assets.py /path/to/logo.jpg [/path/to/repo]
Needs:  pip install pillow   (no network needed if pillow is already installed)

The artwork is never recoloured, cropped or redrawn. It is only (1) lightly de-blurred with an unsharp mask
(radius/strength tuned per output size, the master is 2x upscaled first so edges stay clean) and (2) resized.

Writes:
  public/brand/logo.png            1280x1280 enhanced master
  public/brand/logo-original.jpg   untouched copy of the source
  public/brand/logo-768.png        login / about hero (2x of a 384px slot)
  public/brand/logo-384.png        1x hero
  public/brand/icon-192.png        header + PWA icon
  public/brand/icon-512.png        PWA icon / splash
  public/brand/og-image.png        1200x630 social card
  src/app/icon.png (512), src/app/apple-icon.png (180), src/app/favicon.ico (16/32/48)
"""
import shutil, sys
from pathlib import Path
from PIL import Image, ImageEnhance, ImageFilter

src = Path(sys.argv[1])
repo = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent
im = Image.open(src).convert("RGB")
if im.size[0] != im.size[1]:
    sys.exit(f"source must be square, got {im.size}")
pub = repo / "public" / "brand"; pub.mkdir(parents=True, exist_ok=True)
app = repo / "src" / "app"; app.mkdir(parents=True, exist_ok=True)

def sharpen(img, radius, percent, threshold=2):
    return img.filter(ImageFilter.UnsharpMask(radius=radius, percent=percent, threshold=threshold))

# Master: 2x upscale -> unsharp (fine + broad pass) -> back to 1280 with LANCZOS (which also removes JPEG ringing).
big = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
big = sharpen(big, 2.4, 90)      # edges of the glass letters
big = sharpen(big, 6.0, 25, 3)   # local contrast of the glass highlights
master = big.resize(im.size, Image.LANCZOS)
master = ImageEnhance.Contrast(master).enhance(1.03)
master.save(pub / "logo.png", optimize=True)
shutil.copyfile(src, pub / ("logo-original" + src.suffix.lower()))

def out(size, path, radius=0.8, percent=60):
    sharpen(master.resize((size, size), Image.LANCZOS), radius, percent, 1).save(path, optimize=True)

out(768, pub / "logo-768.png", 1.0, 45)
out(384, pub / "logo-384.png", 0.9, 55)
out(192, pub / "icon-192.png", 0.7, 70)
out(512, pub / "icon-512.png", 0.8, 55)
out(512, app / "icon.png", 0.8, 55)
out(180, app / "apple-icon.png", 0.7, 70)
sharpen(master.resize((256, 256), Image.LANCZOS), 0.6, 70, 1).save(app / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])

bg = master.getpixel((6, 6))
og = Image.new("RGB", (1200, 630), bg)
og.paste(sharpen(master.resize((630, 630), Image.LANCZOS), 0.9, 55, 1), (285, 0))
og.save(pub / "og-image.png", optimize=True)
print("brand assets written; background colour of logo =", bg)
