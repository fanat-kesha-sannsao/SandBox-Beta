"""Copies a movie with another graphics mode in its video media headers: 256 states straight alpha, 257 colors
multiplied over white, 258 over black (QuickTime File Format, "Graphics modes").

    python3 vmhd.py in.mov out.mov 258"""
import sys

src, dst, mode = sys.argv[1], sys.argv[2], int(sys.argv[3])
b = bytearray(open(src, 'rb').read())
at, n = b.find(b'vmhd'), 0
while at >= 0:
    b[at + 8:at + 10] = mode.to_bytes(2, 'big')
    n += 1
    at = b.find(b'vmhd', at + 4)
assert n == 1, f'{n} video media headers'
open(dst, 'wb').write(b)
