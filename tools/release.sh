#!/bin/sh
# Creates the release and its tag for the version in package.json, unless it exists. Runs in pages.yml.
# The LGPL requires the source code of the FFmpeg core next to it, so that is attached.
set -e
cd "$(dirname "$0")/.."
tag=$(node -p 'require("./package.json").version')
if gh release view "$tag" >/dev/null 2>&1; then
    echo "Release $tag exists"
    exit
fi

eval "$(grep -E '^(version|sha256)=[0-9a-f.]+$' tools/ffmpeg/build.sh)"
source="ffmpeg-$version.tar.xz"
dir=$(mktemp -d)
curl -fsSL --retry 3 -o "$dir/$source" "https://ffmpeg.org/releases/$source"
echo "$sha256  $dir/$source" | sha256sum -c

gh release create "$tag" "$dir/$source" --target "$COMMIT" --title "ClipSheet $tag" --generate-notes \
    --notes "Use it at https://wirecore.github.io/ClipSheet/

\`$source\` is the unmodified source code of FFmpeg, which this version contains in compiled form under the LGPL-2.1-or-later. You do not need it to use ClipSheet. How it was built: [tools/ffmpeg](https://github.com/$GH_REPO/tree/$tag/tools/ffmpeg)."
