#!/usr/bin/env python3
"""
Build the macOS Grabbit app icon to match iOS AppIcon.icon:

  fill  srgb(0.55686, 0.80000, 0.98039)  →  #8ECCFA
  layer AppIcon.icon/Assets/Bunny.png    →  resources/app-icon/Bunny.png

Bunny.svg is the design source; the Icon Composer PNG is what ships on iOS
and must be used as-is (re-rasterizing the SVG does not match that layer).
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit('Pillow required: python3 -m pip install Pillow')

ROOT = Path(__file__).resolve().parents[1]
ASSET_DIR = ROOT / 'resources' / 'app-icon'
IOS_BUNNY = Path(
    '/Users/ethan/Documents/GitHub/Grabbit-iOS/Grabbit/AppIcon.icon/Assets/Bunny.png'
)
# AppIcon.icon fill-specializations solid srgb:0.55686,0.80000,0.98039
BG = (142, 204, 250)
MASTER = 1024


def at2x(stem: str) -> str:
    return f'{stem}@2x.png'


def resolve_bunny_png() -> Path:
    local = ASSET_DIR / 'Bunny.png'
    if local.is_file():
        return local
    if IOS_BUNNY.is_file():
        ASSET_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copy2(IOS_BUNNY, local)
        return local
    sys.exit('resources/app-icon/Bunny.png not found (iOS AppIcon layer)')


def compose_master(bunny_path: Path) -> Image.Image:
    bunny = Image.open(bunny_path).convert('RGBA')
    if bunny.size != (MASTER, MASTER):
        bunny = bunny.resize((MASTER, MASTER), Image.Resampling.NEAREST)
    base = Image.new('RGBA', (MASTER, MASTER), BG + (255,))
    base.alpha_composite(bunny)
    return base


def main() -> None:
    bunny_path = resolve_bunny_png()
    resources = ROOT / 'resources'
    build = ROOT / 'build'
    resources.mkdir(exist_ok=True)
    build.mkdir(exist_ok=True)

    rgba = compose_master(bunny_path)
    rgba.save(resources / 'icon.png', 'PNG')
    rgba.save(resources / 'dockIcon.png', 'PNG')

    rgb = Image.new('RGB', rgba.size, BG)
    rgb.paste(rgba, mask=rgba.split()[3])

    iconset = build / 'icon.iconset'
    shutil.rmtree(iconset, ignore_errors=True)
    iconset.mkdir()

    mapping = [
        ('icon_16x16.png', 16),
        (at2x('icon_16x16'), 32),
        ('icon_32x32.png', 32),
        (at2x('icon_32x32'), 64),
        ('icon_128x128.png', 128),
        (at2x('icon_128x128'), 256),
        ('icon_256x256.png', 256),
        (at2x('icon_256x256'), 512),
        ('icon_512x512.png', 512),
        (at2x('icon_512x512'), 1024),
    ]
    for name, px in mapping:
        rgb.resize((px, px), Image.Resampling.LANCZOS).save(iconset / name, 'PNG')

    subprocess.run(['xattr', '-cr', str(iconset)], check=False)

    icns = build / 'icon.icns'
    icns.unlink(missing_ok=True)
    result = subprocess.run(
        ['iconutil', '-c', 'icns', str(iconset), '-o', str(icns)],
        capture_output=True,
        text=True,
    )
    rgb.save(build / 'icon.png', 'PNG')
    if result.returncode != 0 or not icns.exists():
        print('iconutil failed:', result.stderr.strip() or result.stdout.strip())
    else:
        print('wrote', icns, icns.stat().st_size, 'bytes')

    app_icns = ROOT / 'node_modules/electron/dist/Grabbit.app/Contents/Resources/electron.icns'
    if app_icns.parent.is_dir() and icns.exists():
        shutil.copy2(icns, app_icns)
        print('updated', app_icns)

    print('composed from', bunny_path)
    print('wrote', resources / 'icon.png', 'and', resources / 'dockIcon.png')


if __name__ == '__main__':
    main()
