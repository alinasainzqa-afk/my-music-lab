/**
 * MusicXML (partwise) → Score. Supported subset, stated honestly in `warnings`:
 * first staff and voice 1 of each part, global key/time from the first measure, notes, rests, chords,
 * dots, ties, staccato/accent/tenuto, dynamics, chord symbols, repeat barlines, 1st/2nd endings, slurs and guitar/bass TAB staves.
 */
import { DOMParser } from '@xmldom/xmldom';
import { CHORD_KINDS, ChordKind, ChordSymbol, PitchClass, parseChord } from '../domain/chords';
import { DurationType, PPQ, durationFromTicks, measureTicks, ticks } from '../domain/duration';
import { INSTRUMENTS } from '../domain/instruments';
import { Step, toMidi } from '../domain/pitch';
import { Articulation, DYNAMICS, Dynamic, FretPosition, Measure, MusicEvent, NoteEvent, Part, Score, Section, Volta, fillRests, measureRest, newId } from '../domain/score';
import { assignFrets } from '../domain/tab';

export interface ImportResult {
  score: Score;
  warnings: string[];
}

type El = Element;
const kids = (el: El, name: string): El[] => Array.from(el.childNodes).filter((n): n is El => n.nodeType === 1 && (n as El).nodeName === name);
const kid = (el: El, name: string): El | undefined => kids(el, name)[0];
const elements = (el: El): El[] => Array.from(el.childNodes).filter((n): n is El => n.nodeType === 1);
const text = (el: El | undefined, name: string): string | undefined => {
  const k = el && kid(el, name);
  return k?.textContent?.trim() ?? undefined;
};

const TYPES: DurationType[] = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'];

function guessInstrument(name: string, clefSign: string, octaveChange: number): { id: string; guessed: boolean } {
  const n = name.toLowerCase();
  if (/viol[ií]n|vln/.test(n)) return { id: 'violin', guessed: false };
  if (/bass|bajo/.test(n)) return { id: 'bass', guessed: false };
  if (/guit|guitarra/.test(n)) return { id: 'guitar', guessed: false };
  if (/melodica|mel[oó]dica/.test(n)) return { id: 'melodica', guessed: false };
  if (clefSign === 'F') return { id: 'bass', guessed: true };
  if (clefSign === 'G' && octaveChange === -1) return { id: 'guitar', guessed: true };
  return { id: 'violin', guessed: true };
}

/** MusicXML <kind> value → our kind, when the text attribute isn't one we understand. */
const XML_KIND: Record<string, ChordKind> = Object.fromEntries(
  (Object.entries(CHORD_KINDS) as [ChordKind, { xml: string; degrees?: unknown }][]).filter(([, v]) => !v.degrees).map(([k, v]) => [v.xml, k]),
);
Object.assign(XML_KIND, { 'major-minor': 'mMaj7', 'augmented-seventh': 'aug', 'dominant-11th': '9', 'dominant-13th': '9', 'minor-11th': 'm9', none: '' });

function readHarmony(h: El): Omit<ChordSymbol, 'id' | 'measureIndex' | 'offset'> | null {
  const r = kid(h, 'root');
  if (!r) return null;
  const pc = (el: El, tag: string): PitchClass => ({ step: text(el, `${tag}-step`) as Step, alter: Math.round(Number(text(el, `${tag}-alter`) ?? 0)) });
  const kindEl = kid(h, 'kind');
  const kindText = kindEl?.getAttribute('text');
  let kind: ChordKind | undefined;
  if (kindText !== null && kindText !== undefined) kind = parseChord('C' + kindText.replace('♭', 'b'))?.kind;
  kind ??= XML_KIND[kindEl?.textContent?.trim() ?? 'major'];
  if (kind === undefined) return null;
  const b = kid(h, 'bass');
  return { root: pc(r, 'root'), kind, ...(b ? { bass: pc(b, 'bass') } : {}) };
}

export function fromMusicXML(xml: string): ImportResult {
  const warnings: string[] = [];
  const warnOnce = new Set<string>();
  const warn = (key: string, msg: string) => {
    if (!warnOnce.has(key)) {
      warnOnce.add(key);
      warnings.push(msg);
    }
  };
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement as unknown as El;
  if (!root || root.nodeName !== 'score-partwise') {
    throw new Error(root?.nodeName === 'score-timewise' ? 'Todavía no se admite MusicXML timewise' : 'No es un documento MusicXML partwise');
  }
  const title = text(kid(root, 'work'), 'work-title') ?? text(root, 'movement-title') ?? 'Imported score';
  const ident = kid(root, 'identification');
  const composer = ident ? kids(ident, 'creator').find((c) => c.getAttribute('type') === 'composer')?.textContent?.trim() ?? '' : '';
  const partNames = new Map<string, string>();
  const pl = kid(root, 'part-list');
  if (pl) for (const sp of kids(pl, 'score-part')) partNames.set(sp.getAttribute('id') ?? '', text(sp, 'part-name') ?? '');

  let keyFifths = 0;
  let mode: 'major' | 'minor' = 'major';
  let timeSig = { beats: 4, beatType: 4 };
  let tempo = 96;
  let globalsSet = false;
  const parts: Part[] = [];
  const chords: ChordSymbol[] = [];
  const repeatStarts: number[] = [];
  const sections: Section[] = [];
  const repeatEnds: number[] = [];
  const voltas: Volta[] = [];

  kids(root, 'part').forEach((pEl, partIndex) => {
    const pid = pEl.getAttribute('id') ?? '';
    const name = partNames.get(pid) || pid;
    let divisions = 1;
    let clefSign = 'G';
    let octaveChange = 0;
    let tabStaff = 0;
    const measures: Measure[] = [];
    const importedFrets = new Map<string, FretPosition[]>();
    for (const mEl of kids(pEl, 'measure')) {
      const mi = measures.length;
      const attrs = kid(mEl, 'attributes');
      if (attrs) {
        const d = text(attrs, 'divisions');
        if (d) divisions = Number(d);
        const k = kid(attrs, 'key');
        const t = kid(attrs, 'time');
        for (const c of kids(attrs, 'clef')) {
          const num = Number(c.getAttribute('number') ?? 1);
          const sign = text(c, 'sign') ?? 'G';
          if (sign === 'TAB') tabStaff = num;
          else if (num === 1) {
            clefSign = sign;
            octaveChange = Number(text(c, 'clef-octave-change') ?? 0);
          }
        }
        if (!globalsSet) {
          if (k) {
            keyFifths = Number(text(k, 'fifths') ?? 0);
            mode = text(k, 'mode') === 'minor' ? 'minor' : 'major';
          }
          if (t) timeSig = { beats: Number(text(t, 'beats') ?? 4), beatType: Number(text(t, 'beat-type') ?? 4) };
        } else if (mi > 0 && (k || t)) {
          warnings.push(`${name}: cambio de armadura/compás en el compás ${mi + 1} ignorado (los cambios por compás están planeados)`);
        }
      }
      for (const s of Array.from(mEl.getElementsByTagName('sound'))) {
        const tmp = s.getAttribute('tempo');
        if (tmp && !globalsSet) tempo = Math.round(Number(tmp));
      }

      const events: MusicEvent[] = [];
      const tabGroups: (FretPosition[] | null)[] = [];
      let pos = 0; // ticks of accepted staff-1/voice-1 events
      let pendingDynamic: Dynamic | undefined;
      const staffOf = (el: El) => Number(text(el, 'staff') ?? 1);

      for (const el of elements(mEl)) {
        if (el.nodeName === 'barline' && partIndex === 0) {
          const rep = kid(el, 'repeat')?.getAttribute('direction');
          if (rep === 'forward') repeatStarts.push(mi);
          if (rep === 'backward') repeatEnds.push(mi);
          const end = kid(el, 'ending');
          if (end) {
            const nums = (end.getAttribute('number') ?? '').split(/[ ,]+/).map(Number).filter((x) => x > 0);
            const type = end.getAttribute('type');
            if (nums.length !== 1 || nums[0] > 2) warn('ending', 'Solo se admiten las casillas 1 y 2; las demás se descartaron');
            else if (type === 'start') voltas.push({ start: mi, end: mi, number: nums[0] });
            else {
              const v = [...voltas].reverse().find((x) => x.number === nums[0]);
              if (v) v.end = mi;
            }
          }
        } else if (el.nodeName === 'harmony' && staffOf(el) !== tabStaff) {
          const h = readHarmony(el);
          if (h) {
            const offset = Math.round((Number(text(el, 'offset') ?? 0) * PPQ) / divisions);
            if (!chords.some((c) => c.measureIndex === mi && c.offset === pos + offset)) chords.push({ ...h, id: newId('h'), measureIndex: mi, offset: pos + offset });
          } else warn('harm', 'Algunos cifrados no se pudieron leer y se omitieron');
        } else if (el.nodeName === 'direction') {
          const reh = kid(kid(el, 'direction-type') ?? el, 'rehearsal');
          const name = reh?.textContent?.trim();
          if (name && partIndex === 0 && !sections.some((x) => x.start === mi)) sections.push({ id: newId('sec'), name, start: mi });
          const dyn = kid(kid(el, 'direction-type') ?? el, 'dynamics');
          const d = dyn && DYNAMICS.find((x) => kid(dyn, x));
          if (d && staffOf(el) !== tabStaff) pendingDynamic = d;
        } else if (el.nodeName === 'note') {
          const n = el;
          const staff = staffOf(n);
          if (tabStaff && staff === tabStaff) {
            const tech = kid(kid(n, 'notations') ?? n, 'technical');
            const f = tech && text(tech, 'string') !== undefined ? { string: Number(text(tech, 'string')), fret: Number(text(tech, 'fret')) } : null;
            if (kid(n, 'chord') && tabGroups.length) {
              const last = tabGroups.at(-1);
              if (last && f) last.push(f);
              else tabGroups[tabGroups.length - 1] = null;
            } else tabGroups.push(kid(n, 'rest') ? null : f ? [f] : null);
            continue;
          }
          if (staff !== 1) {
            warn(`staff-${name}`, `${name}: se importó solo el primer pentagrama (las partes de varios pentagramas están planeadas)`);
            continue;
          }
          const voice = text(n, 'voice');
          if ((voice && voice !== '1') || kid(n, 'grace') || kid(n, 'cue')) {
            if (voice && voice !== '1') warn(`voice-${name}`, `${name}: se importó solo la voz 1 (las voces múltiples están planeadas)`);
            continue;
          }
          const durDiv = Number(text(n, 'duration') ?? 0);
          const t = Math.round((durDiv * PPQ) / divisions);
          const typeText = text(n, 'type') as DurationType | undefined;
          const dots = Math.min(2, kids(n, 'dot').length) as 0 | 1 | 2;
          const restEl = kid(n, 'rest');
          const duration = typeText && TYPES.includes(typeText) ? { type: typeText, dots } : durationFromTicks(t);
          if (kid(n, 'time-modification')) warnings.push(`${name} c.${mi + 1}: todavía no se admiten grupos irregulares; importado de forma aproximada`);
          const isChordNote = !!kid(n, 'chord');
          if (restEl) {
            if (restEl.getAttribute('measure') === 'yes' || (!typeText && t === measureTicks(timeSig))) {
              events.push(measureRest());
              pos += measureTicks(timeSig);
            } else if (duration) {
              events.push({ kind: 'rest', id: newId('r'), duration });
              pos += ticks(duration);
            }
            continue;
          }
          const pEl2 = kid(n, 'pitch');
          if (!pEl2) {
            warnings.push(`${name} c.${mi + 1}: nota sin altura omitida`);
            continue;
          }
          if (!duration) {
            warnings.push(`${name} c.${mi + 1}: duración no admitida omitida`);
            continue;
          }
          const p = { step: text(pEl2, 'step') as Step, alter: Math.round(Number(text(pEl2, 'alter') ?? 0)), octave: Number(text(pEl2, 'octave')) };
          const tieStart = kids(n, 'tie').some((x) => x.getAttribute('type') === 'start');
          const slurs = kids(kid(n, 'notations') ?? n, 'slur').map((x) => x.getAttribute('type'));
          const arts: Articulation[] = [];
          const art = kid(kid(n, 'notations') ?? n, 'articulations');
          if (art) for (const a of ['staccato', 'accent', 'tenuto'] as Articulation[]) if (kid(art, a)) arts.push(a);
          const last = events.at(-1);
          if (isChordNote && last?.kind === 'note') {
            last.pitches.push(p);
            if (tieStart) last.tieToNext = true;
            continue;
          }
          const ev: NoteEvent = { kind: 'note', id: newId('n'), pitches: [p], duration };
          if (tieStart) ev.tieToNext = true;
          if (slurs.includes('start')) ev.slurStart = true;
          if (slurs.includes('stop')) ev.slurStop = true;
          if (arts.length) ev.articulations = arts;
          if (pendingDynamic) {
            ev.dynamic = pendingDynamic;
            pendingDynamic = undefined;
          }
          events.push(ev);
          pos += ticks(duration);
        }
      }
      globalsSet = true;
      // Make the measure exactly full.
      const cap = measureTicks(timeSig);
      let sum = 0;
      const fitted: MusicEvent[] = [];
      for (const e of events) {
        const len = e.kind === 'rest' && e.measureRest ? cap : ticks(e.duration);
        if (sum + len > cap) {
          warnings.push(`${name} c.${mi + 1}: compás desbordado, recortado`);
          break;
        }
        fitted.push(e);
        sum += len;
      }
      if (sum < cap) {
        if (fitted.length) warnings.push(`${name} c.${mi + 1}: compás incompleto (¿anacrusa?) completado con silencios`);
        fitted.push(...fillRests(sum, cap - sum, timeSig));
      }
      // Sort chord pitches low → high, carrying any TAB positions along with their pitch.
      if (tabStaff && tabGroups.length === fitted.length) {
        fitted.forEach((e, k) => {
          const g = tabGroups[k];
          if (e.kind === 'note' && g && g.length === e.pitches.length) {
            const pairs = e.pitches.map((p, j) => ({ p, f: g[j] })).sort((a, b) => toMidi(a.p) - toMidi(b.p));
            e.pitches = pairs.map((x) => x.p);
            importedFrets.set(e.id, pairs.map((x) => x.f));
          }
        });
      }
      for (const e of fitted) if (e.kind === 'note') e.pitches.sort((a, b) => toMidi(a) - toMidi(b));
      measures.push({ id: newId('m'), events: fitted });
    }
    const inst = guessInstrument(name, clefSign, octaveChange);
    if (inst.guessed) warnings.push(`"${name}" asignada a ${INSTRUMENTS[inst.id].name} (por ahora solo hay violín, guitarra, bajo y melódica)`);
    const part: Part = { id: newId('p'), instrumentId: inst.id, name, measures, volume: 0.8, pan: 0, muted: false, solo: false };
    if (tabStaff && INSTRUMENTS[inst.id].tuning) {
      part.tab = true;
      // Keep imported frets only where they differ from what we would choose ourselves.
      // Fix the first disagreement, re-derive (the hand position after it changes), repeat.
      const notes = measures.flatMap((m) => m.events).filter((e): e is NoteEvent => e.kind === 'note' && importedFrets.has(e.id));
      for (let guard = 0; guard <= notes.length; guard++) {
        const derived = assignFrets(part);
        const bad = notes.find((e) => !e.frets && JSON.stringify(importedFrets.get(e.id)) !== JSON.stringify(derived.get(e.id)));
        if (!bad) break;
        bad.frets = importedFrets.get(bad.id);
      }
    }
    parts.push(part);
  });
  // Equalize measure counts.
  const max = Math.max(0, ...parts.map((p) => p.measures.length));
  for (const p of parts) while (p.measures.length < max) p.measures.push({ id: newId('m'), events: [measureRest()] });

  const score: Score = { id: newId('s'), title, composer, tempoBpm: tempo, keyFifths, mode, timeSig, parts };
  if (chords.length) score.chords = chords.sort((a, b) => a.measureIndex - b.measureIndex || a.offset - b.offset);
  if (repeatStarts.length) score.repeatStarts = repeatStarts;
  if (repeatEnds.length) score.repeatEnds = repeatEnds;
  if (voltas.length) score.voltas = voltas;
  if (sections.length) score.sections = sections;
  return { score, warnings };
}
