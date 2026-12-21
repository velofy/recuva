# Recuva landing page

The site of [Recuva by Velofy](https://github.com/velofy/recuva), at https://velofy.github.io/recuva/.
Static HTML, CSS and JavaScript: no build step, no dependencies, no cookies, no analytics.

## The idea

A disk is a ring of sectors, and a scan reads it back. `disk.js` holds one model of a disk with 420
sectors, 48 of which hold a photo in five pieces. The same model is drawn in the hero (delete, write
over, TRIM, scan), beside the five stages, and in the section on what can't be recovered. A scan only
copies sectors out of the model, as Recuva does with a real disk.

Cool greys carry the page. Cobalt means one thing: Recuva is reading this, or has found it.

## Files

- `index.html`, `style.css`, `app.js`: the page. It works without scripts, and with reduced motion.
- `disk.js`: the disk, on a canvas. Its colours are the `--disk-*` tokens.
- `tokens.css`: colours, type and measures, shared with the paper. The dark values are in two blocks: edit both.
- `paper/`: the paper's layout. A comment at the top of `paper/index.html` says how to fill it in.
- `bench.json`: measured results. See below.
- `assets/ui-light.webp`, `assets/ui-dark.webp`: screenshots of the interface. Taken from a card with generated photos.
- `assets/disk-still.webp`: the hero for visitors without scripts.
- `404.html`: brings its own styles, because it is served at any depth.
- `llms.txt`, `agents.md`, `robots.txt`, `sitemap.xml`: for agents and search engines.
- `BASE`, `tools/base.mjs`: the site's address.

## The address

Links are relative. The few tags that need the full address take it from `BASE`:

```sh
node tools/base.mjs https://recuva.velofy.co/   # move the site
node tools/base.mjs                             # check every file
```

## Measured results

The section is hidden until `bench.json` has a row. Each row is an object with the keys in `columns`;
`disk` is required. A field that is missing or `null` isn't shown, and neither is a column with no values.

```json
{ "disk": "", "fs": "", "event": "", "deleted": 0, "whole": 0, "part": 0, "size_gb": 0, "scan_s": 0, "read_mb_s": 0 }
```

`note`, `machine`, `version` and `date` are shown under the same rule. Add only numbers that were measured.

## Rules

- Every claim comes from Recuva's source or docs. The proof is about the Linux x86-64 executable and no other: say so wherever it is mentioned.
- Never suggest a connection to Piriform, CCleaner, Gen Digital or Anthropic.
- Keep it under 200 KB before images, and free of errors in axe.

## Credits

Type: Special Gothic, Commit Mono and Source Serif 4, under the SIL Open Font License (`fonts/OFL-*.txt`).
Photo: [rawpixel, CC0](https://www.rawpixel.com/image/5914842/image-background-public-domain-dog).

Serve it locally with `python3 -m http.server 4331 --bind 127.0.0.1`.
