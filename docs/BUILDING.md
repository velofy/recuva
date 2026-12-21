# Building

## macOS and Windows, or Linux without Rattle

You need a stable Rust toolchain (1.90 or later). There are no dependencies.

```sh
cargo build --release
target/release/recuva help
cargo test
```

## Linux x86-64, with proofs

The released Linux executable comes from the Rattle compiler, and only if the proof that it is
memory safe checks.

```sh
tools/setup-rattle.sh     # once: 925 MB, checked against pinned digests
tools/rattle.sh prove     # about a minute; writes build/recuva-linux-x86_64
tools/rattle.sh check     # a few seconds; compiles without proofs
```

Rattle runs on x86-64 Linux with AVX2. On other systems `tools/rattle.sh` runs it in a container
with no network. It needs about 8 GB of memory for the container.

## What the proof covers

- **Memory safety of the whole Linux program**: no read or write outside an object, no use after free,
  no data race, whatever bytes the disk holds. The Rattle compiler checks this, down to the machine
  code. It covers a program that may still panic, which ends it.
- **The contracts in `src/kernel.rt`**: a read never passes the end of its volume, and a recovered file's
  bytes come only from its own runs.

It doesn't cover the macOS and Windows executables. rustc compiles those from the same files, so
they have Rust's own checks. It doesn't say that recovery finds every file: tests measure that (see
[TESTING.md](TESTING.md)). Rattle is a research preview with known holes, listed in its
[threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md).

## Layout

| Path | Contents |
| --- | --- |
| `src/*.rt` | The engine, the command line, the local server. Read by both compilers. |
| `src/ui/` | The interface: HTML, CSS and JavaScript, built into the executable. |
| `src/platform.rt` | Disks on Linux |
| `portable/` | Cargo's root, and disks on macOS and Windows, in Rust |
| `specs/`, `proofs/` | What the contracts mean, and how they are proved, in AnTT |
| `desktop/` | A small native window around the interface |
| `tests/images/` | Real disk images with known contents, and the scoring |
| `docs/ENGINE.md` | How the engine is put together, and the rules for changing it |
