# ClipSheet

Turns a video into one overview image: a grid of frames with their times, below a header with name, length and format. It runs entirely in the browser. Videos are only read and never uploaded.

**Web address:** <https://wirecore.github.io/ClipSheet/>

![ClipSheet with four test videos: the list on the left, the overview image in the middle, the settings on the right](docs/screenshot.png)

- Opens single videos, many at once, or whole folders.
- Grid, labels, fonts, colors, logo and background can be set and kept as templates. Every frame can be swapped for another one.
- Saves JPG or PNG, on request with the single frames.
- Eleven languages.

## Privacy

- Videos and images stay on your computer. The app loads its own files from the server it came from and contacts no other.
- No tracking, no cookies, no account.
- Your browser stores your settings, your templates and the pictures you chose for them. It does not store videos, results or file names.
- Saved images contain no metadata.

## Browsers

| Browser        | State                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Microsoft Edge | Version 159 on Windows 10: opened and saved H.264, H.265, WebM, AVI and WMV, a folder with 20 videos, and MP4 and MKV files over 10 GB |
| Firefox        | Version 162 on Windows 10: the same with single files; choosing a folder is not tested                                                 |
| Chrome         | Version 159 on Windows 10, by hand: opened MP4 and saved into a folder                                                                 |
| Safari         | Not tested yet                                                                                                                         |

The tests in Edge and Firefox were driven by scripts and saved the images as downloads. Drag and drop, opening a folder, and saving many videos into a real folder still have to be tested by hand. Neither browser could decode H.265 itself, so it ran through the add-on described below; a browser with its own decoder is not tested. [tests/manual/acceptance.md](tests/manual/acceptance.md) has the details.

The app needs at least Chrome or Edge 111, Firefox 128 or Safari 17.4. This follows from the documentation of the features it uses; the oldest versions were not tested. Up to version 129, Firefox gives pages no access to its video decoders, so every video runs through the add-on. A browser that is too old to start the app shows a hint instead.

## Limits

- AVI, WMV, FLV, MPG, and H.265 where the browser cannot decode it, need an add-on of 4.6 MB. The app loads it from its own server with the first such video. Without a connection these formats only work after that.
- Everything else, such as languages and fonts, is loaded in the background after the start. Once that is done, the app needs no connection as long as the page stays open. If the browser is set to save data, these parts are only loaded when they are needed. In the installed Firefox, only saving was tested without a connection, not opening another video.
- Images are saved as downloads. Saving into a folder instead needs a browser that gives web pages access to folders.
- The add-on cannot decode AV1. Such videos depend on the browser.

## Development

Needs Node 22.13 or later. The browser tests also need Docker and about 3 GB of free memory.

```sh
npm ci
npm run dev     # local server
npm run build   # the finished app in dist
npm test        # unit tests
npm run e2e     # browser tests in the Playwright image
```

`dist` contains only static files, which any web server can deliver from any folder. See [CONTRIBUTING.md](CONTRIBUTING.md) for all checks and for releases, and [SECURITY.md](SECURITY.md) for reporting a vulnerability.

## License

[MIT](LICENSE), except for the FFmpeg core in `src/engine/ffmpeg-core`, which is LGPL-2.1-or-later. See [tools/ffmpeg](tools/ffmpeg/README.md). All other components and their licenses are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
