#!/usr/bin/env python3
"""Add photos to the gallery: re-encode (strips ALL EXIF/GPS/metadata), resize, random filename, append to manifest.
Usage: python3 tools/add_photo.py photo1.jpg [photo2.heic ...]
"""
import sys, os, json, secrets
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAL = os.path.join(ROOT, "public", "gallery")
MAN = os.path.join(GAL, "manifest.json")
MAX = 1800

def main(paths):
    man = json.load(open(MAN)) if os.path.exists(MAN) else []
    for p in paths:
        im = Image.open(p)
        im = ImageOps.exif_transpose(im)          # keep correct orientation, then drop EXIF
        im = im.convert("RGB")
        im.thumbnail((MAX, MAX))
        clean = Image.new("RGB", im.size)
        clean.putdata(list(im.getdata()))         # fresh image: no metadata carried over at all
        name = secrets.token_hex(6) + ".jpg"
        clean.save(os.path.join(GAL, name), "JPEG", quality=82, optimize=True, progressive=True)
        man.insert(0, name)
        print("added", name)
    json.dump(man, open(MAN, "w"), indent=0)

if __name__ == "__main__":
    main(sys.argv[1:])
