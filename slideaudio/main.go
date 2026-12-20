package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"time"
)

const usageText = `slideaudio - extract the narration recorded in PowerPoint slides as small MP3 files

Usage:
  slideaudio [flags] <input>...

Input:
  One .pptx file, several files, a folder full of presentations, or any mix.
  Folders are scanned without going into sub-folders.

Flags:
  -o <name>        Name of the output file (default: same as the input file).
                   With several inputs the name is used as a prefix:
                   <name>-<input name>.mp3
  -c               Combine the recordings into one file, in slide order.
  -s               Save every recording as its own file.
  -<n>,<m>,...     Only these slides, for example -3,5,7 or -2-6 or -1,4-6.
                   Saved as separate files, or combined if -c is also given.
  -j <n>           Parallel ffmpeg processes (default: number of CPU cores).
  -b <kbps>        MP3 bitrate (default: 32k).
  --no-compress    Keep the original audio instead of making small MP3 files.
                   Recordings in the same format are joined without re-encoding
                   (WAV stays WAV, M4A stays M4A). Mixed formats are joined as WAV.
  -h               Show this help.

With no mode flag the recordings of each presentation are combined.
Outputs are written next to the input file (or where -o points).

Examples:
  slideaudio lecture.pptx
  slideaudio -s lecture.pptx
  slideaudio -3,5,7 lecture.pptx
  slideaudio -c -2-6 -o highlights lecture.pptx
  slideaudio ./lectures
  slideaudio a.pptx b.pptx ./more-lectures
`

func usage(w io.Writer) { fmt.Fprint(w, usageText) }

func findFFmpeg() (string, error) {
	p, err := exec.LookPath("ffmpeg")
	if err != nil {
		return "", errors.New("ffmpeg was not found in PATH (install it from https://ffmpeg.org/download.html)")
	}
	out, err := exec.Command(p, "-hide_banner", "-encoders").Output()
	if err != nil {
		return "", fmt.Errorf("could not run ffmpeg: %v", err)
	}
	if !bytes.Contains(out, []byte("libmp3lame")) {
		return "", errors.New("this ffmpeg has no MP3 encoder (libmp3lame)")
	}
	return p, nil
}

func findFFprobe(ffmpeg string) string {
	if p, err := exec.LookPath("ffprobe"); err == nil {
		return p
	}
	name := "ffprobe"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	p := filepath.Join(filepath.Dir(ffmpeg), name)
	if _, err := os.Stat(p); err == nil {
		return p
	}
	return ""
}

func main() { os.Exit(run()) }

func run() int {
	opts, err := parseArgs(os.Args[1:])
	if err != nil {
		fmt.Fprintf(os.Stderr, "error: %v\nRun 'slideaudio -h' for help.\n", err)
		return 2
	}
	if opts.help {
		usage(os.Stdout)
		return 0
	}
	if len(opts.inputs) == 0 {
		usage(os.Stderr)
		return 2
	}
	if opts.jobs <= 0 {
		opts.jobs = runtime.NumCPU()
	}
	ffmpeg, err := findFFmpeg()
	if err != nil {
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		return 2
	}
	probePath := findFFprobe(ffmpeg)
	if opts.noCompress && probePath == "" {
		fmt.Fprintln(os.Stderr, "error: --no-compress needs ffprobe, which normally comes with ffmpeg")
		return 2
	}
	files, warnings, err := resolveInputs(opts.inputs)
	for _, w := range warnings {
		fmt.Fprintln(os.Stderr, "warning:", w)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		return 2
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	started := time.Now()

	// Step 1: open every presentation at the same time.
	decks := make([]*deck, len(files))
	openErrs := make([]error, len(files))
	var wg sync.WaitGroup
	gate := make(chan struct{}, opts.jobs)
	for i, f := range files {
		wg.Add(1)
		go func(i int, f string) {
			defer wg.Done()
			gate <- struct{}{}
			defer func() { <-gate }()
			decks[i], openErrs[i] = openDeck(f)
		}(i, f)
	}
	wg.Wait()
	defer func() {
		for _, d := range decks {
			if d != nil {
				d.close()
			}
		}
	}()

	total := 0
	for _, d := range decks {
		if d == nil {
			continue
		}
		sel, _ := selectSlides(d.slides, opts.slides)
		for _, s := range sel {
			total += len(s.clips)
		}
	}

	r := &runner{
		opts:   opts,
		ffmpeg: ffmpeg,
		sem:    make(chan struct{}, opts.jobs),
		prog:   newProgress(total),
		mode:   opts.mode(),
		multi:  len(files) > 1,
		ffprobe: probePath,
	}
	compression := "on"
	if opts.noCompress {
		compression = "off"
	}
	fmt.Printf("%d presentation(s), %d recording(s), %d parallel ffmpeg process(es), mode: %s, compression: %s\n",
		len(files), total, opts.jobs, r.mode, compression)
	go r.prog.run()

	// Step 2: process presentations concurrently. All of them share the same
	// pool of ffmpeg slots, so the CPU stays busy from start to finish.
	results := make([]result, len(files))
	deckSlots := opts.jobs
	if deckSlots < 2 {
		deckSlots = 2
	}
	deckGate := make(chan struct{}, deckSlots)
	for i, d := range decks {
		if d == nil {
			results[i] = result{input: files[i], err: openErrs[i]}
			r.report(results[i])
			continue
		}
		wg.Add(1)
		go func(i int, d *deck) {
			defer wg.Done()
			select {
			case deckGate <- struct{}{}:
			case <-ctx.Done():
				results[i] = result{input: d.path, err: ctx.Err()}
				return
			}
			defer func() { <-deckGate }()
			results[i] = r.processDeck(ctx, d)
			r.report(results[i])
		}(i, d)
	}
	wg.Wait()
	r.prog.stop()

	failed, outputs := 0, 0
	for _, res := range results {
		if res.err != nil {
			failed++
		} else {
			outputs += len(res.outputs)
		}
	}
	fmt.Printf("done: %d of %d presentation(s) succeeded, %d file(s) written, %.1fs\n",
		len(files)-failed, len(files), outputs, time.Since(started).Seconds())
	if ctx.Err() != nil {
		return 130
	}
	if failed > 0 {
		return 1
	}
	return 0
}
