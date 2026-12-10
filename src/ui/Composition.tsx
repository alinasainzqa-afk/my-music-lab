import { useEffect, useRef, useState } from 'react';
import { BASS_STYLES, BassStyle } from '../domain/arrange';
import { parseChord } from '../domain/chords';
import { analyzeChord, keyLabel } from '../domain/harmony';
import { INSTRUMENTS } from '../domain/instruments';
import { EditError, deleteSection, duplicateSection, moveSection, sectionRanges, setSection } from '../domain/operations';
import { Score } from '../domain/score';
import { progressionToScore, scoreKey, scoreProgression } from '../improv/develop';
import { STYLES } from '../improv/styles';
import { CreativeRepository, IDEA_KINDS, IDEA_KIND_LABEL, Idea, IdeaKind, Project, ProjectRepository, Take } from '../persistence/db';

export function Composition({ repo, creative, refreshKey, onOpenProject, onJam }: {
  repo: ProjectRepository; creative: CreativeRepository; refreshKey: number; onOpenProject: (id: string) => void; onJam: () => void;
}) {
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [takes, setTakes] = useState<Map<string, Take>>(new Map());
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState<string | null>(() => localStorage.getItem('mml.lastProject'));
  const [filter, setFilter] = useState<IdeaKind | 'all'>('all');
  const [developing, setDeveloping] = useState<Idea | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    setIdeas(await creative.ideas());
    setTakes(new Map((await creative.takes()).map((t) => [t.id, t])));
    const ps = await repo.list();
    setProjects(ps);
    if (!projectId || !ps.some((p) => p.id === projectId)) setProjectId(ps[0]?.id ?? null);
  };
  useEffect(() => {
    load();
  }, [refreshKey]);

  const saveIdea = async (i: Parameters<CreativeRepository['saveIdea']>[0]) => {
    const saved = await creative.saveIdea(i);
    setIdeas((xs) => [saved, ...xs.filter((x) => x.id !== saved.id)]);
  };

  const importSound = async (f: File) => {
    const duration = await audioDuration(f).catch(() => 0);
    const t = await creative.saveTake({ title: f.name.replace(/\.[^.]+$/, ''), blob: f, mime: f.type || 'audio/mpeg', durationSec: Math.round(duration * 10) / 10, source: 'imported' });
    await creative.saveIdea({ kind: 'sound', title: t.title, notes: '', tags: [], takeId: t.id });
    await load();
    setNotice(`"${t.title}" importado. Se guarda solo en este navegador.`);
  };

  const project = projects.find((p) => p.id === projectId) ?? null;
  const shown = ideas.filter((i) => filter === 'all' || i.kind === filter);

  return (
    <>
      <div className="toolbar">
        <span className="title">Composición</span>
        <button className="btn sm" onClick={() => saveIdea({ kind: 'text', title: 'Idea nueva', notes: '', tags: [] })}>+ Idea</button>
        <button className="btn sm" onClick={() => fileRef.current?.click()} title="Grabaciones del celular y otros archivos de audio (quedan en este navegador)">Importar un sonido…</button>
        <input ref={fileRef} type="file" accept="audio/*" hidden aria-label="Importar un sonido" onChange={(e) => { const f = e.target.files?.[0]; if (f) importSound(f); e.target.value = ''; }} />
        <div className="grow" />
        <span className="muted">Las progresiones y tomas llegan acá desde Improvisación (Guardar como idea).</span>
      </div>
      {notice && <div className="notice" style={{ margin: '8px 16px 0' }}>{notice}</div>}
      <div className="compose">
        <section className="ideas" aria-label="Ideas">
          <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
            <button className={`btn sm ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>Todas ({ideas.length})</button>
            {IDEA_KINDS.map((k) => {
              const n = ideas.filter((i) => i.kind === k).length;
              return n ? <button key={k} className={`btn sm ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{IDEA_KIND_LABEL[k]} ({n})</button> : null;
            })}
          </div>
          {shown.length === 0 && <p className="muted">Todavía no hay ideas. Empezá por cualquier cosa: una melodía que tarareás (grabala en Improvisación), una progresión, un riff, un ritmo, un archivo de sonido o una línea de texto.</p>}
          {shown.map((i) => (
            <IdeaCard key={i.id} idea={i} take={i.takeId ? takes.get(i.takeId) : undefined} projects={projects} currentProject={project}
              onChange={saveIdea}
              onDelete={async () => { if (!confirm(`¿Borrar la idea "${i.title}"${i.takeId ? ' y su grabación' : ''}?`)) return; await creative.deleteIdea(i.id); await load(); }}
              onDevelop={() => setDeveloping(i)}
              onOpenProject={onOpenProject}
              onJam={async () => { if (i.progression) { await creative.saveJam({ style: i.style ?? 'jazz-swing', bpm: i.bpm ?? STYLES[i.style ?? 'jazz-swing'].tempo.default, progression: i.progression }); onJam(); } }} />
          ))}
        </section>

        <section className="form-view" aria-label="Forma del tema">
          <div className="row">
            <div className="explain-title" style={{ margin: 0 }}>Forma</div>
            <select className="input" aria-label="Proyecto" value={projectId ?? ''} onChange={(e) => setProjectId(e.target.value)} style={{ maxWidth: 260 }}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
            {project && <button className="btn sm" onClick={() => onOpenProject(project.id)}>Abrir en el editor</button>}
          </div>
          {project ? <FormView key={project.id} project={project} repo={repo} ideas={ideas.filter((x) => x.projectId === project.id)} onSaved={(p) => setProjects((ps) => ps.map((x) => (x.id === p.id ? p : x)))} onJam={async (prog) => { const style = (await creative.lastJam())?.style ?? 'jazz-swing'; await creative.saveJam({ style, bpm: project.score.tempoBpm, progression: prog }); onJam(); }} /> : <p className="muted">Todavía no hay proyectos. Desarrollá una idea en uno, o creá uno en la Biblioteca.</p>}
        </section>
      </div>
      {developing && <DevelopDialog idea={developing} onCancel={() => setDeveloping(null)} onDone={async (score, explanation) => {
        const p = await repo.create({ score, title: score.title, notes: `Desarrollado a partir de la idea "${developing.title}".\n${explanation.join('\n')}` });
        await saveIdea({ ...developing, projectId: p.id });
        setDeveloping(null);
        await load();
        setProjectId(p.id);
        setNotice(`Proyecto "${p.title}" creado. ${explanation.join(' ')}`);
      }} />}
    </>
  );
}

function IdeaCard({ idea, take, projects, currentProject, onChange, onDelete, onDevelop, onOpenProject, onJam }: {
  idea: Idea; take?: Take; projects: Project[]; currentProject: Project | null; onChange: (i: Idea) => void; onDelete: () => void; onDevelop: () => void; onOpenProject: (id: string) => void; onJam: () => void;
}) {
  const [title, setTitle] = useState(idea.title);
  const [notes, setNotes] = useState(idea.notes);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  const linked = projects.find((p) => p.id === idea.projectId);
  return (
    <article className="idea" aria-label={`Idea: ${idea.title}`}>
      <div className="row">
        <select className="input kind" aria-label="Tipo" value={idea.kind} onChange={(e) => onChange({ ...idea, kind: e.target.value as IdeaKind })}>
          {IDEA_KINDS.map((k) => <option key={k} value={k}>{IDEA_KIND_LABEL[k]}</option>)}
        </select>
        <input className="input title" aria-label="Título de la idea" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== idea.title && onChange({ ...idea, title })} />
        <span className="muted">{new Date(idea.createdAt).toLocaleDateString()}</span>
        <button className="btn ghost sm danger" aria-label="Borrar idea" onClick={onDelete}>×</button>
      </div>
      {idea.progression && (
        <div className="idea-prog">
          {idea.progression.chords.map((c) => <span key={c.id} className="chip" title={analyzeChord(idea.progression!.key, parseChord(c.symbol)!).numeral}>{c.symbol}</span>)}
          <span className="muted">{keyLabel(idea.progression.key)}{idea.style ? ` · ${STYLES[idea.style].name}` : ''}{idea.bpm ? ` · ♩=${idea.bpm}` : ''}</span>
        </div>
      )}
      {take && (
        <div className="row">
          {audioUrl ? <audio src={audioUrl} controls autoPlay /> : <button className="btn sm" onClick={() => setAudioUrl(URL.createObjectURL(take.blob))}>▶ {take.source === 'imported' ? 'Sonido' : 'Toma'} ({take.durationSec.toFixed(1)} s)</button>}
        </div>
      )}
      {idea.takeId && !take && <div className="muted">La grabación de esta idea se borró.</div>}
      <textarea className="input" rows={2} aria-label="Notas de la idea" placeholder="Notas: qué te gusta, para dónde podría ir…" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== idea.notes && onChange({ ...idea, notes })} />
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {idea.progression && <button className="btn sm" onClick={onDevelop}>Desarrollar en un proyecto…</button>}
        {idea.progression && <button className="btn sm" onClick={onJam}>Zapar encima</button>}
        {linked ? (
          <>
            <span className="muted">En el proyecto</span>
            <button className="btn sm" onClick={() => onOpenProject(linked.id)}>{linked.title}</button>
            <button className="btn ghost sm" onClick={() => onChange({ ...idea, projectId: undefined })}>Desvincular</button>
          </>
        ) : currentProject && <button className="btn sm" onClick={() => onChange({ ...idea, projectId: currentProject.id })}>Vincular a “{currentProject.title}”</button>}
      </div>
      {!idea.progression && !take && idea.kind !== 'text' && <div className="muted">Para melodías y riffs en partitura: escribilos en un proyecto y vinculá la idea. Pasar una grabación a partitura está planeado (Fase 6 o después).</div>}
    </article>
  );
}

function DevelopDialog({ idea, onCancel, onDone }: { idea: Idea; onCancel: () => void; onDone: (s: Score, explanation: string[]) => void }) {
  const [title, setTitle] = useState(idea.title);
  const [melody, setMelody] = useState('violin');
  const [bass, setBass] = useState<BassStyle | ''>(idea.style === 'jazz-swing' ? 'walking' : 'root-fifth');
  const [times, setTimes] = useState(2);
  const [error, setError] = useState<string | null>(null);
  const preview = (() => {
    try {
      return progressionToScore(idea.progression!, { title, bpm: idea.bpm ?? 100, melody, bass: bass || null, times });
    } catch (e) {
      return { error: (e as Error).message };
    }
  })();
  return (
    <div className="backdrop" onMouseDown={onCancel}>
      <form className="dialog" role="dialog" aria-label="Desarrollar en un proyecto" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if ('error' in preview) setError(preview.error); else onDone(preview.score, preview.explanation); }}>
        <header>Desarrollar “{idea.title}” en un proyecto</header>
        <div className="body">
        <label className="field"><span>Título</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></label>
        <label className="field"><span>Pentagrama de melodía</span>
          <select className="input" value={melody} onChange={(e) => setMelody(e.target.value)}>{Object.values(INSTRUMENTS).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        </label>
        <label className="field"><span>Línea de bajo</span>
          <select className="input" value={bass} onChange={(e) => setBass(e.target.value as BassStyle | '')}>
            <option value="">Ninguna</option>
            {(Object.keys(BASS_STYLES) as BassStyle[]).map((b) => <option key={b} value={b}>{BASS_STYLES[b]}</option>)}
          </select>
        </label>
        <label className="field"><span>Repeticiones</span><input className="input" type="number" min={1} max={8} value={times} onChange={(e) => setTimes(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} /></label>
        {'error' in preview ? <div className="notice error">{preview.error}</div> : <ul className="style-notes">{preview.explanation.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        {error && <div className="notice error">{error}</div>}
        </div>
        <footer><button type="button" className="btn" onClick={onCancel}>Cancelar</button><button className="btn primary" type="submit">Crear proyecto</button></footer>
      </form>
    </div>
  );
}

function FormView({ project, repo, ideas, onSaved, onJam }: { project: Project; repo: ProjectRepository; ideas: Idea[]; onSaved: (p: Project) => void; onJam: (p: ReturnType<typeof scoreProgression>) => void }) {
  const [p, setP] = useState(project);
  const [undo, setUndo] = useState<Score[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(1);
  const [name, setName] = useState('A');
  const s = p.score;
  const n = s.parts[0]?.measures.length ?? 0;
  const key = scoreKey(s);
  const apply = async (f: (s: Score) => Score, undoable = true) => {
    try {
      const next = f(s);
      if (next === s) return;
      const saved = await repo.save({ ...p, score: next });
      if (undoable) setUndo((u) => [...u.slice(-19), s]);
      setP(saved);
      onSaved(saved);
      setError(null);
    } catch (e) {
      setError(e instanceof EditError || e instanceof Error ? e.message : String(e));
    }
  };
  const ranges = sectionRanges(s);
  return (
    <div className="form-body">
      <p className="muted">{n} compases · {keyLabel(key)} · {s.timeSig.beats}/{s.timeSig.beatType} · ♩={s.tempoBpm}. Las secciones son letras de ensayo en la partitura: se dibujan, se exportan a MusicXML y viajan con su música cuando las movés o duplicás.</p>
      {ranges.length === 0 && <p className="muted">Todavía no hay secciones. Marcá dónde empieza cada parte del tema (Intro, A, B, Estribillo…).</p>}
      <div className="sections">
        {ranges.map((r, i) => {
          const prog = scoreProgression(s, r.start, r.end, key);
          return (
            <div key={r.id} className="section-row" role="group" aria-label={`Sección ${r.name}`}>
              <div className="sec-head">
                <input className="input sec-name" aria-label="Nombre de la sección" defaultValue={r.name} onBlur={(e) => e.target.value.trim() && e.target.value !== r.name && apply((x) => setSection(x, r.start, e.target.value))} />
                <span className="muted">c.{r.start + 1}–{r.end} · {r.end - r.start} {r.end - r.start === 1 ? 'compás' : 'compases'}</span>
                <div className="grow" />
                <button className="btn ghost sm" aria-label={`Subir ${r.name}`} disabled={i === 0} onClick={() => apply((x) => moveSection(x, r.id, ranges[i - 1].id))}>↑</button>
                <button className="btn ghost sm" aria-label={`Bajar ${r.name}`} disabled={i === ranges.length - 1} onClick={() => apply((x) => moveSection(x, r.id, ranges[i + 2]?.id ?? null))}>↓</button>
                <button className="btn sm" onClick={() => apply((x) => duplicateSection(x, r.id))}>Duplicar</button>
                {prog.chords.length > 0 && <button className="btn sm" onClick={() => onJam(prog)}>Zapar encima</button>}
                <button className="btn sm danger" onClick={() => confirm(`¿Borrar la sección ${r.name} y ${r.end - r.start === 1 ? 'su compás' : `sus ${r.end - r.start} compases`}? Lo podés deshacer acá.`) && apply((x) => deleteSection(x, r.id))}>Borrar</button>
              </div>
              <div className="sec-chords">
                {prog.chords.length ? prog.chords.map((c) => {
                  const a = analyzeChord(key, parseChord(c.symbol)!);
                  return <span key={c.id} className={`chip ${a.diatonic ? '' : 'outside'}`} title={a.note}>{c.symbol} <i>{a.numeral}</i></span>;
                }) : <span className="muted">esta sección no tiene cifrado</span>}
              </div>
              <textarea className="input" rows={1} aria-label={`Notas de ${r.name}`} placeholder="Anotación: clima, dinámica, qué cambia acá…" defaultValue={r.note ?? ''} onBlur={(e) => e.target.value !== (r.note ?? '') && apply((x) => setSection(x, r.start, r.name, e.target.value))} />
            </div>
          );
        })}
      </div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); apply((x) => setSection(x, at - 1, name)); }}>
        <span className="muted">Marcar una sección</span>
        <input className="input" aria-label="Nombre de la sección nueva" value={name} onChange={(e) => setName(e.target.value)} style={{ width: 110 }} />
        <span className="muted">en el compás</span>
        <input className="input" aria-label="Compás de inicio de la sección" type="number" min={1} max={n} value={at} onChange={(e) => setAt(Number(e.target.value))} style={{ width: 64 }} />
        <button className="btn sm" type="submit">Marcar</button>
        <div className="grow" />
        <button className="btn sm" type="button" disabled={!undo.length} onClick={() => { const prev = undo[undo.length - 1]; setUndo(undo.slice(0, -1)); apply(() => prev, false); }}>Deshacer</button>
      </form>
      {error && <div className="notice error">{error}</div>}
      {ideas.length > 0 && <p className="muted">Ideas vinculadas a este proyecto: {ideas.map((i) => i.title).join(' · ')}</p>}
    </div>
  );
}

function audioDuration(f: Blob): Promise<number> {
  return new Promise((resolve, reject) => {
    const a = new Audio();
    const url = URL.createObjectURL(f);
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(a.duration) ? a.duration : 0);
    };
    a.onerror = () => reject(new Error('No es un archivo de audio que este navegador pueda leer'));
    a.src = url;
  });
}
