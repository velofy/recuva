The first release of Recuva by Velofy: deep file recovery for macOS, Windows and Linux, with an interface and a
command line.

- Recovers deleted, formatted and lost files from NTFS, FAT12/16/32, exFAT, ext2/3/4, APFS and HFS+, with their
  names, folders and dates where those survive
- Rebuilds photos, camera RAW, video, audio, documents, archives, databases and text with no record left, also
  many that lie in pieces
- Large previews before you copy anything, and a health grade with its reason for each file
- Opens disks read-only, and refuses to write to the disk that it recovers from
- The Linux x86-64 file is proved memory safe by the Rattle compiler
- Returned 95.3% of the files that were still intact on 63 test images, byte for byte

**Which file?** `recuva-macos-app.zip` for a Mac (or `recuva-macos-universal.tar.gz`, the command line alone), `recuva-windows-x64.zip` for Windows, `recuva-linux-x86_64.tar.gz`
or `recuva-linux-arm64.tar.gz` for Linux. Check it against `SHA256SUMS`.

The macOS and Windows files aren't signed yet, so the system warns on the first start. The README says how to
open them. Don't install Recuva on the disk that you want files back from.

It has been tested on disk images, and not yet on many physical disks. If a file matters, copy the disk to an image
first (`recuva image`) and scan that. It can't bring back overwritten blocks, or what an SSD dropped after TRIM.
