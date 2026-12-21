# How the engine is put together

Recuva is one crate of `.rt` files under `src/`. Two compilers read them, unchanged:

- **Rattle** (`src/main.rt`) proves the program memory safe and builds the Linux x86-64 executable.
- **rustc** (`portable/main.rs`, through Cargo) builds the same files for macOS and Windows.

`src/kernel.rt` is the exception: it has contracts, which `portable/build.rs` erases for rustc.

## A scan

`scan.rt` runs five stages: volumes, records, sweep, lost records, rebuild. Each file system is a
module with four functions:

| Function | Called | Job |
| --- | --- | --- |
| `probe(src, base, len)` | per partition | Recognize the file system. Check enough fields that noise can't pass. |
| `scan(src, vol, sink)` | per volume | Report every live file (`Origin::Live`) and deleted file (`Origin::Deleted`) from its records. |
| `sniff(sector)` | per 512-byte sector | Recognize one structure. The first test has to be a byte or two. |
| `harvest(src, hints, vols, sink)` | once, after the sweep | Report files (`Origin::Lost`) that `scan` can't reach: after a format, from a journal, from orphaned nodes. |

Rules for all of them:

- **The disk is hostile.** Any field can be wrong. Check every length, count and offset against the
  volume before use. Bound every loop: chains and trees can be cyclic. Never allocate from a size that
  the disk gives without a cap. Read fields with `kernel::{le16, le32, ..}`, which give 0 past the end.
- **Offsets in `Run` are absolute** byte offsets on the source, not in the volume.
- **Live files matter too.** Their blocks protect the deleted files' grades, so report every live
  file with its complete runs, including streams such as NTFS alternate data and resource forks.
- **Leave `health` as `Unknown`** unless you know better than `scan::grade`, which compares the
  file's blocks with the live files' and its first bytes with its extension.
- **Don't guess silently.** If runs are inferred (a deleted FAT file has no chain), use what the
  volume says is free, and set `Health::Partial` if the guess can't be checked.
- Check `sink.stopped()` in long loops, and call `sink.progress` a few hundred times at most.
- Directories aren't reported. Files carry their folder in `path`, with `/` and no slash at the ends.
  A file whose folder is gone goes under `Lost folder <id>`.

Carving is in `carve.rt`: `detect` recognizes a file's start, `carve` walks its structure to find its
end and checks it, `agrees` says whether a head fits an extension.

## Writing for both compilers

The code is in Rattle's Rust dialect, which is ordinary Rust with these limits:

- No dependencies, `unsafe`, `asm!`, `core::arch`, `union`, `static mut`, `include_bytes!` or proc macros.
  `include_str!` works for files under `src/`.
- A `static` or `const` has to be a literal. It can't call a function, not even a `const fn` or
  `Mutex::new`.
- No `cfg` but `cfg(test)`. What differs between systems goes in the `platform` module, which has one
  file per system: `src/platform.rt`, `portable/macos.rs`, `portable/windows.rs`.
- `ghost`, `requires`, `ensures` and `gen` are keywords.
- `impl Trait for str` or `[T]`, tuple structs over `[T]`, and a few inference tricks fail. Write types on
  literals and closures when the compiler asks.
- `String::from_utf8_lossy(b).to_string()`, not `.into_owned()` chains on a `Cow<Path>`.
- Integer overflow **panics** in both builds of the dialect's code, and a panic ends the process. A damaged
  disk must never cause one. Use `saturating_add`, `checked_mul`, `wrapping_*` and `get` on
  anything that came from the disk.
- Keep functions under about 150 lines. Very long ones make slow proofs.

Check your work with:

```sh
cargo test                 # unit tests, natively
tools/rattle.sh check      # compile with Rattle, no proofs (2 s)
tools/rattle.sh prove      # prove memory safety and build at O3
```

If a proof fails on code that rustc accepts, simplify the function: split it, name the intermediate
values, avoid clever iterator chains. The compiler's message names the statement.

## Where the formats come from

Work only from public format documentation and from images that you make yourself. Don't copy or
translate code from GPL projects (TestDisk, PhotoRec, ntfs-3g, the Linux kernel, extundelete), or from
any closed product. This project is MIT.

## Commits

Each commit becomes one pull request, so keep each to one idea that builds and passes its tests:
one structure, one format, one fix, one test image. A subject of up to 70 characters in the
imperative ("Read NTFS attribute lists"), then a short body that says why and how it was checked.
No tool names, no co-author lines. No filler: every commit has to change something that matters.
