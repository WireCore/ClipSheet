#!/bin/sh
# Run before heavy work (build, browser tests): fails when free RAM or disk space is too low.
# Usage: guard.sh [folder on the disk to check] [GB needed there]
ram=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo)
disk=$(df -Pk "${1:-$(dirname "$0")/..}" | awk 'NR == 2 { print int($4 / 1048576) }')
need=${2:-4}
status=0
# "! -ge" instead of "-lt": a value that could not be read must fail, too
if ! [ "$ram" -ge 3000 ] 2>/dev/null; then
    echo "not enough RAM: ${ram:-unknown} MB available, need 3000 MB"
    status=1
fi
if ! [ "$disk" -ge "$need" ] 2>/dev/null; then
    echo "not enough disk space: ${disk:-unknown} GB free, need $need GB"
    status=1
fi
[ "$status" -eq 0 ] && echo "ok: $ram MB RAM, $disk GB disk"
exit "$status"
