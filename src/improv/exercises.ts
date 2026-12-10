/**
 * Context exercises: a style, a progression and a concrete task. Task texts are computed from the actual
 * chords (in whatever key you chose), so the notes they name are always right.
 */
import { chordName, chordTones, nota, parseChord, pcName } from '../domain/chords';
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
const names = (xs: { step: string; alter: number }[]) => xs.map((x) => nota(x as never)).join(' ');
const thirds = (p: Progression) => uniqueChords(p).map((c) => `${chordName(c)}: ${nota(chordTones(c)[1])}`).join(', ');

export const EXERCISES: Exercise[] = [
  {
    id: 'blues-pentatonic',
    title: 'Pentatónica menor sobre un blues de 12 compases, y después apuntar a las 3ª',
    style: 'blues-shuffle',
    progression: (k) => defaultProgression('blues-shuffle', k),
    focus: 'blues',
    concept: 'th.modes',
    task: (p) => [
      `Tocá solo la pentatónica menor de ${nota(p.key.tonic)} (${names(scaleNotes(p.key.tonic, 'minor-pentatonic'))}) durante dos vueltas. Frases cortas, dejá aire.`,
      `Después caé en la 3ª de cada acorde cuando cambia (${thirds(p)}). Esas 3ª no están en la pentatónica: eso es lo que hace que la línea siga la armonía.`,
      `Última vuelta: estirá o deslizá la ♭3 (${nota(scaleNotes(p.key.tonic, 'blues')[1])}) hacia la 3ª mayor del I7.`,
    ],
  },
  {
    id: 'ii-v-i-guide-tones',
    title: 'Notas guía sobre ii–V–I',
    style: 'jazz-swing',
    progression: (k) => defaultProgression('jazz-swing', k),
    focus: 'dorian',
    concept: 'h.cadences',
    task: (p) => {
      const cs = uniqueChords(p);
      const guide = cs.map((c) => `${chordName(c)}: ${nota(chordTones(c)[1])}/${nota(chordTones(c)[3] ?? chordTones(c)[2])}`).join(', ');
      return [
        `Tocá solo la 3ª y la 7ª de cada acorde (${guide}), una por compás, en notas largas.`,
        'Fijate cómo la 7ª de cada acorde baja un semitono a la 3ª del siguiente: esa línea es la armonía.',
        'Después adorná: llegá a cada nota guía desde un semitono abajo, en el tiempo anterior.',
      ];
    },
  },
  {
    id: 'grunge-riff',
    title: 'Escribí un riff de dos compases que funcione sobre todos los power chords',
    style: 'grunge',
    progression: (k) => defaultProgression('grunge', k),
    focus: 'minor-pentatonic',
    concept: 'inst.guitar',
    task: (p) => [
      `Usá la pentatónica menor de ${nota(p.key.tonic)} en las cuerdas graves (${names(scaleNotes(p.key.tonic, 'minor-pentatonic'))}).`,
      `Todas las fundamentales (${uniqueChords(p).map((c) => nota(c.root)).join(', ')}) están en esa escala, así que un riff hecho con ella encaja en toda la vuelta. Chequeá de oído qué notas chocan con qué acorde.`,
      'Que el riff sea rítmico: acentos en los contratiempos contra el redoblante. Después guardalo como idea (riff) con una grabación.',
    ],
  },
  {
    id: 'bossa-colour',
    title: 'Bossa nova: escuchar las 9ª y el dominante secundario',
    style: 'bossa',
    progression: (k) => defaultProgression('bossa', k),
    focus: 'lydian',
    concept: 'th.modes',
    task: (p) => {
      const cs = uniqueChords(p);
      const sec = cs.find((c) => c.kind === '7' && !samePcName(c, p));
      return [
        `Sobre el ${pcName(p.key.tonic)}maj7, tocá su 9ª y su ♯11 (${names(scaleNotes(p.key.tonic, 'lydian').filter((_, i) => i === 1 || i === 3))}) en notas largas: el voicing de la guitarra ya tiene la 9ª.`,
        sec ? `${pcName(sec.root)}7 es el V del V: su 3ª (${nota(chordTones(sec)[1])}) no está en ${keyLabel(p.key)}. Marcá esa nota cuando llega el acorde.` : 'Encontrá el acorde que está fuera de la tonalidad y marcá su 3ª.',
        'Tocá suave y un poco atrás del tiempo. La bossa es contención.',
      ];
    },
  },
  {
    id: 'son-clave',
    title: 'Son: frasear con la clave',
    style: 'son',
    progression: (k) => defaultProgression('son', k),
    focus: 'major-pentatonic',
    concept: 'inst.violin',
    task: (p) => [
      'Escuchá dos compases de clave (3–2). Aplaudila y después tocá una sola nota justo en los golpes de la clave.',
      `Ahora una melodía con la pentatónica mayor de ${nota(p.key.tonic)}: empezá las frases del lado "3" de la clave y descansá del lado "2".`,
      'Anticipá los cambios de acorde como hace el bajo: tocá la fundamental del acorde nuevo en el 4 del compás anterior.',
    ],
  },
  {
    id: 'cumbia-harmonic-minor',
    title: 'Cumbia: la sensible sobre el V7',
    style: 'cumbia',
    progression: (k) => defaultProgression('cumbia', k),
    focus: 'harmonic-minor',
    concept: 'th.modes',
    task: (p) => {
      const lt = scaleNotes(p.key.tonic, 'harmonic-minor')[6];
      return [
        `Usá ${nota(p.key.tonic)} menor natural sobre los tres primeros acordes.`,
        `Cuando llega el V7, subí la 7ª: ${nota(lt)} en vez de ${nota(scaleNotes(p.key.tonic, 'aeolian')[6])}. Es la 3ª del V7 y tira hacia arriba, a ${nota(p.key.tonic)}.`,
        'Repetí un motivo corto y cambiá solo esa nota cuando cambia la armonía.',
      ];
    },
  },
];

function samePcName(c: ReturnType<typeof parseChord> & object, p: Progression): boolean {
  // The dominant on the key's 5th degree is the plain V7, not a secondary dominant
  return pcName(c.root) === pcName(scaleNotes(p.key.tonic, p.key.mode === 'major' ? 'ionian' : 'harmonic-minor')[4]);
}
