import { useEffect, useRef, useState } from 'react';
import { INSTRUMENTS } from '../domain/instruments';
import { CONCEPTS, DIMENSIONS, DIMENSION_LABEL, Dimension, conceptById } from '../learning/concepts';
import { VOICE_RANGES, VoiceRange } from '../learning/drills';
import { Evidence, ago } from '../learning/skills';
import { LearningRepository, MusicianProfile } from '../persistence/db';
import { fromMidi } from '../domain/pitch';
import { notaOct } from '../domain/chords';

const LEVELS: [string, number][] = [['Firme', 0.85], ['Aceptable', 0.6], ['Flojo', 0.35]];
const WHEN: [string, number][] = [['Hace poco', 0], ['Hace un año, más o menos', 1], ['Hace 3 años o más', 3]];
const YEAR = 365 * 86_400_000;
const levelName = (s: number) => (s >= 0.75 ? 'Firme' : s >= 0.5 ? 'Aceptable' : 'Flojo');
const whenOf = (at: number, now: number) => ((now - at) / YEAR >= 2 ? 3 : (now - at) / YEAR >= 0.5 ? 1 : 0);

export function Profile({ learning, onChanged }: { learning: LearningRepository; onChanged: () => void }) {
  const [p, setP] = useState<MusicianProfile | null>(null);
  const [self, setSelf] = useState<Evidence[]>([]);
  const [saved, setSaved] = useState(true);
  const [add, setAdd] = useState<{ concept: string; dim: Dimension; level: number; when: number }>({ concept: 'read.bass', dim: 'execution', level: 0.6, when: 0 });
  const first = useRef(true);
  const now = Date.now();

  const loadSelf = async () => setSelf((await learning.allEvidence()).filter((e) => e.source === 'self-report').sort((a, b) => a.conceptId.localeCompare(b.conceptId)));
  useEffect(() => {
    learning.profile().then(setP);
    loadSelf();
  }, []);

  // Autosave profile text and settings
  useEffect(() => {
    if (!p) return;
    if (first.current) {
      first.current = false;
      return;
    }
    setSaved(false);
    const t = setTimeout(() => learning.saveProfile(p).then(() => setSaved(true)), 400);
    return () => clearTimeout(t);
  }, [p]);

  if (!p) return <div className="placeholder"><div className="muted">Cargando…</div></div>;
  const set = (patch: Partial<MusicianProfile>) => setP({ ...p, ...patch });
  const setReport = async (e: Evidence | { conceptId: string; dimension: Dimension }, level: number | null, when: number) => {
    await learning.setSelfReport(e.conceptId, e.dimension, level, now - when * YEAR, 'Editado en el Perfil');
    await loadSelf();
    onChanged();
  };

  return (
    <>
      <div className="toolbar">
        <span className="title">Perfil</span>
        <span className="status-dot">{saved ? 'Guardado localmente' : 'Guardando…'}</span>
      </div>
      <div className="profile">
        <section>
          <h3>Formación musical</h3>
          <textarea className="input" rows={4} value={p.background} onChange={(e) => set({ background: e.target.value })} />
          <div className="inst-rows">
            {p.instruments.map((x, i) => (
              <div key={i} className="row" style={{ gap: 6 }}>
                <select className="input" value={x.id} onChange={(e) => set({ instruments: p.instruments.map((y, j) => (j === i ? { ...y, id: e.target.value } : y)) })} style={{ width: 150 }}>
                  {Object.values(INSTRUMENTS).map((ins) => <option key={ins.id} value={ins.id}>{ins.name}</option>)}
                </select>
                <input className="input" placeholder="Años" value={x.years} onChange={(e) => set({ instruments: p.instruments.map((y, j) => (j === i ? { ...y, years: e.target.value } : y)) })} style={{ width: 70 }} />
                <input className="input" placeholder="Notas (repertorio, grupos…)" value={x.note} onChange={(e) => set({ instruments: p.instruments.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)) })} />
                <button className="btn ghost sm danger" onClick={() => set({ instruments: p.instruments.filter((_, j) => j !== i) })} aria-label="Quitar instrumento">×</button>
              </div>
            ))}
            <button className="btn sm" onClick={() => set({ instruments: [...p.instruments, { id: 'bass', years: '', note: '' }] })}>+ Instrumento</button>
          </div>
          <label className="field"><span>Objetivos</span><textarea className="input" rows={2} placeholder="por ej. recuperar la afinación, aprender líneas de bajo, tocar de oído" value={p.goals} onChange={(e) => set({ goals: e.target.value })} /></label>
        </section>

        <section>
          <h3>Ajustes de práctica</h3>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <label className="field"><span>Registro para cantar</span>
              <select className="input" value={p.voiceRange} onChange={(e) => set({ voiceRange: e.target.value as VoiceRange })}>
                {(Object.keys(VOICE_RANGES) as VoiceRange[]).map((r) => <option key={r} value={r}>{({ low: 'grave', mid: 'medio', high: 'agudo' } as const)[r]} ({VOICE_RANGES[r].map((m) => notaOct(fromMidi(m, 0))).join('–')})</option>)}
              </select>
            </label>
            <label className="field"><span>Claves para lectura</span>
              <select className="input" value={p.clefs} onChange={(e) => set({ clefs: e.target.value as MusicianProfile['clefs'] })}>
                <option value="both">Las dos</option><option value="treble">Sol</option><option value="bass">Fa</option>
              </select>
            </label>
          </div>
        </section>

        <section>
          <h3>Autoevaluación</h3>
          <p className="muted">
            Lo que sabés de antes de usar la app. {p.seededAt ? `Se completó a partir de tu brief del proyecto el ${new Date(p.seededAt).toLocaleDateString()}, con fecha de hace tres años para coincidir con tu parate, así que esas habilidades aparecen "para repasar" y no "nuevas". ` : ''}
            Una autoevaluación pesa como unas ocho respuestas de práctica; cuando practicás, tus resultados recientes pasan a mandar.
          </p>
          <table className="self-table">
            <thead><tr><th>Tema</th><th>Dimensión</th><th>Nivel</th><th>Última vez</th><th>Fuente</th><th /></tr></thead>
            <tbody>
              {self.map((e) => (
                <tr key={e.id}>
                  <td>{conceptById(e.conceptId)?.name ?? e.conceptId}</td>
                  <td>{DIMENSION_LABEL[e.dimension]}</td>
                  <td>
                    <select className="input" value={levelName(e.score)} onChange={(x) => setReport(e, LEVELS.find((l) => l[0] === x.target.value)![1], whenOf(e.at, now))}>
                      {LEVELS.map(([l]) => <option key={l}>{l}</option>)}
                    </select>
                  </td>
                  <td>
                    <select className="input" value={whenOf(e.at, now)} onChange={(x) => setReport(e, e.score, Number(x.target.value))} title={ago(e.at, now)}>
                      {WHEN.map(([l, y]) => <option key={y} value={y}>{l}</option>)}
                    </select>
                  </td>
                  <td className="muted">{e.note}</td>
                  <td><button className="btn ghost sm danger" onClick={() => setReport(e, null, 0)} aria-label="Quitar autoevaluación">×</button></td>
                </tr>
              ))}
              <tr className="add-row">
                <td>
                  <select className="input" value={add.concept} onChange={(e) => setAdd({ ...add, concept: e.target.value })}>
                    {CONCEPTS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </td>
                <td>
                  <select className="input" value={add.dim} onChange={(e) => setAdd({ ...add, dim: e.target.value as Dimension })}>
                    {DIMENSIONS.filter((d) => d !== 'familiarity').map((d) => <option key={d} value={d}>{DIMENSION_LABEL[d]}</option>)}
                  </select>
                </td>
                <td>
                  <select className="input" value={add.level} onChange={(e) => setAdd({ ...add, level: Number(e.target.value) })}>
                    {LEVELS.map(([l, v]) => <option key={l} value={v}>{l}</option>)}
                  </select>
                </td>
                <td>
                  <select className="input" value={add.when} onChange={(e) => setAdd({ ...add, when: Number(e.target.value) })}>
                    {WHEN.map(([l, y]) => <option key={y} value={y}>{l}</option>)}
                  </select>
                </td>
                <td colSpan={2}><button className="btn sm" onClick={() => setReport({ conceptId: add.concept, dimension: add.dim }, add.level, add.when)}>Agregar / reemplazar</button></td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h3>Perfil de gustos <span className="tag planned">Planeado · Fase 7</span></h3>
          <p className="muted">Favoritos de siempre, obsesiones del momento, curiosidades y cosas que no te gustan, por canción, artista o género, para la tarjeta de descubrimiento. Todavía no implementado.</p>
        </section>

        <section>
          <h3>Tus datos</h3>
          <p className="muted">Todo esto vive en este navegador (IndexedDB). Biblioteca → Backup incluye tu historial de aprendizaje y este perfil.</p>
          <button className="btn danger" onClick={async () => {
            if (!confirm('¿Borrar todas las respuestas de práctica, la práctica registrada, las lecciones marcadas, las autoevaluaciones y los niveles? No se puede deshacer (salvo que tengas un backup). El texto de tu perfil se mantiene.')) return;
            await learning.resetLearning();
            await learning.saveProfile({ ...p, seededAt: null });
            setP({ ...p, seededAt: null });
            await loadSelf();
            onChanged();
          }}>Borrar datos de aprendizaje…</button>
        </section>
      </div>
    </>
  );
}
