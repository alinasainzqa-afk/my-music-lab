import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import * as cmd from '../app/commands';
import { EditFn, editorReducer, initEditor } from '../app/editorState';
import { DURATION_TYPES, Duration, DurationType, dur } from '../domain/duration';
import { INSTRUMENTS, getInstrument } from '../domain/instruments';
import { BASS_STYLES, BassStyle, COMP_STYLES, CompStyle, adaptPart, arrangeBass, arrangeComping } from '../domain/arrange';
import { chordName } from '../domain/chords';
import {
  addMeasures,
  addPart,
  chordAt,
  cursorOffset,
  getEvent,
  hasNotes,
  removeLastMeasure,
  removePart,
  setPartTab,
  setScoreMeta,
  updatePart,
} from '../domain/operations';
import { Step, fromMidi, toMidi } from '../domain/pitch';
import { DYNAMICS, Dynamic, Mode, Score, keyName } from '../domain/score';
import { INTERVALS, down, transposeScore } from '../domain/transpose';
import { validateScore } from '../domain/validation';
import { audioEngine } from '../engine/audio';
import { renderPages, renderSingleSvg } from '../engine/verovio';
import { toMidiFile } from '../io/midi-export';
import { toMusicXML } from '../io/musicxml-export';
import { Project, ProjectRepository, Provenance, ScoreVersion } from '../persistence/db';
import { downloadBlob, safeName } from './files';
import { Icon } from './icons';
import { CompareView } from './CompareView';
import { ScoreView } from './ScoreView';

const DUR_GLYPH: Record<DurationType, string> = { whole: '𝅝', half: '𝅗𝅥', quarter: '♩', eighth: '♪', '16th': '𝅘𝅥𝅯', '32nd': '𝅘𝅥𝅰' };
const DUR_KEY: Record<DurationType, string> = { '32nd': '2', '16th': '3', eighth: '4', quarter: '5', half: '6', whole: '7' };

export function Editor({ repo, projectId, onClose }: { repo: ProjectRepository; projectId: string; onClose: () => void }) {
  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    repo.get(projectId).then((p) => (p ? setProject(p) : setLoadError('Project not found'))).catch((e) => setLoadError(String(e)));
  }, [projectId]);

  if (loadError) return <div className="placeholder"><div>{loadError} <button className="btn" onClick={onClose}>Back to library</button></div></div>;
  if (!project) return <div className="placeholder"><div className="muted">Loading project…</div></div>;
  return <EditorLoaded repo={repo} initial={project} onClose={onClose} />;
}

function EditorLoaded({ repo, initial, onClose }: { repo: ProjectRepository; initial: Project; onClose: () => void }) {
  const [st, dispatch] = useReducer(editorReducer, initial.score, initEditor);
  const [meta, setMeta] = useState({ artist: initial.artist, genre: initial.genre, source: initial.source, notes: initial.notes });
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveError, setSaveError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [playingIds, setPlayingIds] = useState<string[]>([]);
  const [zoom, setZoom] = useState(42);
  const [versions, setVersions] = useState<ScoreVersion[]>([]);
  const [chordInput, setChordInput] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string[]>([]);
  const [comparing, setComparing] = useState<string | null>(null);
  const [provenance, setProvenance] = useState<Provenance | undefined>(initial.provenance);
  const score = st.present;

  const edit = useCallback((fn: EditFn, coalesce?: string) => dispatch({ type: 'edit', fn, coalesce }), []);
  const setScore = (f: (s: Score) => Score, coalesce?: string) => edit((s) => ({ score: f(s) }), coalesce);

  // ---------- Autosave (debounced) ----------
  const projectRef = useRef(initial);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    setSaveState('saving');
    const t = setTimeout(async () => {
      try {
        const next: Project = { ...projectRef.current, ...meta, score };
        if (provenance) next.provenance = provenance;
        else delete next.provenance;
        projectRef.current = await repo.save(next);
        setSaveState('saved');
      } catch (e) {
        setSaveState('error');
        setSaveError((e as Error).message);
      }
    }, 500);
    return () => clearTimeout(t);
  }, [st.revision, meta, provenance]);

  const refreshVersions = () => repo.listVersions(initial.id).then(setVersions);
  useEffect(() => {
    refreshVersions();
  }, []);

  // ---------- Derived ----------
  const issues = useMemo(() => validateScore(score), [score]);
  const outOfRange = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of issues) if (i.eventId && i.level === 'warning' && i.message.includes('outside')) m.set(i.eventId, '#C0392B');
    return m;
  }, [issues]);
  const musicxml = useMemo(() => toMusicXML(score, { colors: outOfRange, forEngraving: true }), [score, outOfRange]);
  const knownIds = useMemo(() => new Set(score.parts.flatMap((p) => p.measures.flatMap((m) => m.events.map((e) => e.id)))), [score]);
  const cursorEvent = getEvent(score, st.cursor);
  const currentPart = score.parts.find((p) => p.id === st.cursor.partId) ?? score.parts[0];
  const selectedEvent = st.selection ? score.parts.flatMap((p) => p.measures.flatMap((m) => m.events)).find((e) => e.id === st.selection) : undefined;

  // Audition what was just entered or selected (short, quiet)
  const lastAudition = useRef('');
  useEffect(() => {
    if (playing || !selectedEvent || selectedEvent.kind !== 'note' || !currentPart) return;
    const key = `${selectedEvent.id}:${selectedEvent.pitches.map(toMidi).join(',')}`;
    if (key === lastAudition.current) return;
    lastAudition.current = key;
    if (st.selectionSource === 'entry' || st.selectionSource === 'click') {
      const part = score.parts.find((p) => p.measures.some((m) => m.events.includes(selectedEvent)));
      audioEngine.audition(part?.instrumentId ?? currentPart.instrumentId, selectedEvent.pitches.map(toMidi)).catch(() => {});
    }
  }, [selectedEvent]);

  // ---------- Playback ----------
  const stop = useCallback(() => {
    audioEngine.stop();
    setPlaying(false);
    setPlayingIds([]);
  }, []);
  const play = useCallback(
    async (fromStart = false) => {
      if (audioEngine.playing) return stop();
      setPlaying(true);
      await audioEngine.play(score, fromStart ? 0 : st.cursor.measureIndex, setPlayingIds, () => {
        setPlaying(false);
        setPlayingIds([]);
      });
    },
    [score, st.cursor.measureIndex],
  );
  useEffect(() => {
    if (playing) audioEngine.applyMix(score);
  }, [score.parts]);
  useEffect(() => () => audioEngine.stop(), []);

  // ---------- Chord symbol input (Ctrl+K) ----------
  const currentChord = currentPart ? chordAt(score, st.cursor.measureIndex, cursorOffset(score, st.cursor)) : undefined;
  const openChordInput = () => setChordInput(currentChord ? chordName(currentChord).replace('♯', '#').replace('♭', 'b') : '');
  const commitChord = (advance: boolean) => {
    edit(cmd.chordSymbol(chordInput ?? ''));
    if (advance) {
      edit(cmd.move(1));
      setChordInput('');
    } else setChordInput(null);
  };

  // ---------- Keyboard ----------
  const setDuration = (d: Duration | 'toggleDot') => dispatch({ type: 'duration', duration: d });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.compare')) return; // the compare overlay has its own keys
      const t = e.target as HTMLElement;
      if (t instanceof Element && t.closest('input, textarea, select, [contenteditable]')) {
        if (e.key === 'Escape') (t as HTMLElement).blur();
        return;
      }
      const k = e.key;
      const mod = e.ctrlKey || e.metaKey;
      let handled = true;
      if (mod && k.toLowerCase() === 'k') openChordInput();
      else if (mod && k.toLowerCase() === 'z' && !e.shiftKey) dispatch({ type: 'undo' });
      else if (mod && (k.toLowerCase() === 'y' || (k.toLowerCase() === 'z' && e.shiftKey))) dispatch({ type: 'redo' });
      else if (k === ' ') play(e.shiftKey);
      else if (/^[a-gA-G]$/.test(k) && !mod && !e.altKey) {
        const step = k.toUpperCase() as Step;
        edit(e.shiftKey ? cmd.addLetterToChord(step) : cmd.enterLetter(step));
      } else if (cmd.durationKey(k) && !mod) setDuration(cmd.durationKey(k)!);
      else if (k === '.' || e.code === 'Period' || e.code === 'NumpadDecimal') setDuration('toggleDot');
      else if (k === '0') edit(cmd.enterRest());
      else if (k === 'ArrowUp' && !e.altKey) edit(mod ? cmd.octave(1) : cmd.semitone(1));
      else if (k === 'ArrowDown' && !e.altKey) edit(mod ? cmd.octave(-1) : cmd.semitone(-1));
      else if (k === 'ArrowUp' && e.altKey) edit(cmd.movePart(-1));
      else if (k === 'ArrowDown' && e.altKey) edit(cmd.movePart(1));
      else if (k === 'ArrowLeft') edit(cmd.move(-1));
      else if (k === 'ArrowRight') edit(cmd.move(1));
      else if (k === 'Delete' || k === 'Backspace') edit(cmd.deleteSelected());
      else if (k === '+' || k === 't' || k === 'T') edit(cmd.tie());
      else if ((k === 's' || k === 'S') && !mod) edit(cmd.slur());
      else if (k === '-' && !mod) edit(cmd.alter(-1));
      else if (k === '=' && !mod) edit(cmd.alter(0));
      else if (k === '#') edit(cmd.alter(1));
      else if (k === 'Escape') { if (audioEngine.playing) stop(); }
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [st, play, stop, selectedEvent]);

  // ---------- Export ----------
  const base = safeName(score.title);
  const exportXml = () => downloadBlob(toMusicXML(score), `${base}.musicxml`, 'application/vnd.recordare.musicxml+xml');
  const exportMidi = () => downloadBlob(toMidiFile(score), `${base}.mid`, 'audio/midi');
  const exportSvg = async () => downloadBlob(await renderSingleSvg(toMusicXML(score, { forEngraving: true })), `${base}.svg`, 'image/svg+xml');
  const exportPdf = async () => {
    const pages = await renderPages(toMusicXML(score, { forEngraving: true }));
    let root = document.getElementById('print-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'print-root';
      document.body.appendChild(root);
    }
    root.innerHTML = pages.map((p) => `<div class="page">${p}</div>`).join('');
    const prevTitle = document.title;
    document.title = base;
    window.print();
    document.title = prevTitle;
  };

  const restoreVersion = (v: ScoreVersion) => {
    edit(() => ({ score: { ...structuredClone(v.score), id: score.id }, message: `Restored version “${v.label}”. Undo (Ctrl+Z) to go back.` }));
  };

  const inputType = st.inputDuration.type;

  return (
    <>
      {/* ---------- Toolbar / transport ---------- */}
      <div className="toolbar">
        <span className="crumb" onClick={onClose}>Library /</span>
        <span className="title" title={score.title}>{score.title}</span>
        <div className="group transport">
          <button className={`btn play ${playing ? 'on' : ''}`} title="Play from the cursor's measure (Space) · Shift+Space from the start" onClick={() => play(false)}>{playing ? <Icon.stop /> : <Icon.play />}</button>
          <button className="btn ghost" title="Play from start (Shift+Space)" onClick={() => { stop(); setTimeout(() => play(true), 0); }}>⏮</button>
          <div className="lcd">
            <span><label>Tempo</label><input type="number" min={20} max={400} value={score.tempoBpm} onChange={(e) => edit((s) => ({ score: setScoreMeta(s, { tempoBpm: Math.max(20, Math.min(400, Number(e.target.value) || 20)) }) }), 'tempo')} /></span>
            <span><label>Meter</label>{score.timeSig.beats}/{score.timeSig.beatType}</span>
            <span><label>Key</label>{keyName(score.keyFifths, score.mode)}</span>
          </div>
        </div>
        <div className="group">
          <button className="btn ghost" title="Undo (Ctrl+Z)" disabled={!st.past.length} onClick={() => dispatch({ type: 'undo' })}><Icon.undo /></button>
          <button className="btn ghost" title="Redo (Ctrl+Y)" disabled={!st.future.length} onClick={() => dispatch({ type: 'redo' })}><Icon.redo /></button>
        </div>
        <div className="grow" />
        <div className="group">
          <button className="btn ghost sm" onClick={() => setZoom((z) => Math.max(25, z - 5))} title="Zoom out">−</button>
          <span className="muted" style={{ width: 34, textAlign: 'center', fontFamily: 'var(--mono)' }}>{Math.round((zoom / 42) * 100)}%</span>
          <button className="btn ghost sm" onClick={() => setZoom((z) => Math.min(80, z + 5))} title="Zoom in">+</button>
        </div>
        <span className={`status-dot ${saveState === 'saved' ? '' : saveState}`} title={saveError}>
          {saveState === 'saved' ? 'Saved locally' : saveState === 'saving' ? 'Saving…' : 'Not saved'}
        </span>
      </div>

      <div className="editor">
        {/* ---------- Note input palette ---------- */}
        <div className="palette" role="toolbar" aria-label="Note input">
          <div className="group">
            {DURATION_TYPES.slice().reverse().map((t) => (
              <button key={t} className={`btn ${inputType === t ? 'on' : ''}`} title={`${t} (${DUR_KEY[t]})`} onClick={() => setDuration(dur(t, st.inputDuration.dots))}>
                <span className="glyph">{DUR_GLYPH[t]}</span><span className="kbd">{DUR_KEY[t]}</span>
              </button>
            ))}
            <button className={`btn ${st.inputDuration.dots ? 'on' : ''}`} title="Dot (.)" onClick={() => setDuration('toggleDot')}>
              <span style={{ fontSize: 18, lineHeight: 0 }}>•</span><span className="kbd">.</span>
            </button>
          </div>
          <div className="group">
            <button className="btn" title="Rest (0)" onClick={() => edit(cmd.enterRest())}><span className="glyph">𝄽</span><span className="kbd">0</span></button>
            <button className="btn" title="Tie to a new note of the same pitch (+ or T)" onClick={() => edit(cmd.tie())}><span className="glyph">‿</span><span className="kbd">+</span></button>
            <button className="btn" title="Slur from the selected note to the next (S). On a slur's last note: extend. On its first note: remove." onClick={() => edit(cmd.slur())}><span className="glyph">⌒</span><span className="kbd">S</span></button>
          </div>
          <div className="group">
            <button className="btn" title="Flat (-)" onClick={() => edit(cmd.alter(-1))}><span className="glyph">♭</span></button>
            <button className="btn" title="Natural (=)" onClick={() => edit(cmd.alter(0))}><span className="glyph">♮</span></button>
            <button className="btn" title="Sharp (#)" onClick={() => edit(cmd.alter(1))}><span className="glyph">♯</span></button>
            <button className="btn" title="Semitone down / up (↓ ↑), octave with Ctrl" onClick={() => edit(cmd.semitone(-1))}>↓</button>
            <button className="btn" title="Semitone up (↑)" onClick={() => edit(cmd.semitone(1))}>↑</button>
          </div>
          <div className="group">
            <button className="btn" title="Staccato" onClick={() => edit(cmd.articulation('staccato'))}><span style={{ fontSize: 20, lineHeight: 0 }}>·</span></button>
            <button className="btn" title="Tenuto" onClick={() => edit(cmd.articulation('tenuto'))}>–</button>
            <button className="btn" title="Accent" onClick={() => edit(cmd.articulation('accent'))}>&gt;</button>
          </div>
          <div className="group">
            <select className="input" style={{ width: 62, height: 30 }} title="Dynamic on the selected note" value={selectedEvent?.kind === 'note' ? selectedEvent.dynamic ?? '' : ''}
              onChange={(e) => edit(cmd.dynamic((e.target.value || null) as Dynamic | null))}>
              <option value="">dyn.</option>
              {DYNAMICS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div className="group">
            {chordInput === null ? (
              <button className="btn" title="Chord symbol at the cursor (Ctrl+K)" onClick={openChordInput}>
                <span style={{ fontWeight: 600 }}>{currentChord ? chordName(currentChord) : 'C⁷'}</span><span className="kbd">^K</span>
              </button>
            ) : (
              <input
                className="input chord-input"
                autoFocus
                value={chordInput}
                placeholder="Am7, F#m7b5, Bb/D… (empty removes)"
                onChange={(e) => setChordInput(e.target.value)}
                onBlur={() => setChordInput(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); commitChord(false); }
                  else if (e.key === 'Tab') { e.preventDefault(); commitChord(true); }
                  else if (e.key === 'Escape') setChordInput(null);
                }}
              />
            )}
          </div>
          <div className="group">
            <button className={`btn ${score.repeatStarts?.includes(st.cursor.measureIndex) ? 'on' : ''}`} title="Start-repeat barline at the cursor's measure" onClick={() => edit(cmd.repeatStart())}><span className="glyph">𝄆</span></button>
            <button className={`btn ${score.repeatEnds?.includes(st.cursor.measureIndex) ? 'on' : ''}`} title="End-repeat barline at the cursor's measure (played twice)" onClick={() => edit(cmd.repeatEnd())}><span className="glyph">𝄇</span></button>
            <button className={`btn ${score.voltas?.some((v) => v.number === 1 && st.cursor.measureIndex >= v.start && st.cursor.measureIndex <= v.end) ? 'on' : ''}`} title="1st ending at the cursor's measure (press on the next measure to extend the bracket)" onClick={() => edit(cmd.volta(1))}>1.</button>
            <button className={`btn ${score.voltas?.some((v) => v.number === 2 && st.cursor.measureIndex >= v.start && st.cursor.measureIndex <= v.end) ? 'on' : ''}`} title="2nd ending at the cursor's measure" onClick={() => edit(cmd.volta(2))}>2.</button>
          </div>
          <div className="group">
            <button className="btn" title="Delete selection (Del)" onClick={() => edit(cmd.deleteSelected())}><Icon.trash /></button>
          </div>
          <div className="group">
            <button className="btn" title="Append a measure to every part" onClick={() => setScore((s) => addMeasures(s, 1))}><Icon.plus /> Measure</button>
            <button className="btn ghost" title="Remove the last measure" onClick={() => edit((s) => ({ score: removeLastMeasure(s) }))}>− Measure</button>
          </div>
          <div className="grow" />
          <span className="muted">{chordInput !== null ? 'Enter: set · Tab: set and move on · Esc: cancel' : 'A–G notes · Shift+letter chord · Ctrl+K chord symbol'}</span>
        </div>

        {/* ---------- Score ---------- */}
        <div className="canvas">
          {provenance?.draft && (
            <div className="draft-banner">
              <div>
                <b>Draft import</b> from {provenance.file}. {provenance.kind === 'midi-import' ? 'Rhythm was quantized and note spelling inferred, so check it against the recording or the original.' : 'Some notation was simplified on import.'}
                <ul>{provenance.warnings.slice(0, 6).map((w, i) => <li key={i}>{w}</li>)}{provenance.warnings.length > 6 && <li>… {provenance.warnings.length - 6} more</li>}</ul>
              </div>
              <button className="btn" onClick={() => setProvenance({ ...provenance, draft: false })} title="Mark this score as checked by you">Mark as reviewed</button>
            </div>
          )}
          <div className="canvas-inner">
            <ScoreView
              musicxml={musicxml}
              knownIds={knownIds}
              selection={st.selection}
              cursorId={cursorEvent?.id ?? null}
              playingIds={playingIds}
              zoom={zoom}
              onSelect={(id) => dispatch({ type: 'selectEvent', eventId: id })}
            />
          </div>
        </div>

        {/* ---------- Inspector ---------- */}
        <aside className="inspector">
          <Section title="Project">
            <label className="field"><span>Title</span><input className="input" value={score.title} onChange={(e) => setScore((s) => setScoreMeta(s, { title: e.target.value }), 'title')} /></label>
            <label className="field"><span>Composer</span><input className="input" value={score.composer} onChange={(e) => setScore((s) => setScoreMeta(s, { composer: e.target.value }), 'composer')} /></label>
            <label className="field"><span>Artist</span><input className="input" value={meta.artist} onChange={(e) => setMeta({ ...meta, artist: e.target.value })} /></label>
            <label className="field"><span>Genre</span><input className="input" value={meta.genre} onChange={(e) => setMeta({ ...meta, genre: e.target.value })} /></label>
            <label className="field"><span>Source</span><input className="input" value={meta.source} placeholder="Recording, book, edition…" onChange={(e) => setMeta({ ...meta, source: e.target.value })} /></label>
            <div className="field"><span>Key</span>
              <div className="row">
                <select className="input" value={score.keyFifths} onChange={(e) => setScore((s) => setScoreMeta(s, { keyFifths: Number(e.target.value) }))}>
                  {Array.from({ length: 15 }, (_, i) => i - 7).map((f) => <option key={f} value={f}>{keyName(f, score.mode)}</option>)}
                </select>
                <select className="input" style={{ width: 84 }} value={score.mode} onChange={(e) => setScore((s) => setScoreMeta(s, { mode: e.target.value as Mode }))}>
                  <option value="major">major</option><option value="minor">minor</option>
                </select>
              </div>
            </div>
            <div className="field"><span>Meter</span>
              <select className="input" disabled={hasNotes(score)} title={hasNotes(score) ? 'Rebarring a score with notes is planned' : ''} value={`${score.timeSig.beats}/${score.timeSig.beatType}`}
                onChange={(e) => { const [b, t] = e.target.value.split('/').map(Number); edit((s) => ({ score: setScoreMeta(s, { timeSig: { beats: b, beatType: t } }) })); }}>
                {['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '9/8', '12/8'].map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            <label className="field"><span>Notes</span><textarea className="input" value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} /></label>
            <p className="muted" style={{ margin: 0 }}>Changing the key keeps the sounding pitches. Use Transpose to move the music.</p>
          </Section>

          <Section title="Parts · mixer">
            {score.parts.map((p) => {
              const inst = getInstrument(p.instrumentId);
              return (
                <div key={p.id} className={`track ${p.id === currentPart?.id ? 'current' : ''}`}>
                  <div className="name">
                    {p.name} <small>{inst.clef.sign === 'F' ? '𝄢' : '𝄞'}{inst.clef.octaveChange ? '8vb' : ''}</small>
                    <div className="ms">
                      <button className={`btn mute ${p.muted ? 'on' : ''}`} title="Mute" onClick={() => setScore((s) => updatePart(s, p.id, { muted: !p.muted }))}>M</button>
                      <button className={`btn solo ${p.solo ? 'on' : ''}`} title="Solo" onClick={() => setScore((s) => updatePart(s, p.id, { solo: !p.solo }))}>S</button>
                      {inst.tuning && <button className={`btn ${p.tab ? 'on' : ''}`} title="Show tablature under the notation" onClick={() => setScore((s) => setPartTab(s, p.id, !p.tab))}>TAB</button>}
                      <button className="btn danger" title="Remove part" disabled={score.parts.length < 2}
                        onClick={() => confirm(`Remove the ${p.name} part and its notes? (Undo is available.)`) && setScore((s) => removePart(s, p.id))}>×</button>
                    </div>
                  </div>
                  <div className="slider-row"><span>Vol</span><input type="range" min={0} max={1} step={0.01} value={p.volume} onChange={(e) => setScore((s) => updatePart(s, p.id, { volume: Number(e.target.value) }), `vol-${p.id}`)} /><output>{Math.round(p.volume * 100)}</output></div>
                  <div className="slider-row"><span>Pan</span><input type="range" min={-1} max={1} step={0.02} value={p.pan} onChange={(e) => setScore((s) => updatePart(s, p.id, { pan: Number(e.target.value) }), `pan-${p.id}`)} /><output>{p.pan === 0 ? 'C' : p.pan < 0 ? `L${Math.round(-p.pan * 100)}` : `R${Math.round(p.pan * 100)}`}</output></div>
                  <div className="muted" style={{ fontSize: 10.5 }}>Range {inst.range.low.step}{inst.range.low.octave}–{inst.range.high.step}{inst.range.high.octave} · {inst.notes[0]}</div>
                </div>
              );
            })}
            <div className="row">
              <select className="input" id="add-inst" defaultValue="guitar">
                {Object.values(INSTRUMENTS).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              <button className="btn" onClick={() => setScore((s) => addPart(s, (document.getElementById('add-inst') as HTMLSelectElement).value))}><Icon.plus /> Add</button>
            </div>
            <p className="muted" style={{ margin: 0 }}>Playback uses synthesized timbres, not sampled instruments (sampled sounds are planned).</p>
          </Section>

          <ArrangeSection
            score={score}
            explanation={explanation}
            onBass={(style) => edit(cmd.arrangement((s) => arrangeBass(s, style), setExplanation))}
            onComp={(style) => edit(cmd.arrangement((s) => arrangeComping(s, style), setExplanation))}
            onAdapt={(partId, inst) => edit(cmd.arrangement((s) => adaptPart(s, partId, inst), setExplanation))}
          />

          <TransposeSection onApply={(name, dir) => edit((s) => {
            const iv = dir === 'up' ? INTERVALS[name] : down(INTERVALS[name]);
            const r = transposeScore(s, iv);
            const respelled = r.used.steps !== iv.steps;
            return { score: r.score, message: `Transposed ${dir} ${name}${respelled ? ' (respelled enharmonically to stay within 7 accidentals)' : ''}. New key: ${keyName(r.score.keyFifths, r.score.mode)}` };
          })} />

          <Section title="Versions">
            <button className="btn" onClick={async () => {
              const label = prompt('Name this version (e.g. “simplified for melodica”)', `Version ${versions.length + 1}`);
              if (!label) return;
              await repo.saveVersion(initial.id, label, score);
              refreshVersions();
            }}>Save current as version…</button>
            {versions.length === 0 && <span className="muted">No saved versions. Versions are snapshots of the whole score (arrangements, alternatives).</span>}
            <div>
              {versions.map((v) => (
                <div key={v.id} className="version">
                  <div className="meta"><div>{v.label}</div><div>{new Date(v.createdAt).toLocaleString()} · {v.score.parts.map((p) => p.name).join(', ')}</div></div>
                  <button className="btn sm" onClick={() => setComparing(v.id)} title="Compare this version with the current score">Compare</button>
                  <button className="btn sm" onClick={() => restoreVersion(v)} title="Replace the score with this version (undoable)">Restore</button>
                  <button className="btn sm ghost danger" onClick={async () => { if (confirm(`Delete version “${v.label}”?`)) { await repo.deleteVersion(v.id); refreshVersions(); } }}>×</button>
                </div>
              ))}
            </div>
          </Section>

          <Section title={`Check${issues.length ? ` · ${issues.length}` : ''}`}>
            {issues.length === 0 ? <span className="muted">No problems: every measure is complete and every note is within its instrument's range.</span> : (
              <div className="issues">
                {issues.slice(0, 40).map((i, k) => (
                  <div key={k} className={`issue ${i.level}`} onClick={() => i.eventId && dispatch({ type: 'selectEvent', eventId: i.eventId })}>{i.message}</div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Export">
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button className="btn" onClick={exportXml}><Icon.download /> MusicXML</button>
              <button className="btn" onClick={exportMidi}><Icon.download /> MIDI</button>
              <button className="btn" onClick={exportSvg}><Icon.download /> SVG</button>
              <button className="btn" onClick={exportPdf} title="Opens the print dialog with A4 engraved pages. Choose “Save as PDF”."><Icon.download /> PDF (print)</button>
            </div>
            <span className="muted">MusicXML opens in MuseScore, Dorico, Sibelius and Finale. MIDI uses the same note timeline as playback.</span>
          </Section>
        </aside>

        {/* ---------- Piano ---------- */}
        <div className="piano-wrap">
          <div className="hint">
            <div><b style={{ color: 'var(--text)' }}>{currentPart?.name}</b></div>
            <div>Click a key to enter that pitch</div>
            <div>Shift+click adds it to the selected chord</div>
          </div>
          {currentPart && (
            <Piano
              instrumentId={currentPart.instrumentId}
              lit={selectedEvent?.kind === 'note' ? selectedEvent.pitches.map(toMidi) : []}
              onKey={(midi, shift) => {
                const p = fromMidi(midi, score.keyFifths);
                edit(shift ? cmd.addPitchToChord(p) : cmd.enterPitch(p));
              }}
            />
          )}
        </div>

        <div className="statusbar">
          <span className="pos">{currentPart ? cmd.cursorLabel(score, st.cursor) : ''}</span>
          <span>Input: {st.inputDuration.type}{st.inputDuration.dots ? ' dotted' : ''}</span>
          {st.message && <span className={`msg ${st.message.level}`}>{st.message.text}</span>}
          <span className="right">{score.parts[0]?.measures.length ?? 0} measures · ←/→ move · ↑/↓ semitone · Ctrl+↑/↓ octave · Alt+↑/↓ change part · Space play</span>
        </div>
      </div>
      {comparing && (
        <CompareView
          versions={versions}
          current={score}
          initialBefore={comparing}
          onRestore={(v) => { restoreVersion(v); setComparing(null); }}
          onClose={() => setComparing(null)}
        />
      )}
    </>
  );
}

function Section({ title, children, open: initialOpen = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <section className="section">
      <header onClick={() => setOpen(!open)}>{title}<span style={{ transform: open ? '' : 'rotate(-90deg)', display: 'inline-flex', width: 14 }}><Icon.chevron /></span></header>
      {open && <div className="body">{children}</div>}
    </section>
  );
}

function ArrangeSection({ score, explanation, onBass, onComp, onAdapt }: {
  score: Score;
  explanation: string[];
  onBass: (s: BassStyle) => void;
  onComp: (s: CompStyle) => void;
  onAdapt: (partId: string, instrumentId: string) => void;
}) {
  const [bass, setBass] = useState<BassStyle>('root-fifth');
  const [comp, setComp] = useState<CompStyle>('quarters');
  const [src, setSrc] = useState('');
  const [target, setTarget] = useState('melodica');
  const source = score.parts.find((p) => p.id === src) ?? score.parts[0];
  const chords = score.chords?.length ?? 0;
  return (
    <Section title="Arrange">
      <span className="muted">{chords ? `Works from the ${chords} chord symbol(s) in the score. Each result is a new, editable part (Ctrl+Z removes it). Tip: save a version first.` : 'Add chord symbols first (Ctrl+K at the cursor). Bass and comping are built from the harmony.'}</span>
      <div className="row">
        <select className="input" value={bass} onChange={(e) => setBass(e.target.value as BassStyle)}>{(Object.keys(BASS_STYLES) as BassStyle[]).map((k) => <option key={k} value={k}>{BASS_STYLES[k]}</option>)}</select>
        <button className="btn" disabled={!chords} onClick={() => onBass(bass)}>Bass line</button>
      </div>
      <div className="row">
        <select className="input" value={comp} onChange={(e) => setComp(e.target.value as CompStyle)}>{(Object.keys(COMP_STYLES) as CompStyle[]).map((k) => <option key={k} value={k}>{COMP_STYLES[k]}</option>)}</select>
        <button className="btn" disabled={!chords} onClick={() => onComp(comp)}>Guitar</button>
      </div>
      <div className="row">
        <select className="input" value={source?.id ?? ''} onChange={(e) => setSrc(e.target.value)} title="Part to copy">{score.parts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <span className="muted">→</span>
        <select className="input" value={target} onChange={(e) => setTarget(e.target.value)} style={{ width: 96 }}>{Object.values(INSTRUMENTS).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select>
        <button className="btn" disabled={!source} onClick={() => source && onAdapt(source.id, target)}>Adapt</button>
      </div>
      {explanation.length > 0 && (
        <div className="explain">
          <div className="explain-title">Why it sounds like this</div>
          {explanation.map((l, i) => <p key={i}>{l}</p>)}
        </div>
      )}
    </Section>
  );
}

function TransposeSection({ onApply }: { onApply: (interval: string, dir: 'up' | 'down') => void }) {
  const [iv, setIv] = useState('M2');
  const [dir, setDir] = useState<'up' | 'down'>('up');
  const LABELS: Record<string, string> = { m2: 'minor 2nd', M2: 'major 2nd', m3: 'minor 3rd', M3: 'major 3rd', P4: 'perfect 4th', A4: 'augmented 4th', d5: 'diminished 5th', P5: 'perfect 5th', m6: 'minor 6th', M6: 'major 6th', m7: 'minor 7th', M7: 'major 7th', P8: 'octave' };
  return (
    <Section title="Transpose" open={false}>
      <div className="row">
        <select className="input" value={dir} onChange={(e) => setDir(e.target.value as 'up' | 'down')} style={{ width: 80 }}><option value="up">Up</option><option value="down">Down</option></select>
        <select className="input" value={iv} onChange={(e) => setIv(e.target.value)}>{Object.keys(LABELS).map((k) => <option key={k} value={k}>{LABELS[k]}</option>)}</select>
        <button className="btn" onClick={() => onApply(iv, dir)}>Apply</button>
      </div>
      <span className="muted">Interval-based: spelling and key signature follow (F♯ up a major 3rd → A♯).</span>
    </Section>
  );
}

const BLACK = new Set([1, 3, 6, 8, 10]);
function Piano({ instrumentId, lit, onKey }: { instrumentId: string; lit: number[]; onKey: (midi: number, shift: boolean) => void }) {
  const inst = getInstrument(instrumentId);
  const lo = toMidi(inst.range.low);
  const hi = toMidi(inst.range.high);
  const start = Math.floor(lo / 12) * 12;
  const end = Math.min(start + 12 * 5 - 1, Math.ceil((hi + 1) / 12) * 12 - 1);
  const whites: number[] = [];
  for (let m = start; m <= end; m++) if (!BLACK.has(m % 12)) whites.push(m);
  const w = 100 / whites.length;
  const blacks: { midi: number; left: number }[] = [];
  whites.forEach((m, i) => {
    if (m + 1 <= end && BLACK.has((m + 1) % 12)) blacks.push({ midi: m + 1, left: (i + 1) * w - w * 0.3 });
  });
  const litSet = new Set(lit);
  return (
    <div className="piano">
      {whites.map((m) => (
        <div key={m} className={`w ${m < lo || m > hi ? 'oor' : ''} ${litSet.has(m) ? 'lit' : ''}`} onMouseDown={(e) => { e.preventDefault(); onKey(m, e.shiftKey); }} title={`${fromMidi(m).step}${fromMidi(m).octave}`}>
          {m % 12 === 0 ? `C${m / 12 - 1}` : ''}
        </div>
      ))}
      {blacks.map((b) => (
        <div key={b.midi} className={`b ${b.midi < lo || b.midi > hi ? 'oor' : ''} ${litSet.has(b.midi) ? 'lit' : ''}`} style={{ left: `${b.left}%`, width: `${w * 0.6}%` }} onMouseDown={(e) => { e.preventDefault(); onKey(b.midi, e.shiftKey); }} />
      ))}
    </div>
  );
}
