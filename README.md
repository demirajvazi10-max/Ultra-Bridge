# Ultra Bridge

Ultra Bridge helps screen reader users find, compare and translate keyboard commands between **JAWS** and **NVDA**. It is an agent that answers from a structured Sanity dataset through Sanity Context MCP, and it states how well each command has been verified.

Part of the Ultra suite of accessible software by Demir Ajvazi. Built for the DEV Sanity Challenge (Path One).

- Live demo: https://ultra-bridge-xm71.vercel.app/
- DEV post: https://dev.to/demirajvazi10max/ultra-bridge-translating-jaws-keyboard-commands-to-nvda-with-sanity-context-3ii

## Why structured content is required

Ask a plain text search "what is the NVDA equivalent of JAWS Insert+F7" and you will get a page that mentions both. Ask it "which keys exist in both screen readers but do different jobs" and it cannot answer at all.

Ultra Bridge models the problem instead of storing text:

- An **action** is a task such as "show a list of all links". It knows nothing about any screen reader.
- A **command** is the keys one screen reader uses for one action, in one keyboard layout, with a verification level and its sources.
- Equivalents are found through the shared action. Nothing is hard coded pair by pair.

That makes these questions answerable with one query each:

| Question | What the query does |
| --- | --- |
| What is the NVDA equivalent of JAWS Insert+F7? | Follows the command to its action and back to the NVDA command. |
| What does Insert+Space, then P, then C do? | Matches the layered key against keys and alternate keys, and returns what to do in NVDA, which has no key for it. |
| Which keys do different jobs in JAWS and NVDA? | Finds commands with the same keys but different actions. The data shows A, R, O, Q, S, D, W and K. |
| Which JAWS commands have no default NVDA equivalent? | Set difference over actions. |
| Which commands are not fully verified? | Filters on the verification field. |

The queries are in `web/lib/prompt.ts`. They were run against the real dataset before being written down.

## Keys come from the screen readers themselves

Keys are not typed by hand any more. Small scripts in `seed/extract` read the files that the screen readers install, and the build pairs the commands through a hand-written catalog of actions:

- **JAWS 2026 key map** (`Default.JKM` and the browser key maps, with `default.jsd` for command names). This is the file JAWS itself loads, so it is the most exact source there is.
- **JAWS 2026 keystroke manual** (`Keystrokes.txt`) and the **keystroke tables of the JAWS 2026 help** (`JFW.chm`). A JAWS key that the key map assigns and one of these documents also lists is marked cross-checked.
- **NVDA 2026.2 Commands Quick Reference** (`keyCommands.html`), in English, with the Serbian translation used for the Serbian names of commands.

`seed/catalog.mjs` says which JAWS script and which NVDA command perform the same action. The dataset now has 268 actions and 553 commands, including all the layered JAWS keystrokes (Picture Smart, Convenient OCR, volume, Face in View and the table layer), element lists, tables, review cursor and object navigation, mouse, OCR, settings and the NVDA magnifier.

Each command keeps the key to learn first in `keys`, and every other key that does the same thing, the key for the opposite direction and variants such as Shift for more detail in `alternateKeys`. Its `officialName` is the name the screen reader uses, so "Picture Smart" can be found by name. When a screen reader has no command for an action, the action's `gaps` say what to do there instead.

To refresh everything after a new JAWS or NVDA version, run this from the repository folder in cmd:

```
seed\extract\update-from-installed.cmd
```

`seed/build-report.txt` lists every hand-written key the official data replaced.

## Two Sanity Context modes

- **GROQ mode** serves the structured dataset: screen readers, sources, actions, commands, concepts, differences and guides.
- **Knowledge Base mode** serves prose: seven guides such as "Browse mode and focus mode for JAWS users". These are imported from `seed/guides/*.md`.

The agent connects to both, drops the duplicate `initial_context` tool, and inlines each initial context into its system prompt, as the Sanity documentation recommends. If the Knowledge Base is unavailable, the agent carries on with the structured data only.

## Trust is part of the data

Every command has a `verification` value:

- `tested-by-author`: the keys were pressed on a real system.
- `cross-checked`: two or more sources agree, for JAWS usually the key map plus the Freedom Scientific keystroke manual or help.
- `first-party`: the JAWS key map or the NVDA Quick Reference alone.
- `third-party`: one page from someone else, such as Deque University or Penn State.
- `recalled`: not confirmed in a fetched source. The agent is told to say so and to point to input help.

Sources are documents too, so every answer can cite titles and URLs. Where sources disagree, the disagreement is recorded on the command. For example, an older third-party page gave Insert+Ctrl+Semicolon for the JAWS regions list; the JAWS 2026 key map gives Insert+Ctrl+R, and the note on the command says so.

Today 297 commands are cross-checked, 244 first-party, 11 tested by the author and 1 third-party. None are recalled.

Run `node seed/print-unverified.mjs` to list everything that still needs a hands-on check. `VERIFY.md` is the checklist.

## Accessibility

The interface is built to work equally well with and without a screen reader.

- Skip link, one `h1`, section headings, and a heading for every question and answer, so H navigation works.
- One polite live region. The full answer is announced once, when it is complete, instead of being read piece by piece while it streams.
- A button to read the last answer again.
- Focus stays in the question box after asking.
- The GROQ queries behind an answer are available in a details element.
- Light and dark colour schemes, visible focus, no horizontal scrolling at 360 px.

The end-to-end test runs axe-core in both colour schemes.

## Try it in two minutes, with no accounts

```
cd web
npm install
copy .env.offline.example .env.local
npm run mock
```

Open a second terminal:

```
cd web
npm run dev
```

Open http://localhost:3000. The mock server answers real GROQ queries over `seed/seed.ndjson` using `groq-js`. The offline model only understands the example questions on the page. It exists so the whole stack can be tested without keys.

## Run it against real Sanity

See `SETUP.md`.

## Tests

```
cd web
npm run test:agent
npm run test:e2e
```

`test:agent` connects the real agent code to the mock Context server and checks that each question produces a `groq_query` call and an answer containing the expected data. `test:e2e` builds nothing itself, so run `npm run build` first. It starts the app, drives it in Chromium, checks announcements, focus, the details view, error handling and rate limiting, and runs axe-core.

## Layout

```
seed/      data.mjs: hand-written actions, concepts, differences, guides and tested keys.
           catalog.mjs: which official JAWS script and NVDA command perform each action.
           extract/: scripts that read the installed JAWS and NVDA files; extracted/: their output.
           build-seed.mjs merges all of it, validates references and writes seed.ndjson and guides/.
studio/    Sanity Studio with the schema (seven document types).
web/       Next.js app: /api/chat, the agent, the prompt, the interface, and the local mock server.
```

## Data sources and attribution

Key names are facts taken from the screen readers' own key maps and documentation and cross-checked as described above. Descriptions and guides are written in original words; the extracted files keep only key names and command names. Sources: the JAWS 2026 key map, keystroke manual and help by Freedom Scientific, the NVDA 2026.2 Commands Quick Reference, the NVDA User Guide and the NVDA wiki page "Switching from JAWS to NVDA" by NV Access, Deque University, and Penn State Accessibility. Ultra Bridge is not affiliated with or endorsed by Freedom Scientific, NV Access, Deque or Penn State. JAWS and NVDA are trademarks of their owners.

## Limits

- JAWS and NVDA only, and their default keys. Application scripts for Word, Excel and Outlook are mostly not covered yet, and neither are braille display keys.
- Keys change between versions. The data matches JAWS 2026 and NVDA 2026.2; run the update script after a new version.
- Serbian names come from the NVDA translation, so JAWS-only actions do not have Serbian phrases yet.
- A public demo uses a language model and a rate limit protects it.

## Supporting the project

Ultra Bridge is free and will stay free. If you'd like to support its development:

- **By card on [Ko-fi](https://ko-fi.com/ultracreativesuite)** — no account needed: type an amount, press *Donate* and pay with a Visa or Mastercard (credit or debit) or PayPal. The easiest way from abroad.
- **[GitHub Sponsors](https://github.com/sponsors/demirajvazi10-max)** — monthly or one-time, paid with an ordinary payment card (no PayPal needed); needs a free GitHub account.
- **Bank transfer from Serbia** — recipient Demir Ajvazi, account `265-0000006185877-28`, Raiffeisen banka, purpose *Donacija za Ultra programe*. Meant for domestic transfers; from abroad, Ko-fi costs far less in fees.

## Licence

MIT. See LICENSE.
