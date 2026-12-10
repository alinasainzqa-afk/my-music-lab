import { useEffect, useMemo, useState } from 'react';
import { DrillKind } from '../learning/drills';
import { CreativeRepository, LearningRepository, MusicLabDB, ProjectRepository } from '../persistence/db';
import { Improv } from './Improv';
import { Composition } from './Composition';
import { Academy } from './Academy';
import { EarTraining } from './EarTraining';
import { Editor } from './Editor';
import { Profile } from './Profile';
import { Icon } from './icons';
import { Library } from './Library';

type View = 'library' | 'editor' | 'academy' | 'ear' | 'profile' | 'improv' | 'compose' | { planned: string; phase: string; text: string };

const PLANNED: { key: string; label: string; icon: keyof typeof Icon; phase: string; text: string }[] = [
  { key: 'studio', label: 'Studio', icon: 'studio', phase: 'Phase 6', text: 'Import phone recordings, trim, loop, layer, mix and export WAV, plus a bridge to REAPER.' },
  { key: 'assistant', label: 'Assistant', icon: 'assistant', phase: 'Phase 7', text: 'An opt-in contextual assistant in Rioplatense Spanish, plus the daily discovery card and your taste profile.' },
];

export function App() {
  const db = useMemo(() => new MusicLabDB(), []);
  const repo = useMemo(() => new ProjectRepository(db), [db]);
  const learning = useMemo(() => new LearningRepository(db), [db]);
  const creative = useMemo(() => new CreativeRepository(db), [db]);
  const [ideasRev, setIdeasRev] = useState(0);
  const [drill, setDrill] = useState<DrillKind | undefined>(undefined);
  const [learnRev, setLearnRev] = useState(0);
  const practice = (d: DrillKind) => {
    setDrill(d);
    setView('ear');
  };
  const [view, setView] = useState<View>('library');
  const [projectId, setProjectId] = useState<string | null>(() => localStorage.getItem('mml.lastProject'));

  useEffect(() => {
    // Ask the browser not to evict local data (best effort, see ROADMAP risks).
    navigator.storage?.persist?.().catch(() => {});
  }, []);

  const open = (id: string) => {
    setProjectId(id);
    localStorage.setItem('mml.lastProject', id);
    setView('editor');
  };

  const isPlanned = typeof view === 'object';

  return (
    <div className="shell">
      <nav className="rail" aria-label="Modules">
        <div className="logo" title="My Music Lab">ML</div>
        <button className={view === 'library' ? 'active' : ''} title="Library" onClick={() => setView('library')}><Icon.library /></button>
        <button className={view === 'editor' ? 'active' : ''} title={projectId ? 'Score editor' : 'Score editor (open a project first)'} disabled={!projectId} onClick={() => projectId && setView('editor')}><Icon.score /></button>
        <div className="sep" />
        <button className={view === 'academy' ? 'active' : ''} title="Academy" onClick={() => setView('academy')}><Icon.academy /></button>
        <button className={view === 'ear' ? 'active' : ''} title="Ear training" onClick={() => setView('ear')}><Icon.ear /></button>
        <button className={view === 'improv' ? 'active' : ''} title="Improvisation" onClick={() => setView('improv')}><Icon.improv /></button>
        <button className={view === 'compose' ? 'active' : ''} title="Composition" onClick={() => setView('compose')}><Icon.compose /></button>
        {PLANNED.map((p) => (
          <button
            key={p.key}
            className={`planned ${isPlanned && view.planned === p.label ? 'active' : ''}`}
            title={`${p.label}: planned (${p.phase})`}
            onClick={() => setView({ planned: p.label, phase: p.phase, text: p.text })}
          >
            {Icon[p.icon]()}
          </button>
        ))}
        <button className={view === 'profile' ? 'active' : ''} title="Profile" onClick={() => setView('profile')}><Icon.profile /></button>
      </nav>
      <div className="main">
        {view === 'library' && <Library repo={repo} onOpen={open} />}
        {view === 'academy' && <Academy learning={learning} onPractice={practice} refreshKey={learnRev} />}
        {view === 'ear' && <EarTraining learning={learning} initialDrill={drill} onChanged={() => setLearnRev((r) => r + 1)} />}
        {view === 'compose' && <Composition repo={repo} creative={creative} refreshKey={ideasRev} onOpenProject={open} onJam={() => setView('improv')} />}
        {view === 'improv' && <Improv creative={creative} learning={learning} onIdeasChanged={() => setIdeasRev((r) => r + 1)} />}
        {view === 'profile' && <Profile learning={learning} onChanged={() => setLearnRev((r) => r + 1)} />}
        {view === 'editor' && projectId && <Editor key={projectId} repo={repo} projectId={projectId} onClose={() => setView('library')} />}
        {isPlanned && (
          <>
            <div className="toolbar"><span className="title">{view.planned}</span><span className="tag planned">Planned · {view.phase}</span></div>
            <div className="placeholder">
              <div>
                <span className="tag planned">Not implemented yet</span>
                <h2>{view.planned}</h2>
                <p>{view.text}</p>
                <p className="muted">Its design is in docs/ROADMAP.md. Nothing in this module works yet.</p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
