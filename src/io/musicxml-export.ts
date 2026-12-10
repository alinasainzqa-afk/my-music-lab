/** Score → MusicXML 4.0 (partwise). Also the input to the Verovio renderer. */
import { CHORD_KINDS, ChordSymbol } from '../domain/chords';
import { PPQ, measureTicks } from '../domain/duration';
import { Instrument, getInstrument } from '../domain/instruments';
import { accidentalsForMeasure, beamsForMeasure } from '../domain/notation';
import { toMidi } from '../domain/pitch';
import { FretPosition, MusicEvent, Part, Score, eventTicks, onsets } from '../domain/score';
import { assignFrets } from '../domain/tab';
import { DYNAMIC_VELOCITY } from '../domain/timeline';

export interface ExportOptions {
  /** Event ids to colour (selection, out-of-range); renderer only. */
  colors?: Map<string, string>;
  /** Only these parts (for single-part extraction). */
  partIds?: string[];
  /**
   * Output feeds the engraver (Verovio), not a file. Verovio prints harmony <degree>s even with
   * print-object="no" (e.g. "A7sus4(♭7)"), so they are left out; the kind text already names the chord.
   */
  forEngraving?: boolean;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Suffix used to give TAB-staff notes their own (selectable) ids. */
export const TAB_ID_SUFFIX = '-tab';

export function toMusicXML(score: Score, opts: ExportOptions = {}): string {
  const parts = opts.partIds ? score.parts.filter((p) => opts.partIds!.includes(p.id)) : score.parts;
  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  out.push('<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">');
  out.push('<score-partwise version="4.0">');
  out.push(`<work><work-title>${esc(score.title)}</work-title></work>`);
  out.push('<identification>');
  if (score.composer) out.push(`<creator type="composer">${esc(score.composer)}</creator>`);
  out.push('<encoding><software>My Music Lab</software></encoding></identification>');
  out.push('<part-list>');
  parts.forEach((p, i) => {
    const inst = getInstrument(p.instrumentId);
    out.push(
      `<score-part id="P${i + 1}"><part-name>${esc(p.name)}</part-name><part-abbreviation>${esc(inst.shortName)}</part-abbreviation>` +
        `<score-instrument id="P${i + 1}-I1"><instrument-name>${esc(inst.name)}</instrument-name></score-instrument>` +
        `<midi-instrument id="P${i + 1}-I1"><midi-channel>${i >= 9 ? i + 2 : i + 1}</midi-channel><midi-program>${inst.midiProgram + 1}</midi-program>` +
        `<volume>${Math.round(p.volume * 100)}</volume><pan>${Math.round(p.pan * 90)}</pan></midi-instrument></score-part>`,
    );
  });
  out.push('</part-list>');

  const mt = measureTicks(score.timeSig);
  const starts = new Set(score.repeatStarts ?? []);
  const ends = new Set(score.repeatEnds ?? []);
  const voltas = score.voltas ?? [];
  parts.forEach((p, i) => {
    const inst = getInstrument(p.instrumentId);
    const tab = !!p.tab && !!inst.tuning;
    const frets = tab ? assignFrets(p) : null;
    out.push(`<part id="P${i + 1}">`);
    p.measures.forEach((m, mi) => {
      out.push(`<measure number="${mi + 1}">`);
      const vStart = voltas.find((v) => v.start === mi);
      if (starts.has(mi) || vStart)
        out.push(
          '<barline location="left">' +
            (starts.has(mi) ? '<bar-style>heavy-light</bar-style>' : '') +
            (vStart ? `<ending number="${vStart.number}" type="start">${vStart.number}.</ending>` : '') +
            (starts.has(mi) ? '<repeat direction="forward"/>' : '') +
            '</barline>',
        );
      if (mi === 0) {
        out.push(attributesXML(score, inst, tab));
        if (i === 0)
          out.push(
            `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${score.tempoBpm}</per-minute></metronome></direction-type><sound tempo="${score.tempoBpm}"/></direction>`,
          );
      }
      const section = i === 0 ? (score.sections ?? []).find((x) => x.start === mi) : undefined;
      if (section) out.push(`<direction placement="above"><direction-type><rehearsal enclosure="rectangle">${esc(section.name)}</rehearsal></direction-type></direction>`);
      const chords = i === 0 ? (score.chords ?? []).filter((c) => c.measureIndex === mi) : [];
      const acc = accidentalsForMeasure(m, score.keyFifths);
      const beams = beamsForMeasure(m, score.timeSig);
      const st = onsets(m, score.timeSig);
      const neighbours = (ei: number) => ({
        next: (m.events[ei + 1] ?? p.measures[mi + 1]?.events[0]) as MusicEvent | undefined,
        prev: (ei > 0 ? m.events[ei - 1] : p.measures[mi - 1]?.events.at(-1)) as MusicEvent | undefined,
      });
      const staffTag = tab ? '<voice>1</voice>' : '';
      m.events.forEach((e, ei) => {
        const len = eventTicks(e, score.timeSig);
        for (const c of chords) if (c.offset >= st[ei] && c.offset < st[ei] + len) out.push(harmonyXML(c, c.offset - st[ei], !opts.forEngraving));
        if (e.kind === 'note' && e.dynamic) {
          const vel = Math.round(DYNAMIC_VELOCITY[e.dynamic] * 127);
          out.push(
            `<direction placement="below"><direction-type><dynamics><${e.dynamic}/></dynamics></direction-type>${tab ? '<staff>1</staff>' : ''}<sound dynamics="${Math.round((vel / 90) * 100)}"/></direction>`,
          );
        }
        const { prev, next } = neighbours(ei);
        out.push(eventXML(e, score, { acc: acc.get(e.id), beams: beams.get(e.id), prev, next, color: opts.colors?.get(e.id), mt, voiceStaff: tab ? `${staffTag}` : '', staff: tab ? 1 : 0 }));
      });
      if (tab) {
        out.push(`<backup><duration>${mt}</duration></backup>`);
        m.events.forEach((e, ei) => {
          const { prev, next } = neighbours(ei);
          const pos = e.kind === 'note' ? frets!.get(e.id) : null;
          const asRest: MusicEvent = e.kind === 'note' && !pos ? { kind: 'rest', id: e.id, duration: e.duration } : e;
          out.push(
            eventXML(asRest, score, { beams: beams.get(e.id), prev, next, mt, voiceStaff: '<voice>5</voice>', staff: 2, idSuffix: TAB_ID_SUFFIX, frets: pos ?? undefined }),
          );
        });
      }
      const vEnd = voltas.find((v) => v.end === mi);
      // A closing hook ("stop") when the ending leads back with a repeat, open ("discontinue") otherwise.
      const ending = vEnd ? `<ending number="${vEnd.number}" type="${ends.has(mi) ? 'stop' : 'discontinue'}"/>` : '';
      if (ends.has(mi)) out.push(`<barline location="right"><bar-style>light-heavy</bar-style>${ending}<repeat direction="backward"/></barline>`);
      else if (mi === p.measures.length - 1) out.push(`<barline location="right"><bar-style>light-heavy</bar-style>${ending}</barline>`);
      else if (ending) out.push(`<barline location="right">${ending}</barline>`);
      out.push('</measure>');
    });
    out.push('</part>');
  });
  out.push('</score-partwise>');
  return out.join('\n');
}

function attributesXML(score: Score, inst: Instrument, tab: boolean): string {
  const clef = (n: string) =>
    `<clef${n}><sign>${inst.clef.sign}</sign><line>${inst.clef.line}</line>` +
    (inst.clef.octaveChange ? `<clef-octave-change>${inst.clef.octaveChange}</clef-octave-change>` : '') +
    '</clef>';
  let x = `<attributes><divisions>${PPQ}</divisions><key><fifths>${score.keyFifths}</fifths><mode>${score.mode}</mode></key>`;
  x += `<time><beats>${score.timeSig.beats}</beats><beat-type>${score.timeSig.beatType}</beat-type></time>`;
  if (tab) {
    const tuning = inst
      .tuning!.map((p, k) => `<staff-tuning line="${k + 1}"><tuning-step>${p.step}</tuning-step>${p.alter ? `<tuning-alter>${p.alter}</tuning-alter>` : ''}<tuning-octave>${p.octave}</tuning-octave></staff-tuning>`)
      .join('');
    x += `<staves>2</staves>${clef(' number="1"')}<clef number="2"><sign>TAB</sign><line>5</line></clef>`;
    x += `<staff-details number="2"><staff-lines>${inst.tuning!.length}</staff-lines>${tuning}</staff-details>`;
  } else x += clef('');
  return x + '</attributes>';
}

function harmonyXML(c: ChordSymbol, offset: number, degrees: boolean): string {
  const k = CHORD_KINDS[c.kind];
  const pc = (tag: string, p: { step: string; alter: number }) =>
    `<${tag}><${tag}-step>${p.step}</${tag}-step>${p.alter ? `<${tag}-alter>${p.alter}</${tag}-alter>` : ''}</${tag}>`;
  let x = `<harmony print-frame="no">${pc('root', c.root)}<kind text="${esc(c.kind.replace('b5', '♭5'))}">${k.xml}</kind>`;
  if (c.bass) x += pc('bass', c.bass);
  if (degrees) for (const [v, a] of k.degrees ?? []) x += `<degree><degree-value>${v}</degree-value><degree-alter>${a}</degree-alter><degree-type>add</degree-type></degree>`;
  if (offset > 0) x += `<offset>${offset}</offset>`;
  return x + '</harmony>';
}

interface EventOpts {
  acc?: (string | null)[];
  beams?: string[];
  prev?: MusicEvent;
  next?: MusicEvent;
  color?: string;
  mt: number;
  voiceStaff: string;
  staff: number;
  idSuffix?: string;
  frets?: FretPosition[];
}

function eventXML(e: MusicEvent, score: Score, o: EventOpts): string {
  const colorAttr = o.color ? ` color="${o.color}"` : '';
  const id = e.id + (o.idSuffix ?? '');
  const staffEl = o.staff ? `<staff>${o.staff}</staff>` : '';
  const dur = eventTicks(e, score.timeSig);
  if (e.kind === 'rest') {
    if (e.measureRest) return `<note id="${id}"${colorAttr}><rest measure="yes"/><duration>${o.mt}</duration>${o.voiceStaff}${staffEl}</note>`;
    return `<note id="${id}"${colorAttr}><rest/><duration>${dur}</duration>${o.voiceStaff}<type>${e.duration.type}</type>${'<dot/>'.repeat(e.duration.dots)}${staffEl}</note>`;
  }
  const tiedFrom = (midi: number) => o.prev?.kind === 'note' && o.prev.tieToNext && o.prev.pitches.some((p) => toMidi(p) === midi);
  const tiedTo = (midi: number) => !!e.tieToNext && o.next?.kind === 'note' && o.next.pitches.some((p) => toMidi(p) === midi);

  return e.pitches
    .map((p, k) => {
      const midi = toMidi(p);
      const tStart = tiedTo(midi);
      const tStop = tiedFrom(midi);
      const x: string[] = [];
      // Only the first note of a chord carries the id (Verovio maps it to the chord element).
      x.push(`<note${k === 0 ? ` id="${id}"` : ''}${colorAttr}>`);
      if (k > 0) x.push('<chord/>');
      x.push(`<pitch><step>${p.step}</step>${p.alter ? `<alter>${p.alter}</alter>` : ''}<octave>${p.octave}</octave></pitch>`);
      x.push(`<duration>${dur}</duration>`);
      if (tStop) x.push('<tie type="stop"/>');
      if (tStart) x.push('<tie type="start"/>');
      x.push(o.voiceStaff);
      x.push(`<type>${e.duration.type}</type>`);
      x.push('<dot/>'.repeat(e.duration.dots));
      const a = o.acc?.[k];
      if (a) x.push(`<accidental>${a}</accidental>`);
      x.push(staffEl);
      if (k === 0 && o.beams) o.beams.forEach((b, lvl) => b && x.push(`<beam number="${lvl + 1}">${b}</beam>`));
      const notations: string[] = [];
      if (tStop) notations.push('<tied type="stop"/>');
      if (tStart) notations.push('<tied type="start"/>');
      if (k === 0 && !o.frets && e.slurStop) notations.push('<slur type="stop" number="1"/>');
      if (k === 0 && !o.frets && e.slurStart) notations.push('<slur type="start" number="1"/>');
      if (k === 0 && e.articulations?.length && !o.frets) notations.push(`<articulations>${e.articulations.map((y) => `<${y}/>`).join('')}</articulations>`);
      const f = o.frets?.[k];
      if (f) notations.push(`<technical><string>${f.string}</string><fret>${f.fret}</fret></technical>`);
      if (notations.length) x.push(`<notations>${notations.join('')}</notations>`);
      x.push('</note>');
      return x.join('');
    })
    .join('\n');
}

/** Parts that show TAB (used by the importer tests and UI). */
export function hasTab(p: Part): boolean {
  return !!p.tab && !!getInstrument(p.instrumentId).tuning;
}
