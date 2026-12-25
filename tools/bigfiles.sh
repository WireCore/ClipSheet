#!/bin/sh
# Generates the huge videos for tests/manual/bigfiles.md. Runs itself in a Debian container that brings FFmpeg.
# Usage: tools/bigfiles.sh <folder> [file...]   Without files: the five that have to pass (37 GB with their sources).
# More files: big.ts, noindex.avi, hevc4k.mp4
set -e
if [ ! -f /.dockerenv ]; then
    if [ -z "$1" ]; then
        echo "usage: $0 <folder> [file...]" >&2
        exit 1
    fi
    mkdir -p "$1"
    out=$(cd "$1" && pwd)
    shift
    cd "$(dirname "$0")"
    exec docker run --rm --init --memory=3g --memory-swap=3g --cpus=4 -e OWNER="$(id -u):$(id -g)" \
        -v "$PWD:/tools:ro" -v "$out:/out" -w /out \
        debian:stable-slim@sha256:09afc6087a444deec19abd798c3329eb75ced50e45e37455e4fe638ef4bc84db \
        sh /tools/bigfiles.sh "$@"
fi

apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -qq --no-install-recommends ffmpeg >/dev/null
[ $# -gt 0 ] || set -- big.mp4 big.mkv big.avi huge.avi big.wmv

# Other work may need the memory: wait up to 20 minutes for it. The largest file has 12 GB.
guard() {
    tries=0
    until sh /tools/guard.sh /out 15; do
        tries=$((tries + 1))
        [ "$tries" -lt 40 ] || exit 1
        sleep 30
    done
}

# Moving test picture with noise. The top ninth has 12 cells: the second as 10 bits (lowest first, white is 1), then
# one cell that is always white and one that is always black.
# source <file> <seconds> <size> <output options...>
source() {
    clip=$1 seconds=$2 size=$3
    shift 3
    [ ! -f "$clip" ] || return 0
    guard
    echo "encoding $clip"
    width=${size%x*} height=${size#*x}
    ffmpeg -v error -y -f lavfi -i "testsrc2=s=$size:r=25:d=$seconds,noise=alls=40:allf=t,format=yuv420p" \
        -f lavfi -i "color=black:s=12x2:r=25:d=$seconds,format=yuv420p,geq=lum='if(eq(X,10)+lt(X,10)*mod(floor(floor(T+0.001)/pow(2,X)),2),235,16)':cb=128:cr=128,scale=$width:$((height / 9 / 2 * 2)):flags=neighbor" \
        -f lavfi -i "sine=frequency=440:sample_rate=48000:duration=$seconds" \
        -filter_complex '[0][1]overlay=format=yuv420[v]' -map '[v]' -map 2:a -g 125 "$@" "part-$clip"
    mv "part-$clip" "$clip"
    chown "$OWNER" "$clip"
}
h264() { source source-h264.mp4 120 1920x1080 -c:v libx264 -preset ultrafast -bf 2 -b:v 100M -maxrate 100M -bufsize 100M -c:a aac; }
mpeg4() { source source-mpeg4.avi 120 1920x1080 -c:v mpeg4 -sc_threshold 1000000000 -b:v 40M -c:a libmp3lame; }

# loop <source> <times> <file>
loop() {
    guard
    echo "writing $3"
    ffmpeg -v error -y -stream_loop $(($2 - 1)) -i "$1" -map 0 -c copy "$3"
}

for file in "$@"; do
    case $file in
    big.mp4 | big.mkv)
        h264
        loop source-h264.mp4 8 "$file"
        ;;
    big.ts)
        h264
        loop source-h264.mp4 4 "$file"
        ;;
    big.avi)
        mpeg4
        loop source-mpeg4.avi 4 "$file"
        ;;
    huge.avi)
        mpeg4
        loop source-mpeg4.avi 10 "$file"
        ;;
    noindex.avi)
        # Like a recording that was cut off: written to a pipe, FFmpeg puts no index into the header, and the end with
        # the other index is missing. The header states the lengths as 0.
        mpeg4
        guard
        echo "writing $file"
        ffmpeg -v error -stream_loop 9 -i source-mpeg4.avi -map 0 -c copy -f avi - 2>/tmp/errors |
            head -c 3000000000 >"$file"
        # FFmpeg always ends with an error here, because head stops reading: only the size tells whether it worked
        if [ "$(stat -c %s "$file")" -ne 3000000000 ]; then
            cat /tmp/errors >&2
            exit 1
        fi
        perl -e 'open $f, "+<", $ARGV[0]; binmode $f; read $f, $head, 8192;
            $head =~ s/(avih.{20}).{4}/$1\0\0\0\0/s; $head =~ s/(strh.{36}).{4}/$1\0\0\0\0/gs;
            seek $f, 0, 0; print $f $head' "$file"
        ;;
    big.wmv)
        source source-wmv2.wmv 120 1920x1080 -c:v wmv2 -sc_threshold 1000000000 -b:v 40M -c:a wmav2
        loop source-wmv2.wmv 4 "$file"
        ;;
    hevc4k.mp4)
        source source-hevc4k.mp4 20 3840x2160 -c:v libx265 -preset ultrafast -b:v 100M -maxrate 100M -bufsize 100M -tag:v hvc1 \
            -x265-params log-level=none:pools=4 -c:a aac
        loop source-hevc4k.mp4 10 "$file"
        ;;
    *)
        echo "unknown file: $file" >&2
        exit 1
        ;;
    esac
    chown "$OWNER" "$file"
done
ls -l
