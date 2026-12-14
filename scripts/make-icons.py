"""Generates the app icons (public/icons/icon-192.png, icon-512.png): a camera-lens motif. No dependencies."""
import math, struct, zlib, sys

def png(path, size):
    bg = (21, 22, 26); coral = (255, 122, 89); light = (236, 236, 241)
    rows = []
    c = (size - 1) / 2
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            # rounded-square mask (maskable-safe: content stays inside the central ~80%)
            dx, dy = abs(x - c), abs(y - c)
            r = size * 0.22; half = size / 2
            ex, ey = max(dx - (half - r), 0), max(dy - (half - r), 0)
            inside = (ex * ex + ey * ey) <= r * r
            d = math.hypot(x - c, y - c) / size
            col = bg
            if d < 0.30: col = coral
            if d < 0.22: col = bg
            if d < 0.15: col = light
            if d < 0.075: col = coral
            row += bytes(col) + (b'\xff' if inside else b'\x00')
        rows.append(bytes(row))
    raw = b''.join(rows)
    def chunk(t, data):
        return struct.pack('>I', len(data)) + t + data + struct.pack('>I', zlib.crc32(t + data) & 0xffffffff)
    out = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) \
        + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(out)

for s in (192, 512):
    png(f'public/icons/icon-{s}.png', s)
print('icons written')
