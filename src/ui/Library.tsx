import { useEffect, useState } from 'react';
import { INSTRUMENTS } from '../domain/instruments';
import { Mode, createScore, keyName } from '../domain/score';
import { fromMidiFile } from '../io/midi-import';
import { fromMusicXML } from '../io/musicxml-import';
import { Project, ProjectRepository } from '../persistence/db';
import { downloadBlob, pickFile } from './files';
import { Icon } from './icons';

const TIME_SIGS = ['4/4', '3/4', '2/4', '6/8', '12/8', '5/4', '7/8'];

export function Library({ repo, onOpen }: { repo: ProjectRepository; onOpen: (id: string) => void }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  const refresh = () => repo.list().then(setProjects);
  useEffect(() => {
    refresh();
  }, []);

  const importXml = async () => {
    const f = await pickFile('.musicxml,.xml,application/vnd.recordare.musicxml+xml');
    if (!f) return;
    try {
      const { score, warnings } = fromMusicXML(await f.text());
      const p = await repo.create({
        score,
        source: `Imported from ${f.name}`,
        // A MusicXML file is real notation; it only needs review if something was simplified.
        ...(warnings.length ? { provenance: { kind: 'musicxml-import' as const, file: f.name, draft: true, warnings, importedAt: Date.now() } } : {}),
      });
      onOpen(p.id);
    } catch (e) {
      setNotice({ text: `Import failed: ${(e as Error).message}`, error: true });
    }
  };

  const importMidi = async () => {
    const f = await pickFile('.mid,.midi,audio/midi');
    if (!f) return;
    try {
      const { score, warnings } = fromMidiFile(new Uint8Array(await f.arrayBuffer()), f.name.replace(/.midi?$/i, ''));
      const p = await repo.create({
        score,
        source: `Imported from ${f.name}`,
        provenance: { kind: 'midi-import', file: f.name, draft: true, warnings, importedAt: Date.now() },
      });
      onOpen(p.id);
    } catch (e) {
      setNotice({ text: `MIDI import failed: ${(e as Error).message}`, error: true });
    }
  };

  const backup = async () => {
    const b = await repo.exportBackup();
    downloadBlob(JSON.stringify(b, null, 1), `my-music-lab-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
  };

  const restore = async () => {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    try {
      const r = await repo.importBackup(JSON.parse(await f.text()));
      setNotice({ text: `Restored ${r.projects} project(s) and ${r.versions} version(s).` });
      refresh();
    } catch (e) {
      setNotice({ text: `Restore failed: ${(e as Error).message}`, error: true });
    }
  };

  return (
    <>
      <div className="toolbar">
        <span className="title">Library</span>
        <div className="grow" />
        <button className="btn ghost" onClick={backup} title="Download every project and version as one JSON file"><Icon.download /> Backup</button>
        <button className="btn ghost" onClick={restore} title="Merge a backup file into this library"><Icon.upload /> Restore</button>
        <button className="btn" onClick={importXml}><Icon.upload /> Import MusicXML</button>
        <button className="btn" onClick={importMidi} title="Imported as a draft: rhythm is quantized and spelling inferred"><Icon.upload /> Import MIDI</button>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon.plus /> New project</button>
      </div>
      <div className="library">
        <h1>Projects</h1>
        <div className="sub">Stored locally in this browser (IndexedDB). Use Backup to keep a copy on disk.</div>
        {notice && <div className={`muted`} style={{ color: notice.error ? 'var(--danger)' : 'var(--text-2)', marginBottom: 12 }}>{notice.text}</div>}
        {projects && projects.length === 0 && (
          <div className="empty">
            <strong>No projects yet</strong>
            Create one, or import a MusicXML file exported from MuseScore, Dorico, Sibelius or Finale.
            <div style={{ marginTop: 14 }}><button className="btn primary" onClick={() => setCreating(true)}><Icon.plus /> New project</button></div>
          </div>
        )}
        {projects && projects.length > 0 && (
          <table className="grid">
            <thead>
              <tr><th>Title</th><th>Artist / composer</th><th>Genre</th><th>Key</th><th>Meter</th><th>Tempo</th><th>Instrumentation</th><th>Measures</th><th>Modified</th><th /></tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id} onClick={() => onOpen(p.id)}>
                  <td className="title">{p.title}{p.provenance?.draft && <span className="tag draft" style={{ marginLeft: 8 }}>Draft</span>}</td>
                  <td>{p.artist || p.score.composer || <span className="muted">–</span>}</td>
                  <td>{p.genre || <span className="muted">–</span>}</td>
                  <td>{keyName(p.score.keyFifths, p.score.mode)}</td>
                  <td className="num">{p.score.timeSig.beats}/{p.score.timeSig.beatType}</td>
                  <td className="num">♩={p.score.tempoBpm}</td>
                  <td><div className="chips">{p.score.parts.map((x) => <span key={x.id} className="chip">{x.name}</span>)}</div></td>
                  <td className="num">{p.score.parts[0]?.measures.length ?? 0}</td>
                  <td className="muted">{new Date(p.updatedAt).toLocaleString()}</td>
                  <td>
                    <button
                      className="btn ghost sm danger"
                      title="Delete project"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (confirm(`Delete "${p.title}" and all its versions? This cannot be undone (unless you have a backup).`)) {
                          await repo.remove(p.id);
                          refresh();
                        }
                      }}
                    >
                      <Icon.trash />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {creating && (
        <NewProjectDialog
          onCancel={() => setCreating(false)}
          onCreate={async (o) => {
            const score = createScore({
              title: o.title,
              composer: o.artist,
              tempoBpm: o.tempo,
              keyFifths: o.keyFifths,
              mode: o.mode,
              timeSig: o.timeSig,
              measures: o.measures,
              instruments: o.instruments.map((id) => ({ id, name: INSTRUMENTS[id].name })),
            });
            const p = await repo.create({ score, title: o.title, artist: o.artist, genre: o.genre });
            setCreating(false);
            onOpen(p.id);
          }}
        />
      )}
    </>
  );
}

interface NewProjectOptions {
  title: string; artist: string; genre: string; keyFifths: number; mode: Mode;
  timeSig: { beats: number; beatType: number }; tempo: number; measures: number; instruments: string[];
}

function NewProjectDialog({ onCancel, onCreate }: { onCancel: () => void; onCreate: (o: NewProjectOptions) => void }) {
  const [o, setO] = useState<NewProjectOptions>({
    title: 'Untitled', artist: '', genre: '', keyFifths: 0, mode: 'major', timeSig: { beats: 4, beatType: 4 }, tempo: 96, measures: 8, instruments: ['violin'],
  });
  const set = (p: Partial<NewProjectOptions>) => setO({ ...o, ...p });
  return (
    <div className="backdrop" onMouseDown={onCancel}>
      <form className="dialog" onMouseDown={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (o.instruments.length) onCreate(o); }}>
        <header>New project</header>
        <div className="body">
          <label className="field"><span>Title</span><input autoFocus className="input" value={o.title} onChange={(e) => set({ title: e.target.value })} /></label>
          <label className="field"><span>Artist / composer</span><input className="input" value={o.artist} onChange={(e) => set({ artist: e.target.value })} /></label>
          <label className="field"><span>Genre</span><input className="input" value={o.genre} placeholder="e.g. Grunge, Choro, Tango" onChange={(e) => set({ genre: e.target.value })} /></label>
          <div className="field"><span>Key</span>
            <div className="row">
              <select className="input" value={o.keyFifths} onChange={(e) => set({ keyFifths: Number(e.target.value) })}>
                {Array.from({ length: 15 }, (_, i) => i - 7).map((f) => <option key={f} value={f}>{keyName(f, o.mode)}</option>)}
              </select>
              <select className="input" value={o.mode} onChange={(e) => set({ mode: e.target.value as Mode })} style={{ width: 100 }}>
                <option value="major">major</option><option value="minor">minor</option>
              </select>
            </div>
          </div>
          <div className="field"><span>Meter / tempo</span>
            <div className="row">
              <select className="input" value={`${o.timeSig.beats}/${o.timeSig.beatType}`} onChange={(e) => { const [b, t] = e.target.value.split('/').map(Number); set({ timeSig: { beats: b, beatType: t } }); }}>
                {TIME_SIGS.map((t) => <option key={t}>{t}</option>)}
              </select>
              <input className="input" type="number" min={20} max={400} value={o.tempo} onChange={(e) => set({ tempo: Number(e.target.value) })} style={{ width: 90 }} />
              <span className="muted">BPM</span>
            </div>
          </div>
          <label className="field"><span>Measures</span><input className="input" type="number" min={1} max={400} value={o.measures} onChange={(e) => set({ measures: Math.max(1, Number(e.target.value)) })} /></label>
          <div className="field"><span>Instruments</span>
            <div className="checks">
              {Object.values(INSTRUMENTS).map((i) => (
                <label key={i.id}>
                  <input type="checkbox" checked={o.instruments.includes(i.id)} onChange={(e) => set({ instruments: e.target.checked ? [...o.instruments, i.id] : o.instruments.filter((x) => x !== i.id) })} />
                  {i.name}
                </label>
              ))}
            </div>
          </div>
        </div>
        <footer>
          <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!o.instruments.length || !o.title.trim()}>Create</button>
        </footer>
      </form>
    </div>
  );
}
