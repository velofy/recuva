#!/usr/bin/env python3
"""Runs recuva on the test images and scores what it brings back, by SHA-256.

    python3 score.py RECUVA WORK [--images 'ext4-*,raw-*'] [--modes quick,deep] [--json FILE] [--keep]

A file counts only if its SHA-256 is that of the original. Nothing is given for a part of a file.

For each image in WORK/images it runs `RECUVA recover IMAGE --quick|--deep --to DIR` and compares
every file in DIR with the manifest. The columns:

  intact   files that are gone but whose bytes are all still on the image: brought back / there
  gone     the same, of all files that are gone. The difference is what new data destroyed.
  name     brought back files that have their name. A carver has no names to give.
  path     brought back files that have their name and folders
  prec     precision: of the files written, the share that is byte for byte a file that was on the disk
  MB out   how much was written, in all. A person has to look through it.
  damaged  written files that begin like a file of the corpus, or have its path, but have other bytes
  junk     written files that match nothing at all
  s, MB/s  wall time, writing included, with the image in the page cache, and the image's size over it
"""
import argparse
import collections
import fnmatch
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

GROUPS = {
    "photo": "jpg jpeg heic png gif bmp webp tif tiff",
    "video": "mp4 mov mkv avi webm",
    "sound": "mp3 wav flac m4a ogg",
    "document": "pdf docx xlsx rtf",
    "archive": "zip gz tar 7z",
    "database": "sqlite sqlite3 db",
    "text": "txt html csv json xml log py c js md",
}
GROUP_OF = {ext: group for group, exts in GROUPS.items() for ext in exts.split()}
# Enough of a file's start to tell which one it was meant to be.
HEAD = 4096


def group_of(path):
    return GROUP_OF.get(path.rsplit(".", 1)[-1].lower() if "." in path else "", "other")


def digest(path):
    whole = hashlib.sha256()
    with open(path, "rb") as f:
        head = f.read(HEAD)
        whole.update(head)
        while part := f.read(1 << 20):
            whole.update(part)
        return whole.hexdigest(), hashlib.sha256(head).digest(), f.tell()


def written(folder, ignore):
    """Every file that a tool wrote: (path below the folder, size, SHA-256, SHA-256 of its start)."""
    paths = [p for p in Path(folder).rglob("*") if p.is_file() and not p.is_symlink()]
    paths = [p for p in paths if not any(fnmatch.fnmatch(p.name, i) for i in ignore)]
    with ThreadPoolExecutor(8) as pool:
        hashed = list(pool.map(digest, paths))
    out = []
    for p, (sha, head, size) in zip(paths, hashed):
        out.append((unicodedata.normalize("NFC", str(p.relative_to(folder))), size, sha, head))
    return out


def judge(manifest, folder, corpus, ignore=()):
    """Compares a folder of recovered files with a manifest. `corpus` is the folder with the originals."""
    # An empty file, or one of a few bytes, has no content to bring back.
    files = [f for f in manifest["files"] if f["intact"] is not None]
    gone = {f["sha256"]: f for f in files if f["state"] != "live"}
    live = {f["sha256"] for f in files if f["state"] == "live"}
    tiny = {f["sha256"] for f in manifest["files"] if f["intact"] is None}
    others = {o["sha256"] for o in manifest["others"]}
    parts = {p["sha256"] for p in manifest["parts"]}
    paths = {f["path"] for f in manifest["files"]} | {o["path"] for o in manifest["others"]}
    heads = set()
    for f in files:
        with open(Path(corpus, f["path"]), "rb") as original:
            heads.add(hashlib.sha256(original.read(HEAD)).digest())

    found = collections.defaultdict(list)
    count = collections.Counter()
    wrong_bytes = all_bytes = 0
    for path, size, sha, head in written(folder, ignore):
        count["written"] += 1
        all_bytes += size
        # A tool puts its output in folders of its own, so a path is right if it ends in the right one.
        is_path = any(path[i:] in paths for i in [0] + [n + 1 for n, c in enumerate(path) if c == "/"])
        if sha in gone:
            found[sha].append(path)
        elif sha in live:
            count["live"] += 1
        elif sha in others or sha in tiny:
            count["other"] += 1
        elif sha in parts:
            count["parts"] += 1
        else:
            wrong_bytes += size
            count["damaged" if head in heads or is_path else "junk"] += 1

    def ends(path, end):
        return path == end or path.endswith("/" + end)

    def tally(kept):
        return [sum(1 for f in kept if f["sha256"] in found), len(kept)]

    everything = list(gone.values())
    intact = [f for f in everything if f["intact"]]
    named = manifest.get("names", True)
    hits = [(gone[sha], where) for sha, where in found.items()]
    by_group = collections.defaultdict(list)
    for f in intact:
        by_group[group_of(f["path"])].append(f)
    return {
        "intact": tally(intact),
        "gone": tally(everything),
        "name": sum(1 for f, where in hits if any(ends(w, f["path"].rsplit("/", 1)[-1]) for w in where)) if named else None,
        "path": sum(1 for f, where in hits if any(ends(w, f["path"]) for w in where)) if named else None,
        "bytes": [sum(f["size"] for f in intact if f["sha256"] in found), sum(f["size"] for f in intact)],
        "written": count["written"],
        "written_bytes": all_bytes,
        # Live files, other files that were there and whole embedded pictures are real files too.
        "precision": round(1 - (count["damaged"] + count["junk"]) / count["written"], 4) if count["written"] else None,
        "copies": sum(len(w) - 1 for w in found.values()),
        "live": count["live"],
        "other": count["other"],
        "parts": count["parts"],
        "damaged": count["damaged"],
        "junk": count["junk"],
        "wrong_bytes": wrong_bytes,
        "groups": {g: tally(kept) for g, kept in sorted(by_group.items())},
        "pieces": {
            "1": tally([f for f in intact if f["fragments"] == 1]),
            "2": tally([f for f in intact if f["fragments"] == 2]),
            "3+": tally([f for f in intact if f["fragments"] > 2]),
        },
        "missed": sorted(f["path"] for f in intact if f["sha256"] not in found),
    }


def warm(path):
    """Reads a file once, so that each tool finds it in the page cache."""
    with open(path, "rb", buffering=0) as f:
        while f.read(1 << 22):
            pass


def timed(command, cwd=None, limit=1800, stdin=subprocess.DEVNULL):
    """Runs a command. Returns its exit code, seconds, peak memory in MB and the end of what it said."""
    with tempfile.TemporaryFile() as said:
        started = time.perf_counter()
        child = subprocess.Popen([str(c) for c in command], stdout=said, stderr=subprocess.STDOUT, cwd=cwd, stdin=stdin)
        code = None
        try:
            while code is None:
                pid, status, usage = os.wait4(child.pid, os.WNOHANG)
                if pid:
                    code = child.returncode = os.waitstatus_to_exitcode(status)
                elif time.perf_counter() - started > limit:
                    child.kill()
                    _, status, usage = os.wait4(child.pid, 0)
                    code = child.returncode = -9
                else:
                    time.sleep(0.005)
        except BaseException:
            child.kill()
            child.wait()
            raise
        seconds = time.perf_counter() - started
        said.seek(max(0, said.seek(0, os.SEEK_END) - 2000))
        text = said.read().decode(errors="replace").strip()
    peak = usage.ru_maxrss / (1 << 20 if sys.platform == "darwin" else 1 << 10)
    return code, seconds, round(peak, 1), text


HEADER = f"{'image':<24} {'tool':<16} {'intact':>13} {'gone':>9} {'name':>5} {'path':>5} {'prec':>5} {'MB out':>7} {'damaged':>8} {'junk':>6} {'s':>7} {'MB/s':>7}"


def row(r):
    def share(pair):
        return f"{pair[0]}/{pair[1]}"

    part = r["intact"][0] * 100 / r["intact"][1] if r["intact"][1] else 0
    dash = lambda v: "-" if v is None else v
    note = "" if r["code"] == 0 else f"  exit {r['code']}"
    return (f"{r['image']:<24} {r['tool']:<16} {share(r['intact']):>8} {part:>3.0f}% {share(r['gone']):>9} {dash(r['name']):>5} "
            f"{dash(r['path']):>5} {'-' if r['precision'] is None else format(r['precision'], '.0%'):>5} {r['written_bytes'] / 1e6:>7.0f} {r['damaged']:>8} {r['junk']:>6} {r['seconds']:>7.2f} {r['speed']:>7.0f}{note}")


def images(work, patterns):
    """The manifests that match any of the patterns, by system and then scenario."""
    out = []
    for path in sorted(Path(work, "images").glob("*.json")):
        if any(fnmatch.fnmatch(path.stem, p) for p in patterns.split(",")):
            out.append((path.stem, json.loads(path.read_text())))
    return out


def totals(rows):
    """One line for each tool over all images."""
    print()
    for tool in dict.fromkeys(r["tool"] for r in rows):
        mine = [r for r in rows if r["tool"] == tool]
        got, there = (sum(r["intact"][i] for r in mine) for i in (0, 1))
        wrote, wrong = sum(r["written"] for r in mine), sum(r["damaged"] + r["junk"] for r in mine)
        print(f"{tool:<16} {len(mine):>3} images: {got} of {there} intact files ({got * 100 / max(there, 1):.1f}%), "
              f"precision {f'{100 - wrong * 100 / wrote:.1f}%' if wrote else '-'} of {wrote} files, {sum(r['written_bytes'] for r in mine) / 1e9:.1f} GB written, "
              f"{sum(r['path'] or 0 for r in mine)} with their path, {sum(r['damaged'] for r in mine)} damaged, "
              f"{sum(r['junk'] for r in mine)} junk, {sum(r['seconds'] for r in mine):.1f} s")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("recuva", type=Path)
    ap.add_argument("work", type=Path)
    ap.add_argument("--images", default="*", help="names or patterns, with commas")
    ap.add_argument("--modes", default="quick,deep")
    ap.add_argument("--json", type=Path, help="write the results here (default: WORK/score.json)")
    ap.add_argument("--keep", action="store_true", help="keep what was recovered, in WORK/recovered")
    ap.add_argument("--limit", type=int, default=300, help="seconds before a run is stopped, which counts as an error")
    ap.add_argument("--least", type=float, default=-1, help="fail if a smaller share of the intact files comes back, in percent")
    a = ap.parse_args()
    tool, work = a.recuva.resolve(), a.work.resolve()
    chosen = images(work, a.images)
    if not chosen:
        sys.exit(f"no image in {work / 'images'} matches {a.images}")
    out = a.json or work / "score.json"
    about = {"tool": str(tool), "when": time.strftime("%Y-%m-%d %H:%M"), "machine": " ".join(os.uname())}
    rows, bad = [], False
    print(HEADER)
    for name, manifest in chosen:
        image = work / "images" / manifest["image"]
        for mode in a.modes.split(","):
            to = work / "recovered" / f"{name}-{mode}"
            shutil.rmtree(to, ignore_errors=True)
            to.parent.mkdir(exist_ok=True)
            warm(image)
            code, seconds, peak, said = timed([tool, "recover", image, f"--{mode}", "--to", to], limit=a.limit)
            r = {"image": name, "tool": mode, "code": code, "seconds": round(seconds, 3), "speed": round(manifest["size"] / 1e6 / seconds, 1), "peak_mb": peak}
            to.mkdir(exist_ok=True)
            r.update(judge(manifest, to, work / "corpus" / "files", ["recuva-manifest*.json"]))
            if code != 0:
                r["said"] = said
                bad = True
            rows.append(r)
            print(row(r), flush=True)
            # After each row, so that a run that is stopped keeps what it has.
            out.write_text(json.dumps({**about, "rows": rows}, indent=1, ensure_ascii=False))
            if not a.keep:
                shutil.rmtree(to)
    totals(rows)
    print(f"\nWrote {out}")
    for r in rows:
        if "said" in r:
            print(f"\n{r['image']} {r['tool']} ended with {r['code']}:\n{r['said'][-600:]}", file=sys.stderr)
    got, there = (sum(r["intact"][i] for r in rows) for i in (0, 1))
    if got * 100 < a.least * there:
        sys.exit(f"{got} of {there} intact files is below {a.least}%")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
