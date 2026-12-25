#!/bin/sh
# Generates the synthetic test videos in tests/fixtures. Runs itself in a Debian container that brings FFmpeg.
set -e
if [ ! -f /.dockerenv ]; then
    cd "$(dirname "$0")/../.."
    exec docker run --rm --init --memory=3g --memory-swap=3g -e OWNER="$(id -u):$(id -g)" \
        -v "$PWD/tools/fixtures:/tools:ro" -v "$PWD/tests/fixtures:/out" -w /out \
        debian:stable-slim@sha256:09afc6087a444deec19abd798c3329eb75ced50e45e37455e4fe638ef4bc84db sh /tools/make.sh
fi

apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -qq --no-install-recommends ffmpeg >/dev/null

# Left half: gradient. Right half: the brightness is the current second.
pattern='if(lt(X,W/2),40+X,16+20*floor(T))'

# video <luma expression> <seconds> <size> <output options and file...>
video() {
    luma=$1 seconds=$2 size=$3
    shift 3
    ffmpeg -v error -y -f lavfi -i "color=black:s=$size:r=25:d=$seconds,format=yuv420p,geq=lum='$luma':cb=128:cr=128" \
        -f lavfi -i "sine=frequency=440:duration=$seconds" \
        -map 0:v -map_metadata -1 -fflags +bitexact -flags:v +bitexact -flags:a +bitexact "$@"
}
# Drops the SEI units in which the encoders store their settings
no_sei='filter_units=remove_types=6'

video "$pattern" 10 320x180 -c:v libvpx-vp9 -b:v 100k vp9.webm
video "$pattern" 10 320x180 -c:v libvpx-vp9 -b:v 100k vp9.mkv
video "$pattern" 10 320x180 -c:v libx264 -bsf:v "$no_sei" h264.mp4
# Keyframes only every 3 s: MPEG-TS has no index, so seeks land between keyframes
video "$pattern" 10 320x180 -c:v libx264 -g 75 -sc_threshold 0 -bsf:v "$no_sei" h264.ts
video "$pattern" 10 320x180 -c:v libx265 -x265-params log-level=error:info=0 -tag:v hvc1 hevc.mp4
video "$pattern" 10 320x180 -map 1:a -c:a libmp3lame -b:a 32k -c:v mpeg4 -bf 2 -q:v 5 mpeg4.avi
video "$pattern" 10 320x180 -c:v wmv2 -q:v 5 wmv2.wmv
video "$pattern" 10 320x180 -c:v flv1 -q:v 5 flv1.flv
video "$pattern" 10 320x180 -map 1:a -c:a mp2 -b:a 32k -ar 44100 -c:v mpeg2video -q:v 5 mpeg2.mpg
video "$pattern" 10 720x576 -vf setsar=16/15 -c:v mpeg4 -q:v 20 -g 100 anamorphic.avi
video "if(lt(T,3),16,$pattern)" 10 320x180 -c:v libvpx-vp9 -b:v 100k black-start.webm
video "$pattern" 3 320x180 -c:v libvpx-vp9 -b:v 100k short.webm

# -display_rotation counts counterclockwise: -90 asks the player to turn the picture 90 degrees clockwise
ffmpeg -v error -y -display_rotation -90 -i h264.mp4 -c copy -map_metadata -1 -fflags +bitexact rotated.mp4
ffmpeg -v error -y -display_rotation -90 -i vp9.webm -c copy -map_metadata -1 -fflags +bitexact rotated-vp9.mp4

# The moov atom sits at the end, so the cut removes it
head -c $(($(stat -c %s h264.mp4) * 60 / 100)) h264.mp4 >broken.mp4

chown "$OWNER" ./*
