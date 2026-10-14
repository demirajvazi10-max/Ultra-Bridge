// Reads the NVDA Commands Quick Reference (documentation/<lang>/keyCommands.html, installed with NVDA)
// and writes seed/extracted/nvda.json (or nvda.<lang>.json): every command with its desktop and
// laptop keys and the section of the guide it belongs to.
//
// Usage (cmd, default install path):
//   node seed\extract\nvda-commands.mjs "C:\Program Files\NVDA\documentation\en\keyCommands.html"
//   node seed\extract\nvda-commands.mjs "C:\Program Files\NVDA\documentation\sr\keyCommands.html" sr
//   node seed\extract\nvda-commands.mjs "C:\Program Files\NVDA\documentation\en\keyCommands.html" en seed\extracted\nvda.sr.json
// The last form adds the Serbian name of each command to the English list (name_sr).
//
// Braille display sections are skipped: they depend on the hardware, not on NVDA itself.
// Author: Demir Ajvazi
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {normalizeKeys} from './keys.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const file = process.argv[2]
const lang = process.argv[3] ?? 'en'
if (!file) {
  console.error('Give the path to keyCommands.html as the first argument.')
  process.exit(1)
}
const html = readFileSync(file, 'utf8')

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '}
const text = (s) =>
  s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) =>
      e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITIES[e] ?? m),
    )
    .replace(/\s+/g, ' ')
    .trim()

const version = (text(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '').match(/NVDA\s+([\d.]+)/) ?? [])[1] ?? 'unknown'

// Walk headings, tables and list items in document order.
const tokens = [
  ...html.matchAll(/<(h[1-6])[^>]*>([\s\S]*?)<\/\1>|<table[^>]*>([\s\S]*?)<\/table>|<li[^>]*>([\s\S]*?)<\/li>|<p>([\s\S]*?)<\/p>/gi),
]
const path = []
const commands = []
let inLetterList = false
let anchor = 'top'
let position = 0
// The same document in another language keeps the heading ids, so anchor plus position
// identifies a command across translations.
const pos = () => `${anchor}#${++position}`

// Keys in the guide use words such as "NVDA+control+f", "numpad5" or "shift+upArrow".
// "or" separates alternatives. Gestures for touch screens and braille displays are skipped.
function splitKeys(cell) {
  if (!cell || /^(none|not assigned|n\/a|-)$/i.test(cell)) return []
  return cell
    .split(/\s+or\s+|\s*,\s*(?=NVDA\+|control\+|shift\+|alt\+|numpad)/i)
    .map((k) => k.replace(/\(.*?\)/g, '').trim())
    .filter((k) => k && !/flick|tap|swipe|routing|dot\d/i.test(k))
    .map((k) => normalizeKeys(k.replace(/\s*\+\s*/g, '+')))
}

for (const m of tokens) {
  if (m[1]) {
    const level = Number(m[1][1])
    path.length = Math.max(0, level - 1)
    path[level - 1] = text(m[2])
    anchor = m[0].match(/id="([^"]+)"/)?.[1] ?? anchor
    position = 0
    inLetterList = /single letter navigation/i.test(path[level - 1]) || (lang !== 'en' && /^\s*$/.test(''))
    continue
  }
  const section = path.slice(1).filter(Boolean).join(' > ')

  if (m[3] !== undefined) {
    const rows = [...m[3].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => text(c[1])))
    if (rows.length < 2) continue
    const head = rows[0].map((h) => h.toLowerCase())
    const col = (re) => head.findIndex((h) => re.test(h))
    const iName = 0
    const iDesk = col(/desktop/)
    const iLap = col(/laptop/)
    const iKey = iDesk === -1 ? col(/^key$|^keys$|^tast|^пречиц|kombinac|^taster/) : -1
    for (const r of rows.slice(1)) {
      const name = r[iName]
      const id = pos()
      if (!name) continue
      const desktop = splitKeys(iDesk >= 0 ? r[iDesk] : iKey >= 0 ? r[iKey] : r[1])
      const laptop = splitKeys(iLap >= 0 ? r[iLap] : iKey >= 0 ? r[iKey] : r[1])
      if (!desktop.length && !laptop.length) continue
      commands.push({id, name, section, desktop, laptop, separateLayouts: iLap >= 0})
    }
    continue
  }

  // A few commands are only given in a sentence: "To recognize the text ..., press NVDA+r."
  if (m[5] !== undefined) {
    const sentence = text(m[5])
    const id = pos()
    const mm = sentence.match(/^(.*?),?\s+(?:press|pressing|by pressing)\s+(NVDA\+[\w+\[\].]+?)\.?(?:\s|$)/i)
    if (mm && section) {
      const k = normalizeKeys(mm[2])
      const name = mm[1].replace(/^(To|While in [^,]+, you can)\s+/i, '').replace(/\s+/g, ' ').trim()
      commands.push({id, name: name[0].toUpperCase() + name.slice(1).replace(/"/g, ''), section, desktop: [k], laptop: [k], separateLayouts: false, prose: true})
    }
    continue
  }

  // Single letter navigation is a bulleted list such as "h: heading".
  if (m[4] !== undefined && inLetterList) {
    const item = text(m[4])
    const id = pos()
    const mm = item.match(/^(.+?)\s*:\s*(.+)$/)
    if (!mm) continue
    const [, key, what] = mm
    if (/^1 to \d$/i.test(key.trim())) {
      commands.push({id, name: `Next heading at level 1 to ${key.trim().slice(-1)}: ${what}`, section, desktop: [key.trim()], laptop: [key.trim()], separateLayouts: false, letter: true})
      continue
    }
    if (!/^[a-z0-9]$/i.test(key.trim())) continue
    const k = normalizeKeys(key.trim())
    commands.push({id, name: `Next ${what}`, section, desktop: [k], laptop: [k], separateLayouts: false, letter: true})
  }
}

// Hardware braille display sections are left out. Their headings are found by id, so this works
// for every language.
const brailleStart = html.search(/id="SupportedBrailleDisplays"/i)
const brailleIds = new Set()
if (brailleStart >= 0) {
  const rest = html.slice(brailleStart)
  const nextTop = rest.slice(10).search(/<h2[\s>]/i)
  const part = nextTop < 0 ? rest : rest.slice(0, nextTop + 10)
  for (const x of part.matchAll(/<h[1-6][^>]*id="([^"]+)"/gi)) brailleIds.add(x[1])
}
for (const id of ['BrailleReadingGestures', 'BrailleInputGestures']) brailleIds.add(id)
const kept = commands.filter((c) => !brailleIds.has(c.id.split('#')[0]))
commands.length = 0
commands.push(...kept)

// Names from a translated guide, matched by id.
if (process.argv[4]) {
  const other = JSON.parse(readFileSync(process.argv[4], 'utf8'))
  const byId = new Map(other.commands.map((c) => [c.id, c]))
  for (const c of commands) {
    const t = byId.get(c.id)
    if (t) c[`name_${other.language}`] = t.name
  }
}

mkdirSync(join(here, '..', 'extracted'), {recursive: true})
const out = join(here, '..', 'extracted', lang === 'en' ? 'nvda.json' : `nvda.${lang}.json`)
writeFileSync(out, JSON.stringify({product: 'NVDA', version, language: lang, commands}, null, 1) + '\n')
console.log(`NVDA ${version} (${lang}): ${commands.length} commands`)
