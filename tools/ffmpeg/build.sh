#!/bin/sh
# Builds src/engine/ffmpeg-core. Runs itself in the Emscripten container; the build tree is gone when that ends.
set -e
version=9.1
sha256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433

if [ ! -f /.dockerenv ]; then
    cd "$(dirname "$0")/../.."
    sh tools/guard.sh
    exec docker run --rm --init --memory=3g --memory-swap=3g -e OWNER="$(id -u):$(id -g)" \
        -v "$PWD/tools/ffmpeg:/tools:ro" -v "$PWD/src/engine/ffmpeg-core:/out" \
        emscripten/emsdk:7.0.5@sha256:b65cf3fb6a6737d45401458342164e1e5a1f20b5917bc4dc6c445bae6a0f10c1 sh /tools/build.sh
fi

mkdir /build
cd /build
curl -fsSLO "https://ffmpeg.org/releases/ffmpeg-$version.tar.xz"
echo "$sha256  ffmpeg-$version.tar.xz" | sha256sum -c
tar xf "ffmpeg-$version.tar.xz"
cd "ffmpeg-$version"

emconfigure ./configure \
    --cc=emcc --ar=emar --ranlib=emranlib --nm=emnm \
    --enable-cross-compile --target-os=none --arch=wasm \
    --disable-autodetect --disable-runtime-cpudetect --disable-debug \
    --disable-everything --disable-programs --disable-doc --disable-network --disable-pthreads --disable-asm \
    --disable-encoders --disable-muxers --disable-avdevice --disable-avfilter --disable-swresample --enable-swscale \
    --enable-demuxer=avi,asf,flv,mpegps,mpegvideo,mpegts,mov,matroska \
    --enable-decoder=h264,hevc,vp8,vp9,mpeg1video,mpeg2video,mpeg4,msmpeg4v1,msmpeg4v2,msmpeg4v3,wmv1,wmv2,wmv3,vc1,flv,h263,vp6,vp6f,mjpeg,dvvideo,cinepak,indeo3,indeo5,svq3,rawvideo \
    --enable-parser=h264,hevc,mpegvideo,mpeg4video,vc1,vp8,vp9,mjpeg

for option in GPL NONFREE VERSION3; do
    if ! grep -q "^#define CONFIG_$option 0$" config.h; then
        echo "CONFIG_$option must be 0: the core has to stay LGPL-2.1-or-later" >&2
        exit 1
    fi
done

make -j2

emcc -O3 -Wall -I. /tools/shim.c \
    libavformat/libavformat.a libavcodec/libavcodec.a libswscale/libswscale.a libavutil/libavutil.a \
    -sMODULARIZE -sEXPORT_ES6 -sEXPORT_NAME=createCore -sENVIRONMENT=worker,node \
    -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=1GB -sSTACK_SIZE=5MB \
    -sFILESYSTEM=0 -sDYNAMIC_EXECUTION=0 -sEXPORTED_RUNTIME_METHODS=UTF8ToString,HEAPU8 \
    --no-entry -o /out/ffmpeg-core.mjs

cp COPYING.LGPLv2.1 /out/
cd /out
chmod 644 ffmpeg-core.wasm
sha256sum ffmpeg-core.mjs ffmpeg-core.wasm >SHA256SUMS
chown "$OWNER" ./*
ls -l
