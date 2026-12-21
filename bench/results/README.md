# Results

The scores behind the README and the paper, measured on 21 December 2026.

- `recuva-0.1.0.json`: Recuva on all 63 images, quick and deep, from `tests/images/score.py`. `missed` lists the intact
  files that didn't come back.
- `other-tools.json`: the other tools on the same images, from `bench/compare.py`. It joins three runs, and for the
  first 50 images it has only recall, precision and the volume written.

[docs/TESTING.md](../../docs/TESTING.md) says what the columns mean and how to repeat this.
