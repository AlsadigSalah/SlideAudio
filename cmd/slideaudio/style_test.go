package main

import (
	"testing"
	"time"
)

func TestFormatDuration(t *testing.T) {
	cases := map[time.Duration]string{
		4200 * time.Millisecond:             "4.2s",
		59 * time.Second:                    "59.0s",
		60 * time.Second:                    "1m 00s",
		125 * time.Second:                   "2m 05s",
		59*time.Minute + 59*time.Second:     "59m 59s",
		3600 * time.Second:                  "1h 00m",
		2*time.Hour + 7*time.Minute:         "2h 07m",
	}
	for d, want := range cases {
		if got := formatDuration(d); got != want {
			t.Errorf("formatDuration(%v) = %q, want %q", d, got, want)
		}
	}
}

func TestFormatETA(t *testing.T) {
	cases := map[float64]string{0.2: "1 sec", 42: "42 secs", 59.4: "59 secs", 65: "1 min 5 secs", 3700: "1 h 1 min"}
	for secs, want := range cases {
		if got := formatETA(secs); got != want {
			t.Errorf("formatETA(%v) = %q, want %q", secs, got, want)
		}
	}
}
