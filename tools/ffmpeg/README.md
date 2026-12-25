# FFmpeg core

`src/engine/ffmpeg-core` is FFmpeg compiled to WebAssembly together with `shim.c`. It only decodes: it opens a video, describes it and returns single frames as RGBA. ClipSheet uses it for everything the browser cannot decode itself. It reads the file in small pieces through a callback, so the size of the video does not matter.

|            |                                                                    |
| ---------- | ------------------------------------------------------------------ |
| FFmpeg     | 9.1 (tag `n9.1`)                                                   |
| Source     | <https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz>                    |
| SHA-256    | `1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433` |
| Emscripten | 7.0.5 (`emscripten/emsdk:7.0.5`, pinned by digest in `build.sh`)   |
| Size       | 4.56 MB, 1.47 MB with gzip (`ffmpeg-core.wasm`)                    |

The checksum was computed from the official release archive after its signature had been verified with the FFmpeg release key (fingerprint `FCF9 86EA 15E6 E293 A564 4F10 B432 2F04 D676 58D8`).

## Rebuild

Needs Docker, about 3 GB of RAM and a few minutes:

```sh
sh tools/ffmpeg/build.sh
npm test -- ffmpeg-core
```

The result is committed and CI does not rebuild it. To check the committed files:

```sh
cd src/engine/ffmpeg-core && sha256sum -c SHA256SUMS
```

The configure and link flags are in `build.sh`, the functions and error codes are described in `shim.c`.

## Formats

- Containers: AVI, ASF/WMV, FLV, MPEG-PS, raw MPEG video, MPEG-TS, MP4/MOV, Matroska/WebM
- Video: H.264, HEVC, VP6, VP8, VP9, MPEG-1, MPEG-2, MPEG-4, MS MPEG-4 v1 to v3, WMV 7 to 9, VC-1, Sorenson H.263 (FLV), H.263, MJPEG, DV, Cinepak, Indeo 3 and 5, SVQ3, raw video

There are no encoders, muxers, audio decoders or network protocols. AV1 is missing because FFmpeg's own decoder needs a GPU; compressed MP4 and Matroska headers are missing because zlib is not linked.

## License

The core, including `shim.c`, is licensed under the LGPL-2.1-or-later, see `src/engine/ffmpeg-core/COPYING.LGPLv2.1`. It is built without `--enable-gpl` and `--enable-nonfree`, and `build.sh` stops if the configuration says otherwise. FFmpeg is used unmodified; the source is the archive above.

The core stays a separate file next to the app, so it can be replaced: build your own version with `build.sh` and swap `ffmpeg-core.wasm` and `ffmpeg-core.mjs`.
