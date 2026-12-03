#!/usr/bin/env python3
"""
SGOU Scholar v2 — Asset & Open Graph Media Generator
Generates Forest Emerald PNG touch/PWA icons, maskable icon, favicon.ico,
and studio-framed 2x Retina macOS browser mockups (1200x630) for both
og-image.png (Light) and og-image-dark.png (Dark).
"""

import argparse
import contextlib
import http.server
import os
import subprocess
import tempfile
import threading
import urllib.request
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS_DIR = r"C:\Windows\Fonts"

ANY_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#0F3A31"/>
  <rect x="6" y="6" width="500" height="500" rx="106" fill="none" stroke="rgba(250, 247, 240, 0.16)" stroke-width="6"/>
  <rect x="58" y="88" width="32" height="336" rx="16" fill="#D9A441"/>
  <text x="272" y="250" font-family="Georgia, 'Times New Roman', serif" font-size="210" font-weight="bold" letter-spacing="-6" fill="#FAF7F0" text-anchor="middle" dominant-baseline="central">SG</text>
  <rect x="148" y="384" width="248" height="24" rx="12" fill="#D9A441"/>
</svg>"""


@contextlib.contextmanager
def local_server(url_override=None):
    """Provides a guaranteed HTTP server serving the built dist/ bundle for screenshotting."""
    if url_override:
        yield url_override
        return

    for probe in ("http://127.0.0.1:4173", "http://localhost:4173", "http://localhost:3030"):
        try:
            req = urllib.request.Request(f"{probe}/", headers={"User-Agent": "AssetGenProbe/2.0"})
            with urllib.request.urlopen(req, timeout=0.8) as resp:
                if resp.status == 200:
                    print(f"  [*] Connected to running server at {probe}")
                    yield probe
                    return
        except Exception:
            pass

    serve_dir = os.path.join(REPO_ROOT, "dist")
    if not os.path.isdir(serve_dir):
        serve_dir = REPO_ROOT

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=serve_dir, **kwargs)

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
    port = server.server_port
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    print(f"  [*] Started temporary server at http://127.0.0.1:{port} ({os.path.basename(serve_dir)})")
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.shutdown()
        print("  [*] Cleaned up temporary server.")


def get_font(name, size):
    path = os.path.join(FONTS_DIR, name)
    if os.path.exists(path):
        return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def create_base_icon(size=512, maskable=False, rounded=True):
    """
    Creates the Malabar Archival Deep Spruce + Brass Bookplate SG icon mark.
    When maskable=True, fills the entire square canvas and scales the emblem into the 72% safe-zone.
    """
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)

    # Deep Archival Spruce gradient (#124238 -> #0B2D26)
    y, x = np.mgrid[:size, :size]
    t = (x + y) / (2.0 * max(1, size - 1))
    r = (18 + t * (11 - 18)).astype(np.uint8)
    g = (66 + t * (45 - 66)).astype(np.uint8)
    b = (56 + t * (38 - 56)).astype(np.uint8)
    grad = Image.fromarray(np.dstack([r, g, b, np.full((size, size), 255, dtype=np.uint8)]), "RGBA")

    if rounded and not maskable:
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=255)
        im.paste(grad, (0, 0), mask=mask)
        draw = ImageDraw.Draw(im)
        draw.rounded_rectangle(
            [1, 1, size - 2, size - 2],
            radius=int(size * 0.216),
            outline=(250, 247, 240, 42),
            width=max(2, int(size * 0.008)),
        )
    else:
        im.paste(grad, (0, 0))
        draw = ImageDraw.Draw(im)

    scale = 0.72 if maskable else 1.0
    pad = (size - size * scale) / 2.0
    brass = (217, 164, 65, 255)
    ivory = (250, 247, 240, 255)

    # Left vertical Malabar Brass book-spine accent
    spine_w = max(4, int(size * 0.062 * scale))
    spine_h = int(size * 0.66 * scale)
    spine_x = int(pad + size * 0.115 * scale)
    spine_y = int((size - spine_h) / 2)
    draw.rounded_rectangle([spine_x, spine_y, spine_x + spine_w, spine_y + spine_h], radius=spine_w // 2, fill=brass)

    font_sg = get_font("georgiab.ttf", int(size * 0.41 * scale))
    text = "SG"
    bbox = font_sg.getbbox(text)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    tx = int(size * 0.53) - tw // 2 - bbox[0]
    ty = int(size * (0.49 - 0.19 * scale)) - bbox[1]
    draw.text((tx, ty), text, font=font_sg, fill=ivory)

    bar_w = int(size * 0.49 * scale)
    bar_h = max(3, int(size * 0.046 * scale))
    bar_x = int(size * 0.53) - bar_w // 2
    bar_y = int(size * (0.5 + 0.23 * scale))
    draw.rounded_rectangle([bar_x, bar_y, bar_x + bar_w, bar_y + bar_h], radius=bar_h // 2, fill=brass)

    return im


def create_shortcut_icon(glyph, accent_fill=(217, 164, 65, 255)):
    """Generates crisp 96x96 monochrome-clear shortcut badge PNGs for manifest shortcuts."""
    size = 96
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    draw.rounded_rectangle([0, 0, 95, 95], radius=24, fill=(15, 58, 49, 255), outline=(250, 247, 240, 42), width=2)
    ivory = (250, 247, 240, 255)
    w = 5
    if glyph == "search":
        draw.ellipse([24, 24, 60, 60], outline=ivory, width=w)
        draw.line([55, 55, 72, 72], fill=accent_fill, width=w + 1)
    elif glyph == "books":
        draw.rounded_rectangle([26, 22, 70, 74], radius=7, outline=ivory, width=w)
        draw.line([36, 24, 36, 72], fill=accent_fill, width=5)
        draw.line([44, 38, 62, 38], fill=ivory, width=4)
        draw.line([44, 50, 60, 50], fill=ivory, width=4)
    elif glyph == "papers":
        draw.rounded_rectangle([26, 20, 66, 76], radius=6, outline=ivory, width=w)
        draw.line([36, 38, 56, 38], fill=ivory, width=4)
        draw.line([36, 50, 56, 50], fill=ivory, width=4)
        draw.line([36, 62, 50, 62], fill=accent_fill, width=4)
    else:
        draw.line([48, 22, 48, 58], fill=ivory, width=w)
        draw.line([34, 46, 48, 60], fill=ivory, width=w)
        draw.line([62, 46, 48, 60], fill=ivory, width=w)
        draw.line([26, 70, 70, 70], fill=accent_fill, width=w)
    return im


def generate_icons():
    """Generates SVG and all standard PWA/touch/favicon/shortcut formats into assets/icons/."""
    icons_dir = os.path.join(REPO_ROOT, "assets", "icons")
    os.makedirs(icons_dir, exist_ok=True)
    print("Generating SGOU Scholar Archival Spruce & Brass icons...")

    with open(os.path.join(icons_dir, "icon.svg"), "w", encoding="utf-8", newline="\n") as f:
        f.write(ANY_SVG)

    base_icon = create_base_icon(512, maskable=False, rounded=True)
    base_icon.save(os.path.join(icons_dir, "icon-512.png"), "PNG", optimize=True)
    base_icon.resize((192, 192), Image.Resampling.LANCZOS).save(os.path.join(icons_dir, "icon-192.png"), "PNG", optimize=True)
    base_icon.resize((32, 32), Image.Resampling.LANCZOS).save(os.path.join(icons_dir, "favicon-32x32.png"), "PNG", optimize=True)
    base_icon.resize((16, 16), Image.Resampling.LANCZOS).save(os.path.join(icons_dir, "favicon-16x16.png"), "PNG", optimize=True)
    base_icon.save(os.path.join(icons_dir, "favicon.ico"), format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])

    create_base_icon(512, maskable=True, rounded=False).save(
        os.path.join(icons_dir, "icon-maskable-512.png"), "PNG", optimize=True
    )
    create_base_icon(180, maskable=False, rounded=False).save(
        os.path.join(icons_dir, "apple-touch-icon.png"), "PNG", optimize=True
    )
    for name in ("search", "books", "papers", "offline"):
        create_shortcut_icon(name).save(os.path.join(icons_dir, f"shortcut-{name}.png"), "PNG", optimize=True)
    print("  -> icon.svg, icon-512.png, icon-maskable-512.png, icon-192.png, apple-touch-icon.png, favicons & shortcut icons generated.")


def capture_retina_viewport(target_url, raw_temp_path):
    """Captures 2x Retina 1200x640 screenshot waiting for live hero content to render."""
    pw_module = os.path.join(REPO_ROOT, "node_modules", "playwright", "index.mjs")
    if os.path.exists(pw_module):
        pw_url = "file:///" + pw_module.replace("\\", "/")
        script = f"""
import {{ chromium }} from '{pw_url}';
const browser = await chromium.launch({{ channel: 'chrome' }});
const page = await browser.newPage({{ viewport: {{ width: 1200, height: 640 }}, deviceScaleFactor: 2 }});
await page.goto({target_url!r}, {{ waitUntil: 'networkidle' }});
await page.waitForSelector('.feature-banner', {{ timeout: 15000 }});
await page.waitForTimeout(350);
await page.screenshot({{ path: {raw_temp_path.replace('\\', '/')!r} }});
await browser.close();
"""
        with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False, encoding="utf-8") as tf:
            tf.write(script)
            tmp_script = tf.name
        try:
            subprocess.run(["node", tmp_script], check=True, timeout=35)
            return os.path.exists(raw_temp_path)
        finally:
            if os.path.exists(tmp_script):
                os.remove(tmp_script)

    chrome_paths = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    browser_exe = next((p for p in chrome_paths if os.path.exists(p)), None)
    if not browser_exe:
        print("  [!] Chrome/Edge executable not found; skipping screenshot.")
        return False

    cmd = [
        browser_exe,
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=2",
        "--virtual-time-budget=5000",
        f"--screenshot={raw_temp_path}",
        "--window-size=1200,640",
        target_url,
    ]
    subprocess.run(cmd, check=True, timeout=30)
    return os.path.exists(raw_temp_path)


def build_framed_og(base_url, theme_mode, out_filename):
    """Frames the 2x Retina live screenshot in a macOS window on an Emerald studio backdrop."""
    is_dark = theme_mode == "dark"
    print(f"Generating {theme_mode} studio browser mockup for {out_filename} (1200x630)...")

    raw_temp_path = os.path.join(REPO_ROOT, f"og_raw_{theme_mode}.png")
    target_url = f"{base_url.rstrip('/')}/?og=1&theme={theme_mode}"

    try:
        if not capture_retina_viewport(target_url, raw_temp_path):
            return
    except Exception as e:
        print(f"  [!] Failed to capture {theme_mode} viewport: {e}")
        return

    cw, ch = 1200, 630
    win_w, title_h, vp_h = 1060, 42, 504
    vp_w = win_w
    win_h = title_h + vp_h  # 546
    win_x = (cw - win_w) // 2  # 70
    win_y = (ch - win_h) // 2  # 42
    radius = 14

    # 1. Soft studio vignette backdrop matched to SGOU Scholar Alabaster / Deep Emerald tokens
    y, x = np.ogrid[:ch, :cw]
    dist = np.sqrt((x - cw / 2.0) ** 2 + (y - (ch / 2.0 - 20)) ** 2)
    norm_dist = np.clip(dist / np.sqrt((cw / 2.0) ** 2 + (ch / 2.0) ** 2), 0, 1)
    vignette = 0.5 * (1 - np.cos(norm_dist * np.pi))

    if is_dark:
        r = 26 - vignette * 16
        g = 40 - vignette * 24
        b = 34 - vignette * 20
        amb_fill, dir_fill, sh_rgb = 125, 95, (4, 8, 6)
        title_bg = (20, 31, 26, 255)
        pill_fill, pill_stroke = (29, 43, 37, 255), (52, 74, 64, 255)
        url_color, lock_color = (196, 212, 203, 255), (142, 166, 154, 255)
        div_color, win_outline = (40, 58, 49, 255), (255, 255, 255, 28)
    else:
        r = 242 - vignette * 20
        g = 247 - vignette * 15
        b = 243 - vignette * 18
        amb_fill, dir_fill, sh_rgb = 38, 28, (14, 28, 20)
        title_bg = (246, 249, 247, 255)
        pill_fill, pill_stroke = (255, 255, 255, 245), (206, 218, 210, 255)
        url_color, lock_color = (65, 84, 74, 255), (96, 118, 106, 255)
        div_color, win_outline = (220, 229, 223, 255), (17, 36, 26, 28)

    bg_arr = np.dstack((r, g, b, np.full((ch, cw), 255))).astype(np.uint8)
    canvas = Image.fromarray(bg_arr, "RGBA")

    # 2. Multi-tier diffused drop shadow
    shadow_ambient = Image.new("L", (cw, ch), 0)
    ImageDraw.Draw(shadow_ambient).rounded_rectangle(
        [win_x, win_y + 16, win_x + win_w, win_y + win_h + 16], radius=radius + 4, fill=amb_fill
    )
    ambient_blur = shadow_ambient.filter(ImageFilter.GaussianBlur(34))

    shadow_dir = Image.new("L", (cw, ch), 0)
    ImageDraw.Draw(shadow_dir).rounded_rectangle(
        [win_x, win_y + 8, win_x + win_w, win_y + win_h + 8], radius=radius, fill=dir_fill
    )
    dir_blur = shadow_dir.filter(ImageFilter.GaussianBlur(12))

    tot_shadow = np.clip(np.array(ambient_blur, dtype=float) * 0.95 + np.array(dir_blur, dtype=float) * 1.1, 0, 255).astype(np.uint8)
    shadow_layer = Image.fromarray(
        np.dstack([
            np.full((ch, cw), sh_rgb[0], dtype=np.uint8),
            np.full((ch, cw), sh_rgb[1], dtype=np.uint8),
            np.full((ch, cw), sh_rgb[2], dtype=np.uint8),
            tot_shadow,
        ]),
        "RGBA",
    )
    canvas.alpha_composite(shadow_layer)

    # 3. macOS browser frame
    win_img = Image.new("RGBA", (win_w, win_h), (0, 0, 0, 0))
    wdraw = ImageDraw.Draw(win_img)
    wdraw.rounded_rectangle([0, 0, win_w - 1, win_h - 1], radius=radius, fill=title_bg)

    traffic_y, traffic_r = title_h // 2, 5.5
    buttons = [
        ((255, 95, 87, 255), (224, 68, 62, 255)),
        ((254, 188, 46, 255), (216, 158, 36, 255)),
        ((40, 200, 64, 255), (26, 171, 41, 255)),
    ]
    for i, (fill_col, stroke_col) in enumerate(buttons):
        tx = 20 + i * 18
        wdraw.ellipse([tx - traffic_r, traffic_y - traffic_r, tx + traffic_r, traffic_y + traffic_r], fill=fill_col, outline=stroke_col, width=1)

    pill_w, pill_h = 440, 26
    pill_x = (win_w - pill_w) // 2
    pill_y = (title_h - pill_h) // 2
    wdraw.rounded_rectangle([pill_x, pill_y, pill_x + pill_w, pill_y + pill_h], radius=7, fill=pill_fill, outline=pill_stroke, width=1)

    lock_x, lock_y = pill_x + 16, pill_y + 8
    wdraw.rectangle([lock_x, lock_y + 4, lock_x + 8, lock_y + 11], fill=lock_color)
    wdraw.arc([lock_x + 1, lock_y, lock_x + 7, lock_y + 7], 180, 0, fill=lock_color, width=1)

    font_url = get_font("segoeui.ttf", 12)
    wdraw.text((lock_x + 16, pill_y + 5), "https://sgou-slm-database.vercel.app", font=font_url, fill=url_color)
    wdraw.line([(0, title_h - 1), (win_w, title_h - 1)], fill=div_color, width=1)

    # 4. Composite downsampled 2x Retina web viewport inside the frame
    raw_retina = Image.open(raw_temp_path).convert("RGBA")
    target_crop_h = int(2400 * (vp_h / vp_w))
    raw_cropped = raw_retina.crop((0, 0, 2400, min(raw_retina.height, target_crop_h)))
    vp_img = raw_cropped.resize((vp_w, vp_h), Image.Resampling.LANCZOS)
    win_img.paste(vp_img, (0, title_h))
    wdraw.rounded_rectangle([0, 0, win_w - 1, win_h - 1], radius=radius, outline=win_outline, width=1)

    corner_mask = Image.new("L", (win_w, win_h), 0)
    ImageDraw.Draw(corner_mask).rounded_rectangle([0, 0, win_w - 1, win_h - 1], radius=radius, fill=255)
    win_final = Image.new("RGBA", (win_w, win_h), (0, 0, 0, 0))
    win_final.paste(win_img, (0, 0), mask=corner_mask)
    canvas.alpha_composite(win_final, (win_x, win_y))

    images_dir = os.path.join(REPO_ROOT, "assets", "images")
    os.makedirs(images_dir, exist_ok=True)
    output_path = os.path.join(images_dir, out_filename)
    temp_output_path = os.path.join(images_dir, f".tmp_{out_filename}")
    canvas.convert("RGB").save(temp_output_path, "PNG", optimize=True)
    os.replace(temp_output_path, output_path)
    print(f"  -> {out_filename} generated ({cw}x{ch})")

    if os.path.exists(raw_temp_path):
        try:
            os.remove(raw_temp_path)
        except OSError:
            pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate PWA icons and social preview cards for SGOU Scholar.")
    parser.add_argument("--icons-only", action="store_true", help="Generate only touch icons and favicons (no browser needed)")
    parser.add_argument("--og-only", action="store_true", help="Generate only social cards (og-image.png and og-image-dark.png)")
    parser.add_argument("--url", default=None, help="Custom server URL for taking screenshots")
    args = parser.parse_args()

    if not args.og_only:
        generate_icons()

    if not args.icons_only:
        with local_server(args.url) as server_url:
            build_framed_og(server_url, "light", "og-image.png")
            build_framed_og(server_url, "dark", "og-image-dark.png")

    print("Branding and media assets regeneration complete!")
