package main

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/url"
	"path"
	"strings"
)

const nsRel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

// clip is one recording inside the presentation.
type clip struct {
	slide int
	index int // position on its slide, from 1
	total int // recordings on that slide
	file  *zip.File
	deck  string // path of the presentation it belongs to
}

type slide struct {
	number int
	clips  []clip
}

type deck struct {
	path   string
	zr     *zip.ReadCloser
	slides []slide
}

func (d *deck) close() { d.zr.Close() }

// openDeck reads the slide order and finds every slide's recordings.
func openDeck(p string) (*deck, error) {
	zr, err := zip.OpenReader(p)
	if err != nil {
		return nil, fmt.Errorf("not a valid PowerPoint file: %v", err)
	}
	files := make(map[string]*zip.File, len(zr.File))
	for _, f := range zr.File {
		files[f.Name] = f
	}
	const mainPart = "ppt/presentation.xml"
	rels, err := readRelationships(files, mainPart)
	if err != nil {
		zr.Close()
		return nil, err
	}
	ids, err := slideRelIDs(files, mainPart)
	if err != nil {
		zr.Close()
		return nil, err
	}
	d := &deck{path: p, zr: zr}
	for n, rid := range ids {
		s := slide{number: n + 1}
		if part, ok := rels[rid]; ok {
			found := slideRecordings(files, part)
			for k, f := range found {
				s.clips = append(s.clips, clip{slide: s.number, index: k + 1, total: len(found), file: f, deck: p})
			}
		}
		d.slides = append(d.slides, s)
	}
	return d, nil
}

func findFile(files map[string]*zip.File, name string) *zip.File {
	if f, ok := files[name]; ok {
		return f
	}
	if u, err := url.PathUnescape(name); err == nil {
		if f, ok := files[u]; ok {
			return f
		}
	}
	return nil
}

func readPart(files map[string]*zip.File, name string) ([]byte, error) {
	f := findFile(files, name)
	if f == nil {
		return nil, fmt.Errorf("%s is missing from the file", name)
	}
	rc, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer rc.Close()
	data, err := io.ReadAll(rc)
	if errors.Is(err, zip.ErrChecksum) {
		// Some programs write a wrong checksum for data that is fine, and
		// PowerPoint does not check it. The XML parser will catch real damage.
		err = nil
	}
	return data, err
}

func relsPartName(part string) string {
	dir, base := path.Split(part)
	return dir + "_rels/" + base + ".rels"
}

func resolveTarget(part, target string) string {
	if strings.HasPrefix(target, "/") {
		return strings.TrimPrefix(path.Clean(target), "/")
	}
	return path.Clean(path.Join(path.Dir(part), target))
}

// readRelationships maps relationship ids to the part names they point to.
func readRelationships(files map[string]*zip.File, part string) (map[string]string, error) {
	name := relsPartName(part)
	out := map[string]string{}
	if findFile(files, name) == nil {
		return out, nil
	}
	data, err := readPart(files, name)
	if err != nil {
		return nil, err
	}
	dec := xml.NewDecoder(bytes.NewReader(data))
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %v", name, err)
		}
		se, ok := tok.(xml.StartElement)
		if !ok || se.Name.Local != "Relationship" {
			continue
		}
		var id, target, mode string
		for _, a := range se.Attr {
			switch a.Name.Local {
			case "Id":
				id = a.Value
			case "Target":
				target = a.Value
			case "TargetMode":
				mode = a.Value
			}
		}
		if id == "" || target == "" || mode == "External" {
			continue
		}
		out[id] = resolveTarget(part, target)
	}
	return out, nil
}

// slideRelIDs returns the slide relationship ids in presentation order.
func slideRelIDs(files map[string]*zip.File, part string) ([]string, error) {
	data, err := readPart(files, part)
	if err != nil {
		return nil, err
	}
	var ids []string
	dec := xml.NewDecoder(bytes.NewReader(data))
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("%s: %v", part, err)
		}
		se, ok := tok.(xml.StartElement)
		if !ok || se.Name.Local != "sldId" {
			continue
		}
		for _, a := range se.Attr {
			if a.Name.Local == "id" && a.Name.Space == nsRel {
				ids = append(ids, a.Value)
			}
		}
	}
	return ids, nil
}

// slideRecordings returns the audio or video files attached to a slide, in the
// order they appear on it. The same file is listed once.
func slideRecordings(files map[string]*zip.File, part string) []*zip.File {
	rels, err := readRelationships(files, part)
	if err != nil || len(rels) == 0 {
		return nil
	}
	data, err := readPart(files, part)
	if err != nil {
		return nil
	}
	var found []*zip.File
	seen := map[string]bool{}
	dec := xml.NewDecoder(bytes.NewReader(data))
	for {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		se, ok := tok.(xml.StartElement)
		if !ok {
			continue
		}
		if se.Name.Local != "audioFile" && se.Name.Local != "videoFile" && se.Name.Local != "media" {
			continue
		}
		for _, a := range se.Attr {
			if a.Name.Space != nsRel || (a.Name.Local != "link" && a.Name.Local != "embed") {
				continue
			}
			target := rels[a.Value]
			if target == "" || seen[target] {
				continue
			}
			if f := findFile(files, target); f != nil {
				seen[target] = true
				found = append(found, f)
			}
		}
	}
	return found
}
