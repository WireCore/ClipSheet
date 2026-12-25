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

4. To rule such cases out, repeat it with times in the middle of a second that hit different seconds of the source:

    ```js
    const middle = times.map((time, i) => {
        const moved = time + ((((i * 7) % 20) / 20 - 0.475) * 0.6 * duration) / 20;
        return moved - ((moved % loop) % 1) + 0.5;
    });
    console.table(await api.bigfile(middle));
    ```

    Then single positions: the start, 2.4 s before and after 2, 4 and 8 GiB, and the end:

    ```js
    const { size } = api.file();
    const marks = [2, 4, 8].map((gib) => ((gib * 2 ** 30) / size) * duration).filter((mark) => mark < duration);
    const single = [0, 7.5, ...marks.flatMap((mark) => [mark - 2.4, mark + 2.4]), duration - 1.5, duration];
    console.table(await api.bigfile(single));
    ```

5. Read the memory of the tab in the browser's task manager while it works.
6. Delete the folder.

Every frame carries its second as a row of black and white cells; `second` is what was read from the picture. The
files repeat a source of 120 s (`hevc4k.mp4`: 20 s), so a frame that is wrong by an exact multiple of that would go
unnoticed. An offset cut to 31 or 32 bits would not: 2^31 and 2^32 bytes are no such multiple in any of the files.
For times close to a full second, the second before can be right, too, for two reasons that lie in the files:

- Each repetition is 0.02 to 0.04 s longer than the source, which adds up. `expected` above ignores that and is up to
  0.4 s ahead at the end of `huge.avi`. For exact values, use the duration divided by the number of repetitions as
  `loop` (mp4 and mkv 8, `big.avi`, `big.wmv` and `big.ts` 4, `huge.avi` and `hevc4k.mp4` 10; `noindex.avi` 120.04).
- The AVI files have an empty second video packet, so every frame after the first is one frame (0.04 s) late.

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

After the change for files without index (see below), the three files that FFmpeg reads were measured again: 20 frames
in 16 s (big.avi), 19 s (huge.avi) and 28 s (big.wmv), all frames right, at most 132 MB.

## More files

| File        | Content                   | Size     | Reader     | Opening | 20 frames | Right frames | Peak memory of the tab |
| ----------- | ------------------------- | -------- | ---------- | ------- | --------- | ------------ | ---------------------- |
| big.ts      | H.264, no stated duration | 5.49 GiB | Mediabunny | 0.5 s   | 7 s       | 20/20, 12/12 | 433 MB                 |
| hevc4k.mp4  | H.265, 3840 x 2160        | 2.35 GiB | FFmpeg     | 1.0 s   | 365 s     | 20/20, 10/10 | 304 MB                 |
| noindex.avi | MPEG-4, cut off, no index | 2.79 GiB | FFmpeg     | 0.8 s   | 29 s      | 20/20, 10/10 | 327 MB                 |

## Findings

- The size of a file hardly matters. What takes time is decoding from the keyframe before the wanted frame.
- H.264 is decoded by the browser, the rest by FFmpeg in WebAssembly on one thread, about 1 s per frame here.
- 4K H.265 without support by the browser is slow: mostly 4 to 35 s per frame, depending on the distance to the
  keyframe. This Edge had no H.265 decoder. The result is right and the memory stays low.
- An MPEG-4 AVI without index is read about once in total, as long as the times ascend (up to twice if keyframes are
  rare): FFmpeg then notes where the keyframes are, and only the part from the last keyframe before each frame is
  decoded. With other codecs, e.g. H.264, FFmpeg cannot tell the keyframes of such an AVI. Each frame is then searched
  anew, which costs a few keyframe distances per frame, whatever the size of the file (not measured here). Before this was built in, the file was decoded
  from the start for each frame: 58 s for a frame at 2:30, 182 s for one at 8:20.
- The duration of such a file is an estimate, here 1.3 s too long. Times past the real end give the last frame.
- MPEG-TS does not state its duration. Finding it does not read the whole file.
