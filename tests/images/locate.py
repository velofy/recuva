#!/usr/bin/env python3
"""Finds where each file's bytes are on a raw image.

    python3 locate.py IMAGE CORPUS [PATH-PART]

It knows nothing about file systems. It looks for every 512-byte sector of every file at every sector
of the image, and compares the bytes. A file is intact if each of its bytes was found. So a score can
separate what no tool could recover from what a tool missed.

A sector that repeats one byte says nothing by itself, since zeros are everywhere. It counts only
where it follows or precedes another sector of the same file.
"""
import json
import mmap
import os
import struct
import sys
from pathlib import Path

SECTOR = 512
# How many places to remember for one sector's content.
PLACES = 32
# Below this, a match could be chance.
SMALLEST = 16


def flat(sector):
    return sector.count(sector[:1]) == len(sector)


def data_ranges(fd, size):
    """The parts of a sparse file that hold data."""
    at = 0
    while at < size:
        try:
            start = os.lseek(fd, at, os.SEEK_DATA)
        except (OSError, ValueError):
            return
        end = os.lseek(fd, start, os.SEEK_HOLE)
        yield start // SECTOR * SECTOR, min(size, end)
        at = max(end, start + SECTOR)


def same_length(a, at, b, bt, most):
    """How many bytes are the same from `a[at]` and `b[bt]` on."""
    done, step = 0, SECTOR
    while done < most:
        n = min(step, most - done)
        if a[at + done : at + done + n] == b[bt + done : bt + done + n]:
            done += n
            step = min(step * 4, 1 << 22)
        elif n == 1:
            break
        elif step > SECTOR or n > SECTOR:
            step = max(SECTOR, n // 4)
        else:
            # `b` can end first, at the end of the image.
            x, y = a[at + done : at + done + n], b[bt + done : bt + done + n]
            return done + next((i for i, (p, q) in enumerate(zip(x, y)) if p != q), min(len(x), len(y)))
    return done


class Records:
    """The NTFS file records on the image, with their fixups undone. Small files live in them."""

    def __init__(self, image, ranges):
        parts, self.at, total = [], [], 0
        for start, end in ranges:
            for off in range(start, end, SECTOR):
                if image[off : off + 4] != b"FILE":
                    continue
                fix, count = struct.unpack("<HH", image[off + 4 : off + 8])
                size = struct.unpack("<I", image[off + 28 : off + 32])[0]
                if size not in (1024, 4096) or count != size // SECTOR + 1 or fix + 2 * count > SECTOR:
                    continue
                record = bytearray(image[off : off + size])
                for i in range(1, count):
                    record[i * SECTOR - 2 : i * SECTOR] = record[fix + 2 * i : fix + 2 * i + 2]
                parts.append(bytes(record))
                self.at.append((total, off))
                total += size
        self.data = b"".join(parts)

    def find(self, content):
        spot = self.data.find(content)
        if spot < 0:
            return -1
        start, off = max(p for p in self.at if p[0] <= spot)
        return off + spot - start


class Image:
    def __init__(self, path):
        self.file = open(path, "rb")
        self.size = os.fstat(self.file.fileno()).st_size
        self.map = mmap.mmap(self.file.fileno(), 0, access=mmap.ACCESS_READ)
        self.ranges = list(data_ranges(self.file.fileno(), self.size))
        self.places = {}
        self.records = None

    def close(self):
        self.map.close()
        self.file.close()

    def index(self, wanted):
        """Notes where each sector whose hash is in `wanted` is."""
        image, places = self.map, self.places
        for start, end in self.ranges:
            # Read in large steps: a slice of the map for each sector costs more than one of a buffer.
            for base in range(start, end, 1 << 22):
                part = image[base : min(end, base + (1 << 22))]
                for off in range(0, len(part), SECTOR):
                    h = hash(part[off : off + SECTOR])
                    if h in wanted:
                        found = places.setdefault(h, [])
                        if len(found) < PLACES:
                            found.append(base + off)

    def runs(self, data):
        """The runs [offset, length] that hold `data`, in its order, and how many bytes are missing."""
        size, image = len(data), self.map
        out, missing, at = [], 0, 0

        def longest(key_at):
            sector = data[key_at : key_at + SECTOR]
            if flat(sector) and len(sector) == SECTOR:
                return 0, -1
            best, where = 0, -1
            for off in self.places.get(hash(sector.ljust(SECTOR, b"\0")), []):
                n = same_length(data, key_at, image, off, size - key_at)
                if n > best:
                    best, where = n, off
            return best, where

        while at < size:
            if out:
                end = out[-1][0] + out[-1][1]
                n = same_length(data, at, image, end, min(size - at, self.size - end))
                n = n if at + n == size else n // SECTOR * SECTOR
                if n:
                    out[-1][1] += n
                    at += n
                    continue
            n, where = longest(at)
            n = n if at + n == size else n // SECTOR * SECTOR
            if n:
                out.append([where, n])
                at += n
                continue
            # A flat sector at the start of a run: find it from the next sector that isn't.
            ahead = at + SECTOR
            while ahead < size and ahead - at < (1 << 24) and flat(data[ahead : ahead + SECTOR]):
                ahead += SECTOR
            if ahead < size and flat(data[at : at + SECTOR]):
                n, where = longest(ahead)
                back = where - (ahead - at)
                if n and back >= 0 and image[back:where] == data[at:ahead]:
                    out.append([back, ahead - at])
                    at = ahead
                    continue
            missing += min(SECTOR, size - at)
            at += SECTOR
        if 0 < missing <= SECTOR or size < 4096:
            out, missing = self.odd_end(data, out, missing)
        return out, missing

    def odd_end(self, data, runs, missing):
        """Finds a small file inside a file record, or a last sector that isn't padded with zeros."""
        if not missing:
            return runs, missing
        if len(data) < 4096:
            if self.records is None:
                self.records = Records(self.map, self.ranges)
            spot = self.map.find(data) if len(data) <= SECTOR else -1
            if spot < 0:
                spot = self.records.find(data)
            if spot >= 0:
                return [[spot, len(data)]], 0
        tail = len(data) % SECTOR
        if SMALLEST <= tail == missing:
            spot = self.map.find(data[-tail:])
            if spot >= 0:
                return [*runs, [spot, tail]], 0
        return runs, missing


def locate(image_path, root, files):
    """Adds `intact`, `missing`, `runs` to each of `files`, whose originals are under `root`."""
    image = Image(image_path)
    wanted = set()
    for f in files:
        data = Path(root, f["path"]).read_bytes()
        for at in range(0, len(data), SECTOR):
            sector = data[at : at + SECTOR]
            if len(sector) < SECTOR or not flat(sector):
                wanted.add(hash(sector.ljust(SECTOR, b"\0")))
    image.index(wanted)
    for f in files:
        data = Path(root, f["path"]).read_bytes()
        if len(data) < SMALLEST:
            # Too short to look for. The score leaves these out.
            f["intact"], f["missing"], f["runs"] = None, 0, []
            continue
        runs, missing = image.runs(data)
        f["intact"], f["missing"], f["runs"] = missing == 0, missing, runs
    image.close()
    return files


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    listing = json.loads(Path(sys.argv[2], "corpus.json").read_text())
    part = sys.argv[3] if len(sys.argv) > 3 else ""
    files = locate(sys.argv[1], Path(sys.argv[2], "files"), [f for f in listing["files"] if part in f["path"]])
    for f in files:
        state = "too small" if f["intact"] is None else "intact" if f["intact"] else f"{f['missing']} missing"
        print(f"{state:>16}  {f['size']:>10}  {len(f['runs']):>4} runs  {f['path']}  {f['runs'][:3]}")
    print(f"{sum(1 for f in files if f['intact'])} of {len(files)} intact")


if __name__ == "__main__":
    main()
