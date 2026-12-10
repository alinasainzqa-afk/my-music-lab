import { PitchClass, nota, pcSemitone } from '../domain/chords';
import { ScaleChoice } from '../domain/harmony';

export type Board = 'violin' | 'guitar' | 'bass' | 'keys';
export const BOARDS: { id: Board; label: string }[] = [
  { id: 'violin', label: 'Violín' },
  { id: 'guitar', label: 'Guitarra' },
  { id: 'bass', label: 'Bajo' },
  { id: 'keys', label: 'Teclado' },
];

/** Open strings, highest first (as you look at TAB). */
const STRINGS: Record<Exclude<Board, 'keys'>, { midi: number; name: string }[]> = {
  violin: [{ midi: 76, name: 'Mi' }, { midi: 69, name: 'La' }, { midi: 62, name: 'Re' }, { midi: 55, name: 'Sol' }],
  guitar: [{ midi: 64, name: 'Mi' }, { midi: 59, name: 'Si' }, { midi: 55, name: 'Sol' }, { midi: 50, name: 'Re' }, { midi: 45, name: 'La' }, { midi: 40, name: 'Mi' }],
  bass: [{ midi: 43, name: 'Sol' }, { midi: 38, name: 'Re' }, { midi: 33, name: 'La' }, { midi: 28, name: 'Mi' }],
};

export type Role = 'root' | 'chord' | 'tension' | 'avoid';

export interface Marked {
  pc: PitchClass;
  role: Role;
  /** "R", "3", "♭7", "9"… relative to the chord root */
  degree: string;
}

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const DEG: Record<number, string> = { 0: 'R', 1: '♭9', 2: '9', 3: '♭3', 4: '3', 5: '11', 6: '♯11', 7: '5', 8: '♭13', 9: '13', 10: '♭7', 11: '7' };

/** Notes of a scale choice, each with its role over the chord and its degree label. */
export function markScale(choice: ScaleChoice, chordRoot: PitchClass): Marked[] {
  const r = pcSemitone(chordRoot);
  return choice.notes.map((pc) => {
    const semis = (pcSemitone(pc) - r + 12) % 12;
    const isChord = choice.chordTones.some((t) => pcSemitone(t) === pcSemitone(pc));
    const role: Role = semis === 0 ? 'root' : isChord ? 'chord' : choice.avoid.some((a) => pcSemitone(a.pc) === pcSemitone(pc)) ? 'avoid' : 'tension';
    // Chord tones use chord-degree names (♭5 on a half-diminished, 6 on a sixth chord)
    let degree = DEG[semis];
    if (isChord && semis === 6) degree = '♭5';
    if (isChord && semis === 8) degree = '♯5';
    // 9 semitones: the 6th of a sixth chord, or the diminished 7th (𝄫7, a 7th by letter) of a °7 chord
    if (isChord && semis === 9) degree = STEPS.indexOf(pc.step) === (STEPS.indexOf(chordRoot.step) + 6) % 7 ? '𝄫7' : '6';
    // 3 semitones over a chord with a major 3rd is the ♯9 tension, not a minor 3rd
    if (!isChord && semis === 3 && choice.chordTones.some((t) => (pcSemitone(t) - r + 12) % 12 === 4)) degree = '♯9';
    return { pc, role, degree };
  });
}

export function Fingerboard({ board, marks, labels, highlight }: { board: Board; marks: Marked[]; labels: 'names' | 'degrees'; highlight?: number | null }) {
  const at = (m: number) => marks.find((x) => pcSemitone(x.pc) === ((m % 12) + 12) % 12);
  const label = (x: Marked) => (labels === 'names' ? nota(x.pc) : x.degree);
  if (board === 'keys') return <div className="fb-scroll"><Keys marks={marks} at={at} label={label} highlight={highlight} /></div>;
  const strings = STRINGS[board];
  const frets = board === 'violin' ? 12 : 15;
  const W = 900, left = 34, top = 14, gap = board === 'guitar' ? 26 : 32;
  const H = top * 2 + gap * (strings.length - 1);
  const fw = (W - left - 26) / frets;
  /** Open string at the nut's left; fretted notes centred between frets */
  const fx = (f: number) => left + (f === 0 ? 0 : 18 + (f - 0.5) * fw);
  const markers = board === 'violin' ? [2, 4, 5, 7, 9, 12] : [3, 5, 7, 9, 12, 15];
  return (
    <div className="fb-scroll">
    <svg className="fingerboard" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label={`diapasón de ${BOARDS.find((b) => b.id === board)!.label.toLowerCase()}`}>
      <rect x={left + 10} y={top - 8} width={W - left - 10} height={H - top * 2 + 16} rx="4" className="fb-wood" />
      {board !== 'violin' && Array.from({ length: frets + 1 }, (_, i) => <line key={i} x1={left + 18 + i * fw} x2={left + 18 + i * fw} y1={top - 8} y2={H - top + 8} className={i === 0 ? 'fb-nut' : 'fb-fret'} />)}
      {board === 'violin' && <line x1={left + 18} x2={left + 18} y1={top - 8} y2={H - top + 8} className="fb-nut" />}
      {markers.map((f) => (
        <text key={f} x={fx(f)} y={H + 12} className="fb-num">{board === 'violin' ? positionName(f) : f}</text>
      ))}
      {strings.map((s, i) => {
        const y = top + i * gap;
        return (
          <g key={s.name + i}>
            <text x={8} y={y + 4} className="fb-string-name">{s.name}</text>
            <line x1={left + 10} x2={W} y1={y} y2={y} className="fb-string" strokeWidth={(board === 'bass' ? 1.8 : 0.9) + i * 0.35} />
            {Array.from({ length: frets + 1 }, (_, f) => {
              const m = at(s.midi + f);
              if (!m) return null;
              const x = fx(f);
              return (
                <g key={f} className={`fb-note ${m.role} ${highlight !== undefined && highlight !== null && (s.midi + f) % 12 === highlight ? 'now' : ''}`}>
                  <circle cx={x} cy={y} r={10} />
                  <text x={x} y={y + 3.5}>{label(m)}</text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
    </div>
  );
}

/** Violin positions by semitone above the open string (first finger): approximate, for orientation. */
function positionName(semis: number): string {
  return ({ 2: 'I', 4: 'II', 5: 'III', 7: 'IV', 9: 'V', 12: 'oct' } as Record<number, string>)[semis] ?? '';
}

function Keys({ at, label, highlight }: { marks: Marked[]; at: (m: number) => Marked | undefined; label: (x: Marked) => string; highlight?: number | null }) {
  const start = 48, end = 84; // C3–C6
  const whites: number[] = [];
  for (let m = start; m <= end; m++) if (![1, 3, 6, 8, 10].includes(m % 12)) whites.push(m);
  const w = 900 / whites.length;
  const xOf = (m: number) => whites.indexOf(m) * w;
  return (
    <svg className="fingerboard keys" viewBox="0 0 900 120" role="img" aria-label="teclado">
      {whites.map((m) => {
        const x = at(m);
        return (
          <g key={m} className={`key white ${x ? `fb-note ${x.role}` : ''} ${highlight !== null && highlight !== undefined && m % 12 === highlight ? 'now' : ''}`}>
            <rect x={xOf(m)} y={0} width={w - 1} height={118} rx="2" />
            {x && <text x={xOf(m) + w / 2} y={104}>{label(x)}</text>}
            {m % 12 === 0 && <text className="fb-num" x={xOf(m) + w / 2} y={116}>C{Math.floor(m / 12) - 1}</text>}
          </g>
        );
      })}
      {Array.from({ length: end - start }, (_, i) => start + i)
        .filter((m) => [1, 3, 6, 8, 10].includes(m % 12))
        .map((m) => {
          const x = at(m);
          const cx = xOf(m - 1) + w;
          return (
            <g key={m} className={`key black ${x ? `fb-note ${x.role}` : ''}`}>
              <rect x={cx - w * 0.32} y={0} width={w * 0.64} height={70} rx="2" />
              {x && <text x={cx} y={60}>{label(x)}</text>}
            </g>
          );
        })}
    </svg>
  );
}
