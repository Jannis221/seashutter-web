#!/usr/bin/env bash
# Baut den H.264-Decoder von FFmpeg für Android (arm64) neu und legt ihn unter
# android/app/src/main/cpp/ffmpeg ab. Nur unter Linux oder macOS nötig, wenn
# sich die Version ändert; die App selbst baut mit den fertigen Dateien.
#
#   NDK=/pfad/zum/ndk/28.2.13676358 tool/ffmpeg/build.sh
#
# Neue Fassung: Quelltext auch in website/quelltext ablegen (siehe website/README.md).
#
# Bewusst nur H.264 und nur LGPL-Teile (kein --enable-gpl, kein --enable-nonfree),
# als eigene .so-Dateien, damit man sie austauschen kann (LGPL 2.1, § 6).
set -euo pipefail

VERSION=n9.1
API=24
HERE=$(cd "$(dirname "$0")/../.." && pwd)
OUT=$HERE/android/app/src/main/cpp/ffmpeg
WORK=${WORK:-$(mktemp -d)}
case $(uname) in Darwin) HOST=darwin-x86_64 ;; *) HOST=linux-x86_64 ;; esac
BIN=$NDK/toolchains/llvm/prebuilt/$HOST/bin

[ -d "$WORK/ffmpeg" ] || git clone -q --depth 1 -b "$VERSION" https://github.com/FFmpeg/FFmpeg.git "$WORK/ffmpeg"
cd "$WORK/ffmpeg"
./configure --prefix="$WORK/out" --target-os=android --arch=aarch64 --enable-cross-compile \
  --cc="$BIN/aarch64-linux-android$API-clang" --cxx="$BIN/aarch64-linux-android$API-clang++" \
  --ar="$BIN/llvm-ar" --nm="$BIN/llvm-nm" --ranlib="$BIN/llvm-ranlib" --strip="$BIN/llvm-strip" \
  --disable-everything --disable-autodetect --disable-doc --disable-programs --disable-network \
  --disable-avdevice --disable-avfilter --disable-avformat --disable-swscale --disable-swresample \
  --enable-shared --disable-static --enable-pic --enable-decoder=h264 \
  --extra-ldflags="-Wl,-z,max-page-size=16384 -Wl,--build-id=none"
make -j"$(getconf _NPROCESSORS_ONLN)" install

rm -rf "$OUT/include" "$OUT/arm64-v8a"
mkdir -p "$OUT/arm64-v8a"
# Nur die Kopfdateien, die soft_video.cpp braucht.
cd "$OUT/.."
"$BIN/aarch64-linux-android$API-clang++" -MM -I "$WORK/out/include" soft_video.cpp | tr -s ' \\' '\n' |
  grep "^$WORK/out/include/" | while read -r f; do
    mkdir -p "$OUT/include/$(dirname "${f#"$WORK/out/include/"}")"
    cp "$f" "$OUT/include/${f#"$WORK/out/include/"}"
  done
for lib in avcodec avutil; do
  "$BIN/llvm-strip" --strip-unneeded -o "$OUT/arm64-v8a/lib$lib.so" "$WORK/out/lib/lib$lib.so"
done
ls -l "$OUT/arm64-v8a"
