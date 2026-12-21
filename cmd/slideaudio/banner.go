package main

import "fmt"

// printBanner shows the gradient logo. Colors are skipped when the output is
// not a terminal or NO_COLOR is set; the logo itself is always printed.
func printBanner() {
	fmt.Println("")
	fmt.Println("")

	// Vertical gradient: White -> Cyan -> Dark Green
	colors := []string{
		"\033[38;2;255;255;255m", // White
		"\033[38;2;200;255;255m",
		"\033[38;2;100;255;255m",
		"\033[38;2;0;255;255m", // Cyan
		"\033[38;2;0;220;170m",
		"\033[38;2;0;180;100m",
		"\033[38;2;0;140;50m",
		"\033[38;2;0;100;0m", // Dark Green
	}

	// SLIDE
	slide := []string{
		"  ███████╗██╗     ██╗██████╗ ███████╗",
		"  ██╔════╝██║     ██║██╔══██╗██╔════╝",
		"  ███████╗██║     ██║██║  ██║█████╗  ",
		"  ╚════██║██║     ██║██║  ██║██╔══╝  ",
		"  ███████║███████╗██║██████╔╝███████╗",
		"  ╚══════╝╚══════╝╚═╝╚═════╝ ╚══════╝",
	}

	// AUDIO
	audio := []string{
		"   █████╗ ██╗   ██╗██████╗ ██╗ ██████╗ ",
		"  ██╔══██╗██║   ██║██╔══██╗██║██╔═══██╗",
		"  ███████║██║   ██║██║  ██║██║██║   ██║",
		"  ██╔══██║██║   ██║██║  ██║██║██║   ██║",
		"  ██║  ██║╚██████╔╝██████╔╝██║╚██████╔╝",
		"  ╚═╝  ╚═╝ ╚═════╝ ╚═════╝ ╚═╝ ╚═════╝ ",
	}

	// Print SLIDE
	for i, line := range slide {
		if colorOn {
			fmt.Print(colors[i])
		}
		fmt.Println(line)
	}

	fmt.Println("")

	// Print AUDIO
	for i, line := range audio {
		if colorOn {
			fmt.Print(colors[i+2])
		}
		fmt.Println(line)
	}

	fmt.Println("")

	// Made by Alsadig Salah - Horizontal Gradient
	text := []rune("         Made by Alsadig Salah")

	startR, startG, startB := 0.0, 100.0, 0.0 // Dark Green
	endR, endG, endB := 255.0, 255.0, 255.0   // White

	for i, ch := range text {
		t := float64(i) / float64(len(text)-1)

		r := int(startR + (endR-startR)*t)
		g := int(startG + (endG-startG)*t)
		b := int(startB + (endB-startB)*t)

		if colorOn {
			fmt.Printf("\033[38;2;%d;%d;%dm%c", r, g, b, ch)
		} else {
			fmt.Printf("%c", ch)
		}
	}

	fmt.Println("")
	if colorOn {
		fmt.Print("\033[0m")
	}
	fmt.Println("")
}
