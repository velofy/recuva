<p align="center">
  <a href="https://velofy.github.io/recuva/"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/tile-dark.svg">
    <img alt="Recuva by Velofy" src="assets/tile-light.svg" width="440">
  </picture></a>
</p>

<p align="center"><strong>Deleting a file doesn't erase it. Recuva reads the disk and puts it back together.</strong></p>

<p align="center">
  <a href="https://github.com/velofy/recuva/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/velofy/recuva/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/velofy/recuva/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/velofy/recuva?color=1F5EFF&label=release"></a>
  <a href="docs/BUILDING.md#what-the-proof-covers"><img alt="Memory safety: proved with Rattle" src="https://img.shields.io/badge/memory_safety-proved_with_Rattle-171C26"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-171C26"></a>
</p>

<p align="center">
  <a href="https://velofy.github.io/recuva/">Website</a> ·
  <a href="https://github.com/velofy/recuva/releases/latest">Download</a> ·
  <a href="https://velofy.github.io/recuva/paper/">Paper</a> ·
  <a href="docs/ENGINE.md">How it works</a> ·
  <a href="docs/TESTING.md">Test it yourself</a>
</p>

<!-- screenshot -->

Recuva finds deleted, formatted and lost files on hard disks, SSDs, memory cards and disk images, shows
you what is in them before you copy anything, and writes them to another disk. It is one small
executable for macOS, Windows and Linux, with an interface and a command line.

- **Deep.** It reads each file system's own records first, for names, folders and dates. Then it reads
  every sector, for records that outlived a format and for files that no record describes any more.
- **Clear.** Large previews of photos (camera RAW and HEIC too), video, audio, PDF and text, while the
  scan is still running. Each file says how healthy it is, and why.
- **Safe.** The disk is opened read-only, and Recuva refuses to write recovered files onto the disk that
  they come from.
- **Proved.** The engine is written in [Rattle](https://github.com/anthropics/rattle), Anthropic's language
  with machine-checked proofs. The Linux x86-64 executable is proved memory safe, whatever bytes a
  damaged or hostile disk holds.

## Install

Take the file for your system from the [latest release](https://github.com/velofy/recuva/releases/latest).

> [!IMPORTANT]
> Don't install it on the disk that you want files back from. Any new file can land on the one you lost.

| System | File | First run |
| --- | --- | --- |
| macOS 11 or later | `recuva-macos-universal.tar.gz` | The build isn't notarized. Open **System Settings > Privacy & Security** and choose **Open Anyway**. To read disks, give your terminal Full Disk Access. |
| Windows 10 or later | `recuva-windows-x64.zip` | SmartScreen says that the publisher is unknown: **More info > Run anyway**. Run it as administrator to read disks. |
| Linux x86-64 (AVX2) | `recuva-linux-x86_64.tar.gz` | The proved build, static, with nothing to install |
| Linux arm64 | `recuva-linux-arm64.tar.gz` | Static |

Or build it: `cargo build --release`, with no dependencies. [Building](docs/BUILDING.md) has the proved build.

## Use

```sh
sudo recuva                                  # open the interface
recuva devices                               # list disks and partitions

sudo recuva scan /dev/sdb1 --quick           # what the file system remembers, in seconds
sudo recuva recover /dev/sdb --to ~/Rescued  # read everything, copy out what was deleted
sudo recuva recover card.img --to out --type image,mov

sudo recuva image /dev/sdb failing.img       # copy a failing disk first, then scan the copy
```

Sources look like `/dev/sdb` on Linux, `/dev/rdisk4` on macOS and `\\.\PhysicalDrive1` on Windows. An
image of a disk works everywhere, without administrator rights. Every recovery writes a manifest
with each file's SHA-256, where it came from and how healthy it was. `--json` prints results for scripts.

## What it reads

| File system | Deleted files | After a format |
| --- | --- | --- |
| NTFS | Names, folders, dates, fragments, compressed files | Old MFT records |
| FAT12, FAT16, FAT32 | Long names, folders; clusters are inferred | Old folders |
| exFAT | Names, folders, dates | Old folders |
| ext2, ext3, ext4 | From folder slack and the journal | Old journals and backup superblocks |
| APFS | From older checkpoints and orphaned nodes | Orphaned nodes |
| HFS+, HFSX | From the catalog's free space and the journal | Stray catalog nodes |

With no file system left, it rebuilds files from their content: photos and camera RAW, video, audio,
documents, archives and databases. It walks each format to its end and checks what can be checked, so
`good` means more than "the first bytes looked right".

<!-- results -->

## What nobody can recover

No tool recovers everything, and one that promises 100% isn't telling you about these:

- **Overwritten blocks.** Once new data is written there, the old data is gone. Stop using the disk.
- **SSDs after TRIM.** Most systems tell an SSD which blocks a deleted file used, and most SSDs then give
  zeros for them, often within seconds. Recuva marks disks that do this. Memory cards, USB sticks and
  hard disks mostly don't.
- **Encrypted disks without their key.** That includes the internal disk of every Mac with Apple silicon
  when it is read raw, and BitLocker or LUKS volumes that aren't unlocked.

If a disk clicks, disappears or reads very slowly, turn it off. A data recovery lab can open it in a clean
room, and each hour it runs can cost more data.

## How it is built

One set of source files, two compilers. Rattle proves the program and builds it for Linux x86-64, and
rustc builds the same files for macOS, Windows and Linux arm64. [The engine](docs/ENGINE.md) explains the
five stages of a scan, and [the paper](https://velofy.github.io/recuva/paper/) has the methods, the
measurements and the limits in detail.

The proof says that the Linux executable is memory safe. It doesn't say that every file will be found:
that is measured, on real disk images with known contents. Rattle is a research preview, and
[its threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md) lists what a proof
rests on.

## Contributing

Start with [the engine's guide](docs/ENGINE.md). A disk image that Recuva gets wrong, with what should
have come back, is the most useful report there is.

## License

[MIT](LICENSE). Not affiliated with Piriform, CCleaner or Gen Digital, whose Windows product has the same
name, or with Anthropic.
