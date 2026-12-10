import { useEffect, useRef, useState } from 'react';
import { INSTRUMENTS } from '../domain/instruments';
import { CONCEPTS, DIMENSIONS, DIMENSION_LABEL, Dimension, conceptById } from '../learning/concepts';
import { VOICE_RANGES, VoiceRange } from '../learning/drills';
import { Evidence, ago } from '../learning/skills';
import { LearningRepository, MusicianProfile } from '../persistence/db';
import { pitchName, fromMidi } from '../domain/pitch';

const LEVELS: [string, number][] = [['Strong', 0.85], ['Fair', 0.6], ['Weak', 0.35]];
const WHEN: [string, number][] = [['Recently', 0], ['About a year ago', 1], ['3+ years ago', 3]];
const YEAR = 365 * 86_400_000;
const levelName = (s: number) => (s >= 0.75 ? 'Strong' : s >= 0.5 ? 'Fair' : 'Weak');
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

  if (!p) return <div className="placeholder"><div className="muted">Loading…</div></div>;
  const set = (patch: Partial<MusicianProfile>) => setP({ ...p, ...patch });
  const setReport = async (e: Evidence | { conceptId: string; dimension: Dimension }, level: number | null, when: number) => {
    await learning.setSelfReport(e.conceptId, e.dimension, level, now - when * YEAR, 'Edited in Profile');
    await loadSelf();
    onChanged();
  };

  return (
    <>
      <div className="toolbar">
        <span className="title">Profile</span>
        <span className="status-dot">{saved ? 'Saved locally' : 'Saving…'}</span>
      </div>
      <div className="profile">
        <section>
          <h3>Musical background</h3>
          <textarea className="input" rows={4} value={p.background} onChange={(e) => set({ background: e.target.value })} />
          <div className="inst-rows">
            {p.instruments.map((x, i) => (
              <div key={i} className="row" style={{ gap: 6 }}>
                <select className="input" value={x.id} onChange={(e) => set({ instruments: p.instruments.map((y, j) => (j === i ? { ...y, id: e.target.value } : y)) })} style={{ width: 150 }}>
                  {Object.values(INSTRUMENTS).map((ins) => <option key={ins.id} value={ins.id}>{ins.name}</option>)}
                </select>
                <input className="input" placeholder="Years" value={x.years} onChange={(e) => set({ instruments: p.instruments.map((y, j) => (j === i ? { ...y, years: e.target.value } : y)) })} style={{ width: 70 }} />
                <input className="input" placeholder="Notes (repertoire, groups…)" value={x.note} onChange={(e) => set({ instruments: p.instruments.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)) })} />
                <button className="btn ghost sm danger" onClick={() => set({ instruments: p.instruments.filter((_, j) => j !== i) })} aria-label="Remove instrument">×</button>
              </div>
            ))}
            <button className="btn sm" onClick={() => set({ instruments: [...p.instruments, { id: 'bass', years: '', note: '' }] })}>+ Instrument</button>
          </div>
          <label className="field"><span>Goals</span><textarea className="input" rows={2} placeholder="e.g. get my intonation back, learn bass lines, play by ear" value={p.goals} onChange={(e) => set({ goals: e.target.value })} /></label>
        </section>

        <section>
          <h3>Practice settings</h3>
          <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <label className="field"><span>Singing range</span>
              <select className="input" value={p.voiceRange} onChange={(e) => set({ voiceRange: e.target.value as VoiceRange })}>
                {(Object.keys(VOICE_RANGES) as VoiceRange[]).map((r) => <option key={r} value={r}>{r} ({VOICE_RANGES[r].map((m) => pitchName(fromMidi(m, 0))).join('–')})</option>)}
              </select>
            </label>
            <label className="field"><span>Note reading clefs</span>
              <select className="input" value={p.clefs} onChange={(e) => set({ clefs: e.target.value as MusicianProfile['clefs'] })}>
                <option value="both">Both</option><option value="treble">Treble</option><option value="bass">Bass</option>
              </select>
            </label>
          </div>
        </section>

        <section>
          <h3>Self-assessment</h3>
          <p className="muted">
            What you know from before the app existed. {p.seededAt ? `It was filled in from your project brief on ${new Date(p.seededAt).toLocaleDateString()}, dated three years back to match your break, so those skills show as "to refresh" rather than "new". ` : ''}
            Self-reports weigh as much as about eight drill answers; once you practise, your recent results take over.
          </p>
          <table className="self-table">
            <thead><tr><th>Concept</th><th>Dimension</th><th>Level</th><th>Last used</th><th>Source</th><th /></tr></thead>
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
                  <td><button className="btn ghost sm danger" onClick={() => setReport(e, null, 0)} aria-label="Remove self-report">×</button></td>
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
                <td colSpan={2}><button className="btn sm" onClick={() => setReport({ conceptId: add.concept, dimension: add.dim }, add.level, add.when)}>Add / replace</button></td>
              </tr>
            </tbody>
          </table>
        </section>

        <section>
          <h3>Taste profile <span className="tag planned">Planned · Phase 7</span></h3>
          <p className="muted">Long-term favourites, current obsessions, curiosities and dislikes, scoped per song, artist or genre, for the discovery card. Not implemented yet.</p>
        </section>

        <section>
          <h3>Your data</h3>
          <p className="muted">Everything here lives in this browser (IndexedDB). Library → Backup includes your learning history and this profile.</p>
          <button className="btn danger" onClick={async () => {
            if (!confirm('Delete all drill answers, logged practice, lesson marks, self-assessments and drill levels? This cannot be undone (unless you have a backup). Your profile text is kept.')) return;
            await learning.resetLearning();
            await learning.saveProfile({ ...p, seededAt: null });
            setP({ ...p, seededAt: null });
            await loadSelf();
            onChanged();
          }}>Reset learning data…</button>
        </section>
      </div>
    </>
  );
}
