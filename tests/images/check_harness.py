#!/usr/bin/env python3
"""Checks the harness itself, on images that were built.

    python3 check_harness.py WORK [--images 'ext4-*']

It reads each intact file back from its image by the runs in the manifest and compares the SHA-256.
Then it scores three tools with a known result: one that copies the originals (100%, every path), one that cuts
the last byte off (0%, all damaged), and one that writes noise (0%, all junk).
"""
import argparse
import hashlib
import json
import random
import shutil
import sys
import tempfile
from pathlib import Path

import locate
import score


def read_back(work, name, manifest):
    """Every run on the image has to hold the bytes that the manifest promises."""
    wrong = []
    with open(work / "images" / manifest["image"], "rb") as image:
        records = None
        for f in manifest["files"]:
            if not f["intact"]:
                continue
            data = b""
            for off, length in f["runs"]:
                image.seek(off)
                data += image.read(length)
            if hashlib.sha256(data).hexdigest() == f["sha256"]:
                continue
            # A file inside an NTFS record has the record's fixups in it.
            if f["size"] < 4096 and manifest["system"].startswith("ntfs"):
                if records is None:
                    whole = locate.Image(work / "images" / manifest["image"])
                    records = locate.Records(whole.map, whole.ranges)
                if records.find(Path(work, "corpus", "files", f["path"]).read_bytes()) >= 0:
                    continue
            wrong.append(f["path"])
    return wrong


def fake(kind, manifest, originals, to):
    rng = random.Random(1)
    for f in manifest["files"]:
        if f["state"] == "live" or f["intact"] is None:
            continue
        data = (originals / f["path"]).read_bytes()
        at = to / f["path"]
        if kind == "noise":
            at, data = to / f"noise{rng.getrandbits(60):x}", rng.randbytes(100)
        elif kind == "short":
            data = data[:-1]
        at.parent.mkdir(parents=True, exist_ok=True)
        at.write_bytes(data)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("work", type=Path)
    ap.add_argument("--images", default="*")
    a = ap.parse_args()
    originals = a.work / "corpus" / "files"
    failed = 0
    chosen = score.images(a.work, a.images)
    if not chosen:
        sys.exit("no images")
    for name, manifest in chosen:
        problems = [f"{p} doesn't read back" for p in read_back(a.work, name, manifest)]
        targets = [f for f in manifest["files"] if f["state"] != "live" and f["intact"] is not None]
        everything = len(targets)
        intact = sum(1 for f in targets if f["intact"])
        named = everything if manifest.get("names", True) else None
        want = {
            "copy": dict(intact=[intact, intact], gone=[everything, everything], name=named, path=named, damaged=0, junk=0, precision=1.0),
            "short": dict(intact=[0, intact], gone=[0, everything], name=0 if named else None, path=0 if named else None, damaged=everything, junk=0, precision=0.0),
            "noise": dict(intact=[0, intact], gone=[0, everything], damaged=0, junk=everything, precision=0.0),
        }
        for kind, expected in want.items():
            with tempfile.TemporaryDirectory(dir=a.work) as tmp:
                fake(kind, manifest, originals, Path(tmp))
                got = score.judge(manifest, tmp, originals)
            for key, value in expected.items():
                if got[key] != value:
                    problems.append(f"{kind}: {key} is {got[key]}, not {value}")
        print(f"{name:<24} {'ok' if not problems else 'WRONG'}  {intact} intact of {everything}")
        for p in problems[:10]:
            print(f"    {p}")
        failed += bool(problems)
    sys.exit(f"{failed} images failed" if failed else 0)


if __name__ == "__main__":
    main()
