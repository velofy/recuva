<p align="center">
  <a href="https://recuva.velofy.co/"><picture>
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
  <a href="https://recuva.velofy.co/">Website</a> ·
  <a href="https://github.com/velofy/recuva/releases/latest">Download</a> ·
  <a href="https://recuva.velofy.co/paper/">Paper</a> ·
  <a href="docs/ENGINE.md">How it works</a> ·
  <a href="docs/TESTING.md">Test it yourself</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/ui-dark.webp">
    <img alt="Recuva after a scan: recovered photos in a grid, filters on the left, and a large preview with its camera data on the right" src="docs/images/ui-light.webp" width="920">
  </picture>
</p>

Recuva finds deleted, formatted and lost files on hard disks, SSDs, memory cards and disk images, shows
you what is in them before you copy anything, and writes them to another disk. There is an
app for macOS, Windows, Linux and Android, and a command line for the first three.

- **Deep.** It reads each file system's own records first, for names, folders and dates. Then it reads
  every sector, for records that outlived a format and for files that no record describes any more.
- **Clear.** Large previews of photos, video, audio, PDF and text, while the scan is still running.
  Camera RAW files show the JPEG inside them. Each file says how healthy it is, and why.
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
| macOS 11 or later | `recuva-macos-app.zip`, or `recuva-macos-universal.tar.gz` for the command line | The build isn't notarized. Open **System Settings > Privacy & Security** and choose **Open Anyway**. To read disks, give Recuva or your terminal Full Disk Access. |
| Windows 10 or later | `recuva-windows-x64.zip` | Unpack it and open **Recuva App**. SmartScreen says that the publisher is unknown: **More info > Run anyway**. `recuva.exe` is the command line. |
| Ubuntu 22.04, Debian 12 or later, x86-64 (AVX2) | `recuva-linux-app-amd64.deb` | `sudo apt install ./recuva-linux-app-amd64.deb`. The app, around the proved engine |
| Any Linux, x86-64 (AVX2) | `recuva-linux-x86_64.tar.gz` | The proved engine alone, static, with nothing to install |
| Linux arm64 | `recuva-linux-arm64.tar.gz` | Static, command line and browser |
| Android 10 or later | `recuva-android.apk` | Allow your browser to install apps. It brings back what is in the phone's hidden trash, and scans disk images. Scanning a card or the phone itself needs root. |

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
documents, archives, databases and plain text. It walks each format to its end and checks what can be checked, so
`good` means more than "the first bytes looked right".

## How much comes back

Measured on 63 disk images with known contents: NTFS, FAT16, FAT32, exFAT, APFS, HFS+, ext2, ext3 and ext4, written by
Linux and macOS. A file counts only if its SHA-256 is that of the original, and only files whose bytes are all
still on the disk are counted, since nothing can bring back the others.

| What happened | Back, byte for byte | |
| --- | ---: | ---: |
| Files deleted | 1,298 of 1,331 | **97.5%** |
| Files deleted on a full, fragmented disk | 1,230 of 1,330 | **92.5%** |
| Files deleted, then new files written | 697 of 732 | **95.2%** |
| Volume formatted again | 2,853 of 2,995 | **95.3%** |
| Partition table wiped | 2,966 of 2,999 | **98.9%** |
| No file system left, files in one piece | 230 of 236 | **97.5%** |
| No file system left, files in two pieces | 168 of 236 | **71.2%** |
| No file system left, files in three pieces | 176 of 236 | **74.6%** |
| **All** | **9,618 of 10,095** | **95.3%** |

On the same images and by the same rule, PhotoRec 7.2 returned 64.9%. [The paper](https://recuva.velofy.co/paper/)
has every volume, seven more tools and what these numbers don't show: the images are synthetic, and none was written by
Windows or by a camera. [Testing](docs/TESTING.md) says how to repeat it.

A scan is as fast as the disk. The engine itself reads 14 GB/s from memory on an Apple M6, and found nothing
in 8 GB of random data, where there is nothing to find.

## What nobody can recover

No tool recovers everything, and one that promises 100% isn't telling you about these:

- **Overwritten blocks.** Once new data is written there, the old data is gone. Stop using the disk.
- **SSDs after TRIM.** Most systems tell an SSD which blocks a deleted file used, and most SSDs then give
  zeros for them, often within minutes. Recuva marks disks that do this. Memory cards, USB sticks and
  hard disks mostly don't.
- **A phone's own storage, mostly.** Android encrypts each file with a key that goes when the file does, and lets
  no app read the storage without root. Put a memory card into a computer instead.
- **Encrypted disks without their key.** That includes the internal disk of every Mac with Apple silicon
  when it is read raw, and BitLocker or LUKS volumes that aren't unlocked.

If a disk clicks, disappears or reads very slowly, turn it off. A data recovery lab can open it in a clean
room, and each hour it runs can cost more data.

## How it is built

One set of source files, two compilers. Rattle proves the program and builds it for Linux x86-64, and
rustc builds the same files for macOS, Windows and Linux arm64. [The engine](docs/ENGINE.md) explains the
five stages of a scan, and [the paper](https://recuva.velofy.co/paper/) has the methods, the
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

Made by [Velofy](https://velofy.co/). Co-founder: [Anish Kr Singh](https://anishfyi.com/).
