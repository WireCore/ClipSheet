# ClipSheet

Turns a local video into a preview image, entirely in the browser. Videos are only read and never uploaded.

**Under construction.** Not usable yet.

## Development

Node 22 and npm. The browser tests run in the official Playwright Docker image.

```sh
npm install
npm run dev
npm run build
npm test
npm run e2e
```

## License

[MIT](LICENSE), except for the FFmpeg core in `src/engine/ffmpeg-core`, which is LGPL-2.1-or-later. See [tools/ffmpeg](tools/ffmpeg/README.md). All other components and their licenses are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
