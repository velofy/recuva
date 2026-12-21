#!/usr/bin/env python3
"""Makes the files that the test images hold.

    python3 corpus.py OUT [--small] [--only heic | --skip heic]

Everything is synthetic: rendered pictures, noise, chords, and sentences from a word list. The same
seed and the same tool versions give the same bytes, so run it in the recuva-bench container. The
exception is HEIC, which macOS encodes with sips (`--only heic` adds those to a finished corpus).

OUT/files has the tree, and OUT/corpus.json lists each file with its size and SHA-256. Pieces that sit
whole inside a file (a camera's thumbnail, an album cover) are listed too: a carver that writes
one out has found something real.
"""
import argparse
import gzip
import hashlib
import io
import json
import os
import random
import shutil
import sqlite3
import struct
import subprocess
import sys
import tarfile
import tempfile
import wave
import zipfile
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SEED = "recuva-1"

WORDS = """able about account across after again agree air almost alone along already also always amount
answer appear apply area arrive aside autumn balance bank basic beach because become before begin behind
believe below beside better between bicycle board boat book border bottle bridge bright bring broad budget
build busy camera carry castle catch cause centre certain chair change cheap choose circle clear climb close
cloud coast coffee cold collect colour common compare complete contain copper corner cost cotton count
country cover cross current dance danger dark deal decide deep deliver depend desk detail differ dinner
direct distance divide dollar double draft dream drive early earth east easy edge effect eight electric
empty engine enough enter equal evening event every exact example expect express family farm fast favour
fence field figure final finish first floor follow forest forget form forward fresh friend front fruit
garden gather gentle glass gold good grand green ground group grow guess guide half hammer handle happen
harbour heavy height hold holiday honest hotel house hundred idea import inch include increase index inside
invoice island job join journey keep key kind kitchen knowledge ladder lake land large last late laugh lead
learn leave length letter level light line list listen little local long lower lunch machine main manage
map market matter measure meeting member metal method middle minute mirror model moment money month morning
mountain move music narrow nature near never night north note notice number object ocean offer office often
open orange order other outside owner page paint paper parcel part partner pass pattern payment pencil
people period phone picture piece place plan plate point police position possible post pound power prepare
present press price print private process produce project promise proper public quality quarter question
quick quiet rail rain raise range rather reach ready real reason record regular remain remember repair
repeat reply report rest result return rice right river road rock room round rule safe sail salt school
season second section sense separate service seven shape share sharp shelter ship short shoulder signal
silver simple single skill sleep small smooth snow solid south space special speed spring square stage
stand start station steel still stone store story street strong summer supply surface table teacher thank
thick thin thought thousand ticket tomorrow total toward town trade train travel tree trouble under until
upper useful valley value village visit voice wait walk warm watch water weather week weight west wheel
white whole window winter wire wonder wood word work world write yellow yesterday young""".split()


def run(args, stdin=None):
    done = subprocess.run([str(a) for a in args], input=stdin, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if done.returncode != 0:
        raise RuntimeError(f"{' '.join(str(a) for a in args)}\n{done.stderr.decode(errors='replace')[-2000:]}")
    return done.stdout


def ffmpeg(args, stdin=None):
    return run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin" if stdin is None else "-y", *args], stdin)


EXACT = ["-fflags", "+bitexact", "-flags:v", "+bitexact", "-flags:a", "+bitexact", "-map_metadata", "-1"]


# ---- text ----


def sentence(rng):
    words = [rng.choice(WORDS) for _ in range(rng.randint(5, 16))]
    if len(words) > 9:
        words[rng.randint(3, 6)] += ","
    return (" ".join(words)).capitalize() + rng.choice("....?!")


def paragraphs(rng, size):
    out, n = [], 0
    while n < size:
        text = " ".join(sentence(rng) for _ in range(rng.randint(3, 8)))
        out.append(text)
        n += len(text) + 2
    return out


def txt(rng, size):
    return "\n\n".join(paragraphs(rng, size)).encode()


def unicode_txt(rng, size):
    extra = ["यह एक परीक्षा है।", "これは試験用の文書です。", "Straße, naïve, façade, œuvre.", "Проверка связи.", "这是一个测试文件。"]
    return "\n\n".join(p + " " + rng.choice(extra) for p in paragraphs(rng, size)).encode()


def log(rng, size):
    out, n, t = [], 0, 1_700_000_000
    while n < size:
        t += rng.randint(0, 90)
        line = f"{t} {rng.choice(['INFO', 'INFO', 'INFO', 'WARN', 'ERROR'])} [{rng.choice(WORDS)}-{rng.randint(1, 40)}] {sentence(rng)}"
        out.append(line)
        n += len(line) + 1
    return ("\n".join(out) + "\n").encode()


def csv(rng, rows):
    out = ["id,date,name,city,amount,note"]
    for i in range(rows):
        out.append(
            f"{i + 1},20{rng.randint(18, 26)}-{rng.randint(1, 12):02}-{rng.randint(1, 28):02},"
            f"{rng.choice(WORDS).title()} {rng.choice(WORDS).title()},{rng.choice(WORDS).title()},"
            f"{rng.uniform(1, 9000):.2f},\"{rng.choice(WORDS)}, {rng.choice(WORDS)}\""
        )
    return ("\r\n".join(out) + "\r\n").encode()


def json_doc(rng, items):
    rows = [
        {"id": rng.getrandbits(48), "title": sentence(rng), "tags": rng.sample(WORDS, 3), "score": round(rng.random(), 6)}
        for _ in range(items)
    ]
    return json.dumps({"version": 2, "items": rows}, indent=2).encode()


def html(rng, size):
    body = "\n".join(f"<h2>{rng.choice(WORDS).title()}</h2>\n<p>{p}</p>" for p in paragraphs(rng, size))
    title = sentence(rng)
    return (
        f'<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>{title}</title>\n'
        f"<style>body {{ font: 16px/1.5 serif; margin: 2em auto; max-width: 40em }}</style>\n</head>\n"
        f"<body>\n<h1>{title}</h1>\n{body}\n</body>\n</html>\n"
    ).encode()


def xml(rng, items):
    rows = "\n".join(f'  <place id="{i}"><name>{rng.choice(WORDS)}</name><note>{sentence(rng)}</note></place>' for i in range(items))
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<places>\n{rows}\n</places>\n'.encode()


def rtf(rng, size):
    body = "\\par\n".join(f"\\f0\\fs24 {p}\\par" for p in paragraphs(rng, size))
    return ("{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Helvetica;}}\n" + body + "\n}").encode()


# ---- pictures ----


def scene(rng, w, h, grain):
    """A filter graph for one picture: smooth light, fine detail and sensor noise, as in a photo."""
    spots = [(-0.743643, -0.131825), (-0.10109, 0.95628), (0.28693, 0.01428), (-1.25066, 0.02012), (-0.7463, 0.1102)]
    x, y = rng.choice(spots)
    detail = f"mandelbrot=s={w}x{h}:start_x={x}:start_y={y}:start_scale={rng.uniform(0.004, 1.2):.5f}:maxiter=600:inner=convergence"
    # The seed alone doesn't fix the colours of `gradients`, so they are all given.
    n = rng.randint(3, 7)
    colours = ":".join(f"c{i}=0x{rng.getrandbits(24):06x}" for i in range(n))
    line = f"x0={rng.randrange(w)}:y0={rng.randrange(h)}:x1={rng.randrange(w)}:y1={rng.randrange(h)}"
    light = f"gradients=s={w}x{h}:seed=1:nb_colors={n}:{colours}:{line}:type={rng.choice(['linear', 'radial', 'circular'])}"
    mode = rng.choice(["overlay", "softlight", "average", "screen"])
    return ["-f", "lavfi", "-i", detail, "-f", "lavfi", "-i", light], (
        f"[0:v]format=gbrp[a];[1:v]format=gbrp[b];[a][b]blend=all_mode={mode},gblur=sigma=0.7,"
        f"noise=all_seed={rng.getrandbits(24)}:alls={grain}:allf=u"
    )


def picture(rng, w, h, grain=10, codec="ppm", extra=(), fmt="rgb24"):
    inputs, graph = scene(rng, w, h, grain)
    return ffmpeg([*inputs, "-filter_complex", graph + f",format={fmt}", "-frames:v", "1", *EXACT,
                   "-c:v", codec, *extra, "-f", "image2pipe", "-"])


def screenshot(rng, w, h):
    source = f"testsrc2=s={w}x{h}"
    return ffmpeg(["-f", "lavfi", "-ss", f"{rng.uniform(0, 90):.2f}", "-i", source, "-frames:v", "1", "-vf", "format=rgb24",
                   *EXACT, "-c:v", "png", "-f", "image2pipe", "-"])


def exif(rng, w, h, thumb, order):
    """An APP1 segment as a camera writes it, with a thumbnail in the second directory."""
    e = ">" if order == "MM" else "<"
    make, model = b"Velofy\0", f"Test Camera {rng.randint(1, 5)}\0".encode()
    when = f"20{rng.randint(18, 26)}:{rng.randint(1, 12):02}:{rng.randint(1, 28):02} {rng.randint(6, 22):02}:{rng.randint(0, 59):02}:{rng.randint(0, 59):02}\0".encode()

    def table(entries, at, following):
        # Values of more than four bytes go right after the table.
        spill_at = at + 2 + 12 * len(entries) + 4
        body, spill = struct.pack(e + "H", len(entries)), b""
        for tag, kind, count, value in entries:
            if isinstance(value, bytes):
                if len(value) <= 4:
                    raw = value.ljust(4, b"\0")
                else:
                    raw = struct.pack(e + "I", spill_at + len(spill))
                    spill += value + b"\0" * (len(value) % 2)
            elif kind == 3:
                raw = struct.pack(e + "HH", value, 0)
            else:
                raw = struct.pack(e + "I", value)
            body += struct.pack(e + "HHI", tag, kind, count) + raw
        return body + struct.pack(e + "I", following) + spill

    ratio = lambda a, b: struct.pack(e + "II", a, b)
    photo = [(0x829A, 5, 1, ratio(1, rng.choice([60, 125, 250, 1000]))), (0x829D, 5, 1, ratio(rng.choice([18, 28, 56]), 10)),
             (0x8827, 3, 1, rng.choice([100, 200, 400, 1600])), (0x9000, 7, 4, b"0230"), (0x9003, 2, len(when), when),
             (0xA002, 4, 1, w), (0xA003, 4, 1, h)]
    main = [(0x010F, 2, len(make), make), (0x0110, 2, len(model), model), (0x0112, 3, 1, 1), (0x011A, 5, 1, ratio(72, 1)),
            (0x011B, 5, 1, ratio(72, 1)), (0x0128, 3, 1, 2), (0x0132, 2, len(when), when)]
    at_photo = 8 + len(table(main + [(0x8769, 4, 1, 0)], 8, 0))
    at_small = at_photo + len(table(photo, at_photo, 0))
    first = table(main + [(0x8769, 4, 1, at_photo)], 8, at_small)
    small = [(0x0103, 3, 1, 6), (0x0201, 4, 1, 0), (0x0202, 4, 1, len(thumb))]
    at_thumb = at_small + len(table(small, at_small, 0))
    small[1] = (0x0201, 4, 1, at_thumb)
    tiff = order.encode() + struct.pack(e + "HI", 42, 8) + first + table(photo, at_photo, 0) + table(small, at_small, 0) + thumb
    data = b"Exif\0\0" + tiff
    return b"\xff\xe1" + struct.pack(">H", len(data) + 2) + data


def jpeg(rng, w, h, quality, camera=False, options=(), grain=10):
    """Returns the file and the thumbnail in it, if it has one."""
    ppm = picture(rng, w, h, grain)
    if shutil.which("cjpeg"):
        data = run(["cjpeg", "-quality", str(quality), "-optimize", *options], ppm)
    else:
        data = ffmpeg(["-f", "image2pipe", "-c:v", "ppm", "-i", "-", *EXACT, "-c:v", "mjpeg", "-q:v", "3", "-f", "image2pipe", "-"], ppm)
    if not camera:
        return data, []
    thumb = ffmpeg(["-f", "image2pipe", "-c:v", "ppm", "-i", "-", "-vf", "scale=160:120", *EXACT, "-pix_fmt", "yuvj422p",
                    "-c:v", "mjpeg", "-q:v", "6", "-f", "image2pipe", "-"], ppm)
    # A camera writes its Exif segment in place of the JFIF one.
    rest = data[2:]
    if rest[:2] == b"\xff\xe0":
        rest = rest[2 + struct.unpack(">H", rest[2:4])[0]:]
    return b"\xff\xd8" + exif(rng, w, h, thumb, rng.choice(["MM", "II"])) + rest, [thumb]


def webp(rng, w, h, lossless=False):
    ppm = picture(rng, w, h, 4 if lossless else 8)
    with tempfile.TemporaryDirectory() as tmp:
        a, b = f"{tmp}/a.ppm", f"{tmp}/b.webp"
        Path(a).write_bytes(ppm)
        run(["cwebp", "-quiet", *(["-lossless", "-z", "2"] if lossless else ["-q", str(rng.randint(70, 92))]), a, "-o", b])
        return Path(b).read_bytes()


def gif(rng, w, h, frames):
    source = f"mandelbrot=s={w}x{h}:rate=12:start_scale={rng.uniform(0.2, 2):.3f}:end_scale=0.01:end_pts=200"
    return ffmpeg(["-f", "lavfi", "-t", f"{frames / 12:.3f}", "-i", source, "-filter_complex",
                   "split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer", *EXACT, "-f", "gif", "-"])


def heic(rng, w, h):
    """An HEIC photo from the system's own encoder on macOS, else from libheif."""
    photo, _ = jpeg(rng, w, h, 95, camera=True, grain=rng.randint(14, 30))
    with tempfile.TemporaryDirectory() as tmp:
        a, b = f"{tmp}/a.jpg", f"{tmp}/b.heic"
        Path(a).write_bytes(photo)
        if sys.platform == "darwin":
            run(["sips", "-s", "format", "heic", "-s", "formatOptions", "70", a, "--out", b])
        else:
            run(["heif-enc", "-q", "60", "-o", b, a])
        return Path(b).read_bytes()


# ---- sound and video ----


def chord(rng, seconds):
    notes = [rng.choice([110, 130.8, 146.8, 164.8, 196, 220]) * m for m in (1, 1.25, 1.5, 2)]
    left = "+".join(f"0.12*sin(2*PI*{n:.2f}*t)*(1+sin(2*PI*{rng.uniform(0.1, 2):.2f}*t))/2" for n in notes)
    right = "+".join(f"0.12*sin(2*PI*{n * 1.003:.2f}*t)" for n in notes)
    return ["-f", "lavfi", "-t", str(seconds), "-i", f"aevalsrc={left}|{right}:s=44100",
            "-f", "lavfi", "-t", str(seconds), "-i", f"anoisesrc=c=pink:r=44100:a=0.08:seed={rng.getrandbits(31)}"]


MIX = "amix=inputs=2:duration=first,aformat=channel_layouts=stereo"


def audio(rng, seconds, suffix, codec, tags=False, cover=None):
    with tempfile.TemporaryDirectory() as tmp:
        out = f"{tmp}/a{suffix}"
        args = [*chord(rng, seconds)]
        maps = ["-filter_complex", f"[0:a][1:a]{MIX}[a]", "-map", "[a]"]
        if cover:
            Path(f"{tmp}/c.jpg").write_bytes(cover)
            args += ["-i", f"{tmp}/c.jpg"]
            maps += ["-map", "2:v", "-c:v", "copy", "-disposition:v", "attached_pic"]
        names = ["-metadata", f"title={sentence(rng)}", "-metadata", "artist=The Testers", "-metadata", "album=Synthetic"] if tags else []
        ffmpeg([*args, *maps, *EXACT, *names, *codec, "-threads", "1", out])
        return Path(out).read_bytes()


def video(rng, w, h, seconds, suffix, codec, fps=30, grain=8, threads=4):
    with tempfile.TemporaryDirectory() as tmp:
        out = f"{tmp}/a{suffix}"
        start = rng.uniform(0.01, 2)
        moving = f"mandelbrot=s={w}x{h}:rate={fps}:start_scale={start:.4f}:end_scale={start / 60:.6f}:end_pts={int(seconds * fps)}:maxiter=300"
        bars = f"testsrc2=s={w}x{h}:rate={fps}"
        graph = (f"[2:v]format=yuv420p[m];[3:v]format=yuv420p[t];[m][t]blend=all_mode=average,"
                 f"noise=all_seed={rng.getrandbits(24)}:alls={grain}:allf=t+u,format=yuv420p[v];[0:a][1:a]{MIX}[a]")
        ffmpeg([*chord(rng, seconds), "-f", "lavfi", "-i", moving, "-f", "lavfi", "-i", bars, "-filter_complex", graph,
                "-map", "[v]", "-map", "[a]", "-t", str(seconds), *EXACT, *codec, "-threads", str(threads), out])
        return Path(out).read_bytes()


H264 = ["-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-b:a", "128k"]


# ---- documents and archives ----

STAMP = (2025, 3, 14, 9, 26, 52)


def zipped(entries, stored=()):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in entries:
            info = zipfile.ZipInfo(name, STAMP)
            info.external_attr = 0o644 << 16
            info.compress_type = zipfile.ZIP_STORED if name in stored else zipfile.ZIP_DEFLATED
            z.writestr(info, data)
    return out.getvalue()


class Pipe(io.RawIOBase):
    """A file that can't seek, so zipfile writes data descriptors, as a streaming writer does."""

    def __init__(self):
        self.parts = []

    def writable(self):
        return True

    def write(self, b):
        self.parts.append(bytes(b))
        return len(b)


def zip_streamed(entries):
    pipe = Pipe()
    with zipfile.ZipFile(pipe, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in entries:
            with z.open(zipfile.ZipInfo(name, STAMP), "w") as f:
                f.write(data)
    return b"".join(pipe.parts)


TYPES = "http://schemas.openxmlformats.org/package/2006/content-types"
RELS = "http://schemas.openxmlformats.org/package/2006/relationships"
OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def docx(rng, size, image=None):
    word = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    body = "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paragraphs(rng, size))
    kind = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
    entries = [
        ("[Content_Types].xml", f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="{TYPES}"><Default Extension="rels" '
         f'ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>'
         f'<Override PartName="/word/document.xml" ContentType="{kind}"/></Types>'),
        ("_rels/.rels", f'<?xml version="1.0"?><Relationships xmlns="{RELS}"><Relationship Id="rId1" Type="{OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>'),
        ("word/document.xml", f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="{word}"><w:body>{body}</w:body></w:document>'),
    ]
    if image:
        entries.append(("word/media/image1.jpeg", image))
    return zipped(entries, stored=("word/media/image1.jpeg",))


def xlsx(rng, rows):
    main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    cells = "".join(
        f'<row r="{r}">' + "".join(f'<c r="{c}{r}"><v>{rng.uniform(0, 10000):.3f}</v></c>' for c in "ABCDEFGH") + "</row>" for r in range(1, rows + 1)
    )
    kind = "application/vnd.openxmlformats-officedocument.spreadsheetml"
    return zipped([
        ("[Content_Types].xml", f'<?xml version="1.0"?><Types xmlns="{TYPES}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
         f'<Override PartName="/xl/workbook.xml" ContentType="{kind}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="{kind}.worksheet+xml"/></Types>'),
        ("_rels/.rels", f'<?xml version="1.0"?><Relationships xmlns="{RELS}"><Relationship Id="rId1" Type="{OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
        ("xl/workbook.xml", f'<?xml version="1.0"?><workbook xmlns="{main}" xmlns:r="{OFFICE}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>'),
        ("xl/_rels/workbook.xml.rels", f'<?xml version="1.0"?><Relationships xmlns="{RELS}"><Relationship Id="rId1" Type="{OFFICE}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
        ("xl/worksheets/sheet1.xml", f'<?xml version="1.0"?><worksheet xmlns="{main}"><sheetData>{cells}</sheetData></worksheet>'),
    ])


def pdf(rng, pages, image=None, size=(0, 0), update=False):
    objects, kids = [], []

    def add(body):
        objects.append(body)
        return len(objects)

    def stream(head, data):
        return f"<< {head} /Length {len(data)} >>\nstream\n".encode() + data + b"\nendstream"

    add(b"<< /Type /Catalog /Pages 2 0 R >>")
    add(b"")
    add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    photo = add(stream(f"/Type /XObject /Subtype /Image /Width {size[0]} /Height {size[1]} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", image)) if image else 0
    for _ in range(pages):
        lines = ["BT /F1 11 Tf 14 TL 56 780 Td"]
        for _ in range(50):
            lines.append(f"({sentence(rng)[:88]}) Tj T*")
        lines.append("ET")
        if image:
            lines.append("q 200 0 0 150 56 60 cm /Im1 Do Q")
        text = add(stream("/Filter /FlateDecode", zlib.compress("\n".join(lines).encode())))
        use = f" /XObject << /Im1 {photo} 0 R >>" if image else ""
        kids.append(add(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents {text} 0 R /Resources << /Font << /F1 3 0 R >>{use} >> >>".encode()))
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(f'{k} 0 R' for k in kids)}] /Count {pages} >>".encode()
    out = bytearray(b"%PDF-1.5\n%\xe2\xe3\xcf\xd3\n")
    at = []
    for i, body in enumerate(objects):
        at.append(len(out))
        out += f"{i + 1} 0 obj\n".encode() + body + b"\nendobj\n"
    table = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode() + b"".join(f"{a:010} 00000 n \n".encode() for a in at)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{table}\n%%EOF\n".encode()
    if update:
        # A form that was filled in and saved again: a second table after the first end mark.
        obj = len(out)
        out += f"{len(objects) + 1} 0 obj\n<< /Title ({sentence(rng)}) >>\nendobj\n".encode()
        again = len(out)
        out += f"xref\n{len(objects) + 1} 1\n{obj:010} 00000 n \ntrailer\n<< /Size {len(objects) + 2} /Root 1 0 R /Info {len(objects) + 1} 0 R /Prev {table} >>\nstartxref\n{again}\n%%EOF\n".encode()
    return bytes(out)


def database(rng, rows, page=4096):
    with tempfile.TemporaryDirectory() as tmp:
        path = f"{tmp}/a.db"
        db = sqlite3.connect(path)
        db.execute(f"PRAGMA page_size={page}")
        db.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, sent INTEGER, sender TEXT, body TEXT, data BLOB)")
        db.execute("CREATE INDEX by_sender ON messages (sender, sent)")
        for i in range(rows):
            blob = rng.randbytes(rng.randint(0, 900)) if i % 5 == 0 else None
            db.execute("INSERT INTO messages VALUES (?,?,?,?,?)", (i, 1_600_000_000 + i * 61, rng.choice(WORDS), sentence(rng), blob))
        db.commit()
        db.close()
        return Path(path).read_bytes()


def tar(entries, packed):
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w", format=tarfile.GNU_FORMAT) as t:
        for name, data in entries:
            info = tarfile.TarInfo(name)
            info.size, info.mtime, info.mode = len(data), 1_741_944_412, 0o644
            t.addfile(info, io.BytesIO(data))
    return gzip.compress(raw.getvalue(), 6, mtime=1_741_944_412) if packed else raw.getvalue()


def seven(entries):
    with tempfile.TemporaryDirectory() as tmp:
        for name, data in entries:
            path = Path(tmp, "in", name)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            os.utime(path, (1_741_944_412, 1_741_944_412))
        for path in Path(tmp, "in").rglob("*"):
            os.utime(path, (1_741_944_412, 1_741_944_412))
        tool = shutil.which("7z") or shutil.which("7zz")
        subprocess.run([tool, "a", "-bd", "-mx=3", "-mmt=1", "-mtc=off", "-mta=off", "../a.7z", "."], cwd=f"{tmp}/in", check=True, stdout=subprocess.DEVNULL)
        return Path(tmp, "a.7z").read_bytes()


def wav(rng, seconds, rate=22050):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        value, frames = 0, bytearray()
        for _ in range(int(seconds * rate)):
            value = max(-30000, min(30000, value + rng.randint(-900, 900)))
            frames += struct.pack("<h", value)
        w.writeframes(bytes(frames))
    return out.getvalue()


# ---- the tree ----


class Plan:
    """What the corpus holds: a path and a function that makes the bytes."""

    def __init__(self, small):
        self.small = small
        self.files = []

    def count(self, n):
        return max(1, n // 4) if self.small else n

    def side(self, n):
        return max(64, n // 4 // 16 * 16) if self.small else n

    def add(self, path, needs, make):
        self.files.append((path, needs, make))


def plan(small):
    p = Plan(small)
    s = p.side
    pick = random.Random(SEED + ":plan")
    sizes = [(4032, 3024), (3024, 4032), (3000, 2000), (2560, 1440), (1920, 1280)]

    # A camera's card, and the folders of a person who copied some of it.
    for i in range(p.count(28)):
        w, h = pick.choice(sizes)
        q = pick.choice([84, 88, 90, 92])
        opts = pick.choice([["-sample", "2x2"], ["-sample", "2x1", "-restart", "1"], ["-sample", "2x2"], ["-sample", "1x1"]])
        folder = "DCIM/100VELOF" if i % 2 else "Photos/2024/Goa trip"
        p.add(f"{folder}/IMG_{1201 + i * 3}.JPG", "ffmpeg cjpeg", lambda r, w=w, h=h, q=q, o=opts: jpeg(r, s(w), s(h), q, True, o, r.randint(14, 34)))
    for i in range(p.count(16)):
        w, h = pick.choice([(1600, 1200), (1080, 1350), (1280, 720), (640, 480)])
        q = pick.choice([60, 75, 82])
        opts = ["-progressive"] if i % 2 == 0 else (["-grayscale"] if i % 7 == 3 else [])
        p.add(f"Pictures/Web/{pick.choice(WORDS)}-{pick.choice(WORDS)}-{i}.{'jpeg' if i % 5 == 0 else 'jpg'}", "ffmpeg cjpeg",
              lambda r, w=w, h=h, q=q, o=opts: jpeg(r, s(w), s(h), q, False, o, 5))
    for i in range(p.count(12)):
        w, h = pick.choice([(2880, 1800), (1170, 2532), (1920, 1080)])
        p.add(f"Pictures/Screenshots/Screenshot 2025-0{1 + i % 9}-1{i % 10} at 10.2{i % 6}.png", "ffmpeg", lambda r, w=w, h=h: screenshot(r, s(w), s(h)))
    for i, (fmt, w, h) in enumerate([("rgb24", 1600, 1067), ("rgba", 1200, 1200), ("rgb48be", 900, 600), ("gray", 1500, 1000), ("rgb24", 700, 500), ("pal8", 1024, 768)][: p.count(12)]):
        p.add(f"Pictures/Art/render {i + 1}.png", "ffmpeg", lambda r, f=fmt, w=w, h=h: picture(r, s(w), s(h), 4, "png", ("-pred", "mixed"), f))
    for i in range(p.count(6)):
        p.add(f"Pictures/Web/animation_{i + 1}.gif", "ffmpeg", lambda r, i=i: gif(r, s(320 + 80 * (i % 3)), s(240), 10 + 8 * i))
    for i in range(p.count(5)):
        w, h = pick.choice([(1024, 768), (1280, 960), (800, 600)])
        p.add(f"Pictures/Scans/scan{i + 1:03}.bmp", "ffmpeg", lambda r, w=w, h=h: picture(r, s(w), s(h), 6, "bmp", (), "bgr24"))
    for i in range(p.count(8)):
        w, h = pick.choice([(1600, 1200), (1200, 800), (2048, 1365)])
        p.add(f"Pictures/Web/{pick.choice(WORDS)}_{i}.webp", "ffmpeg cwebp", lambda r, i=i, w=w, h=h: webp(r, s(w), s(h), i % 4 == 3))
    for i in range(p.count(5)):
        how = ["deflate", "lzw", "raw", "packbits"][i % 4]
        p.add(f"Pictures/Scans/Contract page {i + 1}.{'tif' if i % 2 else 'tiff'}", "ffmpeg", lambda r, c=how: picture(r, s(1240), s(1754), 3, "tiff", ("-compression_algo", c)))
    for i in range(p.count(8)):
        w, h = pick.choice([(4032, 3024), (3024, 4032), (2016, 1512)])
        p.add(f"Photos/2025/Phone/IMG_{4410 + i * 7}.HEIC", "heic", lambda r, w=w, h=h: heic(r, s(w), s(h)))

    # Video.
    long = 2 if small else 1
    p.add("Videos/holiday.mp4", "ffmpeg", lambda r: video(r, s(1280), s(720), 12 // long, ".mp4", [*H264, "-crf", "23", "-movflags", "+faststart"]))
    p.add("Videos/birthday.mp4", "ffmpeg", lambda r: video(r, s(1280), s(720), 10 // long, ".mp4", [*H264, "-crf", "25"]))
    p.add("DCIM/100VELOF/MVI_1302.MOV", "ffmpeg", lambda r: video(r, s(1920), s(1080), 6 // long, ".mov", [*H264, "-crf", "21"]))
    p.add("Videos/Downloads/lecture.mkv", "ffmpeg", lambda r: video(r, s(1280), s(720), 14 // long, ".mkv", [*H264, "-crf", "27"]))
    p.add("Videos/Downloads/old clip.avi", "ffmpeg", lambda r: video(r, s(640), s(480), 14 // long, ".avi", ["-c:v", "mpeg4", "-q:v", "5", "-c:a", "libmp3lame", "-b:a", "128k"], 25))
    p.add("Videos/Downloads/capture.avi", "ffmpeg", lambda r: video(r, s(640), s(480), 5 // long, ".avi", ["-c:v", "mjpeg", "-q:v", "6", "-c:a", "pcm_s16le"], 15))
    p.add("Videos/web.webm", "ffmpeg", lambda r: video(r, s(640), s(360), 6 // long, ".webm", ["-c:v", "libvpx", "-deadline", "good", "-cpu-used", "5", "-b:v", "1500k", "-c:a", "libvorbis"]))
    if not small:
        p.add("Photos/2025/Phone/IMG_4501.MOV", "ffmpeg", lambda r: video(r, 1920, 1080, 5, ".mov", ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "pcm_s16le"], 60))
        p.add("Videos/Wedding/ceremony full.mp4", "ffmpeg", lambda r: video(r, 1920, 1080, 24, ".mp4", ["-c:v", "libx264", "-preset", "ultrafast", "-b:v", "34M", "-minrate", "34M", "-maxrate", "34M", "-bufsize", "34M", "-c:a", "aac"], 30, 14, 1))

    # Sound.
    def song(r, seconds, rate):
        cover, _ = jpeg(r, 500, 500, 85)
        return audio(r, seconds, ".mp3", ["-c:a", "libmp3lame", *rate, "-id3v2_version", "3"], True, cover), [cover]

    half = 4 if small else 1
    for i in range(p.count(8)):
        rate = ["-b:a", "192k"] if i % 2 else ["-q:a", "3"]
        p.add(f"Music/The Testers/Synthetic/{i + 1:02} - {pick.choice(WORDS).title()} {pick.choice(WORDS).title()}.mp3", "ffmpeg cjpeg", lambda r, n=(60 + 25 * i) // half, rate=rate: song(r, n, rate))
    p.add("Music/Podcasts/episode 12.mp3", "ffmpeg", lambda r: audio(r, 180 // half, ".mp3", ["-c:a", "libmp3lame", "-b:a", "96k", "-id3v2_version", "0", "-write_xing", "0"]))
    for i in range(p.count(3)):
        p.add(f"Music/Lossless/track{i + 1}.flac", "ffmpeg", lambda r, i=i: audio(r, (25 + 10 * i) // half, ".flac", ["-c:a", "flac"], True))
        p.add(f"Music/Phone/song {i + 1}.m4a", "ffmpeg", lambda r, i=i: audio(r, (50 + 20 * i) // half, ".m4a", ["-c:a", "aac", "-b:a", "160k", *(["-movflags", "+faststart"] if i == 1 else [])], True))
        p.add(f"Music/Phone/ringtone_{i + 1}.ogg", "ffmpeg", lambda r, i=i: audio(r, (30 + 15 * i) // half, ".ogg", ["-c:a", "libvorbis", "-q:a", "4"], True))
        p.add(f"Recordings/memo {i + 1}.wav", "", lambda r, i=i: wav(r, (8 + 9 * i) // half))
    p.add("Recordings/interview.wav", "ffmpeg", lambda r: audio(r, 40 // half, ".wav", ["-c:a", "pcm_s16le"]))

    # Documents.
    def illustrated(r, make):
        w, h = s(1000), s(750)
        photo, _ = jpeg(r, w, h, 80)
        return make(r, photo, (w, h)), [photo]

    names = ["Invoice 2024-117", "Lease agreement", "Tax return 2023", "Boarding pass", "Manual", "Thesis draft", "Bank statement", "Receipt", "Report Q3", "Resume", "Warranty", "Recipe book"]
    for i, name in enumerate(names[: max(4, p.count(12))]):
        folder = ["Documents", "Documents/Work", "Documents/Taxes"][i % 3]
        if i % 3 == 1:
            p.add(f"{folder}/{name}.pdf", "ffmpeg cjpeg", lambda r, i=i: illustrated(r, lambda r, image, size: pdf(r, 2 + i, image, size)))
        else:
            p.add(f"{folder}/{name}.pdf", "", lambda r, i=i: pdf(r, 1 + 5 * i, update=i % 4 == 2))
    for i in range(p.count(10)):
        name = f"{pick.choice(WORDS).title()} {pick.choice(['notes', 'letter', 'proposal', 'minutes'])} {i + 1}"
        if i % 3 == 0:
            p.add(f"Documents/Work/{name}.docx", "ffmpeg cjpeg", lambda r, i=i: illustrated(r, lambda r, image, size: docx(r, 9000 + 7000 * i, image)))
        else:
            p.add(f"Documents/Work/{name}.docx", "", lambda r, i=i: docx(r, 4000 + 9000 * i))
    for i in range(p.count(8)):
        p.add(f"Documents/Work/Sheets/{pick.choice(WORDS)} {2019 + i}.xlsx", "", lambda r, i=i: xlsx(r, 40 + 260 * i))
    for i in range(p.count(5)):
        p.add(f"Documents/Letters/letter {i + 1}.rtf", "", lambda r, i=i: rtf(r, 2500 + 9000 * i))
    for i in range(p.count(10)):
        p.add(f"Documents/Notes/{pick.choice(WORDS)} {i}.txt", "", lambda r, i=i: txt(r, 300 + 2700 * i * i))
    for i in range(p.count(5)):
        p.add(f"Documents/Saved pages/{pick.choice(WORDS)}{i}.html", "", lambda r, i=i: html(r, 3000 + 12000 * i))
    for i in range(p.count(5)):
        p.add(f"Documents/Work/Exports/export_{i + 1}.csv", "", lambda r, i=i: csv(r, 60 * 6 ** i if i < 4 else 30000))
        p.add(f"Projects/app/data/{pick.choice(WORDS)}{i}.json", "", lambda r, i=i: json_doc(r, 8 * 5 ** i))
        p.add(f"Projects/app/data/{pick.choice(WORDS)}{i}.xml", "", lambda r, i=i: xml(r, 20 * 4 ** i))

    # Names that need more than ASCII, and a path that is deep.
    p.add("Documents/日本語/報告書 2025年.docx", "", lambda r: docx(r, 12000))
    p.add("Documents/日本語/写真の説明.txt", "", lambda r: unicode_txt(r, 5000))
    p.add("Documents/हिन्दी/चिट्ठी.txt", "", lambda r: unicode_txt(r, 3000))
    p.add("Documents/Café/Résumé – François Œuvre.pdf", "", lambda r: pdf(r, 3))
    p.add("Documents/Россия/Письмо другу.rtf", "", lambda r: rtf(r, 6000))
    p.add("Photos/🎉 Party/🎂 cake.jpg", "ffmpeg cjpeg", lambda r: jpeg(r, s(1600), s(1200), 85, True))
    p.add("Photos/🎉 Party/zażółć gęślą jaźń.png", "ffmpeg", lambda r: picture(r, s(800), s(600), 5, "png"))
    p.add("Documents/" + "a rather long name that goes on and on " * 4 + "until the end.txt", "", lambda r: txt(r, 9000))
    deep = "Projects/app/" + "/".join(f"level{i}" for i in range(1, 15))
    p.add(f"{deep}/bottom.txt", "", lambda r: txt(r, 7000))
    p.add(f"{deep}/bottom.jpg", "ffmpeg cjpeg", lambda r: jpeg(r, s(1024), s(768), 80))
    for i in range(p.count(24)):
        p.add(f"Projects/app/src/module_{i:02}.{['py', 'c', 'js', 'md'][i % 4]}", "", lambda r, i=i: txt(r, 900 + 1300 * i))

    # Archives and databases.
    def bundle(r, n, size):
        return [(f"{r.choice(WORDS)}/{r.choice(WORDS)}_{i}.txt", txt(r, r.randint(size // 4, size))) for i in range(n)] + [("data.bin", r.randbytes(size * 2))]

    big = 8 if small else 1
    p.add("Backups/site backup.zip", "", lambda r: zipped(bundle(r, 30, 60000 // big)))
    p.add("Backups/photos.zip", "ffmpeg cjpeg", lambda r: zipped([(f"p{i}.jpg", jpeg(r, s(1600), s(1200), 85)[0]) for i in range(4)], stored=[f"p{i}.jpg" for i in range(4)]))
    p.add("Backups/streamed.zip", "", lambda r: zip_streamed(bundle(r, 12, 40000 // big)))
    p.add("Backups/encrypted.zip", "", lambda r: zipped([("vault.bin", r.randbytes(12_000_000 // big // big))]))
    p.add("Backups/home.tar.gz", "", lambda r: tar(bundle(r, 40, 50000 // big), True))
    p.add("Backups/sources.tar", "", lambda r: tar(bundle(r, 25, 30000 // big), False))
    p.add("Backups/server.log.gz", "", lambda r: gzip.compress(log(r, 2_500_000 // big), 6, mtime=1_741_944_412))
    p.add("Backups/project.7z", "7z", lambda r: seven(bundle(r, 20, 50000 // big)))
    p.add("Library/messages.sqlite", "", lambda r: database(r, 24000 // big))
    p.add("Library/history.db", "", lambda r: database(r, 5000 // big, 1024))
    p.add("Library/settings.sqlite3", "", lambda r: database(r, 40))
    p.add("Library/app.log", "", lambda r: log(r, 1_500_000 // big))

    # Sizes at the edges: resident in an NTFS record or not, one sector, one block.
    for n in [0, 1, 13, 100, 420, 511, 512, 513, 700, 1023, 1024, 2000, 4095, 4096, 4097, 8192, 65536]:
        p.add(f"Library/sizes/{n:05}.dat", "", lambda r, n=n: r.randbytes(n))
    return p.files


def missing(needs):
    """The tools in `needs` that this machine doesn't have."""
    out = []
    for tool in needs.split():
        if tool == "heic":
            ok = all(shutil.which(t) for t in ("ffmpeg", "cjpeg", "sips" if sys.platform == "darwin" else "heif-enc"))
        elif tool == "7z":
            ok = shutil.which("7z") or shutil.which("7zz")
        elif tool == "cjpeg":
            ok = shutil.which("cjpeg") or shutil.which("ffmpeg")
        else:
            ok = shutil.which(tool)
        if not ok:
            out.append(tool)
    return out


def write(root, path, make):
    rng = random.Random(f"{SEED}:{path}")
    made = make(rng)
    data, parts = made if isinstance(made, tuple) else (made, [])
    at = root / path
    at.parent.mkdir(parents=True, exist_ok=True)
    at.write_bytes(data)
    when = rng.randint(1_546_300_800, 1_767_225_600)
    os.utime(at, (when, when))
    entry = {"path": path, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    if parts:
        entry["parts"] = [{"size": len(b), "sha256": hashlib.sha256(b).hexdigest()} for b in parts]
    return entry


def build(out, small=False, only="", skip="", workers=0):
    root = Path(out, "files")
    root.mkdir(parents=True, exist_ok=True)
    listing = Path(out, "corpus.json")
    known = {f["path"]: f for f in json.loads(listing.read_text())["files"]} if listing.exists() else {}
    jobs, skipped = [], []
    for path, needs, make in plan(small):
        kind = "heic" if needs == "heic" else "other"
        if (only and kind != only) or (skip and kind == skip):
            continue
        lacking = missing(needs)
        if lacking:
            skipped.append({"path": path, "needs": lacking})
        else:
            jobs.append((path, make))
    with ThreadPoolExecutor(workers or min(8, os.cpu_count() or 2)) as pool:
        for entry in pool.map(lambda job: write(root, *job), jobs):
            known[entry["path"]] = entry
    files = [known[p] for p in sorted(known)]
    listing.write_text(json.dumps({"seed": SEED, "small": small, "files": files, "skipped": skipped}, indent=1, ensure_ascii=False))
    for s in skipped:
        print(f"skipped {s['path']}: no {', '.join(s['needs'])}", file=sys.stderr)
    return files


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out")
    ap.add_argument("--small", action="store_true", help="about 10 MB, for the smoke test")
    ap.add_argument("--only", default="", choices=["", "heic"])
    ap.add_argument("--skip", default="", choices=["", "heic"])
    a = ap.parse_args()
    files = build(a.out, a.small, a.only, a.skip)
    print(f"{len(files)} files, {sum(f['size'] for f in files) / 1e6:.1f} MB in {a.out}")


if __name__ == "__main__":
    main()
