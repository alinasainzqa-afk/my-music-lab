import Dexie, { Table } from 'dexie';
import { Score, newId } from '../domain/score';
import { validateScore } from '../domain/validation';
import type { Dimension } from '../learning/concepts';
import type { DrillKind, DrillProgress, DrillSettings, VoiceRange } from '../learning/drills';
import type { Progression } from '../domain/harmony';
import type { StyleId } from '../improv/styles';
import { Evidence, WEIGHT, seedEvidence } from '../learning/skills';

export type Difficulty = 'beginner' | 'intermediate' | 'advanced' | 'unrated';

export interface Project {
  id: string;
  title: string;
  artist: string;
  genre: string;
  source: string;
  notes: string;
  difficulty: Difficulty;
  createdAt: number;
  updatedAt: number;
  score: Score;
  /** Where the score came from, for automatic imports that need review (TD-010). */
  provenance?: Provenance;
}

export interface Provenance {
  kind: 'midi-import' | 'musicxml-import';
  file: string;
  /** True until the user marks the draft as reviewed */
  draft: boolean;
  warnings: string[];
  importedAt: number;
}

export interface ScoreVersion {
  id: string;
  projectId: string;
  label: string;
  createdAt: number;
  score: Score;
}

export class MusicLabDB extends Dexie {
  projects!: Table<Project, string>;
  versions!: Table<ScoreVersion, string>;
  evidence!: Table<Evidence, string>;
  drills!: Table<DrillProgress, DrillKind>;
  settings!: Table<{ key: string; value: unknown }, string>;
  takes!: Table<Take, string>;
  ideas!: Table<Idea, string>;
  constructor(name = 'my-music-lab') {
    super(name);
    this.version(1).stores({
      projects: 'id, title, updatedAt, genre',
      versions: 'id, projectId, createdAt',
    });
    // Phase 4: learning data (additive; existing projects are untouched)
    this.version(2).stores({
      projects: 'id, title, updatedAt, genre',
      versions: 'id, projectId, createdAt',
      evidence: 'id, conceptId, at, drill, source',
      drills: 'kind',
      settings: 'key',
    });
    // Phase 5: recordings and the idea board (additive)
    this.version(3).stores({
      projects: 'id, title, updatedAt, genre',
      versions: 'id, projectId, createdAt',
      evidence: 'id, conceptId, at, drill, source',
      drills: 'kind',
      settings: 'key',
      takes: 'id, createdAt',
      ideas: 'id, updatedAt, kind, projectId',
    });
  }
}

export class ProjectRepository {
  constructor(private db: MusicLabDB) {}

  list(): Promise<Project[]> {
    return this.db.projects.orderBy('updatedAt').reverse().toArray();
  }

  get(id: string): Promise<Project | undefined> {
    return this.db.projects.get(id);
  }

  async create(meta: Partial<Omit<Project, 'id' | 'score' | 'createdAt' | 'updatedAt'>> & { score: Score }): Promise<Project> {
    const now = Date.now();
    const p: Project = {
      id: newId('prj'),
      title: meta.title ?? meta.score.title,
      artist: meta.artist ?? '',
      genre: meta.genre ?? '',
      source: meta.source ?? '',
      notes: meta.notes ?? '',
      difficulty: meta.difficulty ?? 'unrated',
      createdAt: now,
      updatedAt: now,
      score: meta.score,
      ...(meta.provenance ? { provenance: meta.provenance } : {}),
    };
    await this.db.projects.add(p);
    return p;
  }

  /** Refuses to persist a structurally invalid score (errors, not warnings). */
  async save(p: Project): Promise<Project> {
    const errors = validateScore(p.score).filter((i) => i.level === 'error');
    if (errors.length) throw new Error(`No se guarda una partitura inválida: ${errors[0].message}`);
    const next = { ...p, title: p.score.title, updatedAt: Date.now() };
    await this.db.projects.put(next);
    return next;
  }

  async remove(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.projects, this.db.versions, async () => {
      await this.db.versions.where('projectId').equals(id).delete();
      await this.db.projects.delete(id);
    });
  }

  async saveVersion(projectId: string, label: string, score: Score): Promise<ScoreVersion> {
    const v: ScoreVersion = { id: newId('v'), projectId, label, createdAt: Date.now(), score: structuredClone(score) };
    await this.db.versions.add(v);
    return v;
  }

  listVersions(projectId: string): Promise<ScoreVersion[]> {
    return this.db.versions.where('projectId').equals(projectId).reverse().sortBy('createdAt');
  }

  async deleteVersion(id: string): Promise<void> {
    await this.db.versions.delete(id);
  }

  /** Full local backup as a JSON-serializable object (projects, versions, learning data, ideas and recordings). */
  async exportBackup(): Promise<Backup> {
    const takes = await this.db.takes.toArray();
    return {
      format: 'my-music-lab-backup',
      version: 3,
      exportedAt: new Date().toISOString(),
      projects: await this.db.projects.toArray(),
      versions: await this.db.versions.toArray(),
      evidence: await this.db.evidence.toArray(),
      drills: await this.db.drills.toArray(),
      settings: await this.db.settings.toArray(),
      ideas: await this.db.ideas.toArray(),
      takes: await Promise.all(takes.map(async ({ blob, ...t }) => ({ ...t, audio: await blobToBase64(blob) }))),
    };
  }

  /** Merge a backup in (existing ids are overwritten by the backup copy). */
  async importBackup(b: Backup): Promise<{ projects: number; versions: number }> {
    if (b?.format !== 'my-music-lab-backup' || ![1, 2, 3].includes(b.version)) throw new Error('No es un archivo de backup de My Music Lab');
    for (const p of b.projects) {
      const errors = validateScore(p.score).filter((i) => i.level === 'error');
      if (errors.length) throw new Error(`El proyecto "${p.title}" del backup es inválido: ${errors[0].message}`);
    }
    const takes = (b.takes ?? []).map(({ audio, ...t }) => ({ ...t, blob: base64ToBlob(audio, t.mime) }));
    await this.db.transaction('rw', [this.db.projects, this.db.versions, this.db.evidence, this.db.drills, this.db.settings, this.db.ideas, this.db.takes], async () => {
      await this.db.projects.bulkPut(b.projects);
      await this.db.versions.bulkPut(b.versions);
      if (b.evidence) await this.db.evidence.bulkPut(b.evidence);
      if (b.drills) await this.db.drills.bulkPut(b.drills);
      if (b.settings) await this.db.settings.bulkPut(b.settings);
      if (b.ideas) await this.db.ideas.bulkPut(b.ideas);
      if (takes.length) await this.db.takes.bulkPut(takes);
    });
    return { projects: b.projects.length, versions: b.versions.length };
  }
}

export interface Backup {
  format: 'my-music-lab-backup';
  /** 1 = projects only (Phases 1–3); 2 adds learning data; 3 adds ideas and recordings (audio as base64) */
  version: 1 | 2 | 3;
  exportedAt: string;
  projects: Project[];
  versions: ScoreVersion[];
  evidence?: Evidence[];
  drills?: DrillProgress[];
  settings?: { key: string; value: unknown }[];
  ideas?: Idea[];
  takes?: (Omit<Take, 'blob'> & { audio: string })[];
}

async function blobToBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function base64ToBlob(s: string, mime: string): Blob {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

// ---------------------------------------------------------------- Creative work (Phase 5)

/** A recording made over a backing track, or an imported sound. Stored only in this browser. */
export interface Take {
  id: string;
  createdAt: number;
  title: string;
  blob: Blob;
  mime: string;
  durationSec: number;
  /** What was playing, so the take can be heard with the band again */
  backing?: { style: StyleId; bpm: number; progression: Progression; countIn: boolean };
  /** Seconds from the start of the recording to the first downbeat of the loop */
  offsetSec?: number;
  source: 'recorded' | 'imported';
}

export type IdeaKind = 'melody' | 'progression' | 'riff' | 'bass line' | 'rhythm' | 'improvisation' | 'sound' | 'text';
export const IDEA_KINDS: IdeaKind[] = ['melody', 'progression', 'riff', 'bass line', 'rhythm', 'improvisation', 'sound', 'text'];
export const IDEA_KIND_LABEL: Record<IdeaKind, string> = { melody: 'melodía', progression: 'progresión', riff: 'riff', 'bass line': 'línea de bajo', rhythm: 'ritmo', improvisation: 'improvisación', sound: 'sonido', text: 'texto' };

export interface Idea {
  id: string;
  createdAt: number;
  updatedAt: number;
  kind: IdeaKind;
  title: string;
  notes: string;
  tags: string[];
  /** For progressions (and improvisations): the harmony and how it was played */
  progression?: Progression;
  style?: StyleId;
  bpm?: number;
  takeId?: string;
  /** Developed into, or attached to, this project */
  projectId?: string;
}

export class CreativeRepository {
  constructor(private db: MusicLabDB) {}

  ideas(): Promise<Idea[]> {
    return this.db.ideas.orderBy('updatedAt').reverse().toArray();
  }

  async saveIdea(i: Omit<Idea, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Idea, 'id' | 'createdAt'>>): Promise<Idea> {
    const now = Date.now();
    const idea: Idea = { ...i, id: i.id ?? newId('idea'), createdAt: i.createdAt ?? now, updatedAt: now };
    await this.db.ideas.put(idea);
    return idea;
  }

  /** Deletes the idea and, if no other idea uses it, its recording. */
  async deleteIdea(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.ideas, this.db.takes, async () => {
      const idea = await this.db.ideas.get(id);
      await this.db.ideas.delete(id);
      if (idea?.takeId && !(await this.db.ideas.filter((x) => x.takeId === idea.takeId).count())) await this.db.takes.delete(idea.takeId);
    });
  }

  takes(): Promise<Take[]> {
    return this.db.takes.orderBy('createdAt').reverse().toArray();
  }

  take(id: string): Promise<Take | undefined> {
    return this.db.takes.get(id);
  }

  async saveTake(t: Omit<Take, 'id' | 'createdAt'>): Promise<Take> {
    const take: Take = { ...t, id: newId('take'), createdAt: Date.now() };
    await this.db.takes.add(take);
    return take;
  }

  async renameTake(id: string, title: string): Promise<void> {
    await this.db.takes.update(id, { title });
  }

  async deleteTake(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.ideas, this.db.takes, async () => {
      await this.db.takes.delete(id);
      await this.db.ideas.filter((x) => x.takeId === id).modify((x) => void delete x.takeId);
    });
  }

  ideasForProject(projectId: string): Promise<Idea[]> {
    return this.db.ideas.where('projectId').equals(projectId).toArray();
  }

  /** Last improvisation setup, so the workspace reopens where you left it */
  async lastJam(): Promise<{ style: StyleId; bpm: number; progression: Progression } | undefined> {
    return (await this.db.settings.get('improv.last'))?.value as never;
  }

  async saveJam(j: { style: StyleId; bpm: number; progression: Progression }): Promise<void> {
    await this.db.settings.put({ key: 'improv.last', value: j });
  }
}

// ---------------------------------------------------------------- Learning (Phase 4)

export interface MusicianProfile {
  background: string;
  instruments: { id: string; years: string; note: string }[];
  goals: string;
  voiceRange: VoiceRange;
  clefs: DrillSettings['clefs'];
  /** When the self-report from the brief was added (null if the user removed it) */
  seededAt: number | null;
}

export const DEFAULT_PROFILE: MusicianProfile = {
  background: 'Unos 8 años de violín, además de guitarra; tocó en ensambles y orquestas. Lee clave de Sol con fluidez, armonía básica sólida, buen oído relativo. Vuelve después de unos 3 años sin práctica regular.',
  instruments: [
    { id: 'violin', years: '~8', note: 'ensambles, orquestas' },
    { id: 'guitar', years: '', note: '' },
  ],
  goals: '',
  voiceRange: 'mid',
  clefs: 'both',
  seededAt: null,
};

export class LearningRepository {
  constructor(private db: MusicLabDB) {}

  async allEvidence(): Promise<Evidence[]> {
    return this.db.evidence.toArray();
  }

  async addEvidence(e: Omit<Evidence, 'id'>): Promise<Evidence> {
    const x = { ...e, id: newId('ev') } as Evidence;
    await this.db.evidence.add(x);
    return x;
  }

  drillEvidence(kind: DrillKind): Promise<Evidence[]> {
    return this.db.evidence.where('drill').equals(kind).toArray();
  }

  async progress(kind: DrillKind): Promise<DrillProgress> {
    return (await this.db.drills.get(kind)) ?? { kind, level: 1, recent: [] };
  }

  async allProgress(): Promise<DrillProgress[]> {
    return this.db.drills.toArray();
  }

  async saveProgress(p: DrillProgress): Promise<void> {
    await this.db.drills.put(p);
  }

  private loading: Promise<MusicianProfile> | null = null;

  /**
   * Profile, seeding the brief's self-report on first use. Seeding is checked inside the write
   * transaction (and concurrent callers share one promise), so it happens exactly once even when
   * several screens ask at the same time.
   */
  profile(now = Date.now()): Promise<MusicianProfile> {
    this.loading ??= this.db
      .transaction('rw', this.db.settings, this.db.evidence, async () => {
        const row = await this.db.settings.get('profile');
        if (row) return row.value as MusicianProfile;
        const p: MusicianProfile = { ...DEFAULT_PROFILE, seededAt: now };
        await this.db.evidence.bulkAdd(seedEvidence(now, () => newId('ev')));
        await this.db.settings.put({ key: 'profile', value: p });
        return p;
      })
      .finally(() => {
        this.loading = null;
      });
    return this.loading;
  }

  async saveProfile(p: MusicianProfile): Promise<void> {
    await this.db.settings.put({ key: 'profile', value: p });
  }

  /** Replace the self-report for one concept/dimension (null removes it). */
  async setSelfReport(conceptId: string, dimension: Dimension, score: number | null, at: number, note = 'Edited in Profile'): Promise<void> {
    await this.db.transaction('rw', this.db.evidence, async () => {
      const old = await this.db.evidence.where('conceptId').equals(conceptId).filter((e) => e.source === 'self-report' && e.dimension === dimension).primaryKeys();
      await this.db.evidence.bulkDelete(old);
      if (score !== null) await this.db.evidence.add({ id: newId('ev'), conceptId, dimension, score, weight: WEIGHT['self-report'], at, source: 'self-report', note });
    });
  }

  /** Delete all learning data (evidence and drill levels); the profile text is kept. */
  async resetLearning(): Promise<void> {
    await this.db.transaction('rw', this.db.evidence, this.db.drills, async () => {
      await this.db.evidence.clear();
      await this.db.drills.clear();
    });
  }
}
