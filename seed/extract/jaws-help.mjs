// Reads the keystroke tables of the JAWS help (JFW.chm) and writes seed/extracted/jaws-help.json.
// The build uses it as a second Freedom Scientific document to cross-check the key map.
//
// The help is a compiled CHM file. Windows can unpack it with its own help viewer (cmd):
//   hh.exe -decompile C:\temp\jawshelp "C:\ProgramData\Freedom Scientific\JAWS\2026\Locale\enu\Help\JFW.chm"
//   node seed\extract\jaws-help.mjs C:\temp\jawshelp
//
// Only key names are kept.
// Author: Demir Ajvazi
import {readFileSync, writeFileSync, readdirSync, statSync, mkdirSync} from 'node:fs'
import {dirname, join, relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {normalizeKeys} from './keys.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = process.argv[2]
if (!root) {
  console.error('Give the folder that hh.exe -decompile wrote as the first argument.')
  process.exit(1)
}
const version = process.argv[3] ?? '2026'

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : /\.html?$/i.test(n) ? [p] : []
  })

const text = (s) =>
  s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim()

function parseKeys(cell, prefix) {
  return cell
    .replace(/\(.*?\)/g, '')
    .replace(/\s+(twice quickly|on the numbers row)/gi, '')
    .split(/\s+or\s+/i)
    .map((k) =>
      k
        .replace(/,?\s*followed by\s+/gi, '&')
        .replace(/,?\s*and then\s+/gi, '&')
        .replace(/\bnum pad\b/gi, 'NumPad')
        .replace(/\bcaps lock\b/gi, 'CapsLock')
        .replace(/\bwindows key\b/gi, 'Windows')
        .replace(/\s*\+\s*/g, '+')
        .replace(/\barrow key in any direction\b/i, '')
        .trim(),
    )
    .filter((k) => k && !/\bany\b|\bthrough\b|\bwhere\b/i.test(k) && k.length < 60)
    .map((k) => normalizeKeys(prefix ? `${prefix}&${k}` : k))
}

const rows = []
for (const file of walk(root).filter((f) => /keystrokes/i.test(f))) {
  const html = readFileSync(file, 'latin1')
  const page = relative(root, file).replace(/\\/g, '/')
  const laptopPage = /laptop/i.test(page)
  // Layered keystroke pages say which layer a table belongs to just before it, for example
  // "Press and release INSERT+SPACEBAR, followed by P to activate the Picture Smart layer".
  const parts = html.split(/(<table[\s\S]*?<\/table>)/i)
  let layer = ''
  for (const part of parts) {
    if (!/^<table/i.test(part)) {
      const t = text(part)
      const m = t.match(/INSERT\+SPACEBAR\s*,?\s*(?:followed by\s+([A-Z0-9]+)\s+to activate)?/i)
      if (/layer/i.test(t) && m) layer = m[1] ? `Insert+Space&${m[1]}` : 'Insert+Space'
      continue
    }
    const trs = [...part.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => text(c[1])))
    for (const r of trs) {
      if (r.length < 2 || /^description$/i.test(r[0])) continue
      const [description, keyCell, laptopCell] = r
      const desktop = parseKeys(keyCell, layer)
      const laptop = laptopCell ? parseKeys(laptopCell, layer && layer.replace('Insert', 'CapsLock')) : []
      // Only the keys are kept; the help's own wording stays with Freedom Scientific.
      if (/^(back|next)/i.test(description)) continue
      if (laptopPage) rows.push({page, keys: [], laptopKeys: desktop})
      else if (desktop.length || laptop.length) rows.push({page, keys: desktop, laptopKeys: laptop})
    }
  }
}

mkdirSync(join(here, '..', 'extracted'), {recursive: true})
writeFileSync(join(here, '..', 'extracted', 'jaws-help.json'), JSON.stringify({product: 'JAWS', version, source: 'JFW.chm', rows}, null, 1) + '\n')
console.log(`JAWS help: ${rows.length} keystroke rows`)
