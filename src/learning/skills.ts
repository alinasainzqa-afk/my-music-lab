/**
 * Skill state from evidence (MUSIC_DOMAIN_MODEL: per concept, per dimension, with decay).
 *
 * - `level`: what the evidence shows (0–1), recency-weighted so recent results dominate.
 * - `confidence`: how much we trust that level *today*: grows with the amount of evidence and decays
 *   with time since the last piece of evidence (half-life 120 days).
 * The UI shows words, never percentages.
 */
import { CONCEPTS, Concept, DIMENSIONS, Dimension, conceptById } from './concepts';
import type { DrillKind } from './drills';

export type EvidenceSource = 'exercise' | 'self-report' | 'lesson' | 'practice-log';

export interface Evidence {
  id: string;
  conceptId: string;
  dimension: Dimension;
  /** 0–1 */
  score: number;
  /** Relative weight: one exercise answer 0.25, a self-report 2, a practice log 0.5, a lesson 1 */
  weight: number;
  at: number;
  source: EvidenceSource;
  drill?: DrillKind;
  level?: number;
  item?: string;
  answer?: string;
  note?: string;
}

export const WEIGHT: Record<EvidenceSource, number> = { exercise: 0.25, 'self-report': 2, 'practice-log': 0.5, lesson: 1 };

const DAY = 86_400_000;
const RECENCY_HALF_LIFE = 30 * DAY;
const CONFIDENCE_HALF_LIFE = 120 * DAY;

export interface DimensionState {
  level: number | null;
  confidence: number;
  count: number;
  lastAt?: number;
  /** True when every piece of evidence is self-reported */
  selfReportedOnly: boolean;
}

export type Status = 'new' | 'theory-only' | 'refresh' | 'developing' | 'solid';
export const STATUS_LABEL: Record<Status, string> = {
  new: 'Nuevo',
  'theory-only': 'Solo teoría',
  refresh: 'Para repasar',
  developing: 'En desarrollo',
  solid: 'Sólido',
};

export interface ConceptState {
  concept: Concept;
  dims: Record<Dimension, DimensionState>;
  status: Status;
}

export function dimensionState(ev: Evidence[], now: number): DimensionState {
  if (!ev.length) return { level: null, confidence: 0, count: 0, selfReportedOnly: false };
  const newest = Math.max(...ev.map((e) => e.at));
  let num = 0;
  let den = 0;
  for (const e of ev) {
    const w = e.weight * 0.5 ** ((newest - e.at) / RECENCY_HALF_LIFE);
    num += w * e.score;
    den += w;
  }
  const amount = den;
  const confidence = (1 - Math.exp(-amount / 1.5)) * 0.5 ** (Math.max(0, now - newest) / CONFIDENCE_HALF_LIFE);
  return { level: den ? num / den : null, confidence, count: ev.length, lastAt: newest, selfReportedOnly: ev.every((e) => e.source === 'self-report') };
}

const PRACTICAL: Dimension[] = ['recognition', 'execution', 'application'];

export function statusOf(d: Record<Dimension, DimensionState>): Status {
  const practical = PRACTICAL.map((k) => d[k]).filter((x) => x.level !== null);
  const any = DIMENSIONS.some((k) => d[k].level !== null);
  if (!any) return 'new';
  const strong = practical.filter((x) => x.level! >= 0.75);
  if (strong.some((x) => x.confidence >= 0.5)) return 'solid';
  // Known (fair or strong) but the evidence is too old or too thin to trust today
  const known = practical.filter((x) => x.level! >= 0.5);
  if (known.length && known.every((x) => x.confidence < 0.5)) return 'refresh';
  const theory = d.theory;
  if (theory.level !== null && theory.level >= 0.6 && practical.every((x) => x.level! < 0.5)) return 'theory-only';
  if (!practical.length && (theory.level !== null || d.familiarity.level !== null)) return theory.level !== null && theory.level >= 0.6 ? 'theory-only' : 'developing';
  return 'developing';
}

export function conceptStates(evidence: Evidence[], now: number): ConceptState[] {
  return CONCEPTS.map((concept) => {
    const mine = evidence.filter((e) => e.conceptId === concept.id);
    const dims = Object.fromEntries(DIMENSIONS.map((k) => [k, dimensionState(mine.filter((e) => e.dimension === k), now)])) as Record<Dimension, DimensionState>;
    return { concept, dims, status: statusOf(dims) };
  });
}

/** Words for a level; null when there is no evidence. */
export function levelWord(d: DimensionState): string {
  if (d.level === null) return 'sin datos';
  const w = d.level >= 0.75 ? 'firme' : d.level >= 0.5 ? 'aceptable' : 'flojo';
  return d.confidence < 0.25 ? `${w} (dato viejo)` : w;
}

export function ago(at: number, now: number): string {
  const days = Math.floor((now - at) / DAY);
  if (days < 1) return 'hoy';
  if (days < 2) return 'ayer';
  if (days < 45) return `hace ${days} días`;
  if (days < 540) return `hace ${Math.round(days / 30)} meses`;
  return `hace ${Math.round(days / 365)} años`;
}

// ---------------------------------------------------------------- Recommendations

export interface Recommendation {
  concept: Concept;
  /** Other concepts with the same reason and drill, merged into this card */
  also: Concept[];
  reason: string;
  drill?: DrillKind;
  priority: number;
}

/** Recent exercise results for a concept, newest first. */
function recentExercise(evidence: Evidence[], conceptId: string, n = 12) {
  return evidence.filter((e) => e.conceptId === conceptId && e.source === 'exercise').sort((a, b) => b.at - a.at).slice(0, n);
}

export function recommendations(evidence: Evidence[], now: number, max = 4): Recommendation[] {
  const states = conceptStates(evidence, now);
  const byId = new Map(states.map((s) => [s.concept.id, s]));
  const out: Omit<Recommendation, 'also'>[] = [];
  for (const s of states) {
    const c = s.concept;
    const drill = c.drills[0];
    const recent = recentExercise(evidence, c.id);
    const wrong = recent.filter((e) => e.score < 1).length;
    if (recent.length >= 6 && wrong / recent.length > 0.35) {
      out.push({ concept: c, drill, priority: 1, reason: `${wrong} de tus últimas ${recent.length} respuestas acá estuvieron mal. Vale la pena otra vuelta corta mientras está fresco.` });
      continue;
    }
    if (!drill) continue;
    if (s.status === 'refresh') {
      const last = Math.max(...Object.values(s.dims).map((d) => d.lastAt ?? 0));
      const self = Object.values(s.dims).every((d) => d.level === null || d.selfReportedOnly);
      out.push({ concept: c, drill, priority: 2, reason: `${self ? 'Dijiste que esto lo sabías' : 'Esto lo mostraste bien'}, pero el último dato es de ${ago(last, now)}. Un chequeo rápido te dice si sigue ahí.` });
    } else if (s.status === 'theory-only') {
      out.push({ concept: c, drill, priority: 3, reason: 'La teoría la sabés; lo que falta es reconocerlo de oído.' });
    } else if (s.status === 'new' || s.status === 'developing') {
      const ready = (c.requires ?? []).every((r) => byId.get(r)?.status === 'solid');
      if (ready && (c.requires?.length ?? 0) > 0)
        out.push({ concept: c, drill, priority: 4, reason: `Próximo paso: se apoya en ${c.requires!.map((r) => conceptById(r)!.name.toLowerCase()).join(' y ')}, que ya mostraste que tenés sólido.` });
      else if (s.status === 'developing' && recent.length)
        out.push({ concept: c, drill, priority: 5, reason: 'En curso: seguí hasta que salga bien de forma constante.' });
    }
  }
  // One card per drill and reason kind: "seconds, thirds and sixths" rather than three identical cards.
  const merged: Recommendation[] = [];
  for (const r of out.sort((a, b) => a.priority - b.priority)) {
    const same = merged.find((m) => m.drill === r.drill && m.priority === r.priority && r.priority !== 1);
    if (same) same.also.push(r.concept);
    else merged.push({ ...r, also: [] });
  }
  return merged.slice(0, max);
}

/** Card title for a (possibly merged) recommendation. */
export function recommendationTitle(r: Recommendation): string {
  if (!r.also.length) return r.concept.name;
  const names = [r.concept, ...r.also].map((c, i) => {
    const n = c.name.replace(/ \(.*\)$/, ''); // "Terceras (3m, 3M)" → "Terceras"
    return i ? n[0].toLowerCase() + n.slice(1) : n;
  });
  return `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`;
}

// ---------------------------------------------------------------- Seed from the brief

export interface SeedItem {
  conceptId: string;
  dimension: Dimension;
  score: number;
  note: string;
}

/**
 * What the project brief says about the musician: violin ~8 years, guitar, ensembles and orchestras,
 * fluent treble clef, solid basic harmony, good relative ear; about 3 years without practice.
 * Stored as self-reported evidence dated three years back, so it reads as "to refresh", not "new".
 * Everything is editable in the Profile.
 */
export const BRIEF_SEED: SeedItem[] = [
  { conceptId: 'read.treble', dimension: 'execution', score: 0.9, note: 'Lee clave de Sol con fluidez' },
  { conceptId: 'inst.violin', dimension: 'execution', score: 0.85, note: 'Unos 8 años de violín' },
  { conceptId: 'inst.violin', dimension: 'application', score: 0.8, note: 'Ensambles y orquestas' },
  { conceptId: 'inst.guitar', dimension: 'execution', score: 0.7, note: 'Toca la guitarra' },
  { conceptId: 'th.keys', dimension: 'theory', score: 0.85, note: 'Armonía básica sólida' },
  { conceptId: 'ch.triads', dimension: 'theory', score: 0.8, note: 'Armonía básica sólida' },
  { conceptId: 'h.progressions', dimension: 'theory', score: 0.7, note: 'Armonía básica sólida' },
  { conceptId: 'h.cadences', dimension: 'theory', score: 0.7, note: 'Armonía básica sólida' },
  ...['int.seconds', 'int.thirds', 'int.perfect', 'int.sixths'].map((conceptId) => ({ conceptId, dimension: 'recognition' as Dimension, score: 0.75, note: 'Buen oído relativo (dato general: todos los grupos de intervalos arrancan igual hasta que los entrenás)' })),
  { conceptId: 'h.scale-degrees', dimension: 'recognition', score: 0.7, note: 'Buen oído relativo' },
  { conceptId: 'ch.triads', dimension: 'recognition', score: 0.75, note: 'Buen oído relativo' },
];

export function seedEvidence(now: number, newId: () => string, yearsAgo = 3): Evidence[] {
  const at = now - yearsAgo * 365 * DAY;
  return BRIEF_SEED.map((s) => ({ id: newId(), conceptId: s.conceptId, dimension: s.dimension, score: s.score, weight: WEIGHT['self-report'], at, source: 'self-report', note: s.note }));
}
