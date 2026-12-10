import { useEffect, useMemo, useState } from 'react';
import { diffScores } from '../domain/diff';
import { Score } from '../domain/score';
import { toMusicXML } from '../io/musicxml-export';
import { ScoreVersion } from '../persistence/db';
import { ScoreView } from './ScoreView';

const OLD = '#C0392B';
const NEW = '#1E8449';
const CURRENT = '__current__';

/** Side-by-side comparison of two versions (or a version and the current score). */
export function CompareView({ versions, current, initialBefore, onRestore, onClose }: {
  versions: ScoreVersion[];
  current: Score;
  initialBefore: string;
  onRestore: (v: ScoreVersion) => void;
  onClose: () => void;
}) {
  const [before, setBefore] = useState(initialBefore);
  const [after, setAfter] = useState(CURRENT);
  const [zoom, setZoom] = useState(30);
  const pick = (id: string) => (id === CURRENT ? current : versions.find((v) => v.id === id)?.score ?? current);
  const a = pick(before);
  const b = pick(after);
  const d = useMemo(() => diffScores(a, b), [a, b]);
  const xmlA = useMemo(() => toMusicXML(a, { forEngraving: true, colors: new Map([...d.aEvents].map((id) => [id, OLD])) }), [a, d]);
  const xmlB = useMemo(() => toMusicXML(b, { forEngraving: true, colors: new Map([...d.bEvents].map((id) => [id, NEW])) }), [b, d]);
  const none = useMemo(() => new Set<string>(), []);
  const label = (id: string) => (id === CURRENT ? 'Current score' : versions.find((v) => v.id === id)?.label ?? '?');

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const options = (
    <>
      {versions.map((v) => <option key={v.id} value={v.id}>{v.label} · {new Date(v.createdAt).toLocaleDateString()}</option>)}
      <option value={CURRENT}>Current score</option>
    </>
  );
  const restorable = versions.find((v) => v.id === before);

  return (
    <div className="compare" role="dialog" aria-label="Compare versions">
      <div className="toolbar">
        <span className="title">Compare</span>
        <select className="input" aria-label="Before" value={before} onChange={(e) => setBefore(e.target.value)}>{options}</select>
        <span className="muted">→</span>
        <select className="input" aria-label="After" value={after} onChange={(e) => setAfter(e.target.value)}>{options}</select>
        <span className="legend"><i style={{ background: OLD }} /> before <i style={{ background: NEW }} /> after</span>
        <div className="grow" />
        <button className="btn ghost" onClick={() => setZoom((z) => Math.max(20, z - 5))}>−</button>
        <button className="btn ghost" onClick={() => setZoom((z) => Math.min(50, z + 5))}>+</button>
        {restorable && <button className="btn" onClick={() => onRestore(restorable)} title="Replace the current score with the “before” version (undoable)">Restore “{restorable.label}”</button>}
        <button className="btn" onClick={onClose}>Close</button>
      </div>
      <div className="compare-body">
        <div className="compare-changes">
          {d.identical ? <p className="muted">These two are musically identical.</p> : (
            <>
              <div className="explain-title">{d.changedMeasures.length} measure(s) changed{d.global.length ? `, ${d.global.length} score-level change(s)` : ''}</div>
              {d.global.map((g, i) => <div key={i} className="change global">{g}</div>)}
              {d.measures.map((m, i) => (
                <div key={i} className="change">
                  <b>m.{m.measureIndex + 1}</b> <span className="muted">{m.where}</span>
                  {m.kind !== 'changed' ? <div>measure {m.kind}</div> : m.details.slice(0, 4).map((x, k) => <div key={k}>{x}</div>)}
                  {m.details.length > 4 && <div className="muted">… {m.details.length - 4} more</div>}
                </div>
              ))}
            </>
          )}
        </div>
        <div className="compare-scores">
          {[[before, xmlA], [after, xmlB]].map(([id, xml]) => (
            <div key={id + xml.length} className="compare-pane">
              <div className="pane-label">{label(id)}</div>
              <ScoreView musicxml={xml} knownIds={none} selection={null} cursorId={null} playingIds={[]} zoom={zoom} onSelect={() => {}} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
