#!/bin/sh
# Builds app/emu/mgba.wasm: mGBA's Game Boy Advance core for WebAssembly, without threads, with the Play screen's API
# from emu/core.c. Needs clang 18 with its WebAssembly linker, the WASI C library and compiler-rt for wasm32 (Ubuntu:
# clang-18 lld-18 wasi-libc libclang-rt-18-dev-wasm32), CMake, make and git.
#   emu/build.sh [work dir]
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(dirname "$HERE")
WORK=${1:-${TMPDIR:-/tmp}/rr-emu-build}
MGBA_COMMIT=134f58970928c8459f628e931f8ce00e70c4912f
SRC=$WORK/mgba
BUILD=$WORK/build
mkdir -p "$WORK"
if [ ! -d "$SRC/.git" ]; then
	git clone https://github.com/mgba-emu/mgba.git "$SRC"
fi
git -C "$SRC" fetch --depth 1 origin "$MGBA_COMMIT" 2>/dev/null || true
git -C "$SRC" checkout -q "$MGBA_COMMIT"

# The library: configured as Linux so mGBA brings in its POSIX file code, which WASI provides; no threads (no
# pthread.h for wasm32-wasi), no frontends, no Game Boy core, no debuggers or scripting.
AR=$(command -v llvm-ar-18 || command -v llvm-ar)
RANLIB=$(command -v llvm-ranlib-18 || command -v llvm-ranlib)
WASI_FLAGS="-D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_MMAN -D_WASI_EMULATED_PROCESS_CLOCKS -D_WASI_EMULATED_GETPID"
CPU_FLAGS="-mbulk-memory -mnontrapping-fptoint"
# mGBA reads MINIMAL_CORE from the command line (its flags.h is only for the Python bindings): without it, the core
# would call the video logger that a minimal build leaves out. 1 keeps per-game overrides.
LIB_FLAGS="$WASI_FLAGS $CPU_FLAGS -DMINIMAL_CORE=1"
cmake -S "$SRC" -B "$BUILD" -DCMAKE_SYSTEM_NAME=Linux -DCMAKE_SYSTEM_PROCESSOR=wasm32 -DCMAKE_CROSSCOMPILING=ON \
	-DCMAKE_C_COMPILER=clang-18 -DCMAKE_CXX_COMPILER=clang++-18 -DCMAKE_C_COMPILER_TARGET=wasm32-wasi \
	-DCMAKE_CXX_COMPILER_TARGET=wasm32-wasi -DCMAKE_CXX_COMPILER_WORKS=1 -DCMAKE_AR="$AR" -DCMAKE_RANLIB="$RANLIB" \
	-DCMAKE_BUILD_TYPE=Release -DM_CORE_GB=OFF -DM_CORE_GBA=ON -DENABLE_DEBUGGERS=OFF -DENABLE_SCRIPTING=OFF \
	-DUSE_LZMA=OFF -DUSE_EPOXY=OFF -DDISABLE_DEPS=ON -DDISABLE_FRONTENDS=ON -DBUILD_QT=OFF -DBUILD_SDL=OFF \
	-DBUILD_GL=OFF -DBUILD_GLES2=OFF -DBUILD_GLES3=OFF -DBUILD_STATIC=ON -DBUILD_SHARED=OFF -DMINIMAL_CORE=ON \
	-DSKIP_GIT=ON -DCMAKE_C_FLAGS="$LIB_FLAGS" >/dev/null
make -C "$BUILD" -j"$(nproc)" mgba >/dev/null

# The API, compiled with exactly the definitions the library was (struct layouts depend on them), linked as a WASI
# reactor: the worker calls _initialize once, then the emu_* exports.
DEFS=$(sed -n 's/^C_DEFINES = //p' "$BUILD/CMakeFiles/mgba.dir/flags.make")
mkdir -p "$REPO/app/emu"
# shellcheck disable=SC2086
clang-18 --target=wasm32-wasi -O3 -mexec-model=reactor $DEFS $LIB_FLAGS \
	-I"$SRC/include" -I"$SRC/src" -I"$BUILD/include" \
	"$HERE/core.c" "$BUILD/libmgba.a" \
	-lwasi-emulated-mman -lwasi-emulated-signal -lwasi-emulated-process-clocks -lwasi-emulated-getpid \
	-Wl,-z,stack-size=1048576 -Wl,--max-memory=268435456 -Wl,--strip-all \
	-o "$REPO/app/emu/mgba.wasm"
cp "$SRC/LICENSE" "$REPO/app/emu/LICENSE-mGBA.txt"
echo "built $REPO/app/emu/mgba.wasm ($(wc -c <"$REPO/app/emu/mgba.wasm") bytes) from mGBA $MGBA_COMMIT"
