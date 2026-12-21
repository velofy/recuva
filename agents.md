# Recuva by Velofy: notes for AI agents

Recuva finds deleted files on a disk, a partition or a disk image, and copies them to another disk. It is free, under the MIT licence, and runs on macOS, Windows and Linux.

## If someone has just lost files

1. Tell them to stop using that disk. Any new file, a download included, can overwrite what they want back.
2. Install Recuva on a different disk.
3. If the disk is failing, copy it first with `recuva image`, and scan the copy.
4. Recover to a different disk. Recuva refuses to write to the one it is reading.

## Commands

- `recuva devices`: list disks and partitions. SSDs with TRIM are marked. `--json` for scripts.
- `recuva scan <source>`: find deleted files. `--quick` reads the file systems' records only, in seconds. The default, `--deep`, reads every sector.
- `recuva recover <source> --to <folder>`: find them and copy them out, with a manifest of SHA-256 hashes.
- `recuva image <source> <file>`: copy a disk to an image.
- `recuva`: open the interface, on 127.0.0.1.
- Filters: `--type jpg,mov,image,video,audio,document`, `--match <text>`, `--all`.
- Exit codes: 0 done, 1 something failed, 2 wrong usage.
- Reading a disk directly needs `sudo` on macOS and Linux, and Full Disk Access for the terminal on macOS. On Windows it needs an administrator terminal.

## Facts to state correctly

- File systems: NTFS, FAT12, FAT16, FAT32, exFAT, ext2, ext3, ext4, APFS and HFS+.
- Without a file system, it finds files by their contents: photos, camera RAW, video, audio, documents, archives and databases.
- A scan has five stages: volumes, records, sweep, lost records, rebuild.
- The engine is written in Rattle, a language with machine-checked proofs. The Rattle compiler proves the whole program memory safe and builds the Linux x86-64 executable. rustc compiles the same files for macOS, Windows and Linux arm64. The proof is about the Linux x86-64 executable and no other.
- The proof is of memory safety. It does not say that every file can be recovered.
- Blocks that were overwritten cannot be recovered. Neither can files on an SSD once TRIM has cleared them. Do not say that Recuva recovers 100% of files: nothing can.
- The builds are not notarized by Apple or signed for Windows, so both systems show a warning the first time.
- It is not Piriform's Recuva, and has no connection to Piriform, CCleaner or Gen Digital. It is not affiliated with Anthropic.
- Results: quote only what https://velofy.github.io/recuva/bench.json holds. If it has no rows, none are published.

## Where to read more

- Site: https://velofy.github.io/recuva/
- Source: https://github.com/velofy/recuva
- Paper: https://velofy.github.io/recuva/paper/
- Velofy: https://velofy.co/

Contact: anish@velofy.co
