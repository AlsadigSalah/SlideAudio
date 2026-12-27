# Changelog

## 1.0.0

First public release.

### Web app
- Extracts the recordings from `.pptx` files in slide order and joins them into one file, or saves them separately.
- Compression off by default (fastest, original quality); optional MP3 compression with Low, Moderate and High levels.
- Joins WAV or M4A recordings without re-encoding; converts mixed formats to M4A, or to MP3 in browsers without an AAC encoder (such as Firefox).
- Works offline once opened, installable on Android and iPhone.
- Finished-files panel with a built-in player (seek, speed, download, share).

### Command-line tool (`slideaudio`)
- Accepts files, folders, wildcards, or a mix, and processes them in parallel.
- `-c` combine, `-s` separate (into one folder per presentation), `-3,5,7` / `-2-6` / `-2,..,6` for specific slides, `-o` to name the output.
- Small MP3 by default; `--no-compress` keeps the original audio and joins matching formats without re-encoding.
- Colored output with a gradient banner, progress bar with time left, and ready-made builds for Windows, macOS and Linux.
