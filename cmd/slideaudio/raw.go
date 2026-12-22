package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

// This file handles --no-compress: the original audio is kept.
//   - Same format everywhere: recordings are joined without re-encoding.
//   - Mixed formats: everything is decoded and joined as WAV.
//   - Separate files: each recording is saved as it was recorded.

type audioInfo struct {
	codec   string
	profile string
	rate    int
	ch      int
	sample  string
	extra   bool // has video, data or more than one audio stream
}

func (a audioInfo) sig() string {
	return fmt.Sprintf("%s|%s|%d|%d|%s", a.codec, a.profile, a.rate, a.ch, a.sample)
}

// codecExt is the file extension a codec can be saved under without re-encoding.
func codecExt(codec string) string {
	switch {
	case strings.HasPrefix(codec, "pcm_"):
		if strings.HasSuffix(codec, "be") {
			return ""
		}
		return ".wav"
	case codec == "aac" || codec == "alac":
		return ".m4a"
	case codec == "mp3":
		return ".mp3"
	case codec == "flac":
		return ".flac"
	}
	return ""
}

// copyJoinable says whether recordings of this codec can be joined by copying.
func copyJoinable(codec string) bool {
	return codecExt(codec) != "" && codec != "alac"
}

func (r *runner) probe(ctx context.Context, file string) (audioInfo, error) {
	out, err := exec.CommandContext(ctx, r.ffprobe, "-v", "error", "-show_entries",
		"stream=codec_type,codec_name,profile,sample_rate,channels,sample_fmt", "-of", "json", file).Output()
	if err != nil {
		if ctx.Err() != nil {
			return audioInfo{}, ctx.Err()
		}
		return audioInfo{}, errors.New("ffprobe could not read the recording")
	}
	var doc struct {
		Streams []struct {
			CodecType  string `json:"codec_type"`
			CodecName  string `json:"codec_name"`
			Profile    string `json:"profile"`
			SampleRate string `json:"sample_rate"`
			Channels   int    `json:"channels"`
			SampleFmt  string `json:"sample_fmt"`
		} `json:"streams"`
	}
	if err := json.Unmarshal(out, &doc); err != nil {
		return audioInfo{}, fmt.Errorf("could not understand ffprobe output: %v", err)
	}
	var info audioInfo
	audio := 0
	for _, s := range doc.Streams {
		if s.CodecType != "audio" {
			info.extra = true
			continue
		}
		audio++
		if audio == 1 {
			info.codec, info.profile, info.sample, info.ch = s.CodecName, s.Profile, s.SampleFmt, s.Channels
			info.rate, _ = strconv.Atoi(s.SampleRate)
		}
	}
	if audio == 0 {
		return audioInfo{}, errors.New("no audio found in the recording")
	}
	if audio > 1 {
		info.extra = true
	}
	return info, nil
}

type rawClip struct {
	path      string // audio-only file to use
	info      audioInfo
	ext       string // extension when saved on its own
	converted bool   // had to be converted to MP3 (separate mode only)
}

// parallel runs fn for 0..n-1 using the shared pool of ffmpeg slots and stops
// everything at the first error.
func (r *runner) parallel(ctx context.Context, n int, fn func(ctx context.Context, i int) error) error {
	cctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var (
		wg      sync.WaitGroup
		once    sync.Once
		failure error
	)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			select {
			case r.sem <- struct{}{}:
			case <-cctx.Done():
				return
			}
			defer func() { <-r.sem }()
			if err := fn(cctx, i); err != nil {
				once.Do(func() {
					failure = err
					cancel()
				})
			}
		}(i)
	}
	wg.Wait()
	if ctx.Err() != nil {
		return errors.New("interrupted")
	}
	return failure
}

func (r *runner) prepareRaw(ctx context.Context, c clip, tmp string, i int) (rawClip, error) {
	raw := filepath.Join(tmp, fmt.Sprintf("raw-%05d%s", i, filepath.Ext(c.file.Name)))
	if err := r.extract(c, raw); err != nil {
		return rawClip{}, err
	}
	info, err := r.probe(ctx, raw)
	if err != nil {
		return rawClip{}, err
	}
	it := rawClip{path: raw, info: info, ext: codecExt(info.codec)}
	if it.ext != "" && info.extra {
		// Keep only the first audio stream, still without re-encoding.
		part := filepath.Join(tmp, fmt.Sprintf("part-%05d%s", i, it.ext))
		if err := r.ffmpegRun(ctx, nil, "-i", raw, "-vn", "-sn", "-dn", "-map", "0:a:0", "-c", "copy", part); err != nil {
			return rawClip{}, err
		}
		it.path = part
	}
	if it.ext == "" && r.mode == "separate" {
		// A format that cannot be saved on its own as it is: make an MP3 of it.
		part := filepath.Join(tmp, fmt.Sprintf("part-%05d.mp3", i))
		title := strings.TrimSuffix(filepath.Base(c.file.Name), filepath.Ext(c.file.Name))
		if err := r.ffmpegRun(ctx, nil, mp3Args(raw, part, r.opts.bitrate, title)...); err != nil {
			return rawClip{}, err
		}
		it.path, it.ext, it.converted = part, ".mp3", true
	}
	return it, nil
}

func statBytes(paths []string) int64 {
	var n int64
	for _, p := range paths {
		if st, err := os.Stat(p); err == nil {
			n += st.Size()
		}
	}
	return n
}

func concatList(path string, files []string) error {
	var b strings.Builder
	for _, f := range files {
		b.WriteString("file '" + strings.ReplaceAll(filepath.ToSlash(f), "'", `'\''`) + "'\n")
	}
	return os.WriteFile(path, []byte(b.String()), 0o644)
}

func (r *runner) processRaw(ctx context.Context, d *deck, selected []slide, clips []clip, dir, base, tmp string, m *meter) ([]string, string, error) {
	items := make([]rawClip, len(clips))
	err := r.parallel(ctx, len(clips), func(cctx context.Context, i int) error {
		it, err := r.prepareRaw(cctx, clips[i], tmp, i)
		if err != nil {
			return fmt.Errorf("slide %d: %v", clips[i].slide, err)
		}
		items[i] = it
		m.add(clipWeight(clips[i]))
		return nil
	})
	if err != nil {
		return nil, "", err
	}

	// Separate files: each recording as it was recorded.
	if r.mode == "separate" {
		w := widthFor(d.slides)
		outDir := filepath.Join(dir, base) // one folder per presentation
		if err := os.MkdirAll(outDir, 0o755); err != nil {
			return nil, "", err
		}
		var outputs []string
		converted := false
		for i, c := range clips {
			name := strings.TrimSuffix(separateName(base, c, w), ".mp3") + items[i].ext
			final := filepath.Join(outDir, name)
			if err := os.Rename(items[i].path, final); err != nil {
				return nil, "", err
			}
			outputs = append(outputs, final)
			converted = converted || items[i].converted
		}
		note := "saved as recorded, no re-encoding"
		if converted {
			note = "saved as recorded; recordings in an unusual format were converted to MP3"
		}
		return outputs, note, nil
	}

	name := base
	if len(r.opts.slides) > 0 && r.opts.out == "" {
		name = base + "-slides-" + compactSlides(slideNumbers(selected))
	}

	// One recording: keep it as it is.
	if len(items) == 1 && items[0].ext != "" {
		final := filepath.Join(dir, name+items[0].ext)
		if err := os.Rename(items[0].path, final); err != nil {
			return nil, "", err
		}
		return []string{final}, "kept as recorded, no re-encoding", nil
	}

	same := true
	for _, it := range items {
		if it.info.sig() != items[0].info.sig() {
			same = false
		}
	}

	// Same format everywhere: join by copying the audio.
	if same && copyJoinable(items[0].info.codec) {
		ext := codecExt(items[0].info.codec)
		paths := make([]string, len(items))
		for i, it := range items {
			paths[i] = it.path
		}
		list := filepath.Join(tmp, "list.txt")
		if err := concatList(list, paths); err != nil {
			return nil, "", err
		}
		built := filepath.Join(tmp, "joined"+ext)
		if err := r.ffmpegRun(ctx, nil, "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", built); err != nil {
			return nil, "", err
		}
		final := filepath.Join(dir, name+ext)
		if err := os.Rename(built, final); err != nil {
			return nil, "", err
		}
		return []string{final}, "joined without re-encoding (" + strings.TrimPrefix(ext, ".") + ")", nil
	}

	// Mixed formats: decode everything to the same settings and join as WAV.
	rate, ch := 0, 1
	for _, it := range items {
		if it.info.rate > rate {
			rate = it.info.rate
		}
		if it.info.ch > ch {
			ch = it.info.ch
		}
	}
	if rate == 0 {
		rate = 44100
	}
	if ch > 2 {
		ch = 2
	}
	rs, cs := strconv.Itoa(rate), strconv.Itoa(ch)
	pcm := make([]string, len(items))
	err = r.parallel(ctx, len(items), func(cctx context.Context, i int) error {
		out := filepath.Join(tmp, fmt.Sprintf("pcm-%05d.raw", i))
		args := []string{"-threads", "1", "-i", items[i].path, "-vn", "-sn", "-dn", "-map", "0:a:0",
			"-ac", cs, "-ar", rs, "-c:a", "pcm_s16le", "-f", "s16le", out}
		if err := r.ffmpegRun(cctx, nil, args...); err != nil {
			return fmt.Errorf("slide %d: %v", clips[i].slide, err)
		}
		pcm[i] = out
		m.add(0.2 * clipWeight(clips[i]))
		return nil
	})
	if err != nil {
		return nil, "", err
	}
	select {
	case r.sem <- struct{}{}:
	case <-ctx.Done():
		return nil, "", errors.New("interrupted")
	}
	reader := &seqReader{paths: pcm}
	built := filepath.Join(tmp, "joined.wav")
	totalSecs := float64(statBytes(pcm)) / float64(rate*2*ch)
	joinUnits, last := m.budget-m.used, 0.0
	err = r.ffmpegTracked(ctx, reader, totalSecs, func(f float64) {
		m.add((f - last) * joinUnits)
		last = f
	}, "-f", "s16le", "-ar", rs, "-ac", cs, "-i", "pipe:0", "-c:a", "pcm_s16le", "-f", "wav", built)
	reader.Close()
	<-r.sem
	if err != nil {
		return nil, "", err
	}
	final := filepath.Join(dir, name+".wav")
	if err := os.Rename(built, final); err != nil {
		return nil, "", err
	}
	return []string{final}, fmt.Sprintf("mixed formats, joined as WAV (%d Hz, %d channel(s))", rate, ch), nil
}
