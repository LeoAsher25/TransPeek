"""Sinh icon PNG cho extension (không cần thư viện ngoài). Chạy: python3 make_icons.py

Icon: nền tím bo góc, các dòng chữ mờ chạy ngang nền, kính lúp (lens tím nhạt, viền trắng)
đè lên các dòng ở giữa, bên trong lens có 2 dòng chữ trắng. Toạ độ thiết kế theo lưới 100x100.
"""
import math
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons")

BG = (91, 63, 214)  # #5b3fd6
LENS = (167, 139, 250)  # #a78bfa
WHITE = (255, 255, 255)
GHOST_ALPHA = 0.45

TILE_RADIUS = 22
# (x1, y1, x2, y2, độ rộng nét)
GHOST_LINES = [
    (14, 16, 74, 16, 6),
    (14, 33, 86, 33, 6),
    (14, 50, 70, 50, 6),
    (14, 67, 86, 67, 6),
    (14, 84, 56, 84, 6),
]
LENS_C = (52, 52)
LENS_R = 28  # bán kính đường giữa của viền
LENS_STROKE = 6
LENS_LINES = [(38, 46, 66, 46, 6.5), (38, 60, 56, 60, 6.5)]
HANDLE = (74, 74, 89, 89, 8)
SS = 6  # supersampling để khử răng cưa


def dist_to_segment(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def on_line(x, y, line):
    x1, y1, x2, y2, w = line
    return dist_to_segment(x, y, x1, y1, x2, y2) <= w / 2


def inside_tile(x, y):
    r = TILE_RADIUS
    cx = min(max(x, r), 100 - r)
    cy = min(max(y, r), 100 - r)
    return math.hypot(x - cx, y - cy) <= r


def sample(x, y):
    """Trả về màu (r, g, b) tại điểm, hoặc None nếu nằm ngoài icon."""
    if not inside_tile(x, y):
        return None
    color = BG

    # Các dòng chữ mờ ở nền
    if any(on_line(x, y, ln) for ln in GHOST_LINES):
        color = tuple(round(c * (1 - GHOST_ALPHA) + w * GHOST_ALPHA) for c, w in zip(color, WHITE))

    # Kính lúp đè lên nền: phần lens đặc che các dòng mờ phía sau
    d = math.hypot(x - LENS_C[0], y - LENS_C[1])
    if d <= LENS_R + LENS_STROKE / 2:
        color = WHITE if d >= LENS_R - LENS_STROKE / 2 else LENS
        if color is LENS and any(on_line(x, y, ln) for ln in LENS_LINES):
            color = WHITE

    # Cán kính
    if on_line(x, y, HANDLE):
        color = WHITE
    return color


def chunk(tag, data):
    body = tag + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)


def render(size):
    raw = bytearray()
    for j in range(size):
        raw.append(0)  # filter: none
        for i in range(size):
            covered = 0
            r = g = b = 0
            for sj in range(SS):
                for si in range(SS):
                    x = (i + (si + 0.5) / SS) / size * 100
                    y = (j + (sj + 0.5) / SS) / size * 100
                    c = sample(x, y)
                    if c is None:
                        continue
                    r += c[0]
                    g += c[1]
                    b += c[2]
                    covered += 1
            if covered:
                raw += bytes((r // covered, g // covered, b // covered, covered * 255 // (SS * SS)))
            else:
                raw += bytes((0, 0, 0, 0))
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


def hex_color(c):
    return "#%02x%02x%02x" % c


def num(v):
    return ("%g" % v)


def svg_line(line, extra=""):
    x1, y1, x2, y2, w = line
    return (
        f'<line x1="{num(x1)}" y1="{num(y1)}" x2="{num(x2)}" y2="{num(y2)}" '
        f'stroke="#fff"{extra} stroke-width="{num(w)}" stroke-linecap="round"/>'
    )


def build_svg():
    """SVG của icon, dựng từ đúng các hằng số ở trên để khớp với PNG."""
    parts = [
        '<svg viewBox="0 0 100 100" aria-hidden="true">',
        f'<rect width="100" height="100" rx="{TILE_RADIUS}" fill="{hex_color(BG)}"/>',
    ]
    parts += [svg_line(ln, f' stroke-opacity="{GHOST_ALPHA}"') for ln in GHOST_LINES]
    parts.append(
        f'<circle cx="{LENS_C[0]}" cy="{LENS_C[1]}" r="{LENS_R}" fill="{hex_color(LENS)}" '
        f'stroke="#fff" stroke-width="{LENS_STROKE}"/>'
    )
    parts += [svg_line(ln) for ln in LENS_LINES]
    parts.append(svg_line(HANDLE))
    parts.append("</svg>")
    return "".join(parts)


os.makedirs(OUT, exist_ok=True)
for s in (16, 32, 48, 128):
    with open(os.path.join(OUT, f"icon{s}.png"), "wb") as f:
        f.write(render(s))
    print("wrote", s)

# Icon trên trang (content script) dùng chung nguồn với PNG: sinh ra icon-svg.js
svg_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icon-svg.js")
with open(svg_path, "w", encoding="utf-8") as f:
    f.write("// File sinh tự động bởi make_icons.py. Không sửa tay.\n")
    f.write(f"const QT_ICON_SVG = '{build_svg()}';\n")
print("wrote icon-svg.js")
