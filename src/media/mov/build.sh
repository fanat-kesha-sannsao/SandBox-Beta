#!/bin/sh
# Rebuilds prores.wasm from prores.c.
# Needs Zig 0.17.1 (`pip install ziglang==0.17.1`, or a zig binary on PATH), as stretch.wasm does.
# The generated prores.wasm is committed, so building SandBox itself does not need Zig.
set -eu
cd "$(dirname "$0")"
if command -v zig >/dev/null 2>&1; then ZIG="zig"; else ZIG="python3 -m ziglang"; fi
$ZIG version | grep -qx '0.17.1' || { echo "expected Zig 0.17.1" >&2; exit 1; }
$ZIG cc -target wasm32-freestanding -mcpu=generic+simd128+bulk_memory+nontrapping_fptoint+sign_ext \
	-std=c11 -O3 -ffast-math -fno-builtin-memset -Wall -Wextra -nostdlib \
	-Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=65536 \
	-o prores.wasm prores.c
ls -l prores.wasm
