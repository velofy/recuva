# Contributing

The most useful thing that you can send is **a disk that Recuva gets wrong**: a small image, or a way to make one,
and what should have come back. Never attach an image with private files in it.

For code, read [docs/ENGINE.md](docs/ENGINE.md) first. It has the rules for parsers of hostile disks, and for
writing code that both compilers accept. [docs/BUILDING.md](docs/BUILDING.md) has the two builds, and
[docs/TESTING.md](docs/TESTING.md) the disk images.

Before a pull request:

```sh
cargo test
tools/rattle.sh prove        # or `check`, if you can't run the proof
```

Keep each one to a single idea, with a test. Work from public format documentation and from your own disk images.
Don't copy or translate code from GPL projects or from closed products.
