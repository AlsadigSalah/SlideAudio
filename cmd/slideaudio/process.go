package main

import (
	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const sampleRate = "16000" // speech does not need more; keeps files small

type runner struct {
	opts   *options
	ffmpeg string
	sem    chan struct{} // limits how many ffmpeg processes run at once
	prog   *progress
	mode   string
	multi  bool
	ffprobe string
}

type result struct {
	input   string
	outputs []string
	clips   int
	bytes   int64
	note    string
	elapsed time.Duration
	err     error
}

// ---------- ffmpeg ----------

func lastLine(s string, err error) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return err.Error()
	}
	lines := strings.Split(s, "\n")
	return strings.TrimSpace(lines[len(lines)-1])
}

func (r *runner) ffmpegRun(ctx context.Context, stdin io.Reader, args ...string) error {
	full := append([]string{"-hide_banner", "-loglevel", "error", "-nostdin", "-y"}, args...)
	cmd := exec.CommandContext(ctx, r.ffmpeg, full...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	cmd.Stdin = stdin
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("ffmpeg: %s", lastLine(stderr.String(), err))
	}
	return nil
}

// First audio stream, mono, 16 kHz, raw 16-bit samples. Used when joining.
func decodeArgs(in, out string) []string {
	return []string{"-threads", "1", "-i", in, "-vn", "-sn", "-dn", "-map", "0:a:0",
		"-ac", "1", "-ar", sampleRate, "-c:a", "pcm_s16le", "-f", "s16le", out}
}

// Straight to a small MP3. Used for separate files and single recordings.
func mp3Args(in, out, bitrate, title string) []string {
	return []string{"-threads", "1", "-i", in, "-vn", "-sn", "-dn", "-map", "0:a:0",
		"-ac", "1", "-ar", sampleRate, "-c:a", "libmp3lame", "-b:a", bitrate,
		"-metadata", "title=" + title, "-f", "mp3", out}
}

// Reads raw samples from stdin and encodes them in a single pass, so the
// joined file has no gaps between slides.
func joinArgs(out, bitrate, title string) []string {
	return []string{"-f", "s16le", "-ar", sampleRate, "-ac", "1", "-i", "pipe:0",
		"-c:a", "libmp3lame", "-b:a", bitrate, "-metadata", "title=" + title, "-f", "mp3", out}
}

// extractTo copies one file out of the presentation. A checksum mismatch is not
// treated as an error: the data has been fully read, PowerPoint accepts such
// files, and ffmpeg reports it if the audio really is damaged. The first result
// says whether there was a mismatch (nothing is shown about it).
func extractTo(f *zip.File, dest string) (bool, error) {
	rc, err := f.Open()
	if err != nil {
		return false, err
	}
	defer rc.Close()
	out, err := os.Create(dest)
	if err != nil {
		return false, err
	}
	_, err = io.Copy(out, rc)
	bad := errors.Is(err, zip.ErrChecksum)
	if err != nil && !bad {
		out.Close()
		return false, err
	}
	return bad, out.Close()
}

// safeExt returns the extension of a file name, or "" when it is not a plain
// word such as .wav or .m4a. Names inside a presentation are not trusted.
func safeExt(name string) string {
	ext := strings.ToLower(filepath.Ext(name))
	if len(ext) < 2 || len(ext) > 8 {
		return ""
	}
	for _, c := range ext[1:] {
		if (c < 'a' || c > 'z') && (c < '0' || c > '9') {
			return ""
		}
	}
	return ext
}

func (r *runner) extract(c clip, dest string) error {
	if _, err := extractTo(c.file, dest); err != nil {
		return fmt.Errorf("cannot extract %s: %v", c.file.Name, err)
	}
	return nil
}

// seqReader streams several files one after another without keeping them all open.
type seqReader struct {
	paths []string
	cur   *os.File
}

func (s *seqReader) Read(p []byte) (int, error) {
	for {
		if s.cur == nil {
			if len(s.paths) == 0 {
				return 0, io.EOF
			}
			f, err := os.Open(s.paths[0])
			if err != nil {
				return 0, err
			}
			s.cur = f
			s.paths = s.paths[1:]
		}
		n, err := s.cur.Read(p)
		if err == io.EOF {
			s.cur.Close()
			s.cur = nil
			if n > 0 {
				return n, nil
			}
			continue
		}
		return n, err
	}
}

func (s *seqReader) Close() {
	if s.cur != nil {
		s.cur.Close()
		s.cur = nil
	}
}

// ---------- naming ----------

// location decides where outputs go and what they are called.
func (r *runner) location(input string) (dir, base string) {
	dir = filepath.Dir(input)
	inBase := strings.TrimSuffix(filepath.Base(input), filepath.Ext(input))
	if r.opts.out == "" {
		return dir, inBase
	}
	name := r.opts.out
	if d := filepath.Dir(name); d != "." {
		dir = d
	}
	name = filepath.Base(name)
	if r.multi {
		name += "-" + inBase
	}
	return dir, name
}

func widthFor(slides []slide) int {
	w := len(strconv.Itoa(len(slides)))
	if w < 2 {
		w = 2
	}
	return w
}

func separateName(base string, c clip, width int) string {
	n := fmt.Sprintf("%s-slide%0*d", base, width, c.slide)
	if c.total > 1 {
		n += "-" + strconv.Itoa(c.index)
	}
	return n + ".mp3"
}

// compactSlides writes [3 4 5 7] as "3-5_7".
func compactSlides(nums []int) string {
	var parts []string
	for i := 0; i < len(nums); {
		j := i
		for j+1 < len(nums) && nums[j+1] == nums[j]+1 {
			j++
		}
		if j == i {
			parts = append(parts, strconv.Itoa(nums[i]))
		} else {
			parts = append(parts, fmt.Sprintf("%d-%d", nums[i], nums[j]))
		}
		i = j + 1
	}
	return strings.Join(parts, "_")
}

func slideNumbers(slides []slide) []int {
	nums := make([]int, 0, len(slides))
	for _, s := range slides {
		nums = append(nums, s.number)
	}
	return nums
}

// selectSlides applies the slide list (if any) and notes anything missing.
func selectSlides(all []slide, want []int) (selected []slide, notes []string) {
	if len(want) == 0 {
		for _, s := range all {
			if len(s.clips) > 0 {
				selected = append(selected, s)
			}
		}
		return selected, nil
	}
	for _, n := range want {
		switch {
		case n > len(all):
			notes = append(notes, fmt.Sprintf("slide %d does not exist (the file has %d slides)", n, len(all)))
		case len(all[n-1].clips) == 0:
			notes = append(notes, fmt.Sprintf("slide %d has no recording", n))
		default:
			selected = append(selected, all[n-1])
		}
	}
	return selected, notes
}

// ---------- one presentation ----------

func (r *runner) encodeClip(ctx context.Context, c clip, raw, out string, direct bool, title string) error {
	if err := r.extract(c, raw); err != nil {
		return err
	}
	if direct {
		return r.ffmpegRun(ctx, nil, mp3Args(raw, out, r.opts.bitrate, title)...)
	}
	return r.ffmpegRun(ctx, nil, decodeArgs(raw, out)...)
}

func (r *runner) processDeck(ctx context.Context, d *deck) (res result) {
	start := time.Now()
	res.input = d.path
	defer func() { res.elapsed = time.Since(start) }()

	selected, notes := selectSlides(d.slides, r.opts.slides)
	for _, n := range notes {
		r.prog.logf("  %s %s", yellow("warning:"), yellow(fmt.Sprintf("%s: %s", filepath.Base(d.path), n)))
	}
	var clips []clip
	for _, s := range selected {
		clips = append(clips, s.clips...)
	}
	if len(clips) == 0 {
		res.err = errors.New("no recordings found")
		return res
	}
	res.clips = len(clips)
	m := r.newMeter(clips)
	defer m.finish()

	dir, base := r.location(d.path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		res.err = err
		return res
	}
	tmp, err := os.MkdirTemp(dir, ".slideaudio-")
	if err != nil {
		res.err = err
		return res
	}
	defer os.RemoveAll(tmp)

	if r.opts.noCompress {
		outs, note, err := r.processRaw(ctx, d, selected, clips, dir, base, tmp, m)
		if err != nil {
			res.err = err
			return res
		}
		res.outputs, res.note = outs, note
		res.bytes = statBytes(outs)
		return res
	}

	// One recording straight to MP3; several recordings to raw samples first.
	direct := r.mode == "separate" || len(clips) == 1
	ext := ".pcm"
	if direct {
		ext = ".mp3"
	}

	cctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var (
		wg      sync.WaitGroup
		once    sync.Once
		failure error
	)
	parts := make([]string, len(clips))
	for i, c := range clips {
		wg.Add(1)
		go func(i int, c clip) {
			defer wg.Done()
			select {
			case r.sem <- struct{}{}:
			case <-cctx.Done():
				return
			}
			defer func() { <-r.sem }()
			raw := filepath.Join(tmp, fmt.Sprintf("raw-%05d%s", i, safeExt(c.file.Name)))
			out := filepath.Join(tmp, fmt.Sprintf("part-%05d%s", i, ext))
			err := r.encodeClip(cctx, c, raw, out, direct, base)
			os.Remove(raw)
			if err != nil {
				once.Do(func() {
					failure = fmt.Errorf("slide %d: %v", c.slide, err)
					cancel()
				})
				return
			}
			parts[i] = out
			m.add(clipWeight(c))
		}(i, c)
	}
	wg.Wait()
	if ctx.Err() != nil {
		res.err = errors.New("interrupted")
		return res
	}
	if failure != nil {
		res.err = failure
		return res
	}

	switch {
	case r.mode == "separate":
		w := widthFor(d.slides)
		outDir := filepath.Join(dir, base) // one folder per presentation
		if err := os.MkdirAll(outDir, 0o755); err != nil {
			res.err = err
			return res
		}
		for i, c := range clips {
			final := filepath.Join(outDir, separateName(base, c, w))
			if err := os.Rename(parts[i], final); err != nil {
				res.err = err
				return res
			}
			res.outputs = append(res.outputs, final)
		}
	default:
		name := base + ".mp3"
		if len(r.opts.slides) > 0 && r.opts.out == "" {
			name = base + "-slides-" + compactSlides(slideNumbers(selected)) + ".mp3"
		}
		final := filepath.Join(dir, name)
		built := parts[0]
		if len(clips) > 1 {
			select {
			case r.sem <- struct{}{}:
			case <-ctx.Done():
				res.err = ctx.Err()
				return res
			}
			reader := &seqReader{paths: parts}
			built = filepath.Join(tmp, "joined.mp3")
			rate, _ := strconv.Atoi(sampleRate)
			totalSecs := float64(statBytes(parts)) / float64(rate*2) // mono, 16-bit samples
			joinUnits, last := m.budget-m.clipSum, 0.0
			err := r.ffmpegTracked(ctx, reader, totalSecs, func(f float64) {
				m.add((f - last) * joinUnits)
				last = f
			}, joinArgs(built, r.opts.bitrate, base)...)
			reader.Close()
			<-r.sem
			if err != nil {
				res.err = err
				return res
			}
		}
		if err := os.Rename(built, final); err != nil {
			res.err = err
			return res
		}
		res.outputs = append(res.outputs, final)
	}
	for _, o := range res.outputs {
		if st, err := os.Stat(o); err == nil {
			res.bytes += st.Size()
		}
	}
	return res
}

// ---------- progress ----------
//
// Every stage of the work (decoding, joining, writing) is counted, so the bar
// reaches 100% exactly when the last file has been written.

type progress struct {
	mu      sync.Mutex
	tty     bool
	shown   bool
	total   float64
	done    float64
	start   time.Time
	stopCh  chan struct{}
	stopped chan struct{}
}

func newProgress() *progress {
	return &progress{
		tty:     isTerminal(os.Stderr),
		start:   time.Now(),
		stopCh:  make(chan struct{}),
		stopped: make(chan struct{}),
	}
}

func (p *progress) setTotal(t float64) {
	p.mu.Lock()
	p.total = t
	p.mu.Unlock()
}

func (p *progress) add(u float64) {
	p.mu.Lock()
	p.done += u
	p.mu.Unlock()
}

func (p *progress) run() {
	defer close(p.stopped)
	if !p.tty {
		<-p.stopCh
		return
	}
	t := time.NewTicker(120 * time.Millisecond)
	defer t.Stop()
	for {
		select {
		case <-p.stopCh:
			p.mu.Lock()
			p.erase()
			p.mu.Unlock()
			return
		case <-t.C:
			p.draw()
		}
	}
}

// erase clears the progress line. The caller holds the lock.
func (p *progress) erase() {
	if p.shown {
		fmt.Fprint(os.Stderr, "\r\033[K")
		p.shown = false
	}
}

func (p *progress) draw() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.total <= 0 {
		return
	}
	frac := p.done / p.total
	if frac > 1 {
		frac = 1
	}
	const width = 20
	filled := int(frac * width)
	bar := strings.Repeat("█", filled) + strings.Repeat("░", width-filled)
	line := fmt.Sprintf("  %s %s %s", cyan("working"), cyan(bar), bold(fmt.Sprintf("%d%%", int(frac*100))))
	if frac > 0.01 && frac < 1 {
		left := time.Since(p.start).Seconds() / frac * (1 - frac)
		line += " " + yellow("about "+formatETA(left)+" left")
	}
	fmt.Fprint(os.Stderr, "\r\033[K"+line)
	p.shown = true
}

// logf prints a line above the progress bar.
func (p *progress) logf(format string, a ...any) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.erase()
	fmt.Printf(format+"\n", a...)
}

func (p *progress) stop() {
	close(p.stopCh)
	<-p.stopped
}

// meter tracks the share of the total work that belongs to one presentation.
type meter struct {
	p       *progress
	mu      sync.Mutex
	budget  float64
	clipSum float64
	used    float64
}

func clipWeight(c clip) float64 {
	w := float64(c.file.UncompressedSize64)
	if w < 1 {
		w = 1
	}
	return w
}

// budget estimates the work for a presentation: getting every recording ready,
// plus the joining step. Joining one stream costs about as much as encoding.
func (r *runner) budget(clips []clip) (total, clipSum float64) {
	for _, c := range clips {
		clipSum += clipWeight(c)
	}
	switch {
	case r.opts.noCompress && r.mode == "separate":
		total = clipSum
	case r.opts.noCompress:
		total = clipSum * 1.3
	case r.mode == "separate" || len(clips) == 1:
		total = clipSum
	default:
		total = clipSum * 2.6
	}
	return total, clipSum
}

func (r *runner) newMeter(clips []clip) *meter {
	total, sum := r.budget(clips)
	return &meter{p: r.prog, budget: total, clipSum: sum}
}

func (m *meter) add(u float64) {
	m.mu.Lock()
	if m.used+u > m.budget {
		u = m.budget - m.used
	}
	if u < 0 {
		u = 0
	}
	m.used += u
	m.mu.Unlock()
	m.p.add(u)
}

// finish credits whatever is left, so the bar always completes with the file.
func (m *meter) finish() {
	m.mu.Lock()
	rest := m.budget - m.used
	m.mu.Unlock()
	m.add(rest)
}

// ffmpegTracked is ffmpegRun that also reports how far ffmpeg has got through
// totalSecs of audio, as a number from 0 to 1.
func (r *runner) ffmpegTracked(ctx context.Context, stdin io.Reader, totalSecs float64, onFrac func(float64), args ...string) error {
	full := append([]string{"-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-nostats", "-progress", "pipe:1"}, args...)
	cmd := exec.CommandContext(ctx, r.ffmpeg, full...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	cmd.Stdin = stdin
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("ffmpeg: %v", err)
	}
	sc := bufio.NewScanner(out)
	for sc.Scan() {
		v, ok := strings.CutPrefix(sc.Text(), "out_time_us=")
		if !ok || totalSecs <= 0 {
			continue
		}
		if us, err := strconv.ParseInt(v, 10, 64); err == nil {
			onFrac(math.Min(1, math.Max(0, float64(us)/1e6/totalSecs)))
		}
	}
	if err := cmd.Wait(); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("ffmpeg: %s", lastLine(stderr.String(), err))
	}
	return nil
}

// ---------- reporting ----------

func humanSize(n int64) string {
	switch {
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
	case n >= 1<<10:
		return fmt.Sprintf("%.0f KB", float64(n)/(1<<10))
	}
	return fmt.Sprintf("%d B", n)
}

func (r *runner) report(res result) {
	name := bold(filepath.Base(res.input))
	if res.err != nil {
		r.prog.logf("%s %s  %s", red(cross), name, red(res.err.Error()))
		return
	}
	target := filepath.Base(res.outputs[0])
	if r.mode == "separate" {
		folder := filepath.Base(filepath.Dir(res.outputs[0])) + "/"
		if len(res.outputs) == 1 {
			target = folder + target
		} else {
			target = fmt.Sprintf("%s (%d files)", folder, len(res.outputs))
		}
	}
	r.prog.logf("%s %s %s %s  %s %s", green(tick), name, dim(arrow), cyan(target),
		dim(fmt.Sprintf("[%d recordings, %s]", res.clips, humanSize(res.bytes))), yellow(formatDuration(res.elapsed)))
	if res.note != "" {
		r.prog.logf("    %s", italic(dim(res.note)))
	}
}
