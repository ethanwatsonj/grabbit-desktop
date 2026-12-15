#!/usr/bin/env python3
"""
Build the macOS Grabbit app icon from resources/app-icon/icon.svg.

The SVG is the full desktop icon (radial sky + rabbit silhouette). Each
iconset size is rasterized from that SVG so small Dock/Finder sizes stay
sharp, then packed into build/icon.icns.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit('Pillow required: python3 -m pip install Pillow')

ROOT = Path(__file__).resolve().parents[1]
ASSET_DIR = ROOT / 'resources' / 'app-icon'
SOURCE = ASSET_DIR / 'icon.svg'
RASTERIZER = ROOT / 'scripts' / 'rasterize-svg.swift'
MASTER = 1024


def at2x(stem: str) -> str:
    return f'{stem}@2x.png'


def rasterize(svg: Path, dest: Path, size: int) -> None:
    result = subprocess.run(
        ['swift', str(RASTERIZER), str(svg), str(dest), str(size)],
        capture_output=True,
        text=True,
    )
    if result.returncode != 0 or not dest.is_file():
        sys.exit(result.stderr.strip() or result.stdout.strip() or f'failed to rasterize {svg}')


def main() -> None:
    if not SOURCE.is_file():
        sys.exit(f'{SOURCE.relative_to(ROOT)} not found')
    if not RASTERIZER.is_file():
        sys.exit(f'{RASTERIZER.relative_to(ROOT)} not found')

    resources = ROOT / 'resources'
    build = ROOT / 'build'
    resources.mkdir(exist_ok=True)
    build.mkdir(exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        master_png = Path(tmp) / 'icon-1024.png'
        rasterize(SOURCE, master_png, MASTER)
        rgba = Image.open(master_png).convert('RGBA')

        rgba.save(resources / 'icon.png', 'PNG')
        rgba.save(resources / 'dockIcon.png', 'PNG')

        rgb = Image.new('RGB', rgba.size, (255, 255, 255))
        rgb.paste(rgba, mask=rgba.split()[3])
        rgb.save(build / 'icon.png', 'PNG')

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
            dest = iconset / name
            if px == MASTER:
                rgb.save(dest, 'PNG')
            else:
                rasterize(SOURCE, dest, px)
                Image.open(dest).convert('RGB').save(dest, 'PNG')

        subprocess.run(['xattr', '-cr', str(iconset)], check=False)

        icns = build / 'icon.icns'
        icns.unlink(missing_ok=True)
        result = subprocess.run(
            ['iconutil', '-c', 'icns', str(iconset), '-o', str(icns)],
            capture_output=True,
            text=True,
        )
        if result.returncode != 0 or not icns.exists():
            print('iconutil failed:', result.stderr.strip() or result.stdout.strip())
        else:
            print('wrote', icns, icns.stat().st_size, 'bytes')

    app_icns = ROOT / 'node_modules/electron/dist/Grabbit.app/Contents/Resources/electron.icns'
    if app_icns.parent.is_dir() and (build / 'icon.icns').exists():
        shutil.copy2(build / 'icon.icns', app_icns)
        print('updated', app_icns)

    print('rasterized from', SOURCE)
    print('wrote', resources / 'icon.png', 'and', resources / 'dockIcon.png')


if __name__ == '__main__':
    main()
