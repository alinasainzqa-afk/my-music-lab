/**
 * Context exercises: a style, a progression and a concrete task. Task texts are computed from the actual
 * chords (in whatever key you chose), so the notes they name are always right.
 */
import { chordTones, parseChord, pcName } from '../domain/chords';
import { Key, Progression, ScaleId, keyLabel, scaleNotes } from '../domain/harmony';
import { StyleId, defaultProgression } from './styles';

export interface Exercise {
  id: string;
  title: string;
  style: StyleId;
  /** Progression for this exercise (default key of the style unless the user transposes) */
  progression: (key?: Key) => Progression;
  /** Steps, computed from the progression */
  task: (p: Progression) => string[];
  /** Scale to show first */
  focus?: ScaleId;
  /** Academy concept and dimension a "how did it go" log counts towards */
  concept: string;
}

const uniqueChords = (p: Progression) => [...new Set(p.chords.map((c) => c.symbol))].map((s) => parseChord(s)!);
const names = (xs: { step: string; alter: number }[]) => xs.map((x) => pcName(x as never)).join(' ');
const thirds = (p: Progression) => uniqueChords(p).map((c) => `${pcName(c.root)}${c.kind}: ${pcName(chordTones(c)[1])}`).join(', ');

export const EXERCISES: Exercise[] = [
  {
    id: 'blues-pentatonic',
    title: 'Minor pentatonic over a 12-bar blues, then aim for the 3rds',
    style: 'blues-shuffle',
    progression: (k) => defaultProgression('blues-shuffle', k),
    focus: 'blues',
    concept: 'th.modes',
    task: (p) => [
      `Play only ${pcName(p.key.tonic)} minor pentatonic (${names(scaleNotes(p.key.tonic, 'minor-pentatonic'))}) for two choruses. Short phrases, leave space.`,
      `Then land on each chord's 3rd when the chord changes (${thirds(p)}). Those 3rds are not in the pentatonic: that's what makes the line follow the changes.`,
      `Last chorus: bend or slide the ♭3 (${pcName(scaleNotes(p.key.tonic, 'blues')[1])}) up towards the major 3rd of the I7.`,
    ],
  },
  {
    id: 'ii-v-i-guide-tones',
    title: 'Guide tones on ii–V–I',
    style: 'jazz-swing',
    progression: (k) => defaultProgression('jazz-swing', k),
    focus: 'dorian',
    concept: 'h.cadences',
    task: (p) => {
      const cs = uniqueChords(p);
      const guide = cs.map((c) => `${pcName(c.root)}${c.kind}: ${pcName(chordTones(c)[1])}/${pcName(chordTones(c)[3] ?? chordTones(c)[2])}`).join(', ');
      return [
        `Play only the 3rd and 7th of each chord (${guide}), one per bar, in long notes.`,
        'Notice how the 7th of each chord falls a half step to the 3rd of the next: that line is the harmony.',
        'Then decorate: approach each guide tone from a half step below on the beat before.',
      ];
    },
  },
  {
    id: 'grunge-riff',
    title: 'Write a two-bar riff that fits every power chord',
    style: 'grunge',
    progression: (k) => defaultProgression('grunge', k),
    focus: 'minor-pentatonic',
    concept: 'inst.guitar',
    task: (p) => [
      `Use ${pcName(p.key.tonic)} minor pentatonic on the low strings (${names(scaleNotes(p.key.tonic, 'minor-pentatonic'))}).`,
      `Every chord root (${uniqueChords(p).map((c) => pcName(c.root)).join(', ')}) is in that scale, so a riff built from it fits the whole loop. Check by ear which notes clash with which chord.`,
      'Keep the riff rhythmic: accents on the off-beats against the snare. Then save it as an idea (riff) with a recording.',
    ],
  },
  {
    id: 'bossa-colour',
    title: 'Bossa nova: hear the 9ths and the secondary dominant',
    style: 'bossa',
    progression: (k) => defaultProgression('bossa', k),
    focus: 'lydian',
    concept: 'th.modes',
    task: (p) => {
      const cs = uniqueChords(p);
      const sec = cs.find((c) => c.kind === '7' && !samePcName(c, p));
      return [
        `Over the ${pcName(p.key.tonic)}maj7, play its 9th and ♯11 (${names(scaleNotes(p.key.tonic, 'lydian').filter((_, i) => i === 1 || i === 3))}) as long notes: the guitar voicing already has the 9th.`,
        sec ? `${pcName(sec.root)}7 is the V of the V: its 3rd (${pcName(chordTones(sec)[1])}) is not in ${keyLabel(p.key)}. Hit that note when the chord arrives.` : 'Find the chord outside the key and hit its 3rd.',
        'Play softly and behind the beat. Bossa is about restraint.',
      ];
    },
  },
  {
    id: 'son-clave',
    title: 'Son: phrase with the clave',
    style: 'son',
    progression: (k) => defaultProgression('son', k),
    focus: 'major-pentatonic',
    concept: 'inst.violin',
    task: (p) => [
      'Listen to two bars of clave (3–2). Clap it, then play a single note on exactly the clave strokes.',
      `Now a melody from ${pcName(p.key.tonic)} major pentatonic, starting phrases on the "3" side of the clave and resting on the "2" side.`,
      'Anticipate the chord changes like the bass does: play the new chord\'s root on beat 4 of the bar before.',
    ],
  },
  {
    id: 'cumbia-harmonic-minor',
    title: 'Cumbia: the leading tone over V7',
    style: 'cumbia',
    progression: (k) => defaultProgression('cumbia', k),
    focus: 'harmonic-minor',
    concept: 'th.modes',
    task: (p) => {
      const lt = scaleNotes(p.key.tonic, 'harmonic-minor')[6];
      return [
        `Use ${pcName(p.key.tonic)} natural minor over the first three chords.`,
        `When the V7 arrives, raise the 7th: ${pcName(lt)} instead of ${pcName(scaleNotes(p.key.tonic, 'aeolian')[6])}. It's the 3rd of the V7 and pulls up to ${pcName(p.key.tonic)}.`,
        'Repeat a short motif and change only that one note when the harmony changes.',
      ];
    },
  },
];

function samePcName(c: ReturnType<typeof parseChord> & object, p: Progression): boolean {
  // The dominant on the key's 5th degree is the plain V7, not a secondary dominant
  return pcName(c.root) === pcName(scaleNotes(p.key.tonic, p.key.mode === 'major' ? 'ionian' : 'harmonic-minor')[4]);
}
