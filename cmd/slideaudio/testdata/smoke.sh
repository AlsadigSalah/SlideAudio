#!/usr/bin/env bash
# End-to-end check. Needs: go, ffmpeg, ffprobe, python3.   Run from the project folder:  bash testdata/smoke.sh
set -u
cd "$(dirname "$0")/.."
go build -o slideaudio . || { echo "build failed"; exit 1; }
BIN="$PWD/slideaudio"
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
pass=0; fail=0
ok()  { echo "  PASS  $1"; pass=$((pass+1)); }
bad() { echo "  FAIL  $1"; fail=$((fail+1)); }
dur() { ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$1" 2>/dev/null; }
near() { awk -v a="$1" -v b="$2" -v t="$3" 'BEGIN{d=a-b; if(d<0)d=-d; exit !(d<=t)}'; }
has() { [ -f "$W/$1" ] && ok "created $1" || bad "missing $1"; }
len() { local d; d=$(dur "$W/$1"); if [ -n "$d" ] && near "$d" "$2" 0.25; then ok "$1 lasts ${d}s (expected about $2)"; else bad "$1 lasts '${d}' (expected about $2)"; fi; }
fresh() { rm -rf "$W"/*; python3 testdata/make_fixture.py "$W/talk.pptx" ${1:+--uniform "$1"} >/dev/null; }

# Fixture: slide 1 = 2.0s, slide 2 = none, slide 3 = 3.02s + 1.0s, slide 4 = 2.0s, slide 5 = 1.51s

echo "default: combine everything"
fresh; "$BIN" "$W/talk.pptx" >/dev/null; has talk.mp3; len talk.mp3 9.53

echo "-s: every recording on its own"
fresh; "$BIN" -s "$W/talk.pptx" >/dev/null
for f in talk-slide01 talk-slide03-1 talk-slide03-2 talk-slide04 talk-slide05; do has talk/$f.mp3; done
[ -f "$W/talk/talk-slide02.mp3" ] && bad "slide 2 has no recording but a file was made" || ok "no file for the slide without a recording"
len talk/talk-slide03-1.mp3 3.02; len talk/talk-slide03-2.mp3 1.0

echo "-3,5: specific slides, separate by default"
fresh; "$BIN" -3,5 "$W/talk.pptx" >/dev/null
has talk/talk-slide03-1.mp3; has talk/talk-slide03-2.mp3; has talk/talk-slide05.mp3
[ -f "$W/talk/talk-slide01.mp3" ] && bad "unrequested slide 1 was made" || ok "slide 1 not made"

echo "-3, 5 with spaces after the comma"
fresh; "$BIN" -3, 5 "$W/talk.pptx" >/dev/null; has talk/talk-slide05.mp3

echo "-2,..,4: every slide from 2 to 4"
fresh; "$BIN" -c -3,..,5 "$W/talk.pptx" >/dev/null; has talk-slides-3-5.mp3; len talk-slides-3-5.mp3 7.53
fresh; "$BIN" -3,..,5 "$W/talk.pptx" >/dev/null; has talk/talk-slide03-1.mp3; has talk/talk-slide04.mp3; has talk/talk-slide05.mp3

echo "-c -3,5: specific slides combined"
fresh; "$BIN" -c -3,5 "$W/talk.pptx" >/dev/null; has talk-slides-3_5.mp3; len talk-slides-3_5.mp3 5.53

echo "-c -o name"
fresh; "$BIN" -c -o lecture "$W/talk.pptx" >/dev/null; has lecture.mp3; len lecture.mp3 9.53

echo "range -3-5 combined"
fresh; "$BIN" -c -3-5 "$W/talk.pptx" >/dev/null; has talk-slides-3-5.mp3; len talk-slides-3-5.mp3 7.53

echo "a folder and several files at once"
fresh; mkdir "$W/more"; cp "$W/talk.pptx" "$W/more/b.pptx"; cp "$W/talk.pptx" "$W/more/a.pptx"; touch "$W/more/~\$lock.pptx"
"$BIN" "$W/more" >/dev/null; has more/a.mp3; has more/b.mp3
[ -f "$W/more/~\$lock.mp3" ] && bad "lock file was processed" || ok "lock file ignored"
fresh; cp "$W/talk.pptx" "$W/two.pptx"; "$BIN" -o talk "$W/talk.pptx" "$W/two.pptx" >/dev/null; has talk-talk.mp3; has talk-two.mp3

echo "--no-compress, mixed formats: joined as WAV"
fresh; "$BIN" --no-compress "$W/talk.pptx" >/dev/null; has talk.wav; len talk.wav 9.53
[ -f "$W/talk.mp3" ] && bad "an MP3 was made although compression was off" || ok "no MP3 made"

echo "--no-compress, all WAV: joined as WAV without re-encoding"
fresh wav; "$BIN" --no-compress "$W/talk.pptx" >/dev/null; has talk.wav; len talk.wav 9.5

echo "--no-compress, all M4A: stays M4A"
fresh m4a; "$BIN" --no-compress "$W/talk.pptx" >/dev/null; has talk.m4a; len talk.m4a 9.6

echo "--no-compress, all MP3: stays MP3"
fresh mp3; "$BIN" --no-compress "$W/talk.pptx" >/dev/null; has talk.mp3; len talk.mp3 9.7

echo "--no-compress -s, mixed: each recording saved as recorded"
fresh; "$BIN" --no-compress -s "$W/talk.pptx" >/dev/null
has talk/talk-slide01.wav; has talk/talk-slide03-1.m4a; has talk/talk-slide03-2.wav; has talk/talk-slide04.mp3; has talk/talk-slide05.m4a

echo "--no-compress -c -3,5, mixed"
fresh; "$BIN" --no-compress -c -3,5 "$W/talk.pptx" >/dev/null; has talk-slides-3_5.wav; len talk-slides-3_5.wav 5.53

echo "a recording with a wrong zip checksum is processed quietly"
fresh; python3 testdata/make_fixture.py "$W/talk.pptx" --bad-crc >/dev/null
unzip -tq "$W/talk.pptx" >/dev/null 2>&1 && bad "fixture should have a checksum error" || ok "fixture has a checksum error"
out=$("$BIN" "$W/talk.pptx" 2>&1); echo "$out" | grep -qi "checksum" && bad "a checksum message was shown" || ok "no checksum message"
has talk.mp3; len talk.mp3 9.53

echo "a wildcard is expanded by the tool itself"
fresh; cp "$W/talk.pptx" "$W/two.pptx"; "$BIN" "$W/*.pptx" >/dev/null; has talk.mp3; has two.mp3

echo "-s with several presentations: one folder each"
fresh; cp "$W/talk.pptx" "$W/two.pptx"; "$BIN" -s "$W/talk.pptx" "$W/two.pptx" >/dev/null
has talk/talk-slide01.mp3; has two/two-slide01.mp3; [ -f "$W/talk-slide01.mp3" ] && bad "file left outside its folder" || ok "nothing left outside the folders"
echo "-s on a folder of presentations"
fresh; mkdir "$W/more"; cp "$W/talk.pptx" "$W/more/a.pptx"; cp "$W/talk.pptx" "$W/more/b.pptx"; "$BIN" -s "$W/more" >/dev/null
has more/a/a-slide01.mp3; has more/b/b-slide05.mp3

echo "mistakes are reported"
fresh; "$BIN" -c -s "$W/talk.pptx" >/dev/null 2>&1; [ $? -eq 2 ] && ok "-c with -s rejected" || bad "-c with -s accepted"
"$BIN" "$W/missing.pptx" >/dev/null 2>&1; [ $? -eq 2 ] && ok "missing file rejected" || bad "missing file accepted"
echo x > "$W/notes.txt"; "$BIN" "$W/notes.txt" >/dev/null 2>&1; [ $? -eq 2 ] && ok "non-PowerPoint file rejected" || bad "non-PowerPoint file accepted"
ls -A "$W" | grep -q '^\.slideaudio-' && bad "temporary folder left behind" || ok "no temporary files left behind"

echo; echo "passed: $pass   failed: $fail"; [ $fail -eq 0 ]
