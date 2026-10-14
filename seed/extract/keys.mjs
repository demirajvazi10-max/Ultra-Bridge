// One spelling for every key, so commands from JAWS and NVDA can be compared with ==.
//
// Rules (also given to the agent in web/lib/prompt.ts):
// - Modifiers come first, in this order: Insert, CapsLock or NVDA; then Ctrl, Alt, Shift, Windows.
// - Words are capitalised and spaced: Down Arrow, Page Up, Numpad 5, Numpad Plus, Left Bracket.
// - Letters are upper case and F keys are F1 to F12.
// - A layered command is written as steps joined by ", then ": Insert+Space, then P, then C.
//
// Author: Demir Ajvazi

const NAMES = {
  control: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', insert: 'Insert', capslock: 'CapsLock',
  nvda: 'NVDA', windows: 'Windows', windowskey: 'Windows', applicationskey: 'Applications', leftwindows: 'Windows', rightwindows: 'Windows', win: 'Windows',
  applications: 'Applications', apps: 'Applications', contextmenu: 'Applications',
  uparrow: 'Up Arrow', downarrow: 'Down Arrow', leftarrow: 'Left Arrow', rightarrow: 'Right Arrow',
  pageup: 'Page Up', pagedown: 'Page Down', home: 'Home', end: 'End',
  space: 'Space', spacebar: 'Space', enter: 'Enter', return: 'Enter', escape: 'Escape', esc: 'Escape',
  tab: 'Tab', backspace: 'Backspace', delete: 'Delete', del: 'Delete',
  semicolon: 'Semicolon', ';': 'Semicolon', comma: 'Comma', ',': 'Comma', period: 'Period', '.': 'Period',
  slash: 'Slash', '/': 'Slash', backslash: 'Backslash', '\\': 'Backslash',
  leftbracket: 'Left Bracket', '[': 'Left Bracket', rightbracket: 'Right Bracket', ']': 'Right Bracket',
  apostrophe: 'Apostrophe', "'": 'Apostrophe', graveaccent: 'Grave Accent', grave: 'Grave Accent', '`': 'Grave Accent',
  dash: 'Dash', minus: 'Dash', '-': 'Dash', equals: 'Equals', '=': 'Equals',
  questionmark: 'Question Mark', '?': 'Question Mark', printscreen: 'Print Screen', scrolllock: 'Scroll Lock',
  pause: 'Pause', break: 'Pause', numlock: 'Num Lock',
}

const MOD_ORDER = ['Insert', 'CapsLock', 'NVDA', 'Ctrl', 'Alt', 'Shift', 'Windows']

function keyName(token) {
  // JAWS key maps write the dedicated arrow and navigation keys as ExtendedDownArrow and so on.
  // For a person they are the same key name.
  const t = token.trim().replace(/^extended(?=[a-z])/i, '')
  const low = t.toLowerCase().replace(/\s+/g, '')
  if (NAMES[low]) return NAMES[low]
  const np = low.match(/^(?:numpad|num pad)(.+)$/) ?? low.match(/^numpad(.*)$/)
  if (np) {
    const rest = np[1]
    const map = {
      plus: 'Plus', minus: 'Minus', star: 'Star', multiply: 'Star', slash: 'Slash', divide: 'Slash',
      enter: 'Enter', delete: 'Delete', del: 'Delete', insert: 'Insert', period: 'Period', decimal: 'Delete',
    }
    return `Numpad ${map[rest] ?? rest.toUpperCase()}`
  }
  if (/^f\d{1,2}$/.test(low)) return low.toUpperCase()
  if (/^[a-z0-9]$/.test(low)) return low.toUpperCase()
  // Already spaced words such as "Down Arrow" or "Numpad 5".
  return t.replace(/\b\w/g, (c) => c.toUpperCase())
}

// "Control+JAWSKey+f7" -> "Insert+Ctrl+F7" (after the caller replaced JAWSKey)
export function normalizeStep(step) {
  const s = step.replace(/\*+$/, '').trim()
  if (!s) return ''
  // Split on + but keep a literal plus key ("Numpad Plus" is written as a word, a bare "+" key is "Plus").
  const parts = s.split('+').map((p) => p.trim())
  const tokens = []
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === '' && i === parts.length - 1) tokens.push('Plus')
    else if (parts[i] !== '') tokens.push(keyName(parts[i]))
  }
  // Shift+Slash is the question mark key, which is how people and the JAWS help say it.
  if (tokens.length === 2 && tokens.includes('Shift') && tokens.includes('Slash')) return 'Question Mark'
  const mods = tokens.filter((t) => MOD_ORDER.includes(t))
  const rest = tokens.filter((t) => !MOD_ORDER.includes(t))
  // A modifier pressed alone (Ctrl to stop speech, Insert for the JAWS key) stays as the key.
  if (rest.length === 0) return mods.join('+')
  const sorted = [...new Set(mods)].sort((a, b) => MOD_ORDER.indexOf(a) - MOD_ORDER.indexOf(b))
  return [...sorted, ...rest].join('+')
}

// JAWS layered keystrokes use & between steps in key maps.
export function normalizeKeys(keys) {
  return keys
    .split(/&|,\s*then\s+/i)
    .map(normalizeStep)
    .filter(Boolean)
    .join(', then ')
}
