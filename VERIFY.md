# Hands-on verification checklist

Commands marked `V` (tested-by-author) were pressed on a real system by the author. The commands below are still open. Press them on a real system and note the result. Then change their code in `seed/data.mjs` from `'R'` or `'T'` to `'V'`, write a short "Tested by the author on <product>" note, and rebuild with `node seed/build-seed.mjs`.

Use input help first: Insert+1 in JAWS, NVDA+1 in NVDA. It tells you what a key does without doing it.

## Done (tested by the author)

JAWS: Insert+Tab, Insert+Page Down, Insert+1, Insert+F4, Insert+J, Insert+3, Insert+Z.
NVDA: N and M in browse mode, NVDA+F7 then Alt+B (Buttons) and Alt+D (Landmarks).

## Settled by the official files (October 2026)

- JAWS Insert+C is Read Word In Context (spell checker and Find and Replace). Reading the clipboard is Insert+Windows+X, confirmed by the key map, the keystroke manual and the help.
- JAWS Q, D, N, I, U and V, and NVDA Numpad 5, Numpad 2, U and V are now confirmed by the JAWS 2026 key map and the NVDA 2026.2 Quick Reference.

## Still open

- [ ] JAWS Shift during speech: the only third-party command left. Does Shift pause and resume speech in JAWS 2026?

## Worth a hands-on check (pairings chosen by judgment)

These keys are official, but whether the JAWS and NVDA commands really do the same job was decided by hand in `seed/catalog.mjs`:

- [ ] JAWS Insert+S (screen echo) and NVDA+5 (dynamic content changes).
- [ ] JAWS Alt+Delete (say active cursor) and NVDA+Numpad Delete (report caret location).
- [ ] JAWS Insert+Numpad Minus (route JAWS cursor to PC) and NVDA+Numpad Minus (navigator to focus).
- [ ] JAWS Insert+Space, then O, then C (OCR control) and NVDA+R (Windows OCR of the navigator object).
- [ ] JAWS Insert+Escape (refresh screen) and NVDA+F5 (refresh browse mode document).

Run `node seed/print-unverified.mjs` for the current list.
