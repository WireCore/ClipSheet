# Acceptance

Does the finished app do what it promises, in real browsers and not only in the test containers? The first part was
driven by scripts, the second part needs a person and is open.

## Result of 2026-12-25: passed as far as it was checked, manual part open

- Production build with its Content-Security-Policy, served by a plain local web server.
- Windows 10 22H2, desktop PC with 12 cores, 64 GB RAM and an SSD.
- Microsoft Edge 159.0.4402.78 and Mozilla Firefox 162.0.1, both installed releases, both without a window (headless)
  and with a new profile. Chrome and Safari were not tested.

| Criterion                                                         | Edge   | Firefox          |
| ----------------------------------------------------------------- | ------ | ---------------- |
| MP4 and MKV over 10 GB, AVI and WMV over 2 GB: one image each     | passed | passed           |
| Folder with 20 videos, one unreadable, runs without another click | passed | passed, as files |
| Works offline after loading (see the exception below)             | passed | saving only      |
| No request to any other server                                    | passed | passed           |
| Saved image is the same as the preview                            | passed | passed           |
| JPG and PNG without metadata                                      | passed | passed           |
| Eleven languages, Arabic mirrored                                 | passed | four checked     |
| H.264, H.265, WebM, AVI                                           | passed | passed           |

What the scripts replaced:

- Edge: files and folders came in by a drop event that the browser itself made from paths on the disk, so the app got
  real files and a real folder. Nobody dragged anything, and the folder dialog was not used.
- Firefox: the files were set in the file input of the app; the dialog was not opened. Handing over a folder timed out,
  so "Open folder" is untested there and the 20 videos were chosen as single files.
- Images were saved as downloads. In Edge the folder dialog was removed for that, which the app takes for a browser
  without access to folders. Saving into a real folder is part of the manual list.

### Huge files

The files of [bigfiles.md](bigfiles.md), each opened in the complete app with the standard grid of 20 frames, then
saved as JPG. In Edge every file had a new browser, and the same was done again with 6 x 6 frames.

| File     | Size      | Edge: preview, saving | Memory of the tab | Firefox: preview, saving | Memory of the tab |
| -------- | --------- | --------------------- | ----------------- | ------------------------ | ----------------- |
| big.mp4  | 10.75 GiB | 5 s, 4 s              | 319 MB            | 33 s, 33 s               | 277 MB            |
| big.mkv  | 10.75 GiB | 5 s, 5 s              | 488 MB            | 33 s, 33 s               | 385 MB            |
| big.avi  | 2.24 GiB  | 17 s, 17 s            | 226 MB            | 18 s, 18 s               | 296 MB            |
| huge.avi | 5.60 GiB  | 18 s, 17 s            | 222 MB            | 19 s, 18 s               | 322 MB            |
| big.wmv  | 2.26 GiB  | 24 s, 23 s            | 218 MB            | 25 s, 25 s               | 298 MB            |

- Every frame carries its second as black and white cells. They were read from the preview and from the saved image and
  compared with the time shown for the frame: all right, 280 frames in Edge and 100 in Firefox. Times next to a full
  second can show the second before; bigfiles.md explains why that lies in the files. The test script did not allow for
  that and counted a few frames as wrong. The final comparison was calculated from its log: as a time is only shown in
  full seconds, every second that fits it counts as right, with the length of the repetitions and the AVI files being
  one frame late taken into account.
- Memory is the peak of the private memory of the tab's process, sampled about every 0.6 s or less often. In Edge it
  includes the 6 x 6 run. In Firefox all files were opened in one tab, one after another.

### Folder with 20 videos

Nineteen readable videos in eight file formats, one damaged, five of them in a subfolder, with umlauts, Greek and
Japanese names. One click on "Save all 19": 19 images after 6 s in both browsers, the damaged one listed as skipped with
the reason. Two pairs of videos that differ only in their extension got different names.

### Offline and network

- Edge: the web server was stopped after loading. Opening and saving H.264 and WebM, all languages and the pages for
  help, privacy and licenses went on working.
- Firefox: four videos were opened before the server was stopped. Afterwards they were saved as PNG and JPG, one also
  with its single frames, and Arabic, Chinese, German and English were chosen. Opening another video and the pages were
  not checked offline.
- Exception, by design: AVI, WMV, FLV, MPG and H.265 without support by the browser need an add-on of 4.6 MB, which is
  loaded with the first such video. Offline before that, the app says that a part has to be loaded once. Once it was
  loaded, a WMV file could be opened and saved offline in Edge; the other formats were not opened anew offline.
- The network log of Edge itself was recorded in three sessions. All requests that came from the app were GET requests
  to its own server; no file name appeared in the log. The HTTP log of Firefox, recorded with the huge
  files, shows only the app's server and Mozilla. The browsers contact their makers on their own, e.g. for updates;
  that has nothing to do with the page.

### Preview, saved image, metadata

- Neither browser had a decoder for H.265 here, so all H.265 videos were read with the add-on.
- Preview and saved image were compared at the size of the preview, for H.264, H.265, VP9 and MPEG-4 (Edge also WMV),
  each as PNG and JPG. About 2 % of the pixels differ clearly, which fits edges and text drawn at another size. The
  brightness of a frame differs by at most 2.6 of 255; one second makes at least 10 in these videos.
- The huge files are full of noise, which each size draws differently: 8 to 16 % of the pixels, at most 4.6 of 255 in
  brightness (red channel). The seconds in the frames were the same in both.
- About 500 saved JPG files and 9 PNG files were taken apart with a separate script. JPG: only JFIF header, tables and
  image data. PNG: only `IHDR`, `IDAT`, `IEND`. Nothing behind the end. ExifTool was not used.

### Languages

In Edge, all eleven languages were switched through with every settings tab, all "More options" and the pages for help,
privacy and licenses. No visible text was exactly an English one for which the language has its own. That does not cover
texts with placeholders or plural forms, nor dialogs, which were not opened. Right after choosing each language, the
page did not scroll sideways; this was not measured again on the other tabs and pages. In Arabic the list is on the
right and the settings are on the left. The order of the frames stays from left to right, as intended. Whether the texts
read well was not judged. Firefox: Arabic, Chinese, German, English.

### Hidden tab

Edge, tab really hidden behind another one, single frames switched on. The target was the private folder of the page
(origin private file system), which has the same interface as a real folder.

| Saving                             | Visible | Hidden                           | Hidden for 6 minutes |
| ---------------------------------- | ------- | -------------------------------- | -------------------- |
| 1 video, 21 files, folder          | 0.5 s   | 0.6 s                            | 0.6 s                |
| 19 videos, 399 files, folder       | 5.0 s   | 4.7 s                            | 4.8 s                |
| 1 video, 21 files, as downloads    | 3.4 s   | 19.5 s                           | not measured         |
| 19 videos, 399 files, as downloads | 68 s    | stopped after 90 s with 91 files | not measured         |

Downloads get slower because the app pauses shortly after each one, and browsers stretch such pauses to about a second
in hidden tabs. Since 2026-12-26 images are downloads by default in every browser, so this concerns all of them; saving
into a folder avoids it. It was measured in Edge only.

### 21 downloads

Saving one video with its single frames gave all 21 files in Edge and in Firefox. A driven browser may not ask for
permission as a normal one does, so this is on the list below, too.

## By hand on 2026-12-26

Chrome 159 on Windows 10, on the published site: opened MP4 and saved into a folder.

## Open: by hand

Windows, in Chrome and Edge unless stated otherwise:

- [ ] Folder dialog: "Open folder", choose a folder with subfolders; all videos are listed.
- [ ] Drag and drop: drag files, then a folder, from the Explorer onto the page; also in Firefox.
- [ ] Beside the videos: open a folder, save "Next to the videos", allow access; the images are beside their videos.
- [ ] Read-only folder: deny yourself writing in its security settings, save there; the app says it may not save.
- [ ] Removed drive: save many videos to a USB stick and pull it out; the run pauses, and goes on once it is back.
- [ ] Withdrawn access: take the access away in the address bar during a run; the run pauses, "Continue" asks again.
- [ ] Locked file: overwrite an image that another program holds open; only this video fails.
- [ ] Full disk: save to a nearly full USB stick; the run pauses, and goes on after some space was freed.
- [ ] Greek names: save `λόγος.mp4` and `λόγοσ.mp4` from one NTFS folder; there are two images afterwards.
- [ ] 21 downloads in Chrome, Edge and Firefox: save one video with "Save single frames"; all 21 files are there.
- [ ] Firefox: "Open folder", choose a folder with subfolders; all videos are listed.
- [ ] Firefox: open and save a video after cutting the network, one that was not opened before.
- [ ] H.265 in a browser with its own decoder: open and save a video; no notice about an add-on appears.
- [ ] Long run: save many large videos in a hidden tab for over 10 minutes; it finishes.
- [ ] Standby: send the PC to standby during a run and wake it up; the run goes on or says what failed.
- [ ] Screen reader: open, set and save a video with NVDA or Narrator only by ear.
- [ ] Contrast themes: switch on a Windows contrast theme; all controls and the focus stay visible.
- [ ] Large pictures: choose a HEIC photo and one with over 100 megapixels as background; it is used or refused with a
      reason.
- [ ] Browser extension that changes style sheets, e.g. Dark Reader: the app starts and stays usable.
- [ ] Chrome: open and save H.264, H.265, WebM and AVI, a folder with one unreadable video, and one file over 10 GB.

Safari on a Mac:

- [ ] Open and save H.264, H.265, WebM and AVI; the saved image looks like the preview.
- [ ] Choose a folder, and drag files and a folder from the Finder onto the page.
- [ ] Save one video with "Save single frames"; all 21 files are in the download folder.
- [ ] Choose a HEIC photo as background.
- [ ] Cut the network after loading and save another video.
- [ ] Open and save a video with VoiceOver.
