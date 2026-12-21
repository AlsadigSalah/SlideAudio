package main

import (
	"fmt"
	"os"
	"runtime"
	"strings"
	"time"
)

// Colors and symbols used for the messages. Everything degrades to plain text
// when the output is not a terminal, when NO_COLOR is set, or with --no-color.

var colorOn bool

const (
	cReset  = "\033[0m"
	cBold   = "\033[1m"
	cDim    = "\033[2m"
	cItalic = "\033[3m"
	cRed    = "\033[31m"
	cGreen  = "\033[32m"
	cYellow = "\033[33m"
	cCyan   = "\033[36m"
)

var tick, cross, arrow = "✔", "✘", "→"

func isTerminal(f *os.File) bool {
	fi, err := f.Stat()
	return err == nil && fi.Mode()&os.ModeCharDevice != 0
}

func setupStyle(noColor bool) {
	colorOn = !noColor && os.Getenv("NO_COLOR") == "" && os.Getenv("TERM") != "dumb" && isTerminal(os.Stdout)
	if colorOn && !enableANSI() {
		colorOn = false
	}
	// The old Windows console font may not have these symbols.
	if runtime.GOOS == "windows" && os.Getenv("WT_SESSION") == "" {
		tick, cross, arrow = "√", "x", "->"
	}
}

func paint(code, s string) string {
	if !colorOn {
		return s
	}
	return code + s + cReset
}

func bold(s string) string   { return paint(cBold, s) }
func dim(s string) string    { return paint(cDim, s) }
func italic(s string) string { return paint(cItalic, s) }
func red(s string) string    { return paint(cRed, s) }
func green(s string) string  { return paint(cGreen, s) }
func yellow(s string) string { return paint(cYellow, s) }
func cyan(s string) string   { return paint(cCyan, s) }

// formatDuration writes seconds up to 59.9s, then minutes, then hours.
func formatDuration(d time.Duration) string {
	s := d.Seconds()
	switch {
	case s < 59.95:
		return fmt.Sprintf("%.1fs", s)
	case s < 3600:
		n := int(s + 0.5)
		return fmt.Sprintf("%dm %02ds", n/60, n%60)
	}
	n := int(s + 0.5)
	return fmt.Sprintf("%dh %02dm", n/3600, n%3600/60)
}

// formatETA writes a time left such as "42 secs" or "1 min 5 secs".
func formatETA(secs float64) string {
	n := int(secs + 0.5)
	if n < 1 {
		n = 1
	}
	switch {
	case n < 60:
		if n == 1 {
			return "1 sec"
		}
		return fmt.Sprintf("%d secs", n)
	case n < 3600:
		return fmt.Sprintf("%d min %d secs", n/60, n%60)
	}
	return fmt.Sprintf("%d h %d min", n/3600, n%3600/60)
}

// styleUsage adds color to the help text.
func styleUsage(text string) string {
	if !colorOn {
		return text
	}
	lines := strings.Split(text, "\n")
	for i, l := range lines {
		switch {
		case l != "" && !strings.HasPrefix(l, " ") && strings.HasSuffix(l, ":"):
			lines[i] = bold(cyan(l))
		case strings.HasPrefix(l, "  -"):
			if idx := strings.Index(l[2:], "  "); idx > 0 {
				lines[i] = "  " + green(l[2:2+idx]) + l[2+idx:]
			}
		case strings.HasPrefix(l, "  slideaudio"):
			lines[i] = "  " + dim(l[2:])
		}
	}
	return strings.Join(lines, "\n")
}
