# slideaudio

A command-line tool that pulls the narration recorded in PowerPoint slides out of `.pptx` files and saves it as small MP3 files. It does the same job as the Slide Audio web app, but runs natively, uses every CPU core, and handles whole folders of presentations.

## Requirements

- [Go](https://go.dev/dl/) 1.21 or newer (only to build)
- [ffmpeg](https://ffmpeg.org/download.html) on your `PATH`, built with `libmp3lame` (almost every build has it)

No other dependencies. The program uses only Go's standard library.

## Build

```bash
go build -o slideaudio .
```

Cross-compile for another system:

```bash
GOOS=windows GOARCH=amd64 go build -o slideaudio.exe .
GOOS=darwin  GOARCH=arm64 go build -o slideaudio-mac .
GOOS=linux   GOARCH=amd64 go build -o slideaudio-linux .
```

## Usage

```
slideaudio [flags] <input>...
```

**Input** can be one `.pptx` file, several files, a folder full of presentations, or any mix. The tool detects which is which. Folders are scanned without going into sub-folders. Temporary lock files (`~$name.pptx`) and hidden files are skipped. `.pptm`, `.ppsx` and `.ppsm` work too.

| Flag | Meaning |
|---|---|
| `-o <name>` | Name of the output file. Default: same as the input file. |
| `-c` | Combine the recordings into one file, in slide order. |
| `-s` | Save every recording as its own file. |
| `-<n>,<m>,...` | Only these slides, for example `-3,5,7`, `-2-6` or `-1,4-6`. Saved as separate files, or combined if `-c` is also given. Spaces after the commas also work: `-3, 5, 7`. |
| `-j <n>` | Number of parallel ffmpeg processes. Default: number of CPU cores. |
| `-b <kbps>` | MP3 bitrate. Default: `32k`. |
| `--no-compress` | Keep the original audio instead of making small MP3 files (see below). |
| `-h` | Show help. |

With no mode flag, the recordings of each presentation are **combined**. `-c` and `-s` cannot be used together.

Outputs are written **next to the input file**.

### Compression

By default the output is a small MP3 (the compression is fast enough that skipping it saves little). With `--no-compress` the original audio is kept, and the tool detects what it is dealing with:

| Recordings in the presentation | Combined output (`-c`) | Separate files (`-s`) |
|---|---|---|
| All WAV with the same settings | One WAV, joined without re-encoding | Each saved as recorded (`.wav`) |
| All M4A (AAC) with the same settings | One M4A, joined without re-encoding | Each saved as recorded (`.m4a`) |
| All MP3 or FLAC with the same settings | Same format, joined without re-encoding | Each saved as recorded |
| Mixed formats or settings (for example WAV and M4A, or 44.1 and 48 kHz) | Everything decoded and joined as one WAV | Each saved as recorded |
| Recording that is a video file | Only its audio is used, still without re-encoding | Audio saved as recorded |

The finished line tells you which route was taken, for example `joined without re-encoding (m4a)` or `mixed formats, joined as WAV (44100 Hz, 2 channel(s))`. Joining M4A or MP3 files by copying can leave a very short gap (tens of milliseconds) at each slide change. WAV joins are exact. `--no-compress` needs `ffprobe`, which comes with ffmpeg.

### Examples

```bash
slideaudio lecture.pptx                      # lecture.mp3, everything combined
slideaudio -s lecture.pptx                   # lecture-slide01.mp3, lecture-slide02.mp3, ...
slideaudio -3,5,7 lecture.pptx               # only slides 3, 5 and 7, as separate files
slideaudio -c -2-6 -o highlights lecture.pptx  # slides 2 to 6 combined into highlights.mp3
slideaudio --no-compress lecture.pptx       # original quality, no re-encoding where possible
slideaudio ./lectures                        # every presentation in the folder
slideaudio a.pptx b.pptx ./more              # files and folders together
```

### Output names

| Command | Output |
|---|---|
| `lecture.pptx` | `lecture.mp3` |
| `-s lecture.pptx` | `lecture-slide01.mp3`, `lecture-slide03-1.mp3`, `lecture-slide03-2.mp3`, ... (a number is added after the slide only when a slide has several recordings) |
| `-3,5 lecture.pptx` | `lecture-slide03.mp3`, `lecture-slide05.mp3` |
| `-c -3,5 lecture.pptx` | `lecture-slides-3_5.mp3` (consecutive slides are written as `3-5`) |
| `-o talk lecture.pptx` | `talk.mp3` (or `talk-slide03.mp3` with `-s`) |
| `-o talk a.pptx b.pptx` | `talk-a.mp3`, `talk-b.mp3` (the name becomes a prefix when there are several inputs) |
| `--no-compress lecture.pptx` | `lecture.wav`, `lecture.m4a` or similar, depending on the recordings |

Slide numbers have leading zeros (`slide03`) so files sort correctly. Existing files with the same name are overwritten.

## How it works and why it is fast

1. **Reads the real slide order** from `presentation.xml`, not from file names, and finds each slide's audio and video recordings (a file used twice on a slide is counted once).
2. **Opens all presentations at once**, then shares one pool of ffmpeg processes (`-j`, default one per CPU core) across *every* recording of *every* presentation. The CPU stays busy from the first file to the last, whether you have one long lecture or hundreds of short ones.
3. **Decodes recordings in parallel** to mono 16 kHz audio.
4. **Joins and encodes once.** For combined output, the decoded audio is streamed into a single ffmpeg encode. That makes the joins exact, with no gaps or clicks between slides. It costs almost nothing, because MP3 encoding runs hundreds of times faster than real time.
5. **Separate files** are encoded directly, one ffmpeg process per recording, all in parallel.
6. Recordings are extracted to a temporary folder next to the output and removed afterwards, including when you press Ctrl-C.

The output is mono, 16 kHz, 32 kbps MP3: about 0.25 MB per minute, tuned for speech.

## Behavior to know about

- **A presentation is all or nothing.** If one recording cannot be converted, that presentation produces no output and the error is reported. Other presentations are not affected.
- **Slides without recordings** are skipped. If you ask for a slide that has none (or does not exist), you get a note and the rest continue.
- **Exit codes:** `0` success, `1` at least one presentation failed, `2` bad arguments or ffmpeg missing, `130` interrupted.
- Progress (`working: 37/120 recordings, about 12 secs left`) is shown while running in a terminal.

## Tests

```bash
go test ./...            # argument parsing, naming, sorting
bash testdata/smoke.sh   # end to end: builds a sample presentation with real audio and checks every mode
```

`testdata/make_fixture.py` builds the sample presentation (WAV, M4A, MP3 and an MP4 with sound, with the slide order deliberately different from the file names).

## Limitations

- Recordings must be embedded in the presentation. Linked external audio files are not followed.
- Slide transition sounds are not extracted.
- Password-protected presentations cannot be read.
