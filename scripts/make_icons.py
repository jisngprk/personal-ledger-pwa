"""Draw Park's wallet icon with the Python standard library."""
from pathlib import Path
from struct import pack
from zlib import compress, crc32

OUT = Path(__file__).parents[1] / 'icons'
OUT.mkdir(exist_ok=True)


def chunk(kind, data):
    return pack('>I', len(data)) + kind + data + pack('>I', crc32(kind + data))


def rounded(x, y, cx, cy, w, h, r):
    dx = max(0, abs(x - cx) - (w / 2 - r))
    dy = max(0, abs(y - cy) - (h / 2 - r))
    return dx * dx + dy * dy <= r * r


def color(x, y, small):
    base = (3, int(156 - 42 * y / 100), int(111 - 26 * y / 100))
    if small:
        x, y = (x - 50) * 1.22 + 50, (y - 50) * 1.22 + 50
    if not (13 < x < 91 and 9 < y < 84):
        return base
    if (x - 69) ** 2 + (y - 56) ** 2 <= 3.5 ** 2:
        return (221, 255, 234)
    if rounded(x, y, 76, 56, 32, 18, 9):
        return base
    if rounded(x, y, 50, 56, 65, 45, 10):
        return (243, 255, 250)
    u, v = x - 46, y - 36
    if rounded(.93 * u - .368 * v, .368 * u + .93 * v, 0, 0, 49, 24, 5):
        return (135, 242, 184)
    return base


def draw(size, name, small=False):
    scale = 3
    buf = bytearray()
    for row in range(size):
        buf.append(0)
        for col in range(size):
            r = g = b = 0
            for i in range(scale):
                for j in range(scale):
                    rgb = color((col + (i + .5) / scale) * 100 / size,
                                (row + (j + .5) / scale) * 100 / size, small)
                    r += rgb[0]
                    g += rgb[1]
                    b += rgb[2]
            buf.extend((r // 9, g // 9, b // 9))
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0))
    (OUT / name).write_bytes(data + chunk(b'IDAT', compress(buf, 9)) + chunk(b'IEND', b''))


for size in (192, 512):
    draw(size, f'icon-{size}.png')
draw(180, 'apple-touch-icon.png')
draw(512, 'maskable-512.png', small=True)
