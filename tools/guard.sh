#!/bin/sh
# Run before heavy work (build, browser tests): fails when free RAM or disk space is too low.
ram=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo)
disk=$(df -Pk "$(dirname "$0")/.." | awk 'NR == 2 { print int($4 / 1048576) }')
status=0
if [ "$ram" -lt 3000 ]; then
    echo "not enough RAM: $ram MB available, need 3000 MB"
    status=1
fi
if [ "$disk" -lt 4 ]; then
    echo "not enough disk space: $disk GB free, need 4 GB"
    status=1
fi
[ "$status" -eq 0 ] && echo "ok: $ram MB RAM, $disk GB disk"
exit "$status"
