# Tech Stack

Status: Phase 0 research, December 2026. Versions are the ones resolved from the npm registry on 2026-12-08.

## Environment found

| Item | Found | Consequence |
|---|---|---|
| OS | Windows 10 Pro | Desktop-first web app; a native shell can wrap it later. |
| Node.js | 26.14 / npm 11 | Primary toolchain. |
| Python | 3.8.5 (end of life) | **Not used in Phase 1–2.** Python services (music21, basic-pitch, OMR) need Python ≥ 3.11. That is a separate install, planned for Phase 3+. |
| Git | 2.28 | Fine. The project folder is not a repository yet. |
| Audio hardware | Phone only | The studio starts from file import. Live low-latency monitoring comes later. |

## Chosen now (vertical slice)

| Concern | Choice | License | Why | Rejected alternatives |
|---|---|---|---|---|
| UI | React 19 + TypeScript + Vite 8 | MIT / Apache-2.0 | Mature, fast HMR, huge ecosystem. | Svelte (smaller ecosystem for music UI), Electron now (premature). |
| Engraving | **Verovio 6.4** (WASM) | LGPL-3.0 | Professional engraving, reads MusicXML/MEI/Humdrum, renders SVG, **keeps MusicXML note `id`s in the SVG** (checked in a probe), so clicking a note selects it in the model. Runs in the browser and in Node, so the same renderer runs in tests. | **VexFlow 5** (MIT): good glyphs, but you lay out the page yourself. A real editor would rebuild what Verovio already does. **OSMD 3** (BSD-3): MusicXML→VexFlow, good viewer, weaker as an editor back end. **LilyPond**: best print quality but a CLI batch tool, too slow for live editing. Kept as a possible future engine for "engraved PDF". |
| Playback | Tone.js 15 | MIT | Web Audio scheduler, transport, synths and samplers. | Raw Web Audio (rebuilds the scheduler), WebAudioFont (data licensing is unclear). |
| MIDI files | @tonejs/midi 2 | MIT | Read and write SMF, tested, typed. | midi-writer-js (write only). |
| Persistence | IndexedDB via Dexie 4 | Apache-2.0 | Local-first, no server, transactional, versioned schema. | localStorage (too small, no transactions), SQLite WASM + OPFS (strong candidate once a desktop shell exists). |
| Tests | Vitest 5 (+ fake-indexeddb) | MIT | Same TS pipeline as the app. Verovio runs inside tests. | Jest (slower ESM story). Playwright (planned for E2E). |

### LGPL note (Verovio)
Verovio is used as an unmodified, separately loaded library. For a personal or private app that is clearly fine. If the app is ever distributed commercially, LGPL requires that users can replace the library. Keep Verovio as a separate chunk (it already is: a WASM module) and ship its license and source pointer.

## Planned (researched, not yet integrated)

| Capability | Candidate | Notes and limits |
|---|---|---|
| Harmony and analysis | **music21** (Python, BSD-3) behind a local FastAPI service | Roman-numeral analysis, key finding, voice-leading checks. Needs Python ≥ 3.11. The TS domain stays the source of truth; music21 is an analysis helper. |
| Chord and scale vocabulary in the browser | **tonal** 6 (MIT) | Chord and scale dictionaries for the improvisation and composition workspaces. |
| Audio→MIDI | **Spotify basic-pitch** (Apache-2.0, Python/TF and a TF.js port) | Polyphonic note *estimates*. Unreliable on dense mixes. Always shown as "draft transcription" with confidence. |
| Pitch tracking (singing, ear training) | pitchy (MIT, McLeod method) or Web Audio autocorrelation | Monophonic only. Fine for checking sung notes. |
| Audio analysis | librosa (ISC, Python) | Tempo, onsets, chroma. Server side. |
| OMR (PDF/image→score) | **Audiveris** (AGPL-3.0, Java), oemer (MIT, Python, DL-based) | Both make mistakes on real scans. Audiveris needs Java and AGPL hygiene: run it as a separate process, never linked. Output is always a draft for manual correction. |
| PDF export | v1: browser print of the Verovio SVG (vector, real). Later: svg2pdf.js + jsPDF (MIT) for direct files, or LilyPond for engraved output. | |
| Studio engine | Web Audio + Tone.js for v1 (import, trim, loop, mix, offline render). | See TECHNICAL_DECISIONS TD-007 on REAPER/Ardour. |
| Desktop shell | Tauri 2 (MIT/Apache) | Real file system, local Python sidecar, lower-latency audio paths. Phase 6+. |
| AI assistant | Provider-agnostic adapter (Anthropic, OpenAI, local Ollama) | Off by default. The API key is stored locally. Nothing leaves the machine without explicit opt-in. |
