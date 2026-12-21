//go:build windows

package main

import (
	"syscall"
	"unsafe"
)

var restoreCP func()

// enableANSI switches the Windows console to UTF-8 and turns on color codes.
// It works in Windows 10 and later (cmd, PowerShell, Windows Terminal).
func enableANSI() bool {
	k := syscall.NewLazyDLL("kernel32.dll")
	getCP := k.NewProc("GetConsoleOutputCP")
	setCP := k.NewProc("SetConsoleOutputCP")
	getMode := k.NewProc("GetConsoleMode")
	setMode := k.NewProc("SetConsoleMode")
	if old, _, _ := getCP.Call(); old != 0 {
		setCP.Call(65001)
		restoreCP = func() { setCP.Call(old) }
	}
	ok := true
	for i, std := range []int{syscall.STD_OUTPUT_HANDLE, syscall.STD_ERROR_HANDLE} {
		h, err := syscall.GetStdHandle(std)
		good := err == nil
		if good {
			var mode uint32
			r, _, _ := getMode.Call(uintptr(h), uintptr(unsafe.Pointer(&mode)))
			good = r != 0
			if good && mode&0x0004 == 0 {
				r, _, _ = setMode.Call(uintptr(h), uintptr(mode|0x0004))
				good = r != 0
			}
		}
		if i == 0 && !good {
			ok = false // standard output decides; standard error is best effort
		}
	}
	return ok
}

func restoreConsole() {
	if restoreCP != nil {
		restoreCP()
	}
}
