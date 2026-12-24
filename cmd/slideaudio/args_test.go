package main

import (
	"reflect"
	"testing"
)

func TestParseArgs(t *testing.T) {
	cases := []struct {
		name   string
		args   []string
		slides []int
		mode   string
		out    string
		inputs []string
	}{
		{"plain file combines", []string{"a.pptx"}, nil, "combine", "", []string{"a.pptx"}},
		{"separate", []string{"-s", "a.pptx"}, nil, "separate", "", []string{"a.pptx"}},
		{"slides default to separate", []string{"-3,5,7", "a.pptx"}, []int{3, 5, 7}, "separate", "", []string{"a.pptx"}},
		{"slides with -c combine", []string{"-c", "-3,5", "a.pptx"}, []int{3, 5}, "combine", "", []string{"a.pptx"}},
		{"spaces after commas", []string{"-3,", "5,", "7", "a.pptx"}, []int{3, 5, 7}, "separate", "", []string{"a.pptx"}},
		{"range", []string{"-2-4", "a.pptx"}, []int{2, 3, 4}, "separate", "", []string{"a.pptx"}},
		{"dots range", []string{"-2,..,5", "a.pptx"}, []int{2, 3, 4, 5}, "separate", "", []string{"a.pptx"}},
		{"dots range with spaces", []string{"-2,", "..,", "5", "a.pptx"}, []int{2, 3, 4, 5}, "separate", "", []string{"a.pptx"}},
		{"dots after another number", []string{"-1,3,..,6", "a.pptx"}, []int{1, 3, 4, 5, 6}, "separate", "", []string{"a.pptx"}},
		{"dots range then more", []string{"-c", "-2,..,4,8", "a.pptx"}, []int{2, 3, 4, 8}, "combine", "", []string{"a.pptx"}},
		{"mixed list", []string{"-1,4-6", "a.pptx"}, []int{1, 4, 5, 6}, "separate", "", []string{"a.pptx"}},
		{"duplicates removed", []string{"-3,3,2", "a.pptx"}, []int{2, 3}, "separate", "", []string{"a.pptx"}},
		{"output name", []string{"-o", "talk.mp3", "a.pptx"}, nil, "combine", "talk", []string{"a.pptx"}},
		{"no-compress flag", []string{"--no-compress", "a.pptx"}, nil, "combine", "", []string{"a.pptx"}},
		{"several inputs", []string{"a.pptx", "dir", "b.pptx"}, nil, "combine", "", []string{"a.pptx", "dir", "b.pptx"}},
	}
	for _, c := range cases {
		o, err := parseArgs(c.args)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if !reflect.DeepEqual(o.slides, c.slides) {
			t.Errorf("%s: slides = %v, want %v", c.name, o.slides, c.slides)
		}
		if o.mode() != c.mode {
			t.Errorf("%s: mode = %s, want %s", c.name, o.mode(), c.mode)
		}
		if o.out != c.out {
			t.Errorf("%s: out = %q, want %q", c.name, o.out, c.out)
		}
		if !reflect.DeepEqual(o.inputs, c.inputs) {
			t.Errorf("%s: inputs = %v, want %v", c.name, o.inputs, c.inputs)
		}
	}
}

func TestParseArgsErrors(t *testing.T) {
	for _, args := range [][]string{
		{"-c", "-s", "a.pptx"},
		{"-0", "a.pptx"},
		{"-5-2", "a.pptx"},
		{"-x", "a.pptx"},
		{"-o"},
		{"-b", "fast", "a.pptx"},
		{"-2,..", "a.pptx"},
		{"-5,..,2", "a.pptx"},
	} {
		if _, err := parseArgs(args); err == nil {
			t.Errorf("expected an error for %v", args)
		}
	}
}

func TestNaturalLess(t *testing.T) {
	if !naturalLess("lecture2.pptx", "lecture10.pptx") {
		t.Error("lecture2 should come before lecture10")
	}
	if naturalLess("b.pptx", "a.pptx") {
		t.Error("b should not come before a")
	}
}

func TestCompactSlides(t *testing.T) {
	if got := compactSlides([]int{3, 4, 5, 7, 9, 10}); got != "3-5_7_9-10" {
		t.Errorf("got %s", got)
	}
}

func TestSeparateName(t *testing.T) {
	if got := separateName("talk", clip{slide: 3, index: 1, total: 1}, 2); got != "talk-slide03.mp3" {
		t.Errorf("got %s", got)
	}
	if got := separateName("talk", clip{slide: 12, index: 2, total: 2}, 3); got != "talk-slide012-2.mp3" {
		t.Errorf("got %s", got)
	}
}

func TestNoCompressFlag(t *testing.T) {
	o, err := parseArgs([]string{"--no-compress", "-s", "a.pptx"})
	if err != nil || !o.noCompress || o.mode() != "separate" {
		t.Errorf("unexpected: %+v %v", o, err)
	}
	o, _ = parseArgs([]string{"a.pptx"})
	if o.noCompress {
		t.Error("compression should be on by default")
	}
}

func TestCodecExt(t *testing.T) {
	cases := map[string]string{"pcm_s16le": ".wav", "pcm_s16be": "", "aac": ".m4a", "mp3": ".mp3", "flac": ".flac", "opus": ""}
	for codec, want := range cases {
		if got := codecExt(codec); got != want {
			t.Errorf("codecExt(%s) = %q, want %q", codec, got, want)
		}
	}
	if copyJoinable("alac") || !copyJoinable("aac") || copyJoinable("opus") {
		t.Error("copyJoinable gives the wrong answer")
	}
}

func TestSig(t *testing.T) {
	a := audioInfo{codec: "aac", profile: "LC", rate: 44100, ch: 2, sample: "fltp"}
	b := a
	b.rate = 48000
	if a.sig() == b.sig() {
		t.Error("different sample rates should give different signatures")
	}
}

func TestSafeExt(t *testing.T) {
	cases := map[string]string{
		"ppt/media/media1.m4a": ".m4a",
		"ppt/media/clip.WAV":   ".wav",
		"ppt/media/noext":      "",
		"ppt/media/a.wav:evil": "",
		"ppt/media/a.toolongextension": "",
		"ppt/media/a.w av":     "",
	}
	for name, want := range cases {
		if got := safeExt(name); got != want {
			t.Errorf("safeExt(%q) = %q, want %q", name, got, want)
		}
	}
}
