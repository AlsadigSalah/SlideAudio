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
  -<n>,<m>,...     Only these slides, for example -3,5,7 or -1,4-6.
                   A range: -2-6 or -2,..,6 (every slide from 2 to 6).
                   Saved as separate files, or combined if -c is also given.
                   In PowerShell put quotes around it: "-3,5,7"
  -j <n>           Parallel ffmpeg processes (default: number of CPU cores).
  -b <kbps>        MP3 bitrate (default: 32k).
  --no-compress    Keep the original audio instead of making small MP3 files.
                   Recordings in the same format are joined without re-encoding
                   (WAV stays WAV, M4A stays M4A). Mixed formats are joined as WAV.
  --no-color       Plain text output (also set by the NO_COLOR variable).
  -h               Show this help.

With no mode flag the recordings of each presentation are combined.
Outputs are written next to the input file (or where -o points).

Examples:
  slideaudio lecture.pptx
  slideaudio -s lecture.pptx
  slideaudio -3,5,7 lecture.pptx
  slideaudio -c -2,..,6 -o highlights lecture.pptx
  slideaudio --no-compress lecture.pptx
  slideaudio ./lectures
  slideaudio a.pptx b.pptx ./more-lectures
`

func usage(w io.Writer) { fmt.Fprint(w, styleUsage(usageText)) }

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

func hasArg(name string) bool {
	for _, a := range os.Args[1:] {
		if a == name {
			return true
		}
	}
	return false
}

func fail(format string, a ...any) {
	fmt.Fprintf(os.Stderr, "%s %s\n", red(cross), red(fmt.Sprintf(format, a...)))
}

func warn(format string, a ...any) {
	fmt.Fprintf(os.Stderr, "%s %s\n", yellow("!"), yellow(fmt.Sprintf(format, a...)))
}

func main() { os.Exit(run()) }

func run() int {
	setupStyle(hasArg("--no-color"))
	defer restoreConsole()
	printBanner()

	opts, err := parseArgs(os.Args[1:])
	if err != nil {
		fail("%v", err)
		fmt.Fprintln(os.Stderr, dim("Run 'slideaudio -h' for help."))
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
		fail("%v", err)
		return 2
	}
	probePath := findFFprobe(ffmpeg)
	if opts.noCompress && probePath == "" {
		fail("--no-compress needs ffprobe, which normally comes with ffmpeg")
		return 2
	}
	files, warnings, err := resolveInputs(opts.inputs)
	for _, w := range warnings {
		warn("%s", w)
	}
	if err != nil {
		fail("%v", err)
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

	r := &runner{
		opts:    opts,
		ffmpeg:  ffmpeg,
		sem:     make(chan struct{}, opts.jobs),
		prog:    newProgress(),
		mode:    opts.mode(),
		multi:   len(files) > 1,
		ffprobe: probePath,
	}
	recordings, work := 0, 0.0
	for _, d := range decks {
		if d == nil {
			continue
		}
		sel, _ := selectSlides(d.slides, opts.slides)
		var clips []clip
		for _, s := range sel {
			clips = append(clips, s.clips...)
		}
		recordings += len(clips)
		if len(clips) > 0 {
			t, _ := r.budget(clips)
			work += t
		}
	}
	r.prog.setTotal(work)

	compression := green("on")
	if opts.noCompress {
		compression = yellow("off")
	}
	fmt.Printf("%s presentation(s)  %s  %s recording(s)  %s  %s parallel  %s  mode %s  %s  compression %s\n\n",
		bold(fmt.Sprint(len(files))), dim("|"), bold(fmt.Sprint(recordings)), dim("|"),
		bold(fmt.Sprint(opts.jobs)), dim("|"), bold(r.mode), dim("|"), compression)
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
				results[i] = result{input: d.path, err: errors.New("interrupted")}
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
	summary := fmt.Sprintf("%d of %d presentation(s) succeeded, %d file(s) written in %s",
		len(files)-failed, len(files), outputs, formatDuration(time.Since(started)))
	fmt.Println()
	switch {
	case ctx.Err() != nil:
		fmt.Printf("%s %s\n", yellow("!"), yellow(bold("interrupted: ")+summary))
		return 130
	case failed > 0:
		fmt.Printf("%s %s\n", red(cross), red(bold(summary)))
		return 1
	}
	fmt.Printf("%s %s\n", green(tick), green(bold(summary)))
	return 0
}
