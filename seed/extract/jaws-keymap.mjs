// Reads the JAWS default key map (Default.JKM) and script documentation (default.jsd) and writes
// seed/extracted/jaws.json: every keystroke JAWS assigns in the desktop and laptop layouts,
// grouped by the script it runs.
//
// The key map is the file JAWS itself loads, so it is the most exact source there is. Only key
// names, script names and JAWS display names are kept. Freedom Scientific's descriptions are not
// copied; Ultra Bridge descriptions are written in its own words in seed/catalog.mjs.
//
// Usage (cmd, JAWS 2026 default paths):
//   node seed\extract\jaws-keymap.mjs "C:\ProgramData\Freedom Scientific\JAWS\2026\Scripts\enu" 2026 "C:\ProgramData\Freedom Scientific\JAWS\2026\Locale\enu\Manuals\Keystrokes.txt"
//
// The optional Keystrokes.txt is the keystroke manual installed with JAWS. Its keys are written to
// seed/extracted/jaws-manual.json so the build can mark a command cross-checked when the key map
// and the manual agree.
//
// Author: Demir Ajvazi
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {normalizeKeys} from './keys.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const scriptsDir = process.argv[2]
if (!scriptsDir) {
  console.error('Give the JAWS Scripts\\enu folder as the first argument.')
  process.exit(1)
}
const version = process.argv[3] ?? '2026'

const read = (name) => readFileSync(join(scriptsDir, name), 'latin1').replace(/\r/g, '')

// ---------------------------------------------------------------- script documentation
const docs = new Map()
{
  let cur = null
  for (const line of read('default.jsd').split('\n')) {
    const head = line.match(/^:(script|function)\s+(\S+)/i)
    if (head) {
      cur = {kind: head[1].toLowerCase()}
      docs.set(head[2].toLowerCase(), cur)
      continue
    }
    const field = cur && line.match(/^:(\w+)\s*(.*)/)
    if (field && !(field[1].toLowerCase() in cur)) cur[field[1].toLowerCase()] = field[2].trim()
  }
}

// ---------------------------------------------------------------- key map sections
// [Common Keys] apply in both layouts. [Laptop Keys] override them in the laptop layout and
// [DESKTOP Keys] add to them in the desktop layout. Quick navigation and virtual keys work in
// the virtual cursor (browse mode). Braille display sections are skipped.
const SECTIONS = {
  'common keys': 'common',
  'desktop keys': 'desktop',
  'laptop keys': 'laptop',
  'quick navigation keys': 'quicknav',
  'virtual keys': 'virtual',
}

function parseJkm(text) {
  const out = []
  let section = null
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const sec = line.match(/^\[(.+)\]$/)
    if (sec) {
      section = SECTIONS[sec[1].toLowerCase()] ?? null
      continue
    }
    if (!section || !line || line.startsWith(';') || !line.includes('=')) continue
    const eq = line.indexOf('=')
    const key = line.slice(0, eq).trim()
    const script = line.slice(eq + 1).trim()
    if (/^braille|routing|wheel|navrow|whiz|touch/i.test(key) || !script) continue
    // Media keyboard aliases (MkLinksList=...), home row mode and mouse buttons are not keystrokes.
    if (/(^|[+&])(mk[a-z]+|homerow|mouse\w*click)($|[+&])/i.test(key)) continue
    out.push({section, key, script})
  }
  return out
}

// One raw JKM keystroke expanded to the layouts it is pressed in.
// JAWSKey is Insert in the desktop layout and CapsLock in the laptop layout.
function expand(entry) {
  const {section, key} = entry
  const results = []
  const usesJawsKey = /(^|\+|&)jawskey(\+|&|$)/i.test(key)
  const withKey = (k, jawsKey) => normalizeKeys(k.replace(/jawskey/gi, jawsKey))
  if (section === 'laptop') results.push({layout: 'laptop', keys: withKey(key, 'CapsLock')})
  else if (section === 'desktop') results.push({layout: 'desktop', keys: withKey(key, 'Insert')})
  else {
    const context = section === 'common' ? 'anywhere' : 'browse-mode'
    results.push({layout: 'desktop', keys: withKey(key, 'Insert'), context})
    // A common key that uses the numpad has no laptop equivalent by itself; the laptop
    // section provides one. Everything else also works in the laptop layout.
    if (!/numpad/i.test(key)) results.push({layout: 'laptop', keys: withKey(key, usesJawsKey ? 'CapsLock' : 'Insert'), context})
  }
  return results.map((r) => ({context: 'anywhere', ...r}))
}

function buildMap(text, file) {
  const entries = parseJkm(text)
  // Effective keymap per layout: later sections override earlier ones for the same keystroke.
  const effective = {desktop: new Map(), laptop: new Map()}
  const order = ['common', 'quicknav', 'virtual', 'desktop', 'laptop']
  for (const sec of order) {
    for (const e of entries.filter((x) => x.section === sec)) {
      for (const x of expand(e)) {
        const id = `${x.context}|${x.keys.toLowerCase()}`
        // An explicit laptop entry may reassign a key that the common section gave the laptop layout.
        effective[x.layout].set(id, {...x, script: e.script, section: e.section, raw: e.key, file})
      }
    }
  }
  return effective
}

const files = [
  {file: 'Default.JKM', app: 'default'},
  {file: 'Chrome.jkm', app: 'chrome'},
  {file: 'msedge.jkm', app: 'edge'},
  {file: 'firefox.jkm', app: 'firefox'},
]

const scripts = new Map()
for (const {file, app} of files) {
  let text
  try {
    text = read(file)
  } catch {
    console.warn(`Skipping ${file}: not found`)
    continue
  }
  const eff = buildMap(text, file)
  for (const layout of ['desktop', 'laptop']) {
    for (const x of eff[layout].values()) {
      const id = x.script.toLowerCase()
      const doc = docs.get(id) ?? {}
      if (!scripts.has(id)) {
        scripts.set(id, {
          script: x.script,
          displayName: doc.displayname ?? '',
          category: doc.category ?? '',
          bindings: [],
        })
      }
      const s = scripts.get(id)
      const b = {layout, keys: x.keys, context: x.context, app, section: x.section}
      if (!s.bindings.some((o) => o.layout === b.layout && o.keys === b.keys && o.context === b.context && o.app === b.app)) s.bindings.push(b)
    }
  }
}

const list = [...scripts.values()].sort((a, b) => a.script.localeCompare(b.script))
mkdirSync(join(here, '..', 'extracted'), {recursive: true})
writeFileSync(
  join(here, '..', 'extracted', 'jaws.json'),
  JSON.stringify({product: 'JAWS', version, extractedFrom: files.map((f) => f.file), scripts: list}, null, 1) + '\n',
)
console.log(`JAWS ${version}: ${list.length} scripts, ${list.reduce((n, s) => n + s.bindings.length, 0)} bindings`)

// ---------------------------------------------------------------- keystroke manual
function parseManualKeys(keystroke) {
  return keystroke
    .replace(/\(.*?\)/g, '')
    .replace(/\s+(twice quickly|on the numbers row)/gi, '')
    .replace(/\*/g, '')
    .split(/\s+or\s+|\s+and\s+(?=[A-Z]+\+)/)
    .map((k) =>
      k
        .replace(/,?\s*followed by\s+/gi, '&')
        .replace(/,?\s*and then\s+/gi, '&')
        .replace(/\bnum pad\b/gi, 'NumPad')
        .replace(/\bcaps lock\b/gi, 'CapsLock')
        .replace(/\s*\+\s*/g, '+')
        .trim(),
    )
    .filter((k) => k && !/\bwhere\b|\bthrough\b|arrow keys|number row|\s{2,}|^[a-z ]{25,}$/i.test(k))
    .map(normalizeKeys)
}

const manualPath = process.argv[4]
if (manualPath) {
  const raw = readFileSync(manualPath, 'latin1').replace(/\r\n?/g, '\n')
  const rows = []
  let heading = ''
  let prev = ''
  for (const line of raw.split('\n')) {
    if (!line.includes('\t')) {
      if (line.trim()) prev = line.trim()
      continue
    }
    const [description, keystroke, laptopKeystroke] = line.split('\t').map((x) => x.trim())
    if (!keystroke || /^keystroke|^desktop keystroke|^action$/i.test(keystroke) || /^description$/i.test(description)) {
      heading = prev
      continue
    }
    const keys = parseManualKeys(keystroke)
    const laptopKeys = laptopKeystroke ? parseManualKeys(laptopKeystroke) : []
    // Only the keys are kept; the manual's own wording stays with Freedom Scientific.
    if (keys.length || laptopKeys.length) rows.push({heading, keys, laptopKeys})
  }
  writeFileSync(join(here, '..', 'extracted', 'jaws-manual.json'), JSON.stringify({product: 'JAWS', version, source: 'Keystrokes.txt', rows}, null, 1) + '\n')
  console.log(`JAWS keystroke manual: ${rows.length} rows`)
}
