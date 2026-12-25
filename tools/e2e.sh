#!/bin/sh
# Playwright runs in its official image; on CI and inside a container it runs directly.
set -e
cd "$(dirname "$0")/.."
if [ -n "$CI" ] || [ -f /.dockerenv ]; then
    exec npx playwright test "$@"
fi
exec docker run --rm --init --ipc=host --memory=3g --memory-swap=3g \
    --user "$(id -u):$(id -g)" -e HOME=/tmp -e BASE_URL \
    -v "$PWD:/work" -w /work \
    mcr.microsoft.com/playwright:v1.64.1-noble npx playwright test "$@"
