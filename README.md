<div align="center">

<img src="docs/banner.webp" alt="Slide Audio: turn your PowerPoint recordings into one audio file" width="720">

# Slide Audio

**Turn the narration recorded in your PowerPoint slides into one ordered audio file.**
Free, private and works offline, right in your phone or computer browser.

[![Live app](https://img.shields.io/badge/open-live%20app-14b8a6?style=for-the-badge)](https://alsadigsalah.github.io/SlideAudio/)
![License: MIT](https://img.shields.io/badge/license-MIT-green?style=for-the-badge)
![No build, no server](https://img.shields.io/badge/web%20app-no%20build%2C%20no%20server-0ea5e9?style=for-the-badge)
[![Command-line tool](https://img.shields.io/badge/command--line%20tool-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Termux-f59e0b?style=for-the-badge)](cmd/slideaudio/README.md)

</div>

---

## What is this?

When you record narration in PowerPoint, every slide keeps its own audio clip hidden inside the `.pptx` file. Getting all of that audio out as a single track normally means exporting a video or extracting clips by hand.

**Slide Audio does it in a few taps.** Pick a presentation, and the app finds every slide's recording, puts them in the exact order of the slides, and gives you one audio file (or the recordings separately).

It is built for students, teachers, and presenters who want to listen to a lecture on the go, share only the audio, or reuse a narration.

## Two ways to use it

| | Web app | Command-line tool |
|---|---|---|
| **Best for** | A quick job on your phone or computer, nothing to install | Many files, whole folders, and the fastest processing |
| **Where it runs** | Your browser, offline after the first visit | Windows, macOS, Linux, and Android (Termux) |
| **Open it** | [alsadigsalah.github.io/SlideAudio](https://alsadigsalah.github.io/SlideAudio/) | [`slideaudio`: install and usage guide](cmd/slideaudio/README.md) |

Both do the same job and name their files in a similar way. The rest of this page describes the web app.

## Features

- **Ordered by slide.** It reads the real slide order from the presentation, not the file names.
- **Combine or separate.** One audio file per presentation, or every recording saved on its own.
- **Several presentations at once.** Choose many `.pptx` files in one go.
- **Pick what to include.** Untick any recording, such as background music, with Select all / Deselect all.
- **Fast by default, compression when you want it.** With compression off (the default) recordings are joined as they are, without re-encoding, which takes only a few seconds. Switch **Compress audio** on to make small MP3 files and pick **Low** (best quality, about 0.5 MB per minute), **Moderate** (about 0.25 MB per minute) or **High** (smallest, about 0.12 MB per minute).
- **Progress you can follow.** A percentage ring, a "secs left" estimate, and a Cancel button that stops immediately.
- **Private by design.** Your files never leave your device. There is no upload and no account.
- **Works offline.** After the first visit it runs without internet, and can be added to your home screen like an app.
- **Fast.** Recordings are read, decoded, and encoded in parallel using background threads.
- **Finished files are kept.** Tap the menu icon (top corner) to open a side panel with everything you've made. Select files to delete them, or clear them all.
- **One player everywhere.** New results appear right on the home page in a compact player (play, seek, speed, save), and the same player opens full size from the menu panel.
- **Built-in player page.** Open any finished file to play it with a seek bar, 10-second skip, speed control (0.75× to 2×), download, and share where your device supports it.

## How to use

1. Open **https://alsadigsalah.github.io/SlideAudio/**
2. Tap **Choose .pptx files** and select one or more presentations.
3. Review the recordings found. Untick any you don't want.
4. Tap **Audio output** to choose *Combine* (default) or *Separate*. Optionally switch on **Compress audio** and choose a level.
5. Tap **Make audio file**, keep the app open, and wait for the ring to finish.
6. Play the result and tap **Save**, or find it later in the menu panel (top corner).

### Install it like an app

- **Android (Chrome):** menu, then *Add to Home screen* or *Install app*.
- **iPhone (Safari):** Share, then *Add to Home Screen*.

Open it once while online so everything is saved for offline use.

## How it works

A `.pptx` file is a ZIP archive. Slide Audio:

1. Reads the ZIP directly in the browser (no libraries) and batches the small reads so large files open quickly.
2. Reads `ppt/presentation.xml` and its relationships to get the true slide order.
3. Finds each slide's audio relationships and loads the matching files from `ppt/media/`.
4. **Without compression:** if all recordings share a format (WAV or M4A), they are joined as they are. Mixed formats are converted and joined as one file. Browsers that can encode AAC (such as Chrome on Android, Windows and macOS) make an M4A (about 1 MB per minute), copying recordings that already match. Firefox, and Chrome on desktop Linux, have no AAC encoder, so they make an MP3 (mono, about 0.5 MB per minute).
5. **With compression:** each clip is decoded (WAV is read directly, AAC `.m4a` uses the browser's decoder), converted to mono, and encoded to MP3 in a pool of Web Workers, then joined in slide order.

Everything runs locally in your browser.

## Good to know

- **Keep the app open while it works.** Phones pause web pages that are in the background, so processing waits until you come back. The screen is kept awake while it runs, and you get a notification when it finishes if you allow them.
- **Quality is tuned for speech.** The compression levels are not meant for music.
- **WAV output can be large.** If every recording is WAV, they are joined as WAV (about 10 MB per minute). Long presentations may be too big for older phones, so switch compression on for those.
- **Slides with several recordings** are included in order. Slides without audio are skipped.
- **Very long presentations** use more memory, which can be a problem on older phones.
- **Browsers:** developed and tested on Chrome for Android. It needs a reasonably recent browser: **Chrome or Edge 80+, Safari 16.4+ (iPhone and iPad need iOS 16.4 or later), or Firefox 113+**. Older ones show a message instead of working. Other modern browsers should work but have had less testing.
- **First visit needs internet** to download the MP3 encoder and the fonts. After that, it works offline.
- **Updates:** the app opens from its saved copy, so a new version appears the next time you open it after an update.
- **Notifications** (when a job finishes in the background) work only where your browser supports them. Safari on iPhone offers them only for apps added to the Home Screen.

## Privacy

Your presentations are processed only in your browser. Nothing is uploaded and nothing is tracked. The only network requests besides loading the page itself are the one-time downloads of the MP3 encoder (from jsDelivr) and the fonts (from Google Fonts); those two services see an ordinary web request, as any website you visit would. Finished audio is stored on your device, in the browser's own storage, and you can delete it from the menu panel inside the app.

### Self-host the encoder (optional)

By default the MP3 encoder is downloaded once from the jsDelivr CDN. To avoid any third-party request, put a copy in the repository next to `index.html`:

```bash
curl -L https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js -o lame.min.js
```

The app uses `lame.min.js` from your own site when it is there and falls back to the CDN when it is not. Keep lamejs's LGPL license notice with the file if you publish it.

## Project structure

| File | Purpose |
|---|---|
| `index.html` | Page, styles, and dialogs |
| `app.js` | Interface and processing flow |
| `library.js` | Finished-files panel, storage, and the player page |
| `pptx.js` | ZIP and PowerPoint reader |
| `m4a.js` | Helpers for reading M4A and WAV files |
| `worker.js` | Background thread for decoding and MP3 encoding |
| `sw.js` | Service worker for offline use |
| `manifest.json` | Installable app settings |
| `plain.js` | Output without compression (joining WAV and M4A, converting mixed formats) |
| `og-image.jpg` | Preview image for shared links |
| `docs/banner.webp` | Banner image shown at the top of this README |
| `cmd/slideaudio/` | The [command-line tool](cmd/slideaudio/README.md) (Go) |
| `go.mod` | Go module file for the command-line tool |
| `CHANGELOG.md` | What each version contains |
| `RELEASING.md` | How to publish a version of the command-line tool |
| `.github/workflows/` | Automatic tests and release builds for the command-line tool |
| `scripts/` | Scripts that build the command-line tool for every system |

The web app is plain HTML, CSS, and JavaScript with **no build step and no dependencies to install**. The command-line tool uses only Go's standard library and needs ffmpeg installed.

## Run it yourself

Any static file server works:

```bash
git clone https://github.com/alsadigsalah/SlideAudio.git
cd SlideAudio
python3 -m http.server 8000
```

Then open `http://localhost:8000`. Service workers need `localhost` or HTTPS.

To publish your own copy, push the files to a GitHub repository and turn on **Settings, Pages, Deploy from a branch**.

### Command-line tool

```bash
go build -o slideaudio ./cmd/slideaudio
./slideaudio lecture.pptx
```

See the [command-line guide](cmd/slideaudio/README.md) for installation on Windows, macOS, Linux and Termux for Android, every option, and troubleshooting. Ready-made programs for each system are attached to the [Releases](https://github.com/alsadigsalah/SlideAudio/releases) page whenever a version tag such as `v1.0.0` is pushed. See [RELEASING.md](RELEASING.md) for how to publish a version.

## Roadmap

- Option to combine several presentations into one file
- A native Android app for true background processing (for now, Android users can run the command-line tool in Termux)

## Contributing

Bug reports and ideas are welcome. To check your changes, run `go vet ./...`, `go test ./...` and `bash cmd/slideaudio/testdata/smoke.sh` for the command-line tool (details in its guide). Open an issue and include your browser, your phone model if relevant, and what you expected to happen. If a presentation does not work, note whether its recordings are `.wav` or `.m4a` (you can check by renaming the file to `.zip` and looking in `ppt/media`).

## Credits

- [lamejs](https://github.com/zhuker/lamejs) for MP3 encoding in the web app (LGPL), loaded from a CDN, pinned to version 1.2.1.
- [ffmpeg](https://ffmpeg.org/) (with the LAME encoder) for the command-line tool. It is run as a separate program and is not included in this repository.
- [Nunito](https://fonts.google.com/specimen/Nunito) and [Playfair Display](https://fonts.google.com/specimen/Playfair+Display) from Google Fonts (SIL Open Font License).

## License

Released under the [MIT License](LICENSE).
