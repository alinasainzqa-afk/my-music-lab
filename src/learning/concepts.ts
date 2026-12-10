/**
 * Concept catalogue for the Academy. Each concept is tracked on five dimensions (skills.ts).
 * `drills` names the exercise kinds that produce evidence for it; concepts without a drill can
 * only gain evidence from lessons (familiarity) or self-reported practice (execution/application).
 * Lessons are short on purpose: written for a returning musician, not a beginner.
 */
import type { DrillKind } from './drills';

export type Dimension = 'familiarity' | 'theory' | 'recognition' | 'execution' | 'application';
export const DIMENSIONS: Dimension[] = ['familiarity', 'theory', 'recognition', 'execution', 'application'];
export const DIMENSION_LABEL: Record<Dimension, string> = {
  familiarity: 'Familiaridad',
  theory: 'Teoría',
  recognition: 'Reconocimiento',
  execution: 'Ejecución',
  application: 'Aplicación',
};

export type Area = 'Intervalos' | 'Acordes' | 'Armonía' | 'Melodía' | 'Lectura' | 'Voz' | 'Instrumentos' | 'Teoría';
export const AREAS: Area[] = ['Intervalos', 'Acordes', 'Armonía', 'Melodía', 'Lectura', 'Voz', 'Teoría', 'Instrumentos'];

export interface Concept {
  id: string;
  area: Area;
  name: string;
  summary: string;
  /** Paragraphs */
  lesson: string[];
  drills: DrillKind[];
  /** Concepts that should be solid before this one is recommended as "next" */
  requires?: string[];
  /** Dimensions a practice log can speak to (things the app cannot check itself) */
  selfLog?: Dimension[];
}

export const CONCEPTS: Concept[] = [
  {
    id: 'int.seconds', area: 'Intervalos', name: 'Segundas (2m, 2M)', drills: ['interval'],
    summary: 'Semitonos y tonos: la materia prima de cualquier melodía.',
    lesson: [
      'Una segunda menor es un semitono (Mi–Fa, Si–Do); una segunda mayor, dos (Do–Re). Las melodías se mueven sobre todo por segundas, así que reconocerlas tiene menos que ver con el intervalo aislado y más con escuchar en qué grado de la escala estás.',
      'Escuchá la tensión: la segunda menor raspa fuerte cuando suena junta (armónica) y se inclina mucho cuando suena en sucesión, como la sensible que tira hacia la tónica.',
    ],
  },
  {
    id: 'int.thirds', area: 'Intervalos', name: 'Terceras (3m, 3M)', drills: ['interval'],
    summary: 'El intervalo que decide si es mayor o menor.',
    lesson: [
      'Una tercera menor abarca tres semitonos; una mayor, cuatro. Apilando terceras se construyen todos los acordes de la música tonal, y la tercera de abajo de una tríada es la que la hace mayor o menor.',
      'En la guitarra, la 3ª y la 2ª cuerda (Sol y Si) están a una tercera mayor (los demás pares vecinos están a una cuarta). En armonía, la tercera mayor suena luminosa y asentada, la menor más oscura. En melodía, la tercera menor es el intervalo "de llamada" de muchas canciones populares.',
    ],
  },
  {
    id: 'int.perfect', area: 'Intervalos', name: 'Intervalos justos (4J, 5J, 8J)', drills: ['interval'],
    summary: 'Los intervalos abiertos, huecos, con los que se afinan los instrumentos.',
    lesson: [
      'La cuarta (5 semitonos), la quinta (7) y la octava (12) se llaman justas porque en su forma básica son consonantes, y al alterarse pasan a disminuidas o aumentadas, nunca a mayores o menores.',
      'Tu violín está afinado en quintas (Sol–Re–La–Mi), así que la quinta es probablemente el intervalo que más escuchaste. La cuarta es el mismo par de notas invertido: las cuerdas graves de la guitarra (Mi–La–Re–Sol) están afinadas en cuartas. Si dudás entre las dos, preguntate si la nota de arriba suena a casa (cuarta ascendente, como un bajo V–I) o si es la de abajo (quinta).',
    ],
  },
  {
    id: 'int.tritone', area: 'Intervalos', name: 'Tritono', drills: ['interval'], requires: ['int.perfect'],
    summary: 'Seis semitonos: el corazón inestable de la séptima de dominante.',
    lesson: [
      'El tritono (cuarta aumentada o quinta disminuida, seis semitonos) parte la octava justo a la mitad. Invertido, sigue siendo un tritono.',
      'Está entre la 3ª y la 7ª de todo acorde de séptima de dominante (Si–Fa en G7), y su resolución hacia adentro (Si→Do, Fa→Mi) es el motor de la cadencia V7–I. Escuchalo como una quinta "a la que le falta un semitono" o una cuarta "que se pasó de ancha".',
    ],
  },
  {
    id: 'int.sixths', area: 'Intervalos', name: 'Sextas (6m, 6M)', drills: ['interval'], requires: ['int.thirds'],
    summary: 'Terceras invertidas: cálidas y amplias.',
    lesson: [
      'Una sexta menor son ocho semitonos; una mayor, nueve. Son las inversiones de la tercera mayor y la tercera menor (Do–Mi es una tercera mayor; Mi–Do de arriba es una sexta menor).',
      'Las sextas son el intervalo clásico de las dobles cuerdas y de las segundas voces del segundo violín. Truco: si escuchás la tercera que la sexta invierte, dala vuelta mentalmente; sexta mayor ↔ tercera menor.',
    ],
  },
  {
    id: 'int.sevenths', area: 'Intervalos', name: 'Séptimas (7m, 7M)', drills: ['interval'], requires: ['int.sixths'],
    summary: 'Casi una octava: el color de los acordes de séptima.',
    lesson: [
      'Una séptima menor son diez semitonos y una mayor once: a un tono y a un semitono de la octava.',
      'La séptima menor es la 7ª de los acordes de dominante y de los menores con séptima, y suena abierta, blusera. La séptima mayor queda a un semitono de la octava y suena tensa pero dulce, el color de los maj7. Compararla con la octava ayuda: "casi llega" (7M) contra "le falta un paso" (7m).',
    ],
  },
  {
    id: 'ch.triads', area: 'Acordes', name: 'Calidad de las tríadas', drills: ['chord'],
    summary: 'Mayor, menor, disminuida, aumentada.',
    lesson: [
      'Una tríada son dos terceras apiladas. Mayor = 3M + 3m, menor = 3m + 3M, disminuida = 3m + 3m, aumentada = 3M + 3M. La quinta es justa en la mayor y la menor, disminuida en la disminuida y aumentada en la aumentada.',
      'La disminuida suena comprimida y quiere resolver: es el vii° de las tonalidades mayores. La aumentada suena sin resolver y simétrica: todas sus inversiones tienen la misma forma, así que de oído no tiene una fundamental clara.',
    ],
  },
  {
    id: 'ch.sevenths', area: 'Acordes', name: 'Acordes de séptima', drills: ['chord'], requires: ['ch.triads', 'int.sevenths'],
    summary: 'maj7, 7, m7, m7♭5, dim7: el vocabulario del jazz y de mucho pop.',
    lesson: [
      'Sumale una tercera arriba a una tríada: tríada mayor + 7M = maj7 (Do Mi Sol Si); tríada mayor + 7m = séptima de dominante (Do Mi Sol Si♭); tríada menor + 7m = m7 (Do Mi♭ Sol Si♭); tríada disminuida + 7m = semidisminuido m7♭5 (Do Mi♭ Sol♭ Si♭); tríada disminuida + 7ª disminuida = disminuido dim7 (Do Mi♭ Sol♭ Si𝄫).',
      'De oído: el de dominante tiene el tritono y quiere moverse; el maj7 es quieto y brillante; el m7 es suave; el m7♭5 es oscuro y se inclina (es el ii de un ii–V menor); el dim7 es simétrico y tenso, el acorde "de cine mudo".',
    ],
  },
  {
    id: 'h.scale-degrees', area: 'Armonía', name: 'Grados de la escala (centro tonal)', drills: ['degree'],
    summary: 'Escuchar cada nota por su función en la tonalidad.',
    lesson: [
      'El oído relativo se entrena mejor a través de la función: después de escuchar una cadencia, cada nota de la tonalidad tiene un papel reconocible. El 1 es reposo, el 5 es estable pero abierto, el 3 le da color a la tonalidad, el 7 tira hacia el 1, el 4 se inclina hacia el 3, y el 2 y el 6 quieren ir a sus vecinos.',
      'Es la habilidad que te deja tocar de oído, transportar sobre la marcha y aprender melodías rápido. Se transfiere mejor que reconocer intervalos, porque en la música rara vez escuchás intervalos aislados.',
    ],
  },
  {
    id: 'h.chromatic-degrees', area: 'Armonía', name: 'Grados cromáticos', drills: ['degree'], requires: ['h.scale-degrees'],
    summary: '♭3, ♯4, ♭6, ♭7, ♭2: notas prestadas y blue notes.',
    lesson: [
      'Las notas fuera de la escala mayor tienen efectos característicos. ♭3 y ♭7 son las blue notes del blues y el rock. ♭6 y ♭3, prestadas del homónimo menor, oscurecen una tonalidad mayor, como el acorde iv en un tema mayor. ♯4 es el color lidio y la sensible del dominante. ♭2 es el color frigio y flamenco.',
      'Escuchá cada una como una deformación de una vecina diatónica: ♭3 es un 3 bajado, ♯4 un paso ansioso hacia arriba desde el 4.',
    ],
  },
  {
    id: 'h.progressions', area: 'Armonía', name: 'Progresiones diatónicas', drills: ['progression'], requires: ['h.scale-degrees'],
    summary: 'Escuchar I, ii, iii, IV, V, vi en contexto.',
    lesson: [
      'Seguí primero el bajo: la mayoría de las progresiones se reconocen por el movimiento de las fundamentales. Después confirmá la calidad: mayores en I, IV y V; menores en ii, iii y vi.',
      'Los grupos funcionales ayudan cuando dudás. Tónica (I, vi, iii) es reposo, subdominante (IV, ii) se aleja, dominante (V, V7) necesita volver. I–V–vi–IV, ii–V–I y I–vi–IV–V explican una parte enorme de la música popular.',
    ],
  },
  {
    id: 'h.cadences', area: 'Armonía', name: 'Cadencias', drills: [], requires: ['h.progressions'], selfLog: ['application'],
    summary: 'Finales auténticos, plagales, semicadencias y cadencias rotas.',
    lesson: [
      'Auténtica: V(7)–I, el punto final. Plagal: IV–I, el "amén". Semicadencia: termina en V, una coma o una pregunta. Rota: V–vi, la resolución esperada se desvía.',
      'En las partes de orquesta las conociste desde adentro de la textura. Ahora escuchá dónde aterriza una frase: eso te dice la cadencia antes incluso de nombrar los acordes.',
    ],
  },
  {
    id: 'mel.dictation', area: 'Melodía', name: 'Dictado melódico', drills: ['dictation'], requires: ['h.scale-degrees'],
    summary: 'Escribir melodías cortas de oído.',
    lesson: [
      'El dictado combina escuchar grados con memoria de corto plazo. Primero cantá la frase (en silencio sirve), encontrá la tónica y después sacá el contorno (sube, baja, grado o salto) antes de nombrar notas.',
      'Empezá por las notas fuertes: la primera y la última, y la más aguda y la más grave, son las más fáciles de fijar. Después completá los pasos entre ellas.',
    ],
  },
  {
    id: 'read.treble', area: 'Lectura', name: 'Lectura en clave de Sol', drills: ['reading'], selfLog: ['execution'],
    summary: 'Nombrar las notas al instante en clave de Sol, líneas adicionales incluidas.',
    lesson: [
      'Leés clave de Sol hace años, así que esto es velocidad y líneas adicionales. Puntos de referencia: Sol4 en la segunda línea, el Do una línea adicional abajo del pentagrama (Do central), La5 una línea adicional arriba.',
      'En el violín, las líneas adicionales agudas (Mi6 para arriba) son donde la lectura suele frenarse después de un parate.',
    ],
  },
  {
    id: 'read.bass', area: 'Lectura', name: 'Lectura en clave de Fa', drills: ['reading'], selfLog: ['execution'],
    summary: 'La clave de Fa, para partes de bajo y la mano izquierda del piano.',
    lesson: [
      'La clave de Fa marca el Fa3 en la cuarta línea, entre sus dos puntos. Las líneas, de abajo hacia arriba, son Sol Si Re Fa La; los espacios, La Do Mi Sol.',
      'Atajo desde la clave de Sol: en la misma posición del pentagrama, la nota en clave de Fa está dos notas más arriba que en clave de Sol (primera línea: Mi en Sol, Sol en Fa; quinta línea: Fa en Sol, La en Fa). El Do central queda una línea adicional arriba del pentagrama. Las partes de bajo eléctrico y de guitarra suenan una octava más grave de lo escrito; por eso sus claves llevan un 8 chiquito.',
    ],
  },
  {
    id: 'voice.pitch', area: 'Voz', name: 'Entonar (cantar)', drills: ['sing'],
    summary: 'Cantar una nota que escuchás, o un intervalo dado arriba de ella.',
    lesson: [
      'Cantar es la forma más rápida de interiorizar la altura: si podés cantar un intervalo, lo podés reconocer. El ejercicio solo mide qué tan cerca estás, en cents (1/100 de semitono): ±25 cents cuenta como afinado y ±50 como cerca.',
      'La altura se analiza en vivo en esta pestaña. No se graba, no se guarda y no se manda a ningún lado.',
    ],
  },
  {
    id: 'th.keys', area: 'Teoría', name: 'Armaduras y círculo de quintas', drills: [],
    summary: 'Qué sostenidos y bemoles van en cada tonalidad.',
    lesson: [
      'Los sostenidos entran por quintas (Fa Do Sol Re La Mi Si); los bemoles al revés (Si Mi La Re Sol Do Fa). Tonalidad mayor con sostenidos: un semitono arriba del último sostenido. Con bemoles: el penúltimo bemol. La relativa menor está una tercera menor abajo.',
      'Moverse un paso en el círculo de quintas cambia una sola alteración. Por eso las tonalidades vecinas (a un paso) modulan con tanta suavidad.',
    ],
  },
  {
    id: 'th.modes', area: 'Teoría', name: 'Modos de la escala mayor', drills: [], requires: ['th.keys'], selfLog: ['application'],
    summary: 'De jónico a locrio, y la nota que define a cada uno.',
    lesson: [
      'Cada modo es la escala mayor empezada en otro grado. Más útil todavía: cada uno es una escala mayor o menor con una nota característica. Lidio = mayor con ♯4, mixolidio = mayor con ♭7, dórico = menor con ♮6, frigio = menor con ♭2, eólico = menor natural, locrio = menor con ♭2 y ♭5.',
      'Esa nota característica es la que hay que remarcar al improvisar. En Improvisación, la vista de escalas sobre el acorde te la muestra para cada acorde.',
    ],
  },
  {
    id: 'inst.violin', area: 'Instrumentos', name: 'Violín', drills: [], selfLog: ['execution', 'application'],
    summary: 'Técnica y tocar en grupo (autoinformado).',
    lesson: [
      'La app todavía no puede escuchar tu arco ni chequear tu afinación en el instrumento. Registrá acá tu práctica para que el panorama sea honesto. Después de un parate, la afinación en posiciones altas y el control del arco en tempos lentos suelen ser lo último en volver; las escalas en terceras y las notas largas lentas sirven para las dos cosas.',
    ],
  },
  {
    id: 'inst.guitar', area: 'Instrumentos', name: 'Guitarra', drills: [], selfLog: ['execution', 'application'],
    summary: 'Acordes y acompañamiento (autoinformado).',
    lesson: [
      'Registrá acá tu práctica. El arreglador del editor escribe voicings de acompañamiento en las cuatro primeras cuerdas con tablatura, que es buen material para recuperar la mano izquierda: se mueven por pasos chicos (conducción de voces).',
    ],
  },
  {
    id: 'inst.bass', area: 'Instrumentos', name: 'Bajo eléctrico', drills: [], selfLog: ['execution', 'application'], requires: ['read.bass'],
    summary: 'Líneas de bajo (autoinformado).',
    lesson: [
      'El bajo se afina como las cuatro cuerdas graves de la guitarra, una octava abajo (Mi1 La1 Re2 Sol2). El arreglador puede escribir líneas de bajo a partir del cifrado en cuatro estilos. La habilidad nueva principal es leer en clave de Fa.',
    ],
  },
];

export const conceptById = (id: string) => CONCEPTS.find((c) => c.id === id);
