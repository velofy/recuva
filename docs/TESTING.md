# Testing on disk images

The unit tests run with `cargo test`. This page is about the other kind: real file systems with known
contents, a recovery, and a comparison of every byte.

## What counts as recovered

A file counts if the SHA-256 of what was written is the SHA-256 of the original. A file with one byte
too many doesn't count, and neither does half a photo. Other rules give other results: Gernot
([arXiv:2612.13225](https://arxiv.org/abs/2612.13225)) measured that the rule changes the order of the tools,
and asks that a comparison states its rule and gives precision and written volume beside recall. So the score has:

- **intact**: recall over the files that are gone but whose bytes are all still on the image
- **gone**: recall over all files that are gone. What new data destroyed is in here too.
- **name**, **path**: how many came back with their name, and with their folders
- **prec**: the share of the written files that is byte for byte a file from the disk
- **MB out**: the volume written
- **damaged**, **junk**: the files that lower the precision. Damaged ones begin like a real file or have
  its path. Junk matches nothing.

Files under 16 bytes aren't scored. A tool that writes out live files isn't blamed for it.

## Run it

You need Docker, Python 3.11 or later, and about 40 GB. On a Mac the APFS and HFS+ images are made too.

```sh
docker build -t recuva-bench tests/images
W=/path/outside/the/repository

python3 tests/images/build.py $W                          # the corpus and 63 images, about 10 minutes
python3 tests/images/check_harness.py $W                  # does the harness itself hold?
cargo build --release
python3 tests/images/score.py target/release/recuva $W    # quick and deep on every image
python3 bench/compare.py $W                               # the other tools
```

`--images 'ntfs-*,raw-*'` picks images in the last three. `score.py --keep` leaves the recovered files in
`$W/recovered`. `score.json` lists the intact files that were missed, and splits the result by kind of file and by
number of pieces.

`tests/images/smoke.sh RECUVA LEAST` does all of it on 13 small images, for CI on Linux.

## The images

The corpus has 253 files, 406 MB, all synthetic and the same on each run in the container. HEIC files come from
macOS where there is one. Each image has a manifest beside it with the fate of each file, whether
it is intact, and its `runs`: the offsets of its bytes on the image. If a file doesn't come back, compare
those with the runs that the engine found.

| Scenario | What happened |
| --- | --- |
| `deleted` | A third of the files and six whole folders were deleted. Nothing was written after that. |
| `fragmented` | The same, on a nearly full disk where the files were written into small holes. |
| `overwritten` | The same, and then new files were written until a third of the deleted ones lost bytes. |
| `formatted` | The volume was formatted again in the quick way, with the same file system. |
| `wiped` | The partition table is zeros. The live files count as lost too. |
| `raw-whole`, `raw-two-pieces`, `raw-three-pieces` | No file system. The files lie at multiples of 4 KB. |

They exist for ext2, ext3, ext4, NTFS (`ntfs` by ntfs-3g, `ntfs3` by the kernel), FAT16, FAT32 and exFAT, written
by Linux, and APFS, HFS+, FAT32 and exFAT, written by macOS (`mac-` for the last two). The macOS images have a
GPT. The Linux ones are bare volumes, except `wiped`, which had an MBR or, for ext, a GPT.

Limits to know:

- Formatting is done without a discard. An SSD with TRIM would have nothing left.
- Space that was never used is zeros, and the image files are sparse. So MB/s is higher than on a full disk.
- Linux and macOS wrote these, not Windows. Windows can leave other traces, for example in FAT32 start clusters.
- The pieces in the raw images are in order. Real files sometimes have a later piece at a lower offset.

## The other tools

`compare.py` runs the versions that Ubuntu 26.04 packages, in the container, each on a fresh copy of the image in the
page cache. `compare.json` records the versions. The settings, with reasons, are in the functions of `compare.py`:
PhotoRec searches only free space where it can tell which that is, TestDisk first looks for the lost
volume where the table is gone, and Scalpel uses the packaged patterns for the formats in the corpus. TestDisk
has no command for undelete, so a script presses its keys, and its time includes about half a second of waiting.
