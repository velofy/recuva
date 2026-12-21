#!/usr/bin/env python3
"""Makes disk images with known contents, and a manifest for each.

    python3 build.py WORK [--systems ext4,ntfs] [--scenarios deleted,formatted] [--small] [--here]

WORK/corpus gets the files (see corpus.py), WORK/images gets NAME.img and NAME.json. The Linux file
systems are written by a kernel in the recuva-bench container, or on this machine with --here and
root. The macOS ones need macOS, and no root. The manifest says for each file what happened to it, where its
bytes are, and whether they are all still there.
"""
import argparse
import contextlib
import hashlib
import json
import os
import platform
import plistlib
import random
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import time
import unicodedata
import uuid
import zlib
from pathlib import Path

import corpus
import locate

MB = 1 << 20
SECTOR = 512
LINUX = ["ext2", "ext3", "ext4", "ntfs", "ntfs3", "fat16", "fat32", "exfat"]
MAC = ["apfs", "hfs", "mac-fat32", "mac-exfat"]
SCENARIOS = ["deleted"]
# Folders that are deleted whole. A third of the other files is deleted one by one.
FOLDERS = ["Photos/2024/Goa trip", "Documents/Taxes", "Documents/日本語", "Music/Phone", "Projects/app/level1", "Library/sizes"]


def sh(*args, quiet=False):
    done = subprocess.run([str(a) for a in args], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if done.returncode != 0 and not quiet:
        raise RuntimeError(f"{' '.join(str(a) for a in args)}: {done.stderr.decode(errors='replace').strip()}")
    return done.stdout


# ---- volumes ----


class LinuxVolume:
    """A file system on a loop device. The kernel frees the device by itself when it is unmounted."""

    MAKE = {
        "ext2": ["mkfs.ext2", "-q", "-F", "-E", "nodiscard", "-L"],
        "ext3": ["mkfs.ext3", "-q", "-F", "-E", "nodiscard", "-L"],
        "ext4": ["mkfs.ext4", "-q", "-F", "-E", "nodiscard", "-L"],
        "ntfs": ["mkfs.ntfs", "-q", "-Q", "-F", "-L"],
        "ntfs3": ["mkfs.ntfs", "-q", "-Q", "-F", "-L"],
        "fat16": ["mkfs.fat", "-F", "16", "-n"],
        "fat32": ["mkfs.fat", "-F", "32", "-n"],
        "exfat": ["mkfs.exfat", "-q", "-L"],
    }
    MOUNT = {
        "ntfs": ["-t", "ntfs-3g"],
        "fat16": ["-t", "vfat", "-o", "utf8=1"],
        "fat32": ["-t", "vfat", "-o", "utf8=1"],
    }

    def __init__(self, image, system):
        self.image, self.system = image, system
        if system not in ("ntfs", "fat16", "fat32"):
            sh("modprobe", system, quiet=True)

    @contextlib.contextmanager
    def device(self):
        dev = sh("losetup", "-f", "--show", self.image).decode().strip()
        try:
            yield dev
        finally:
            # After an unmount the device may be gone already.
            sh("losetup", "-d", dev, quiet=True)

    def format(self, label):
        with self.device() as dev:
            sh(*self.MAKE[self.system], label, dev)

    @contextlib.contextmanager
    def mounted(self):
        with tempfile.TemporaryDirectory(prefix="recuva-mount-") as at:
            with self.device() as dev:
                sh("mount", *self.MOUNT.get(self.system, ["-t", self.system]), dev, at)
            try:
                yield Path(at)
            finally:
                os.sync()
                sh("umount", at)

    def made_with(self):
        tool = self.MAKE[self.system][0]
        said = subprocess.run([tool, "-V"], capture_output=True, text=True)
        lines = (said.stdout + said.stderr).strip().splitlines()
        return f"Linux {platform.release()}, {lines[0] if lines else tool}"


# ---- the files on a volume ----


def third(files):
    """The paths that are deleted: a few whole folders, and a third of the rest."""
    rng = random.Random(corpus.SEED + ":delete")
    folders = [d for d in FOLDERS if any(f["path"].startswith(d + "/") for f in files)]
    rest = [f["path"] for f in files if not any(f["path"].startswith(d + "/") for d in folders)]
    return folders, sorted(rng.sample(rest, len(rest) // 3))


class Disk:
    """One image while it is being made: what is on it, and what became of each file."""

    def __init__(self, volume, files, root):
        self.volume, self.files, self.root = volume, files, root
        self.state = {}
        self.others = []

    def write_corpus(self, at):
        for f in self.files:
            to = at / f["path"]
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(self.root / f["path"], to)
            self.keep_time(f, to)
            self.state[f["path"]] = "live"

    def keep_time(self, f, to):
        when = os.stat(self.root / f["path"]).st_mtime
        os.utime(to, (when, when))

    def note_others(self, at):
        """Lists files that the system put there by itself, so that nobody is blamed for finding them."""
        ours = {f["path"] for f in self.files} | {o["path"] for o in self.others}
        for path in at.rglob("*"):
            name = unicodedata.normalize("NFC", str(path.relative_to(at)))
            if name in ours or path.is_symlink() or not path.is_file():
                continue
            with contextlib.suppress(OSError):
                data = path.read_bytes()
                self.others.append({"path": name, "size": len(data), "sha256": hashlib.sha256(data).hexdigest(), "state": "live", "role": "system"})

    def delete(self, at):
        folders, single = third(self.files)
        for path in single:
            os.unlink(at / path)
            self.state[path] = "deleted"
        for folder in folders:
            shutil.rmtree(at / folder)
            for f in self.files:
                if f["path"].startswith(folder + "/"):
                    self.state[f["path"]] = "deleted"


def deleted(disk):
    """Files were deleted some days after they were written, and nothing was written since."""
    with disk.volume.mounted() as at:
        disk.write_corpus(at)
    with disk.volume.mounted() as at:
        disk.note_others(at)
        disk.delete(at)


# ---- making them ----


def size_for(total, scenario):
    """A size in whole megabytes for the image, for a corpus of `total` bytes."""
    need = total * 2.4
    return max(64, int(need / MB) // 16 * 16) * MB


def copy_sparse(source, to):
    """Copies an image without its zeros, and returns its SHA-256."""
    whole, step = hashlib.sha256(), 1 << 16
    zeros = bytes(step)
    with open(source, "rb") as a, open(to, "wb") as b:
        while part := a.read(step):
            whole.update(part)
            if part == zeros[: len(part)]:
                b.seek(len(part), os.SEEK_CUR)
            else:
                b.write(part)
        b.truncate(a.tell())
    return whole.hexdigest()


def finish(image, out, disk, info, files, root):
    """Looks for every file's bytes on the image, and writes the image and its manifest to `out`."""
    listed = [{k: f[k] for k in ("path", "size", "sha256")} for f in files]
    locate.locate(image, root, listed)
    for f in listed:
        f["state"] = disk.state.get(f["path"], "deleted")
        if f["state"] != "live" and f["intact"] is False:
            f["was"], f["state"] = f["state"], "overwritten"
        f["fragments"] = len(f["runs"])
    parts = [p for f in files for p in f.get("parts", [])]
    info.update(files=listed, others=disk.others, parts=parts)
    name = f"{info['system']}-{info['scenario']}"
    info["sha256"] = copy_sparse(image, out / f"{name}.img")
    (out / f"{name}.json").write_text(json.dumps(info, indent=1, ensure_ascii=False))
    gone = [f for f in listed if f["state"] != "live"]
    split = sum(1 for f in gone if f["fragments"] > 1)
    print(f"{name:<22} {info['size'] // MB:>5} MB  {len(listed)} files, {len(gone)} gone, "
          f"{sum(1 for f in gone if f['intact'])} of them intact, {split} in pieces", flush=True)


def make(system, scenario, out, files, root):
    size = size_for(sum(f["size"] for f in files), scenario)
    with tempfile.TemporaryDirectory(prefix="recuva-build-") as tmp:
        image = Path(tmp, "disk.img")
        with open(image, "wb") as f:
            f.truncate(size)
        volume = LinuxVolume(image, system)
        volume.format("RECUVATEST")
        disk = Disk(volume, files, root)
        globals()[scenario](disk)
        info = {"image": f"{system}-{scenario}.img", "system": system, "scenario": scenario, "size": size,
                "table": "none", "offset": 0, "made_with": volume.made_with()}
        finish(image, out, disk, info, files, root)


def in_container(work, args):
    """Runs this script in the container, where there is a Linux kernel and root."""
    here = Path(__file__).resolve().parent
    subprocess.run(["docker", "run", "--rm", "--privileged", "--network", "none", "-v", "/lib/modules:/lib/modules:ro",
                    "-v", f"{here}:/tests:ro", "-v", f"{work}:/work", "-e", "PYTHONDONTWRITEBYTECODE=1",
                    os.environ.get("RECUVA_BENCH", "recuva-bench"), *args], check=True)


def make_corpus(work, small, here):
    listing = work / "corpus" / "corpus.json"
    if not listing.exists():
        size = ["--small"] if small else []
        if here:
            corpus.build(work / "corpus", small)
        else:
            mac = sys.platform == "darwin"
            in_container(work, ["python3", "/tests/corpus.py", "/work/corpus", *size, *(["--skip", "heic"] if mac else [])])
            if mac:
                corpus.build(work / "corpus", small, only="heic")
    return json.loads(listing.read_text())["files"]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("work", type=Path)
    ap.add_argument("--systems", default="")
    ap.add_argument("--scenarios", default="")
    ap.add_argument("--small", action="store_true", help="a small corpus and small images")
    ap.add_argument("--here", action="store_true", help="mount on this machine (needs Linux and root)")
    a = ap.parse_args()
    # A stop has to unwind the mounts, as an error does.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    a.work.mkdir(parents=True, exist_ok=True)
    work = a.work.resolve()
    out = work / "images"
    out.mkdir(exist_ok=True)
    files = make_corpus(work, a.small, a.here)
    systems = a.systems.split(",") if a.systems else LINUX
    scenarios = a.scenarios.split(",") if a.scenarios else SCENARIOS
    unknown = [s for s in systems if s not in LINUX] + [s for s in scenarios if s not in SCENARIOS]
    if unknown:
        ap.error(f"unknown: {', '.join(unknown)}")
    if not a.here:
        in_container(work, ["python3", "/tests/build.py", "/work", "--here", "--systems", ",".join(systems), "--scenarios", ",".join(scenarios)])
        return
    for system in systems:
        for scenario in scenarios:
            started = time.time()
            make(system, scenario, out, files, work / "corpus" / "files")
            print(f"{'':<22} {time.time() - started:.1f} s", flush=True)


if __name__ == "__main__":
    main()
