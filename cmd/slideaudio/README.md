# slideaudio (command-line tool)

Extracts the narration recorded in PowerPoint slides and saves it as small MP3 files, or as the original audio. It is the command-line sibling of the [Slide Audio web app](../../README.md): native, multi-core, and built for whole folders of presentations.

```
  ███████╗██╗     ██╗██████╗ ███████╗
  ██╔════╝██║     ██║██╔══██╗██╔════╝
  ███████╗██║     ██║██║  ██║█████╗
  ╚════██║██║     ██║██║  ██║██╔══╝
  ███████║███████╗██║██████╔╝███████╗
  ╚══════╝╚══════╝╚═╝╚═════╝ ╚══════╝

   █████╗ ██╗   ██╗██████╗ ██╗ ██████╗
  ██╔══██╗██║   ██║██╔══██╗██║██╔═══██╗
  ███████║██║   ██║██║  ██║██║██║   ██║
  ██╔══██║██║   ██║██║  ██║██║██║   ██║
  ██║  ██║╚██████╔╝██████╔╝██║╚██████╔╝
  ╚═╝  ╚═╝ ╚═════╝ ╚═════╝ ╚═╝ ╚═════╝
```

The banner appears, in a white-to-cyan-to-green gradient, every time the tool runs.

## Features

- **Smart input.** A file, several files, a folder, wildcards (`*.pptx`), or any mix, detected automatically.
- **Combine or separate.** One ordered file per presentation, every recording on its own, or only the slides you name.
- **Fast.** All presentations are opened together and every recording of every presentation shares one pool of ffmpeg processes (one per CPU core).
- **Exact joins.** Recordings are decoded in parallel and encoded once, so there are no gaps between slides.
- **Small by default.** Mono 16 kHz 32 kbps MP3, about 0.25 MB per minute of speech. `--no-compress` keeps the original audio instead.
- **Clear output.** Colored messages with ticks and crosses, a progress bar with time left, and times that switch to minutes after 59 seconds. The bar reaches 100% only when the files are written.
- **Tolerant.** Presentations with a wrong zip checksum (which PowerPoint accepts) are processed normally. If a recording is really damaged, ffmpeg reports it.

## Requirements

| What | Needed for | Notes |
|---|---|---|
| **ffmpeg** with `libmp3lame` | Running the tool | Also needs `ffprobe` (included with ffmpeg) for `--no-compress` |
| **Go 1.21 or newer** | Building from source only | Not needed if you download a ready-made binary |

Works on Windows 10 and later (cmd, PowerShell, Windows Terminal), macOS, Linux, and Android through Termux. Colors need Windows 10 or later; older systems get plain text.

## Installation

Pick the section for your system. Each one installs ffmpeg and Go, then builds the tool. If you only want to run it, you can skip Go by downloading a ready-made file from the [Releases page](https://github.com/alsadigsalah/SlideAudio/releases) (look for `slideaudio-<system>-<cpu>`), then install ffmpeg as shown below.

### Windows (cmd or PowerShell)

1. Install ffmpeg and Go (Windows 10 or later, using the built-in `winget`):
   ```
   winget install Gyan.FFmpeg
   winget install GoLang.Go
   ```
   Close and reopen the terminal, then check: `ffmpeg -version` and `go version`.
   (Alternatives: `choco install ffmpeg golang` or `scoop install ffmpeg go`.)
2. Get the code and build:
   ```
   git clone https://github.com/alsadigsalah/SlideAudio.git
   cd SlideAudio
   go build -o slideaudio.exe ./cmd/slideaudio
   ```
   No git? Download the repository as a ZIP from GitHub, unzip it, and run the `go build` line inside the folder.
3. Run it: `.\slideaudio.exe lecture.pptx`
4. To run it from anywhere, move `slideaudio.exe` into a folder that is on your `PATH` (or add its folder to `PATH` in *System Properties, Environment Variables*).

Windows tips:
- In **PowerShell** put slide lists in quotes: `slideaudio "-3,5,7" lecture.pptx`. cmd does not need quotes.
- Use quotes around paths with spaces: `slideaudio "C:\My Lectures\week 1.pptx"`
- `*.pptx` works in both shells (the tool expands it).
- **Windows Terminal** shows the symbols best. In the old console window, plain look-alike symbols are used automatically.

### macOS (Terminal)

```bash
brew install go ffmpeg
git clone https://github.com/alsadigsalah/SlideAudio.git
cd SlideAudio
go build -o slideaudio ./cmd/slideaudio
sudo mv slideaudio /usr/local/bin/     # on Apple Silicon: /opt/homebrew/bin/
```

Don't have Homebrew? Install it from <https://brew.sh>. If you downloaded a ready-made binary instead of building, allow it to run once:

```bash
chmod +x slideaudio-darwin-arm64
xattr -d com.apple.quarantine slideaudio-darwin-arm64
```

### Linux

```bash
# Debian, Ubuntu, Linux Mint
sudo apt update && sudo apt install ffmpeg golang-go git
# Fedora (enable RPM Fusion first to get the full ffmpeg)
sudo dnf install ffmpeg golang git
# Arch, Manjaro
sudo pacman -S ffmpeg go git
```

Check `go version`. If it is older than 1.21 (common on older Ubuntu), install a newer Go from <https://go.dev/dl/>. Then:

```bash
git clone https://github.com/alsadigsalah/SlideAudio.git
cd SlideAudio
go build -o slideaudio ./cmd/slideaudio
sudo install slideaudio /usr/local/bin/
```

### Android (Termux)

Install Termux from [F-Droid](https://f-droid.org/packages/com.termux/) (the Play Store version is outdated), then:

```bash
pkg update && pkg upgrade
pkg install golang ffmpeg git
termux-setup-storage          # lets Termux reach your phone's files; tap Allow
git clone https://github.com/alsadigsalah/SlideAudio.git
cd SlideAudio
go build -o $PREFIX/bin/slideaudio ./cmd/slideaudio
```

Run it on a presentation in your Downloads folder:

```bash
slideaudio ~/storage/downloads/lecture.pptx
```

Outputs are saved next to the input, so they appear in your phone's Downloads. For long jobs, run `termux-wake-lock` first so Android does not pause Termux, and use `-j 2` or `-j 4` if the phone gets hot.

### Install with one Go command (any system that has Go)

```bash
go install github.com/alsadigsalah/SlideAudio/cmd/slideaudio@latest
```

This puts `slideaudio` in `~/go/bin` (on Windows, `%USERPROFILE%\go\bin`). Make sure that folder is on your `PATH`.

### Check that it works

```bash
slideaudio -h
```

You should see the banner and the help text.

## Usage

```
slideaudio [flags] <input>...
```

**Input** can be one `.pptx` file, several files, a folder full of presentations, wildcards, or any mix. Folders are scanned without going into sub-folders. Lock files (`~$name.pptx`) and hidden files are skipped. `.pptm`, `.ppsx` and `.ppsm` work too.

| Flag | Meaning |
|---|---|
| `-o <name>` | Name of the output file. Default: same as the input file. |
| `-c` | Combine the recordings into one file, in slide order. |
| `-s` | Save every recording as its own file. |
| `-<n>,<m>,...` | Only these slides, for example `-3,5,7` or `-1,4-6`. Saved as separate files, or combined if `-c` is also given. Spaces after the commas also work: `-3, 5, 7`. |
| `-2,..,6` | A range: every slide from 2 to 6. `-2-6` means the same, and the two styles can be mixed: `-1,3,..,6,9`. |
| `-j <n>` | Number of parallel ffmpeg processes. Default: number of CPU cores. |
| `-b <kbps>` | MP3 bitrate. Default: `32k`. |
| `--no-compress` | Keep the original audio instead of making small MP3 files (see below). |
| `--no-color` | Plain text output. The `NO_COLOR` environment variable does the same. |
| `-h` | Show help. |

With no mode flag, the recordings of each presentation are **combined**. `-c` and `-s` cannot be used together. Outputs are written **next to the input file**.

### Examples

```bash
slideaudio lecture.pptx                        # lecture.mp3, everything combined
slideaudio -s lecture.pptx                     # lecture-slide01.mp3, lecture-slide02.mp3, ...
slideaudio -3,5,7 lecture.pptx                 # only slides 3, 5 and 7, as separate files
slideaudio -c -2,..,6 -o highlights lecture.pptx  # slides 2 to 6 combined into highlights.mp3
slideaudio --no-compress lecture.pptx          # original quality, no re-encoding where possible
slideaudio ./lectures                          # every presentation in the folder
slideaudio a.pptx b.pptx ./more                # files and folders together
slideaudio "*.pptx"                            # wildcard
```

### Output names

| Command | Output |
|---|---|
| `lecture.pptx` | `lecture.mp3` |
| `-s lecture.pptx` | A folder `lecture/` next to the presentation, containing `lecture-slide01.mp3`, `lecture-slide03-1.mp3`, `lecture-slide03-2.mp3`, ... (a number is added after the slide only when a slide has several recordings) |
| `-3,5 lecture.pptx` | `lecture/lecture-slide03.mp3`, `lecture/lecture-slide05.mp3` (specific slides are separate files, so they get the folder too) |
| `-c -3,5 lecture.pptx` | `lecture-slides-3_5.mp3` (consecutive slides are written as `3-5`) |
| `-o talk lecture.pptx` | `talk.mp3` (or `talk/talk-slide03.mp3` with `-s`) |
| `-o talk a.pptx b.pptx` | `talk-a.mp3`, `talk-b.mp3` (the name becomes a prefix when there are several inputs; with `-s` they go into folders `talk-a/` and `talk-b/`) |
| `--no-compress lecture.pptx` | `lecture.wav`, `lecture.m4a` or similar, depending on the recordings |

**Separate files get their own folder.** With `-s` (or a slide list), each presentation's recordings are saved in a subfolder next to the presentation, named after it. A folder of presentations gives one subfolder per presentation, so recordings from different files never mix.

Slide numbers have leading zeros (`slide03`) so files sort correctly. Existing files with the same name are overwritten.

### Compression

By default the output is a small MP3. With `--no-compress` the original audio is kept, and the tool detects what it is dealing with:

| Recordings in the presentation | Combined output (`-c`) | Separate files (`-s`) |
|---|---|---|
| All WAV with the same settings | One WAV, joined without re-encoding | Each saved as recorded (`.wav`) |
| All M4A (AAC) with the same settings | One M4A, joined without re-encoding | Each saved as recorded (`.m4a`) |
| All MP3 or FLAC with the same settings | Same format, joined without re-encoding | Each saved as recorded |
| Mixed formats or settings (for example WAV and M4A, or 44.1 and 48 kHz) | Everything decoded and joined as one WAV | Each saved as recorded |
| A recording that is a video file | Only its audio is used, still without re-encoding | Audio saved as recorded |

The finished line tells you which route was taken. Joining M4A or MP3 files by copying can leave a very short gap (tens of milliseconds) at each slide change. WAV joins are exact.

## What the output looks like

Each presentation gets a line like this when it finishes, followed by a summary:

```
✔ lecture.pptx → lecture.mp3  [21 recordings, 3.4 MB]  4.2s
✔ talk.pptx → talk/ (21 files)  [21 recordings, 3.4 MB]  3.1s       (with -s)
✔ 1 of 1 presentation(s) succeeded, 1 file(s) written in 4.2s
```

Successes are green with a tick, errors red with a cross, warnings and times yellow. After 59 seconds times are shown in minutes (`1m 05s`). While working, a progress bar shows the percentage and the time left. It reaches 100% when the files have been written.

## How it works and why it is fast

1. **Reads the real slide order** from `presentation.xml`, not from file names, and finds each slide's audio and video recordings (a file used twice on a slide is counted once).
2. **Opens all presentations at once**, then shares one pool of ffmpeg processes (`-j`) across *every* recording of *every* presentation, so the CPU stays busy from the first file to the last.
3. **Decodes recordings in parallel** to mono 16 kHz audio.
4. **Joins and encodes once.** For combined output, the decoded audio is streamed into a single ffmpeg encode, which makes the joins exact. It costs almost nothing, because MP3 encoding runs hundreds of times faster than real time.
5. **Separate files** are encoded directly, one ffmpeg process per recording, all in parallel.
6. Recordings are extracted to a temporary folder next to the output and removed afterwards, including when you press Ctrl-C.

## Behavior to know about

- **A presentation is all or nothing.** If one recording cannot be converted, that presentation produces no output and the error is reported. Other presentations are not affected.
- **Slides without recordings** are skipped. If you ask for a slide that has none (or does not exist), you get a note and the rest continue.
- **Zip checksum mismatches are ignored.** Some programs write a wrong checksum for data that is fine, and PowerPoint ignores it. The tool carries on silently and leaves it to ffmpeg, which reports an error only if the audio itself is damaged. `unzip -t file.pptx` shows which entries have the mismatch.
- **Exit codes:** `0` success, `1` at least one presentation failed, `2` bad arguments or ffmpeg missing, `130` interrupted.
- **Temporary files** are kept in a hidden folder named `.slideaudio-...` next to the output and removed when the tool finishes, including after Ctrl-C. If the computer loses power mid-run, that folder can be deleted by hand.
- **Only open presentations you trust.** Like any program that unpacks files, it reads whatever the presentation contains. Names inside the file are never used as paths on your disk.
- **The banner** is printed every time. When output is not a terminal (for example redirected to a file) it is printed without colors.

## Troubleshooting

| Message or problem | What to do |
|---|---|
| `ffmpeg was not found in PATH` | Install ffmpeg (see your system above), then open a new terminal. Check with `ffmpeg -version`. |
| `this ffmpeg has no MP3 encoder (libmp3lame)` | Install a full ffmpeg build. On Fedora enable RPM Fusion; on Windows use `winget install Gyan.FFmpeg`. Check with `ffmpeg -encoders` and look for `libmp3lame`. |
| `--no-compress needs ffprobe` | Install the full ffmpeg package; `ffprobe` normally comes with it. |
| `no recordings found` | The slides have no embedded audio, or the audio is linked from outside the file. |
| Strange characters or boxes instead of symbols | Use Windows Terminal, or run with `--no-color`. |
| Codes like `←[38;2;...m` printed on screen | Your terminal does not support colors (Windows before 10). Use `--no-color`. |
| `-3,5` does not work in PowerShell | Put it in quotes: `"-3,5"`. |
| `permission denied` (macOS or Linux) | Run `chmod +x slideaudio`. |
| Nothing found in Termux storage | Run `termux-setup-storage` once and use paths under `~/storage/`. |
| `go: go.mod requires go >= 1.21` | Install a newer Go from <https://go.dev/dl/>. |

## Tests

```bash
go vet ./...                          # from the repository root
go test ./...                         # argument parsing, naming, sorting, formatting
bash cmd/slideaudio/testdata/smoke.sh # end to end, builds a sample presentation with real audio
```

The smoke test needs `go`, `ffmpeg`, `ffprobe`, `python3` and `unzip`, and runs on Linux, macOS, or Windows with Git Bash or WSL. `testdata/make_fixture.py` builds the sample presentation (WAV, M4A, MP3 and an MP4 with sound, with the slide order deliberately different from the file names).

## Limitations

- Recordings must be embedded in the presentation. Linked external audio files are not followed.
- Slide transition sounds are not extracted.
- Password-protected presentations cannot be read.

## License

MIT, same as the rest of the repository.
