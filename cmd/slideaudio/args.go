package main

import (
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

type options struct {
	out      string   // -o: output name (without extension)
	combine  bool     // -c
	separate bool     // -s
	slides   []int    // -<n>,<m>: specific slides (sorted, unique); empty means all
	jobs     int      // -j: parallel ffmpeg processes
	bitrate  string   // -b: MP3 bitrate
	inputs   []string // files and directories
	help     bool
	noCompress bool // --no-compress: keep the original audio quality, no re-encoding to MP3
}

var (
	slideTokenRe = regexp.MustCompile(`^-[0-9]`)
	bitrateRe    = regexp.MustCompile(`^[0-9]{1,3}k?$`)
)

// mode returns "combine" or "separate".
//   -s                 -> separate
//   -c                 -> combine
//   specific slides    -> separate (unless -c)
//   nothing            -> combine
func (o *options) mode() string {
	switch {
	case o.separate:
		return "separate"
	case o.combine:
		return "combine"
	case len(o.slides) > 0:
		return "separate"
	}
	return "combine"
}

func takeValue(args []string, i *int, name string) (string, error) {
	if *i+1 >= len(args) {
		return "", fmt.Errorf("%s needs a value", name)
	}
	*i++
	return args[*i], nil
}

// parseArgs understands the usual flags plus slide lists such as -3,5,7 or -2-6.
// A slide list may also be typed with spaces after the commas: -3, 5, 7.
func parseArgs(args []string) (*options, error) {
	o := &options{bitrate: "32k"}
	var specs []string
	onlyInputs := false
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case onlyInputs || a == "-" || !strings.HasPrefix(a, "-"):
			o.inputs = append(o.inputs, a)
		case a == "--":
			onlyInputs = true
		case a == "-h" || a == "-help" || a == "--help":
			o.help = true
		case a == "-c":
			o.combine = true
		case a == "-s":
			o.separate = true
		case a == "--no-compress" || a == "-no-compress":
			o.noCompress = true
		case a == "--no-color":
			// handled before the banner is printed
		case a == "-o":
			v, err := takeValue(args, &i, a)
			if err != nil {
				return nil, err
			}
			o.out = v
		case strings.HasPrefix(a, "-o="):
			o.out = a[3:]
		case a == "-j":
			v, err := takeValue(args, &i, a)
			if err != nil {
				return nil, err
			}
			n, err := strconv.Atoi(v)
			if err != nil || n < 1 {
				return nil, fmt.Errorf("-j needs a number of 1 or more, got %q", v)
			}
			o.jobs = n
		case a == "-b":
			v, err := takeValue(args, &i, a)
			if err != nil {
				return nil, err
			}
			o.bitrate = v
		case slideTokenRe.MatchString(a):
			spec := a[1:]
			for i+1 < len(args) && (strings.HasSuffix(spec, ",") || strings.HasPrefix(args[i+1], ",")) {
				i++
				spec += args[i]
			}
			specs = append(specs, spec)
		default:
			return nil, fmt.Errorf("unknown flag %s", a)
		}
	}
	if o.combine && o.separate {
		return nil, errors.New("-c and -s cannot be used together")
	}
	for _, s := range specs {
		nums, err := parseSlideSpec(s)
		if err != nil {
			return nil, err
		}
		o.slides = append(o.slides, nums...)
	}
	o.slides = sortedUnique(o.slides)
	if o.out != "" {
		if strings.EqualFold(filepath.Ext(o.out), ".mp3") {
			o.out = o.out[:len(o.out)-4]
		}
		if o.out == "" {
			return nil, errors.New("-o needs a name")
		}
	}
	if !bitrateRe.MatchString(o.bitrate) {
		return nil, fmt.Errorf("-b should look like 32k, got %q", o.bitrate)
	}
	if !strings.HasSuffix(o.bitrate, "k") {
		o.bitrate += "k"
	}
	return o, nil
}

// parseSlideSpec turns "3,5-7" into [3 5 6 7] and "2,..,5" into [2 3 4 5].
func parseSlideSpec(spec string) ([]int, error) {
	var parts []string
	for _, p := range strings.Split(spec, ",") {
		if p = strings.TrimSpace(p); p != "" {
			parts = append(parts, p)
		}
	}
	var out []int
	for i := 0; i < len(parts); i++ {
		part := parts[i]
		if part == ".." || part == "..." || part == "…" {
			if len(out) == 0 || i+1 >= len(parts) {
				return nil, errors.New("a range like -2,..,5 needs a number on each side of the dots")
			}
			lo := out[len(out)-1]
			hi, err := strconv.Atoi(parts[i+1])
			if err != nil || hi < lo || hi-lo > 10000 {
				return nil, fmt.Errorf("invalid range end %q after %d", parts[i+1], lo)
			}
			for n := lo + 1; n <= hi; n++ {
				out = append(out, n)
			}
			i++
			continue
		}
		if lo, hi, ok := strings.Cut(part, "-"); ok {
			a, err1 := strconv.Atoi(lo)
			b, err2 := strconv.Atoi(hi)
			if err1 != nil || err2 != nil || a < 1 || b < a || b-a > 10000 {
				return nil, fmt.Errorf("invalid slide range %q", part)
			}
			for n := a; n <= b; n++ {
				out = append(out, n)
			}
			continue
		}
		n, err := strconv.Atoi(part)
		if err != nil || n < 1 {
			return nil, fmt.Errorf("invalid slide number %q", part)
		}
		out = append(out, n)
	}
	return out, nil
}

func sortedUnique(in []int) []int {
	if len(in) == 0 {
		return nil
	}
	sort.Ints(in)
	out := in[:1]
	for _, n := range in[1:] {
		if n != out[len(out)-1] {
			out = append(out, n)
		}
	}
	return out
}
