# Huge files

Does reading 20 frames from files far beyond 2, 4 and 10 GB work, with the right frames, little memory and no crash?
Too large for the automated tests, so this is run by hand.

## How to repeat

1. `tools/bigfiles.sh <folder>` writes the five files that have to pass (needs Docker and 37 GB). More files:
   `tools/bigfiles.sh <folder> big.ts noindex.avi hevc4k.mp4` (another 12 GB).
2. `npm run build:e2e`, then `npm run preview:e2e`, and open `http://localhost:4173/tests/e2e/pages/engine.html`.
3. Choose a file, then run in the console:

    ```js
    const loop = 120; // seconds; 20 for hevc4k.mp4
    const { duration, reader } = await api.probe();
    const times = Array.from({ length: 20 }, (_, i) => ((i + 0.5) * duration) / 20);
    console.time('frames');
    const frames = await api.bigfile(times);
    console.timeEnd('frames');
    console.log(reader);
    console.table(frames.map((frame) => ({ ...frame, expected: Math.floor(frame.time % loop) })));
    ```

4. Read the memory of the tab in the browser's task manager while it works.
5. Delete the folder.

Every frame carries its second as a row of black and white cells; `second` is what was read from the picture. The
files repeat a source of 120 s (`hevc4k.mp4`: 20 s), so a frame that is wrong by an exact multiple of that would go
unnoticed. An offset cut to 31 or 32 bits would not: 2^31 and 2^32 bytes are no such multiple in any of the files.
Each repetition is 0.02 to 0.05 s longer than the source, which adds up: for a time close to a full second, the
second before is right, too.

## Result of 2026-12-25: passed

Microsoft Edge 159 (headless) on Windows, not Chrome. Desktop PC with 12 cores, 64 GB RAM, a dedicated graphics card
and an NVMe SSD. The files had been written shortly before, so parts may have come from the system's file cache; an
external hard disk will be slower.

Per file a new browser, 20 frames evenly spread over the whole video at 480 x 270, plus 10 to 14 single positions:
start, last seconds, very end, and both sides of the 2, 4 and 8 GiB marks. The five files that have to pass were then
read again with the 20 times moved to different seconds, away from full ones; the table has the range of both runs. All
pictures are 1920 x 1080 at 25 fps with a keyframe every 5 s, H.264 with 100 Mbit/s, the others with 40 Mbit/s.

| File     | Content     | Size      | Reader     | Opening | 20 frames    | Right frames | Peak memory of the tab |
| -------- | ----------- | --------- | ---------- | ------- | ------------ | ------------ | ---------------------- |
| big.mp4  | H.264, AAC  | 10.75 GiB | Mediabunny | 0.1 s   | 3.3 to 4.2 s | 20/20, 14/14 | 218 MB                 |
| big.mkv  | H.264, AAC  | 10.75 GiB | Mediabunny | 0.2 s   | 3.6 to 4.6 s | 20/20, 14/14 | 382 MB                 |
| big.avi  | MPEG-4, MP3 | 2.24 GiB  | FFmpeg     | 0.2 s   | 16 to 18 s   | 20/20, 10/10 | 121 MB                 |
| huge.avi | MPEG-4, MP3 | 5.60 GiB  | FFmpeg     | 0.2 s   | 17 to 19 s   | 20/20, 12/12 | 133 MB                 |
| big.wmv  | WMV2, WMA   | 2.26 GiB  | FFmpeg     | 0.2 s   | 23 to 26 s   | 20/20, 10/10 | 120 MB                 |

Memory is the private memory of the tab's process, sampled about every 0.6 s, so short peaks can be missing. The
whole browser with all its processes stayed below 1.1 GB (private) and 1.5 GB (working set).

All five one after another in one tab, then big.mp4 again: the same frames and times, peak 487 MB (big.mkv). Between
the files the tab went back to 91 to 288 MB, and to 94 MB after a garbage collection at the end.

## More files

| File        | Content                   | Size     | Reader     | Opening | 20 frames | Right frames | Peak memory of the tab |
| ----------- | ------------------------- | -------- | ---------- | ------- | --------- | ------------ | ---------------------- |
| big.ts      | H.264, no stated duration | 5.49 GiB | Mediabunny | 0.5 s   | 7 s       | 20/20, 12/12 | 433 MB                 |
| hevc4k.mp4  | H.265, 3840 x 2160        | 2.35 GiB | FFmpeg     | 1.0 s   | 365 s     | 20/20, 10/10 | 304 MB                 |
| noindex.avi | MPEG-4, cut off, no index | 2.79 GiB | FFmpeg     | 0.8 s   | see below | 4/4          | 348 MB                 |

## Findings

- The size of a file hardly matters. What takes time is decoding from the keyframe before the wanted frame.
- H.264 is decoded by the browser, the rest by FFmpeg in WebAssembly on one thread, about 1 s per frame here.
- 4K H.265 without support by the browser is slow: mostly 4 to 35 s per frame, depending on the distance to the
  keyframe. This Edge had no H.265 decoder. The result is right and the memory stays low.
- An AVI without index gets slower the later the frame is: 1.5 s at 0:30, 58 s at 2:30, 110 s at 5:00 and 182 s at 8:20,
  most likely because it is decoded from the start each time. 20 frames of this file would take more than half an hour
  (estimated, not measured). The pictures are right.
- MPEG-TS does not state its duration. Finding it does not read the whole file.
