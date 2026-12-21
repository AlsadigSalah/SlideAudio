#!/usr/bin/env python3
"""Builds a small PowerPoint-like file with recordings of different formats.
Usage: python3 make_fixture.py OUTPUT.pptx   (needs ffmpeg on PATH)
Slide order inside the file is deliberately different from the XML file names."""
import subprocess, sys, tempfile, zipfile, os

out = sys.argv[1] if len(sys.argv) > 1 else "fixture.pptx"
bad_crc = "--bad-crc" in sys.argv   # write a wrong checksum for one recording
uniform = sys.argv[sys.argv.index("--uniform") + 1] if "--uniform" in sys.argv else None  # wav, m4a or mp3
tmp = tempfile.mkdtemp()
def ff(*a): subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *a], check=True)
def tone(name, freq, secs, *enc):
    ff("-f", "lavfi", "-i", f"sine=f={freq}:d={secs}:sample_rate=44100", "-ac", "2", *enc, os.path.join(tmp, name))
CODEC = {"wav": [], "m4a": ["-c:a", "aac"], "mp3": ["-c:a", "libmp3lame"]}
FILES = {k: (f"{k}.{uniform}" if uniform else v) for k, v in
         {"a": "a.wav", "b": "b.m4a", "c": "c.wav", "d": "d.mp3", "e": "e.mp4"}.items()}
for key, freq, secs in (("a", 440, 2), ("b", 550, 3), ("c", 660, 1), ("d", 770, 2)):
    tone(FILES[key], freq, secs, *CODEC[FILES[key].rsplit(".", 1)[1]])
if uniform:
    tone(FILES["e"], 880, 1.5, *CODEC[uniform])
else:
    ff("-f", "lavfi", "-i", "color=c=blue:s=64x64:d=1.5", "-f", "lavfi", "-i", "sine=f=880:d=1.5", "-shortest",
       "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", os.path.join(tmp, FILES["e"]))

NS = ('xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
      'xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"')
RELNS = "http://schemas.openxmlformats.org/package/2006/relationships"
T = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/"

def media(rid_link, rid_embed):
    return (f'<p:pic><p:nvPicPr><p:cNvPr id="4" name="Audio"/><p:cNvPicPr/><p:nvPr><a:audioFile r:link="{rid_link}"/>'
            f'<p:extLst><p:ext uri="{{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}}"><p14:media r:embed="{rid_embed}"/></p:ext></p:extLst>'
            f'</p:nvPr></p:nvPicPr></p:pic>')
def slide_xml(items):
    body = "".join(media(l, e) for l, e in items)
    return f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld {NS}><p:cSld><p:spTree>{body}</p:spTree></p:cSld></p:sld>'
def rels(entries):
    r = "".join(f'<Relationship Id="{i}" Type="{T}{t}" Target="{tg}"/>' for i, t, tg in entries)
    return f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="{RELNS}">{r}</Relationships>'

# presentation order (slide 1..5) -> part file name and its recordings
order = [
    ("slide7.xml", [(FILES["a"], "audio", "media")]),                              # slide 1: wav, 2 s
    ("slide2.xml", []),                                                         # slide 2: no recording
    ("slide5.xml", [(FILES["b"], "audio", "media"), (FILES["c"], "audio", "media")]), # slide 3: two clips, 3 s + 1 s
    ("slide1.xml", [(FILES["d"], "audio", "media")]),                              # slide 4: mp3, 2 s
    ("slide9.xml", [(FILES["e"], "audio" if uniform else "video", "media")]),                              # slide 5: video with sound, 1.5 s
]
z = zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED)
z.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
ids = "".join(f'<p:sldId id="{256+i}" r:id="rId{i+1}"/>' for i in range(len(order)))
z.writestr("ppt/presentation.xml", f'<?xml version="1.0"?><p:presentation {NS}><p:sldIdLst>{ids}</p:sldIdLst></p:presentation>')
z.writestr("ppt/_rels/presentation.xml.rels", rels([(f"rId{i+1}", "slide", f"slides/{n}") for i, (n, _) in enumerate(order)]))
for part, clips in order:
    items, rl = [], []
    for k, (fn, kind, _) in enumerate(clips):
        base = os.path.splitext(fn)[0]
        rl += [(f"rId{2*k+10}", kind, f"../media/{fn}"), (f"rId{2*k+11}", "media", f"../media/{fn}")]
        items.append((f"rId{2*k+10}", f"rId{2*k+11}"))
        name = f"ppt/media/{fn}"
        if name not in z.namelist():
            if bad_crc and k == 0 and part == "slide5.xml":
                real = zipfile.crc32
                zipfile.crc32 = lambda data, value=0: 0x12345678
                try:
                    z.write(os.path.join(tmp, fn), name)
                finally:
                    zipfile.crc32 = real
            else:
                z.write(os.path.join(tmp, fn), name)
    z.writestr(f"ppt/slides/{part}", slide_xml(items))
    z.writestr(f"ppt/slides/_rels/{part}.rels", rels(rl))
z.close()
print("wrote", out)
