#!/usr/bin/env python3
"""Scores other free recovery tools on the test images, in the same way as recuva.

    python3 compare.py WORK [--images 'ext4-*'] [--tools photorec,testdisk] [--recuva LINUX-BINARY]

Every tool runs in the recuva-bench container, on a copy of the image that is in the page cache, one at a
time, and tests/images/score.py judges what it wrote. Each gets the settings that its own manual gives for
the case, and only the images that it can read: see TOOLS below. WORK/compare.json gets the results.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, "/tests" if Path("/tests/score.py").exists() else str(HERE.parent / "tests" / "images"))
import score  # noqa: E402

EXT = ("ext2", "ext3", "ext4")
FAT = ("fat16", "fat32", "mac-fat32")
EXFAT = ("exfat", "mac-exfat")
NTFS = ("ntfs", "ntfs3")
APPLE = ("apfs", "hfs")
# The volumes on the macOS images start at 1 MB, after a GPT.
OFFSET = 2048


class Case:
    """An image, and what a person who uses the tool would know about it."""

    def __init__(self, image, manifest, out):
        self.image, self.out = image, out
        self.system, self.scenario = manifest["system"], manifest["scenario"]
        self.bare = manifest["table"] == "none"
        self.raw = self.system == "raw"
        # The volume can be opened as it is, and its records are the ones that knew the files.
        self.volume = not self.raw and self.scenario not in ("wiped", "formatted")


# ---- one function for each tool: it returns the commands to run, or None if the tool can't read the image ----


def photorec(case, options=()):
    """Free space only where PhotoRec can tell it (ext, FAT, NTFS, exFAT) and there is a volume. Else all of it."""
    table = "partition_none" if case.bare or case.scenario == "wiped" else "partition_gpt"
    known = case.volume and case.system not in APPLE
    steps = [table, "options", *options, *(["mode_ext2"] if case.system in EXT else [])]
    steps += [] if table == "partition_none" else ["1"]
    steps += ["freespace" if known else "wholespace", "search"]
    return [["photorec", "/d", case.out / "found", "/cmd", case.image, ",".join(steps)]]


def photorec_brute(case):
    """PhotoRec's brute force for files in pieces. It takes minutes, so only on a few images that have those."""
    if case.scenario in ("two-pieces", "three-pieces") or (case.scenario == "fragmented" and case.system in ("ntfs", "fat32")):
        return photorec(case, ("paranoid_bf",))


def testdisk(case):
    """Undelete, everything selected. Where the table is gone: search for the volume, list it, copy it all."""
    if case.raw or case.system in APPLE:
        return None
    steps = [testdisk_search] if case.scenario == "wiped" else [testdisk_undelete]
    return steps


def foremost(case):
    """All its formats. With -d, which follows ext2 and ext3 indirect blocks, for those two."""
    return [["foremost", "-Q", "-t", "all", *(["-d"] if case.system in ("ext2", "ext3") else []), "-i", case.image, "-o", case.out / "found"]]


def scalpel(case):
    """The lines of the packaged configuration for the formats in the corpus. See scalpel_lines()."""
    return [["scalpel", "-c", scalpel_lines(), "-o", case.out / "found", case.image]]


def ntfsundelete(case):
    """Every record that its own scan gives some content, cut to the exact size.

    By number and not by name: the kernel's ntfs3 driver takes a deleted file's name away.
    """
    if case.system in NTFS and case.bare:
        scan = """ntfsundelete "$0" -s | awk '$1 ~ /^[0-9]+$/ && $3 != "0%" {print $1}' | paste -sd,"""
        return [["sh", "-c", f'found=$({scan}); [ -z "$found" ] || ntfsundelete "$0" -u -T -i "$found" -d "$1"', case.image, case.out]]


def extundelete(case):
    """Everything in the journal. It only takes a relative output folder."""
    if case.system in EXT and case.bare:
        return [["extundelete", "--restore-all", "-o", "found", case.image]]


def ext4magic(case):
    """Its stages for all deleted files: from the journal, and then by content."""
    if case.system in EXT and case.bare:
        return [["ext4magic", case.image, "-R", "-d", case.out / "found"]]


def tsk_recover(case):
    """Sleuth Kit: the deleted files that the volume's records still describe."""
    if case.raw or case.scenario == "wiped" or case.system == "apfs":
        return None
    return [["tsk_recover", *([] if case.bare else ["-o", OFFSET]), case.image, case.out]]


TOOLS = {
    "testdisk": testdisk,
    "photorec": photorec,
    "photorec-bf": photorec_brute,
    "foremost": foremost,
    "scalpel": scalpel,
    "ntfsundelete": ntfsundelete,
    "extundelete": extundelete,
    "ext4magic": ext4magic,
    "tsk_recover": tsk_recover,
}
PACKAGE = {"photorec": "testdisk", "photorec-bf": "testdisk", "ntfsundelete": "ntfs-3g", "tsk_recover": "sleuthkit"}
# What the tools write besides files that they recovered.
IGNORE = ["audit.txt", "report.xml", "testdisk.log", "photorec.ses", "photorec.se2", "recuva-manifest*.json"]


def scalpel_lines():
    """Enables the packaged patterns for the corpus's formats, which the package ships turned off."""
    path = Path("/tmp/scalpel.conf")
    if not path.exists():
        wanted = {"gif", "jpg", "png", "bmp", "tif", "avi", "mov", "htm", "pdf", "wav", "zip"}
        lines = []
        for line in Path("/etc/scalpel/scalpel.conf").read_text(errors="replace").splitlines():
            m = re.match(r"#\s*(\w+)\s+y\s+\d+\s", line)
            if m and m[1] in wanted:
                line = line.lstrip("#")
                if m[1] == "tif":
                    # 200 MB for each header fills the disk: every Exif segment has one too.
                    line = line.replace("200000000", "20000000")
                lines.append(line)
        path.write_text("\n".join(lines) + "\n")
    return path


# ---- TestDisk has no command for this, so a script presses the keys ----


class Screen:
    def __init__(self, image, folder):
        import pexpect

        folder.mkdir(parents=True, exist_ok=True)
        self.child = pexpect.spawn("testdisk", ["/nolog", str(image)], cwd=folder, dimensions=(50, 160), timeout=15, env={**os.environ, "TERM": "xterm"})
        self.child.delaybeforesend = 0.05

    def press(self, *pairs):
        """Waits for each text, and then presses the key."""
        for text, key in pairs:
            self.child.expect(text)
            time.sleep(0.05)
            self.child.send(key)

    def copy_all(self):
        if self.child.expect(["select.*all files", "No file found|[Nn]o deleted file"]) == 1:
            return
        self.child.send("a")
        self.press(("deselect|select/deselect", "C"), ("when the destination is correct", "C"))
        # On NTFS it says nothing when it is done, and shows the list again.
        self.child.expect(r"Copy done|[Nn]o file|select/deselect all", timeout=300)

    def close(self):
        self.child.close(force=True)


def testdisk_undelete(case, image=None, folder="found"):
    s = Screen(image or case.image, case.out / folder)
    try:
        s.press((r"\[Proceed", "\r"), ("Please select the partition table type", "\r"))
        if not case.bare or image:
            # Down to Advanced. Nothing new is written that a script could wait for.
            s.press((r"\[ Quit", "\x1bOB"))
            time.sleep(0.3)
            s.child.send("\r")
        # On ext it is called List, and shows the deleted files too.
        s.press((r"\[Undelete\]|\[  List", "U"))
        s.copy_all()
    finally:
        s.close()


def testdisk_search(case):
    s = Screen(case.image, case.out / "found")
    try:
        s.press((r"\[Proceed", "\r"), ("Please select the partition table type", "\r"), (r"\[ Analyse", "\r"), (r"\[Quick Search", "\r"),
                ("list files", "P"))
        s.copy_all()
        if case.system not in NTFS:
            return
        # The list of an NTFS volume has its live files only. Write the table that was found, then undelete.
        s.press(("Use Right|'q' to quit|to quit", "q"), ("list files", "\r"), (r"\[ Write", "W"), ("confirm", "y"), ("Ok", "\r"))
    finally:
        s.close()
    testdisk_undelete(case, image=case.image, folder="undeleted")


# ---- running them ----


def run(name, make, case, limit):
    """Runs a tool on its case. Returns its code, seconds, peak memory and last words, or None."""
    steps = make(case)
    if not steps:
        return None
    code, seconds, peak, said = 0, 0.0, 0.0, ""
    for step in steps:
        if callable(step):
            started = time.perf_counter()
            try:
                step(case)
            except Exception as e:  # pexpect says which text never came
                code, said = 1, f"{type(e).__name__}: {str(e)[:1500]}"
            seconds += time.perf_counter() - started
        else:
            code, took, peak, said = score.timed(step, cwd=case.out, limit=limit)
            seconds += took
    return code, seconds, peak, said


def versions(tools):
    names = sorted({PACKAGE.get(t, t) for t in tools if t in TOOLS})
    said = subprocess.run(["dpkg-query", "-W", "-f", "${Package} ${Version}\n", *names], capture_output=True, text=True).stdout
    return dict(line.split(" ", 1) for line in said.splitlines())


def inside(a):
    """The part that runs in the container."""
    work = Path("/work")
    tools = {t: TOOLS[t] for t in (a.tools.split(",") if a.tools else TOOLS)}
    if a.recuva:
        for mode in ("quick", "deep"):
            tools[f"recuva-{mode}"] = lambda case, mode=mode: [["/recuva", "recover", case.image, f"--{mode}", "--to", case.out]]
    about = {"when": time.strftime("%Y-%m-%d %H:%M"), "machine": " ".join(os.uname()), "cpus": os.cpu_count(), "versions": versions(tools)}
    rows = []
    print(score.HEADER)
    for name, manifest in score.images(work, a.images):
        for tool, make in tools.items():
            # A fresh copy, as TestDisk can write to the image. The copy also puts it in the page cache.
            image = Path("/tmp/disk.img")
            subprocess.run(["cp", "--sparse=always", work / "images" / manifest["image"], image], check=True)
            out = Path("/tmp/out")
            shutil.rmtree(out, ignore_errors=True)
            out.mkdir()
            score.warm(image)
            done = run(tool, make, Case(image, manifest, out), a.limit)
            if done is None:
                continue
            code, seconds, peak, said = done
            r = {"image": name, "tool": tool, "code": code, "seconds": round(seconds, 3), "speed": round(manifest["size"] / 1e6 / seconds, 1), "peak_mb": peak}
            r.update(score.judge(manifest, out, work / "corpus" / "files", IGNORE))
            if code != 0:
                r["said"] = said
            rows.append(r)
            print(score.row(r), flush=True)
            # After each row: a run over all images takes long, and may be stopped.
            Path("/work", a.json).write_text(json.dumps({**about, "rows": rows}, indent=1, ensure_ascii=False))
    score.totals(rows)
    print(f"\nWrote {a.json}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("work", type=Path)
    ap.add_argument("--images", default="*")
    ap.add_argument("--tools", default="", help=", ".join(TOOLS))
    ap.add_argument("--recuva", default="", help="also run this Linux build of recuva, in the same container")
    ap.add_argument("--json", default="compare.json", help="the name of the results file in WORK")
    ap.add_argument("--limit", type=int, default=900, help="seconds before a tool is stopped")
    ap.add_argument("--inside", action="store_true", help=argparse.SUPPRESS)
    a = ap.parse_args()
    if a.inside:
        return inside(a)
    ours = ["-v", f"{Path(a.recuva).resolve()}:/recuva:ro"] if a.recuva else []
    done = subprocess.run(["docker", "run", "--rm", "--network", "none", "-v", f"{HERE.parent / 'tests' / 'images'}:/tests:ro", "-v", f"{HERE}:/bench:ro",
                           "-v", f"{a.work.resolve()}:/work", "-e", "PYTHONDONTWRITEBYTECODE=1", *ours, os.environ.get("RECUVA_BENCH", "recuva-bench"),
                           "python3", "/bench/compare.py", "/work", "--inside", "--images", a.images, "--tools", a.tools, "--json", a.json,
                           "--limit", str(a.limit), *(["--recuva", "yes"] if a.recuva else [])])
    sys.exit(done.returncode)


if __name__ == "__main__":
    main()
