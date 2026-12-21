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
RAW = ["whole", "two-pieces", "three-pieces"]
SCENARIOS = ["deleted", "fragmented", "formatted", "wiped", "overwritten"]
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

    # Without a discard, which would empty the image as TRIM empties an SSD.
    MAKE = {
        "ext2": ["mkfs.ext2", "-q", "-F", "-E", "nodiscard", "-L"],
        "ext3": ["mkfs.ext3", "-q", "-F", "-E", "nodiscard", "-L"],
        "ext4": ["mkfs.ext4", "-q", "-F", "-E", "nodiscard", "-L"],
        "ntfs": ["mkfs.ntfs", "-q", "-Q", "-F", "-L"],
        "ntfs3": ["mkfs.ntfs", "-q", "-Q", "-F", "-L"],
        "fat16": ["mkfs.fat", "-F", "16", "-n"],
        "fat32": ["mkfs.fat", "-F", "32", "-n"],
        "exfat": ["mkfs.exfat", "-q", "-K", "-L"],
    }
    MOUNT = {
        "ntfs": ["-t", "ntfs-3g"],
        "fat16": ["-t", "vfat", "-o", "utf8=1"],
        "fat32": ["-t", "vfat", "-o", "utf8=1"],
    }

    def __init__(self, image, system, offset=0, length=0):
        self.image, self.system, self.offset = image, system, offset
        self.part = ["-o", offset, "--sizelimit", length] if offset else []
        if system not in ("ntfs", "fat16", "fat32"):
            sh("modprobe", system, quiet=True)

    @contextlib.contextmanager
    def device(self):
        dev = sh("losetup", "-f", "--show", *self.part, self.image).decode().strip()
        try:
            yield dev
        finally:
            # After an unmount the device may be gone already.
            sh("losetup", "-d", dev, quiet=True)

    def format(self, label):
        # A FAT or NTFS boot sector says where its partition starts.
        start = {"fat16": "-h", "fat32": "-h", "ntfs": "-p", "ntfs3": "-p"}.get(self.system)
        hidden = [start, self.offset // SECTOR] if self.offset and start else []
        with self.device() as dev:
            sh(*self.MAKE[self.system], label, *hidden, dev)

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


class MacVolume:
    """A file system on a disk image that macOS attached. Needs no root: the image's device is the user's."""

    MAKE = {
        "apfs": ["newfs_apfs", "-v"],
        "hfs": ["newfs_hfs", "-J", "-v"],
        "mac-fat32": ["newfs_msdos", "-F", "32", "-v"],
        "mac-exfat": ["newfs_exfat", "-v"],
    }

    def __init__(self, image, system, offset=0, length=0):
        self.image, self.system = image, system

    @contextlib.contextmanager
    def attached(self, *how):
        said = plistlib.loads(sh("hdiutil", "attach", "-plist", "-nobrowse", "-imagekey", "diskimage-class=CRawDiskImage", *how, self.image))
        parts = said["system-entities"]
        # The disk itself, and not a partition or the container that APFS adds.
        whole = min((p["dev-entry"] for p in parts), key=lambda d: (int(d.split("disk")[1].split("s")[0]), len(d)))
        try:
            yield whole, [p["mount-point"] for p in parts if "mount-point" in p]
        finally:
            os.sync()
            for attempt in range(10):
                if subprocess.run(["hdiutil", "detach", whole, *(["-force"] if attempt > 7 else [])], capture_output=True).returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError(f"can't detach {whole}, which holds {self.image}")

    def format(self, label):
        with self.attached("-nomount") as (whole, _):
            sh(*self.MAKE[self.system], label, whole.replace("/dev/", "/dev/r") + "s1")

    @contextlib.contextmanager
    def mounted(self):
        with tempfile.TemporaryDirectory(prefix="recuva-mount-") as root:
            with self.attached("-mountroot", root) as (whole, mounts):
                if len(mounts) != 1:
                    raise RuntimeError(f"{whole} has {len(mounts)} volumes")
                yield Path(mounts[0])

    def made_with(self):
        return f"macOS {platform.mac_ver()[0]}, {self.MAKE[self.system][0]}"


# ---- the files on a volume ----


def third(files):
    """The paths that are deleted: a few whole folders, and a third of the rest."""
    rng = random.Random(corpus.SEED + ":delete")
    folders = [d for d in FOLDERS if any(f["path"].startswith(d + "/") for f in files)]
    rest = [f["path"] for f in files if not any(f["path"].startswith(d + "/") for d in folders)]
    return folders, sorted(rng.sample(rest, len(rest) // 3))


class Noise:
    """Files that only take up room: caches and logs, cheap to make and all different."""

    def __init__(self, name):
        self.rng = random.Random(f"{corpus.SEED}:{name}")
        self.text = corpus.log(random.Random(corpus.SEED + ":noise"), 2 * MB)
        self.count = 0

    def next(self, size):
        """The name and the bytes of the next file."""
        self.count += 1
        if self.rng.random() < 0.5:
            at = self.rng.randrange(len(self.text) - 1)
            first = f"# {self.count} {self.rng.getrandbits(64):x}\n".encode()
            return f"{self.count:05}.log", (first + (self.text[at:] + self.text * (size // len(self.text) + 1)))[:size]
        return f"{self.count:05}.cache", self.rng.randbytes(size)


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

    def write_in_turns(self, at):
        """Writes the corpus as three programs would at once, a quarter of a megabyte at a time."""
        order = list(self.files)
        random.Random(corpus.SEED + ":order").shuffle(order)
        for i in range(0, len(order), 3):
            group = order[i : i + 3]
            pairs = []
            for f in group:
                to = at / f["path"]
                to.parent.mkdir(parents=True, exist_ok=True)
                pairs.append((open(self.root / f["path"], "rb"), open(to, "wb")))
            left = list(pairs)
            while left:
                for pair in list(left):
                    part = pair[0].read(MB // 4)
                    if part:
                        pair[1].write(part)
                        pair[1].flush()
                        os.fsync(pair[1].fileno())
                    else:
                        left.remove(pair)
            for a, b in pairs:
                a.close()
                b.close()
            for f in group:
                self.keep_time(f, at / f["path"])
                self.state[f["path"]] = "live"

    def write_noise(self, at, noise, folder, total, sizes, role):
        """Writes `total` bytes of noise in files of `sizes`, and lists them."""
        (at / folder).mkdir(exist_ok=True)
        made = []
        while total > 0:
            name, data = noise.next(min(noise.rng.randint(*sizes), max(total, sizes[0])))
            (at / folder / name).write_bytes(data)
            made.append({"path": f"{folder}/{name}", "size": len(data), "sha256": hashlib.sha256(data).hexdigest(), "state": "live", "role": role})
            total -= len(data)
        self.others += made
        return made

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


def free(at):
    room = os.statvfs(at)
    return room.f_bavail * room.f_frsize


def fragmented(disk):
    """A disk that was nearly full. The files went into the holes that deleted files left, three at a time."""
    noise = Noise(f"{disk.volume.system}:holes")
    top = max(64 << 10, sum(f["size"] for f in disk.files) // 256)
    with disk.volume.mounted() as at:
        fill = disk.write_noise(at, noise, "cache", int(free(at) * 0.93), (32 << 10, top), "filler")
        for f in noise.rng.sample(fill, int(len(fill) * 0.62)):
            os.unlink(at / f["path"])
            f["state"] = "deleted"
    with disk.volume.mounted() as at:
        disk.write_in_turns(at)
    with disk.volume.mounted() as at:
        disk.note_others(at)
        disk.delete(at)


def overwritten(disk):
    """Like `deleted`, but the disk was nearly full and was used again, until a third of the files were damaged.

    Where new files go is up to the driver: some start in the holes, others in space that was never used.
    """
    deleted(disk)
    noise = Noise(f"{disk.volume.system}:new")
    gone = [f for f in disk.files if disk.state[f["path"]] == "deleted"]
    while True:
        with disk.volume.mounted() as at:
            if free(at) < 8 * MB:
                return
            disk.write_noise(at, noise, "Downloads", free(at) // 8, (20 << 10, 4 * MB), "new")
        found = locate.locate(disk.volume.image, disk.root, [{"path": f["path"]} for f in gone])
        if sum(1 for f in found if f["intact"] is False) * 3 >= len(gone):
            return


def formatted(disk):
    """The volume was used, some files were deleted, and then it was formatted again in the quick way."""
    deleted(disk)
    disk.volume.format("EMPTY")
    # A desktop mounts a new volume at once.
    with disk.volume.mounted():
        time.sleep(1)
    for path in disk.state:
        disk.state[path] = "formatted"


def wiped(disk):
    """Like `deleted`, on a disk whose partition table is gone. Nothing leads to the volume any more."""
    deleted(disk)
    wipe_table(disk.volume.image, disk.volume.system)
    for path, state in disk.state.items():
        if state == "live":
            disk.state[path] = "lost"


# ---- partition tables ----

START = MB
GPT_TYPE = {
    "ext": "0FC63DAF-8483-4772-8E79-3D69D8477DE4",
    "apfs": "7C3457EF-0000-11AA-AA11-00306543ECAC",
    "hfs": "48465300-0000-11AA-AA11-00306543ECAC",
    "": "EBD0A0A2-B9E5-4433-87C0-68B6B72699C7",
}
MBR_TYPE = {"fat16": 0x0E, "fat32": 0x0C, "ntfs": 0x07, "ntfs3": 0x07, "exfat": 0x07}


def write_mbr(image, kind, size):
    """One partition from 1 MB to the end, as on a USB stick or a card."""
    entry = struct.pack("<BBBBBBBBII", 0, 0xFE, 0xFF, 0xFF, kind, 0xFE, 0xFF, 0xFF, START // SECTOR, (size - START) // SECTOR)
    with open(image, "r+b") as f:
        f.seek(446)
        f.write(entry + bytes(48) + b"\x55\xaa")


def write_gpt(image, kind, size):
    """One partition from 1 MB to 1 MB before the end, with both copies of the table."""
    last = size // SECTOR - 1
    names = random.Random(f"{corpus.SEED}:{kind}")
    guid = lambda: uuid.UUID(int=names.getrandbits(128), version=4).bytes_le
    first, end = START // SECTOR, (size - START) // SECTOR - 1
    entry = uuid.UUID(kind).bytes_le + guid() + struct.pack("<QQQ", first, end, 0) + "Data".encode("utf-16le").ljust(72, b"\0")
    table = entry.ljust(128 * 128, b"\0")
    disk_guid = guid()

    def header(at, other, entries):
        head = struct.pack("<8sIIIIQQQQ16sQIII", b"EFI PART", 0x10000, 92, 0, 0, at, other, 34, last - 33, disk_guid, entries, 128, 128, zlib.crc32(table))
        return head[:16] + struct.pack("<I", zlib.crc32(head)) + head[20:]

    with open(image, "r+b") as f:
        f.seek(446)
        f.write(struct.pack("<BBBBBBBBII", 0, 0, 2, 0, 0xEE, 0xFF, 0xFF, 0xFF, 1, last) + bytes(48) + b"\x55\xaa")
        f.write(header(1, last, 2).ljust(SECTOR, b"\0") + table)
        f.seek((last - 32) * SECTOR)
        f.write(table + header(last, 1, last - 32).ljust(SECTOR, b"\0"))


def wipe_table(image, system):
    """Zeroes the partition table: the first 34 sectors, and for GPT the copy in the last 33."""
    with open(image, "r+b") as f:
        f.write(bytes(34 * SECTOR))
        if system not in MBR_TYPE:
            f.seek(-33 * SECTOR, os.SEEK_END)
            f.write(bytes(33 * SECTOR))


def partition(image, system, size):
    """Writes a table with one partition. Returns its kind, offset and length."""
    if system in MBR_TYPE:
        write_mbr(image, MBR_TYPE[system], size)
        return "mbr", START, size - START
    write_gpt(image, GPT_TYPE.get(system.rstrip("234"), GPT_TYPE[""]), size)
    return "gpt", START, size - 2 * START


# ---- making them ----


def size_for(total, scenario):
    """A size in whole megabytes for the image, for a corpus of `total` bytes."""
    # When it is nearly full, new files have to take the place of deleted ones.
    need = total * (1.25 if scenario == "overwritten" else 2.4)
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


def make_raw(kind, out, files, root):
    """An image with no file system: files at multiples of 4 KB, whole or cut into 2 or 3 pieces, with
    zeros, noise, text and other files in between. The pieces are in order, as after most writes."""
    pieces = RAW.index(kind) + 1
    block = 4096
    noise = Noise(f"raw:{kind}")
    rng = noise.rng
    # Random bytes have no format, so no tool can know where they start.
    queue = [f for f in files if not f["path"].endswith(".dat")]
    rng.shuffle(queue)
    with tempfile.TemporaryDirectory(prefix="recuva-build-") as tmp:
        image = Path(tmp, "disk.img")
        with open(image, "wb") as disk:

            def put(data):
                disk.write(data + bytes(-len(data) % block))

            def gap(most):
                size = rng.randint(1, most) * block
                put(bytes(size) if rng.random() < 0.4 else noise.next(size)[1])

            gap(64)
            left = list(queue)
            while left:
                f = left.pop()
                data = (root / f["path"]).read_bytes()
                blocks = len(data) // block
                cuts = sorted(rng.sample(range(1, blocks), pieces - 1)) if blocks > 2 * pieces else []
                ends = [c * block for c in cuts] + [len(data)]
                start = 0
                for end in ends:
                    put(data[start:end])
                    start = end
                    if end == len(data):
                        break
                    small = next((o for o in reversed(left) if o["size"] < 2 * MB), None)
                    if small and rng.random() < 0.5:
                        left.remove(small)
                        put((root / small["path"]).read_bytes())
                    else:
                        gap(256)
                if rng.random() < 0.6:
                    gap(64)
            disk.truncate((disk.tell() // MB + 16) * MB)
            size = disk.tell()
        info = {"image": f"raw-{kind}.img", "system": "raw", "scenario": kind, "size": size, "table": "none", "offset": 0,
                "names": False, "made_with": "build.py"}
        disk = Disk(None, queue, root)
        finish(image, out, disk, info, queue, root)


def make(system, scenario, out, files, root):
    size = size_for(sum(f["size"] for f in files), scenario)
    with tempfile.TemporaryDirectory(prefix="recuva-build-") as tmp:
        image = Path(tmp, "disk.img")
        with open(image, "wb") as f:
            f.truncate(size)
        # macOS puts a table on every disk that it sets up. The tools for Linux want a bare volume.
        mac = system in MAC
        table, offset, length = partition(image, system, size) if mac or scenario == "wiped" else ("none", 0, size)
        volume = (MacVolume if mac else LinuxVolume)(image, system, offset, length)
        volume.format("RECUVATEST")
        disk = Disk(volume, files, root)
        globals()[scenario](disk)
        info = {"image": f"{system}-{scenario}.img", "system": system, "scenario": scenario, "size": size,
                "table": f"{table}, wiped" if scenario == "wiped" else table, "offset": offset, "made_with": volume.made_with()}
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
    systems = a.systems.split(",") if a.systems else LINUX + (MAC if sys.platform == "darwin" else []) + ["raw"]
    chosen = a.scenarios.split(",") if a.scenarios else SCENARIOS + RAW
    unknown = [s for s in systems if s not in [*LINUX, *MAC, "raw"]] + [s for s in chosen if s not in SCENARIOS + RAW]
    if unknown:
        ap.error(f"unknown: {', '.join(unknown)}")
    scenarios = [s for s in SCENARIOS if s in chosen]
    linux = [s for s in systems if s in LINUX]
    if linux and scenarios and not a.here:
        in_container(work, ["python3", "/tests/build.py", "/work", "--here", "--systems", ",".join(linux), "--scenarios", ",".join(scenarios)])
        linux = []
    root = work / "corpus" / "files"
    for system in linux + [s for s in systems if s in MAC]:
        for scenario in scenarios:
            make(system, scenario, out, files, root)
    if "raw" in systems:
        for kind in RAW:
            if kind in chosen:
                make_raw(kind, out, files, root)


if __name__ == "__main__":
    main()
