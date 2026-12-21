package main

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

var pptExt = map[string]bool{".pptx": true, ".pptm": true, ".ppsx": true, ".ppsm": true}

func isPowerPoint(name string) bool {
	return pptExt[strings.ToLower(filepath.Ext(name))]
}

// resolveInputs accepts files and directories in any mix and returns the
// PowerPoint files to process. Directories are scanned without recursion.
func resolveInputs(args []string) ([]string, []string, error) {
	var files, warnings []string
	seen := map[string]bool{}
	add := func(p string) {
		abs, err := filepath.Abs(p)
		if err != nil {
			abs = p
		}
		if !seen[abs] {
			seen[abs] = true
			files = append(files, p)
		}
	}
	// Wildcards such as *.pptx are expanded here because cmd and PowerShell do not do it.
	var expanded []string
	for _, arg := range args {
		if strings.ContainsAny(arg, "*?[") {
			if _, err := os.Stat(arg); err != nil {
				if matches, e := filepath.Glob(arg); e == nil && len(matches) > 0 {
					sort.Slice(matches, func(i, j int) bool { return naturalLess(matches[i], matches[j]) })
					found := 0
					for _, m := range matches {
						if info, e := os.Stat(m); e == nil && (info.IsDir() || isPowerPoint(m)) {
							expanded = append(expanded, m)
							found++
						}
					}
					if found == 0 {
						warnings = append(warnings, fmt.Sprintf("no PowerPoint files match %s", arg))
					}
					continue
				}
			}
		}
		expanded = append(expanded, arg)
	}
	for _, arg := range expanded {
		info, err := os.Stat(arg)
		if err != nil {
			return nil, warnings, fmt.Errorf("cannot read %q: %v", arg, err)
		}
		if !info.IsDir() {
			if !isPowerPoint(arg) {
				return nil, warnings, fmt.Errorf("%q is not a PowerPoint file (.pptx, .pptm, .ppsx, .ppsm)", arg)
			}
			add(arg)
			continue
		}
		entries, err := os.ReadDir(arg)
		if err != nil {
			return nil, warnings, fmt.Errorf("cannot read folder %q: %v", arg, err)
		}
		var names []string
		for _, e := range entries {
			n := e.Name()
			if e.IsDir() || strings.HasPrefix(n, ".") || strings.HasPrefix(n, "~$") || !isPowerPoint(n) {
				continue
			}
			names = append(names, n)
		}
		sort.Slice(names, func(i, j int) bool { return naturalLess(names[i], names[j]) })
		if len(names) == 0 {
			warnings = append(warnings, fmt.Sprintf("no PowerPoint files found in %s", arg))
		}
		for _, n := range names {
			add(filepath.Join(arg, n))
		}
	}
	if len(files) == 0 {
		return nil, warnings, fmt.Errorf("no PowerPoint files to process")
	}
	return files, warnings, nil
}

func leadingDigits(s string) string {
	i := 0
	for i < len(s) && s[i] >= '0' && s[i] <= '9' {
		i++
	}
	return s[:i]
}

// naturalLess sorts "lecture2" before "lecture10".
func naturalLess(a, b string) bool {
	a, b = strings.ToLower(a), strings.ToLower(b)
	for a != "" && b != "" {
		da, db := leadingDigits(a), leadingDigits(b)
		if da != "" && db != "" {
			na, nb := strings.TrimLeft(da, "0"), strings.TrimLeft(db, "0")
			if len(na) != len(nb) {
				return len(na) < len(nb)
			}
			if na != nb {
				return na < nb
			}
			a, b = a[len(da):], b[len(db):]
			continue
		}
		if a[0] != b[0] {
			return a[0] < b[0]
		}
		a, b = a[1:], b[1:]
	}
	return len(a) < len(b)
}
