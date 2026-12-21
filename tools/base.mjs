// The site's address is in one place: the file BASE. Every page uses relative links, but a few
// tags and files need the full address (canonical, Open Graph, sitemap, robots, llms.txt, 404).
//
//   node tools/base.mjs https://recuva.velofy.co/    move the site to a new address
//   node tools/base.mjs                              check that every file uses the one in BASE
import { readFileSync, writeFileSync } from 'node:fs'
const at = f => new URL('../' + f, import.meta.url)
const files = ['index.html', 'paper/index.html', '404.html', 'sitemap.xml', 'robots.txt', 'llms.txt', 'agents.md', 'README.md']
const old = readFileSync(at('BASE'), 'utf8').trim(), next = process.argv[2]
if (next) {
  if (!/^https:\/\/[^\s"<>]+\/$/.test(next)) { console.error('Give a full https address that ends in a slash.'); process.exit(2) }
  for (const f of files) writeFileSync(at(f), readFileSync(at(f), 'utf8').replaceAll(old, next))
  writeFileSync(at('BASE'), next + '\n')
}
const base = next || old, missing = files.filter(f => !readFileSync(at(f), 'utf8').includes(base))
if (missing.length) { console.error(`These don't use ${base}: ${missing.join(', ')}`); process.exit(1) }
console.log(`${files.length} files use ${base}`)
