"""Cuts the Meshy-generated UI pictures into client/public/assets/ui/*.webp (owner, 2026-12-10: UI art as pictures).

The pictures come from Meshy text-to-image / image-to-image (nano-banana-pro) with transparent backgrounds; the raw
PNGs are not kept in the repo. Re-download one with the Meshy MCP `get_task` and the task id below, into RAW_DIR.

  sheet.png    01a2604f-043e-73e6-8cc4-a26008f99c7a  style sheet: board, buttons, Santa hat, gingerbread (magenta bg)
  holly.png    01a26050-8d48-7373-9951-ae9031c3ce0c
  deco.png     01a26050-9c26-70f9-be2b-0813a11504e4  pines + snowman
  lock.png     01a26050-a878-74a3-a0fd-5dfb8c25da72
  rock.png     01a26050-b632-7698-bebf-021089d7a4d8
  snowball.png 01a26050-c83d-7747-bddd-a78c84f1eb56
  mystery.png  01a26050-d4dd-738d-83ed-f38dbf878027

Usage: python art/ui/cutout.py <RAW_DIR>
"""

import os
import sys

import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../client/public/assets/ui")
# name -> (source, crop box in the source or None for the whole picture, output width)
ASSETS = {
    "board": ("sheet.png", (40, 30, 800, 520), 640),
    "button-wood": ("sheet.png", (830, 40, 1320, 250), 400),
    "button-green": ("sheet.png", (830, 270, 1300, 460), 400),
    "santa-hat": ("sheet.png", (470, 530, 760, 720), 180),
    "gingerbread": ("sheet.png", (790, 490, 1000, 730), 96),
    "holly": ("holly.png", None, 160),
    "deco": ("deco.png", None, 320),
    "lock": ("lock.png", None, 144),
    "rock": ("rock.png", None, 96),
    "snowball": ("snowball.png", None, 96),
    "mystery": ("mystery.png", None, 112),
}


def despill(im):
    """Removes the magenta the style sheet's background left on semi-transparent edges."""
    a = np.asarray(im.convert("RGBA")).astype(np.float32)
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    ex = np.clip(np.minimum(r, b) - g, 0, None)
    a[..., 0], a[..., 2] = r - ex, b - ex
    a[..., 3] = al * (1 - np.clip(ex / 120, 0, 1) * (al < 250))
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def firm_alpha(im):
    """The background remover leaves bodies at ~90% alpha: make them solid, keep a soft edge."""
    a = np.asarray(im).astype(np.float32)
    a[..., 3] = np.clip((a[..., 3] - 40) / 160, 0, 1) * 255
    return Image.fromarray(a.astype(np.uint8))


def trim(im, pad=2):
    alpha = np.asarray(im)[..., 3]
    ys, xs = np.nonzero(alpha > 12)
    box = (max(0, xs.min() - pad), max(0, ys.min() - pad), min(im.width, xs.max() + pad + 1), min(im.height, ys.max() + pad + 1))
    return im.crop(box)


def main(raw):
    os.makedirs(OUT, exist_ok=True)
    for name, (src, box, width) in ASSETS.items():
        im = Image.open(os.path.join(raw, src)).convert("RGBA")
        if src == "sheet.png":
            im = despill(im)
        if box:
            im = im.crop(box)
        im = trim(firm_alpha(im))
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
        path = os.path.join(OUT, name + ".webp")
        im.save(path, "WEBP", quality=88, method=6)
        print(f"{name}: {im.size} {os.path.getsize(path) // 1024} KB")


if __name__ == "__main__":
    main(sys.argv[1])
