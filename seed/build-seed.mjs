// Builds seed.ndjson for Sanity from three inputs and checks every reference:
//   data.mjs              hand-curated actions, commands, concepts, differences and guides
//   catalog.mjs           which official JAWS script and NVDA command perform each action
//   extracted/*.json      keys taken from the JAWS key map, the JAWS keystroke manual and the
//                         NVDA Commands Quick Reference (see seed/extract)
//
// How a command's verification is decided:
//   - Keys from the JAWS key map or the NVDA Quick Reference are first-party.
//   - JAWS keys that the JAWS keystroke manual also lists, or keys that a hand-curated entry with
//     its own sources also gives, are cross-checked.
//   - A hand-curated entry the author tested on a real system stays tested-by-author when the
//     official keys agree with it.
//   - When the official keys disagree with an older hand-curated entry, the official keys win and
//     the note says what the older source claimed.
//
// Author: Demir Ajvazi
import {writeFileSync, readFileSync, mkdirSync, existsSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {screenReaders, sources, actions as curated, concepts, differences, guides, VERIFICATION} from './data.mjs'
import {catalog} from './catalog.mjs'
import {normalizeKeys} from './extract/keys.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const readJson = (name) => (existsSync(join(here, 'extracted', name)) ? JSON.parse(readFileSync(join(here, 'extracted', name), 'utf8')) : null)
const jawsMap = readJson('jaws.json')
const jawsManual = readJson('jaws-manual.json')
const jawsHelp = readJson('jaws-help.json')
const nvdaRef = readJson('nvda.json')

const docs = []
const ids = new Set()
const errors = []
const warnings = []

const ref = (type, id) => ({_type: 'reference', _ref: `${type}-${id}`})
let keyCounter = 0
const key = () => `k${(++keyCounter).toString(36)}`
const slug = (id) => ({_type: 'slug', current: id})
const uniq = (xs) => [...new Set(xs.filter(Boolean))]

function add(doc) {
  if (ids.has(doc._id)) errors.push(`Duplicate _id ${doc._id}`)
  ids.add(doc._id)
  docs.push(doc)
}

// ---------------------------------------------------------------- key spelling
const KNOWN = /^(Insert|CapsLock|NVDA|Ctrl|Alt|Shift|Windows|Applications|Up Arrow|Down Arrow|Left Arrow|Right Arrow|Page Up|Page Down|Home|End|Space|Enter|Escape|Tab|Backspace|Delete|Semicolon|Comma|Period|Slash|Backslash|Left Bracket|Right Bracket|Apostrophe|Grave Accent|Dash|Equals|Question Mark|Print Screen|Scroll Lock|Numpad \w+|F\d{1,2}|[A-Z0-9])$/
// Hand-written keys are respelled the same way as extracted keys, unless they contain words that
// are not key names ("1 to 6", "NVDA+F7, then Alt+B (Buttons view)").
function respell(keys) {
  const out = normalizeKeys(keys)
  const plain = out.split(', then ').every((step) => step.split('+').every((t) => KNOWN.test(t)))
  return plain ? out : keys
}

// ---------------------------------------------------------------- official JAWS keys
const jawsScripts = new Map((jawsMap?.scripts ?? []).map((s) => [s.script.toLowerCase(), s]))
// Freedom Scientific documents that list keys: the keystroke manual (Keystrokes.txt) and the
// keystroke tables of the JAWS help. A key the key map assigns and a document also lists is
// cross-checked.
const docKeys = {desktop: new Map(), laptop: new Map()}
const addDoc = (layout, k, src) => {
  if (!docKeys[layout].has(k)) docKeys[layout].set(k, new Set())
  docKeys[layout].get(k).add(src)
}
for (const [doc, src] of [[jawsManual, 'fs-keystrokes'], [jawsHelp, 'jaws-help']]) {
  for (const r of doc?.rows ?? []) {
    r.keys.forEach((k) => addDoc('desktop', k, src))
    r.laptopKeys.forEach((k) => addDoc('laptop', k, src))
  }
}
// Sources that document a key for a layout. In the laptop layout a desktop document counts only
// for keys without Insert, because the laptop layout uses CapsLock instead.
function docSources(layout, k) {
  const out = new Set(docKeys[layout].get(k) ?? [])
  if (layout === 'laptop' && !/^Insert\b/.test(k)) for (const s of docKeys.desktop.get(k) ?? []) out.add(s)
  return [...out]
}
const inManual = (layout, k) => docSources(layout, k).length > 0

function jawsScript(name, where) {
  const s = jawsScripts.get(name.toLowerCase())
  if (!s) errors.push(`${where}: JAWS script ${name} is not in extracted/jaws.json`)
  return s
}

// Pick the key people should learn first for one layout.
function pickJaws(script, layout, prefer) {
  const all = script.bindings.filter((b) => b.layout === layout)
  const defaults = all.filter((b) => b.app === 'default')
  const pool = defaults.length ? defaults : all
  if (!pool.length) return null
  const score = (b) =>
    (prefer && b.keys === prefer ? -1000 : 0) +
    (inManual(layout, b.keys) ? -100 : 0) +
    (b.keys.includes(', then') ? 20 : 0) +
    (b.context === 'anywhere' ? 0 : 5) +
    (layout === 'laptop' && /^Insert\b/.test(b.keys) ? 30 : 0) +
    (layout === 'laptop' && b.section === 'laptop' ? -3 : 0) +
    b.keys.length / 100
  const best = [...pool].sort((a, b) => score(a) - score(b))[0]
  const others = uniq(all.map((b) => b.keys)).filter((k) => k !== best.keys)
  // In the laptop layout, Insert+X duplicates of CapsLock+X are noise.
  const alts = layout === 'laptop' ? others.filter((k) => !(k.startsWith('Insert') && others.concat(best.keys).includes(k.replace(/^Insert/, 'CapsLock')))) : others
  return {keys: best.keys, context: best.context, apps: uniq(pool.map((b) => b.app)), alts}
}

function officialJaws(entry) {
  const where = `catalog ${entry.id}`
  const main = jawsScript(entry.jaws, where)
  if (!main) return []
  const prev = entry.jawsPrev ? jawsScript(entry.jawsPrev, where) : null
  const extra = (entry.jawsAlt ?? []).map((n) => jawsScript(n, where)).filter(Boolean)
  const per = {}
  for (const layout of ['desktop', 'laptop']) {
    const p = pickJaws(main, layout, entry.jawsPrefer?.[layout])
    if (!p) continue
    const pv = prev ? pickJaws(prev, layout) : null
    const extraKeys = extra.flatMap((s) => {
      const x = pickJaws(s, layout)
      return x ? [x.keys, ...x.alts.filter((k) => !k.includes(', then T, then'))] : []
    })
    per[layout] = {...p, prevKeys: pv?.keys ?? null, alts: uniq([...p.alts, pv?.keys, ...(pv?.alts ?? []), ...extraKeys]).filter((k) => k !== p.keys)}
  }
  const out = []
  const d = per.desktop
  const l = per.laptop
  const build = (layout, x) => {
    const documented = layout === 'both' ? uniq([...docSources('desktop', x.keys), ...docSources('laptop', x.keys)]) : docSources(layout, x.keys)
    const prevNote = x.prevKeys ? `${x.prevKeys} ${entry.prevLabel ?? 'for previous'}.` : ''
    const appNote = x.apps.every((a) => a !== 'default') ? 'Defined in the JAWS key maps for Chrome, Edge and Firefox.' : ''
    return {
      layout,
      keys: x.keys,
      context: entry.context ?? x.context,
      alternateKeys: x.alts,
      officialName: main.displayName || main.script,
      autoNote: [prevNote, appNote].filter(Boolean).join(' '),
      sources: ['jaws-keymap', ...documented],
    }
  }
  if (d && l && d.keys === l.keys) out.push(build('both', {...d, alts: uniq([...d.alts, ...l.alts])}))
  else {
    if (d) out.push(build('desktop', d))
    if (l) out.push(build('laptop', l))
  }
  return out
}

// ---------------------------------------------------------------- official NVDA keys
const nvdaById = new Map((nvdaRef?.commands ?? []).map((c) => [c.id, c]))
function nvdaCommand(id, where) {
  const c = nvdaById.get(id)
  if (!c) errors.push(`${where}: NVDA command ${id} is not in extracted/nvda.json`)
  return c
}

function officialNvda(entry) {
  const where = `catalog ${entry.id}`
  const c = nvdaCommand(entry.nvda, where)
  if (!c) return []
  const prev = entry.nvdaPrev ? nvdaCommand(entry.nvdaPrev, where) : null
  const extra = (entry.nvdaAlt ?? []).map((n) => nvdaCommand(n, where)).filter(Boolean)
  const context = entry.context ?? (/^Browse Mode/.test(c.section) ? 'browse-mode' : 'anywhere')
  const mk = (layout, keys, alts, prevKeys) => ({
    layout,
    keys,
    context,
    alternateKeys: uniq([...alts, prevKeys, ...extra.flatMap((x) => (layout === 'laptop' ? x.laptop : x.desktop))]).filter((k) => k !== keys),
    officialName: c.name.replace(/^"|"$/g, ''),
    officialNameSr: c.name_sr ?? '',
    autoNote: prevKeys ? `${prevKeys} ${entry.prevLabel ?? 'for previous'}.` : '',
    sources: ['nvda-key-commands'],
  })
  const d = c.desktop[0]
  const l = c.laptop[0]
  if (!d && !l) return []
  if (!c.separateLayouts || d === l) return [mk('both', d ?? l, [...c.desktop.slice(1), ...c.laptop.slice(1)], prev?.desktop[0])]
  const out = []
  if (d) out.push(mk('desktop', d, c.desktop.slice(1), prev?.desktop[0]))
  if (l) out.push(mk('laptop', l, c.laptop.slice(1), prev?.laptop[0]))
  return out
}

// ---------------------------------------------------------------- merge catalog into actions
const catalogById = new Map()
for (const e of catalog) catalogById.set(e.id, {...(catalogById.get(e.id) ?? {}), ...e})

const actionList = curated.map((a) => ({...a}))
const actionById = new Map(actionList.map((a) => [a.id, a]))
for (const [id, e] of catalogById) {
  if (actionById.has(id)) continue
  if (!e.title || !e.cat || !e.desc) {
    errors.push(`catalog ${id}: new actions need title, cat and desc`)
    continue
  }
  const a = {id, title: e.title, category: e.cat, description: e.desc, phrases: e.phrases ?? [], jaws: [], nvda: []}
  actionList.push(a)
  actionById.set(id, a)
}

const sourceTitle = Object.fromEntries(sources.map((s) => [s.id, s.title]))
// Which JAWS script owns a key, to explain a disagreement with an older source.
const jawsKeyOwner = new Map()
for (const s of jawsMap?.scripts ?? [])
  for (const b of s.bindings) if (b.app === 'default' && !jawsKeyOwner.has(b.keys)) jawsKeyOwner.set(b.keys, s.displayName || s.script)

// Turn a reader's hand-written tuples plus official commands into final command records.
function mergeReader(action, reader, entry) {
  const manual = (action[reader] ?? []).map(([layout, keys, ver, srcs, note = '', context = 'anywhere']) => ({
    layout, keys: respell(keys), ver, srcs, note, context,
  }))
  const official = entry ? (reader === 'jaws' ? (entry.jaws ? officialJaws(entry) : []) : entry.nvda ? officialNvda(entry) : []) : []
  const extraNote = entry ? (reader === 'jaws' ? entry.jawsNote : entry.nvdaNote) : ''
  const result = []
  const usedManual = new Set()

  for (const o of official) {
    // A hand-written "both" entry is compared with the desktop key, as that is what it usually meant.
    const candidates = manual.filter((m, i) => !usedManual.has(i) && (m.layout === o.layout || m.layout === 'both' || o.layout === 'both'))
    const same = candidates.find((m) => m.keys === o.keys)
    let verification
    let srcs = [...o.sources]
    let note = ''
    if (same) {
      usedManual.add(manual.indexOf(same))
      srcs = uniq([...srcs, ...same.srcs])
      verification = same.ver === 'V' ? 'tested-by-author' : srcs.length > 1 ? 'cross-checked' : 'first-party'
      note = same.note
    } else {
      verification = srcs.length > 1 ? 'cross-checked' : 'first-party'
      const conflict = candidates.find((m) => m.layout === o.layout || (m.layout === 'both' && o.layout !== 'laptop'))
      if (conflict) {
        usedManual.add(manual.indexOf(conflict))
        const who = conflict.srcs.length ? conflict.srcs.map((s) => sourceTitle[s]).join(', ') : 'an earlier hand-written entry'
        const owner = reader === 'jaws' ? jawsKeyOwner.get(conflict.keys) : null
        note = `Earlier data listed ${conflict.keys} (${who}).` + (owner ? ` In the JAWS 2026 key map ${conflict.keys} runs "${owner}".` : '')
        if (!o.alternateKeys.includes(conflict.keys) && !owner && respell(conflict.keys) === normalizeKeys(conflict.keys) && /\+|^[A-Z0-9]$/.test(conflict.keys)) o.alternateKeys.push(conflict.keys)
        warnings.push(`${action.id}/${reader}/${o.layout}: official ${o.keys} replaces ${conflict.keys}`)
      }
    }
    result.push({
      layout: o.layout,
      keys: o.keys,
      verification,
      sources: srcs,
      note: uniq([note, extraNote, o.autoNote]).join(' ').trim(),
      context: o.context,
      alternateKeys: o.alternateKeys,
      officialName: o.officialName,
      officialNameSr: o.officialNameSr ?? '',
    })
  }
  // Hand-written entries that no official key covers stay as they are.
  manual.forEach((m, i) => {
    if (usedManual.has(i)) return
    if (result.some((r) => r.layout === m.layout || r.layout === 'both' || (m.layout === 'both' && result.length))) {
      warnings.push(`${action.id}/${reader}: hand-written ${m.layout} ${m.keys} dropped, official keys cover that layout`)
      return
    }
    result.push({
      layout: m.layout, keys: m.keys, verification: VERIFICATION[m.ver], sources: m.srcs,
      note: uniq([m.note, extraNote]).join(' ').trim(), context: m.context, alternateKeys: [], officialName: '', officialNameSr: '',
      handWritten: m,
    })
  })
  return result
}

// ---------------------------------------------------------------- documents
const readerIds = new Set(screenReaders.map((r) => r.id))
const sourceIds = new Set(sources.map((s) => s.id))
const actionIds = new Set(actionList.map((a) => a.id))
const conceptIds = new Set(concepts.map((c) => c.id))
const readerName = Object.fromEntries(screenReaders.map((r) => [r.id, r.name]))
const LAYOUTS = new Set(['desktop', 'laptop', 'both'])
// Must match CATEGORIES in studio/schemaTypes/action.ts.
const CATEGORIES = new Set(['reading', 'speech', 'audio', 'browse-navigation', 'element-lists', 'forms-and-modes', 'tables', 'search', 'system', 'settings-and-tools', 'cursors-and-review', 'selection-and-clipboard', 'mouse', 'ocr-and-images', 'vision', 'notifications', 'math'])

for (const r of screenReaders) {
  add({_id: `screenReader-${r.id}`, _type: 'screenReader', name: r.name, slug: slug(r.id), vendor: r.vendor, licence: r.licence, modifierKeys: r.modifierKeys, homepage: r.homepage})
}
for (const s of sources) {
  add({_id: `source-${s.id}`, _type: 'source', title: s.title, publisher: s.publisher, firstParty: s.firstParty, url: s.url})
}

const stats = {actions: 0, commands: 0, byVerification: {}, byReader: {}}
for (const a of actionList) {
  const entry = catalogById.get(a.id)
  if (!CATEGORIES.has(a.category)) errors.push(`${a.id}: category ${a.category} is not in the schema`)
  const phrasesSr = []
  const commands = {}
  for (const reader of ['jaws', 'nvda']) {
    commands[reader] = mergeReader(a, reader, entry)
    for (const c of commands[reader]) if (c.officialNameSr) phrasesSr.push(c.officialNameSr.toLowerCase())
  }
  // What to do in a screen reader that has no command for this action.
  const gaps = []
  for (const reader of ['jaws', 'nvda']) {
    const text = reader === 'jaws' ? entry?.jawsNote : entry?.nvdaNote
    if (!commands[reader].length && text) gaps.push({_key: key(), _type: 'gap', screenReader: ref('screenReader', reader), note: text})
  }
  add({
    _id: `action-${a.id}`,
    _type: 'action',
    title: a.title,
    slug: slug(a.id),
    category: a.category,
    description: a.description,
    gaps: gaps.length ? gaps : undefined,
    phrases: uniq([...(a.phrases ?? []), ...(entry?.phrases ?? []).filter(() => !a.phrases), ...phrasesSr]),
  })
  stats.actions++
  for (const reader of ['jaws', 'nvda']) {
    const seenLayouts = new Set()
    for (const c of commands[reader]) {
      if (!LAYOUTS.has(c.layout)) errors.push(`${a.id}/${reader}: bad layout ${c.layout}`)
      if (seenLayouts.has(c.layout)) errors.push(`${a.id}/${reader}: two commands for layout ${c.layout}`)
      seenLayouts.add(c.layout)
      if (!Object.values(VERIFICATION).includes(c.verification)) errors.push(`${a.id}/${reader}: bad verification ${c.verification}`)
      for (const sid of c.sources) if (!sourceIds.has(sid)) errors.push(`${a.id}/${reader}: unknown source ${sid}`)
      if (c.verification === 'recalled' && c.sources.length) errors.push(`${a.id}/${reader}: recalled command should not list sources`)
      if (!['recalled', 'tested-by-author'].includes(c.verification) && c.sources.length === 0) errors.push(`${a.id}/${reader}: command needs a source`)
      const layoutLabel = c.layout === 'both' ? 'both layouts' : `${c.layout} layout`
      add({
        _id: `command-${reader}-${a.id}-${c.layout}`,
        _type: 'command',
        label: `${readerName[reader]}: ${a.title} (${layoutLabel}): ${c.keys}`,
        screenReader: ref('screenReader', reader),
        action: ref('action', a.id),
        keys: c.keys,
        alternateKeys: c.alternateKeys,
        officialName: c.officialName || undefined,
        layout: c.layout,
        context: c.context,
        note: c.note,
        verification: c.verification,
        sources: c.sources.map((sid) => ({...ref('source', sid), _key: key()})),
      })
      stats.commands++
      stats.byVerification[c.verification] = (stats.byVerification[c.verification] ?? 0) + 1
      stats.byReader[reader] = (stats.byReader[reader] ?? 0) + 1
    }
  }
}

for (const c of concepts) {
  for (const [rid] of c.terms) if (!readerIds.has(rid)) errors.push(`concept ${c.id}: unknown reader ${rid}`)
  for (const aid of c.relatedActions) if (!actionIds.has(aid)) errors.push(`concept ${c.id}: unknown action ${aid}`)
  for (const sid of c.sources) if (!sourceIds.has(sid)) errors.push(`concept ${c.id}: unknown source ${sid}`)
  add({
    _id: `concept-${c.id}`,
    _type: 'concept',
    title: c.title,
    slug: slug(c.id),
    definition: c.definition,
    terms: c.terms.map(([rid, term, note]) => ({_key: key(), _type: 'term', screenReader: ref('screenReader', rid), term, note: note ?? ''})),
    relatedActions: c.relatedActions.map((aid) => ({...ref('action', aid), _key: key()})),
    sources: c.sources.map((sid) => ({...ref('source', sid), _key: key()})),
  })
}

for (const d of differences) {
  for (const rid of d.readers) if (!readerIds.has(rid)) errors.push(`difference ${d.id}: unknown reader ${rid}`)
  for (const aid of d.actions) if (!actionIds.has(aid)) errors.push(`difference ${d.id}: unknown action ${aid}`)
  add({
    _id: `difference-${d.id}`,
    _type: 'difference',
    title: d.title,
    slug: slug(d.id),
    severity: d.severity,
    summary: d.summary,
    workaround: d.workaround,
    readers: d.readers.map((rid) => ({...ref('screenReader', rid), _key: key()})),
    affectedActions: d.actions.map((aid) => ({...ref('action', aid), _key: key()})),
  })
}

mkdirSync(join(here, 'guides'), {recursive: true})
for (const g of guides) {
  for (const aid of g.relatedActions) if (!actionIds.has(aid)) errors.push(`guide ${g.id}: unknown action ${aid}`)
  for (const cid of g.relatedConcepts) if (!conceptIds.has(cid)) errors.push(`guide ${g.id}: unknown concept ${cid}`)
  add({
    _id: `guide-${g.id}`,
    _type: 'guide',
    title: g.title,
    slug: slug(g.id),
    audience: g.audience,
    summary: g.summary,
    body: g.body,
    relatedActions: g.relatedActions.map((aid) => ({...ref('action', aid), _key: key()})),
    relatedConcepts: g.relatedConcepts.map((cid) => ({...ref('concept', cid), _key: key()})),
  })
  writeFileSync(join(here, 'guides', `${g.id}.md`), g.body)
}

// Reference integrity: every _ref in every document must resolve.
for (const d of docs) {
  const walk = (v, path) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`))
    else if (v && typeof v === 'object') {
      if (v._type === 'reference' && !ids.has(v._ref)) errors.push(`${d._id}${path}: dangling ref ${v._ref}`)
      for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`)
    }
  }
  walk(d, '')
}

if (errors.length) {
  console.error(`FAILED with ${errors.length} error(s):\n` + errors.map((e) => ' - ' + e).join('\n'))
  process.exit(1)
}

// JSON.stringify drops undefined fields, so optional fields simply disappear.
writeFileSync(join(here, 'seed.ndjson'), docs.map((d) => JSON.stringify(d)).join('\n') + '\n')
writeFileSync(join(here, 'build-report.txt'), warnings.join('\n') + '\n')
const byType = docs.reduce((m, d) => ((m[d._type] = (m[d._type] ?? 0) + 1), m), {})
console.log('OK', JSON.stringify({total: docs.length, byType, stats}, null, 2))
if (warnings.length) console.log(`${warnings.length} notes about replaced or dropped hand-written keys: see seed/build-report.txt`)
