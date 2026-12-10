import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PlaybackPatch } from '../domain/instruments';
import { fromMidi } from '../domain/pitch';
import { notaOct } from '../domain/chords';
import { cuePlayer } from '../engine/audio';
import { MicPitch } from '../engine/mic';
import { HoldDetector, PitchReading } from '../engine/pitch-detect';
import { renderSnippet } from '../engine/verovio';
import { DIMENSION_LABEL, conceptById } from '../learning/concepts';
import {
  DEFAULT_SETTINGS, DRILLS, DrillKind, DrillProgress, DrillSettings, Question, Result, centsOff, check, drillInfo, generate, mulberry32, readingMusicXML, scaleMidi, updateProgress,
} from '../learning/drills';
import { Evidence, WEIGHT } from '../learning/skills';
import { LearningRepository } from '../persistence/db';

const TIMBRES: { id: PlaybackPatch; label: string }[] = [
  { id: 'keys', label: 'Teclado (neutro)' },
  { id: 'bowed', label: 'Tipo violín' },
  { id: 'plucked', label: 'Tipo guitarra' },
];

export function EarTraining({ learning, initialDrill, onChanged }: { learning: LearningRepository; initialDrill?: DrillKind; onChanged?: () => void }) {
  const [kind, setKind] = useState<DrillKind>(initialDrill ?? 'interval');
  const [allProgress, setAllProgress] = useState<Record<string, DrillProgress>>({});
  const [settings, setSettings] = useState<DrillSettings>(DEFAULT_SETTINGS);
  const [timbre, setTimbre] = useState<PlaybackPatch>('keys');
  const [history, setHistory] = useState<Evidence[]>([]);
  const [q, setQ] = useState<Question | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [given, setGiven] = useState<string[]>([]);
  const [session, setSession] = useState({ answered: 0, right: 0 });
  const [notice, setNotice] = useState<string | null>(null);
  const rng = useMemo(() => mulberry32((Date.now() ^ (Math.random() * 1e9)) >>> 0), []);
  const progress = allProgress[kind] ?? { kind, level: 1, recent: [] };

  useEffect(() => {
    if (initialDrill) setKind(initialDrill);
  }, [initialDrill]);

  useEffect(() => {
    learning.profile().then((p) => setSettings({ clefs: p.clefs, voiceRange: p.voiceRange }));
    learning.allProgress().then((ps) => setAllProgress(Object.fromEntries(ps.map((p) => [p.kind, p]))));
  }, []);

  const play = useCallback((cues = q?.cues) => cues && cuePlayer.play(cues, timbre).catch(() => {}), [q, timbre]);

  const next = useCallback(
    async (k = kind, level?: number) => {
      const h = await learning.drillEvidence(k);
      const p = (await learning.progress(k));
      setHistory(h);
      const nq = generate(k, level ?? p.level, rng, h, settings);
      setQ(nq);
      setResult(null);
      setGiven(nq.slots ? [...nq.slots.given] : nq.dictation && k === 'dictation' ? [String(nq.dictation.first)] : []);
      if (k !== 'reading') cuePlayer.play(nq.cues, timbre).catch(() => {}); // reading is silent until answered
    },
    [kind, rng, settings, timbre],
  );

  useEffect(() => {
    setNotice(null);
    next(kind);
    return () => cuePlayer.stop();
  }, [kind, settings.clefs, settings.voiceRange]);

  const submit = useCallback(
    async (answer: string) => {
      if (!q || result) return;
      const r = check(q, answer);
      setResult(r);
      setSession((s) => ({ answered: s.answered + 1, right: s.right + (r.correct ? 1 : 0) }));
      await learning.addEvidence({ conceptId: q.conceptId, dimension: q.dimension, score: r.score, weight: WEIGHT.exercise, at: Date.now(), source: 'exercise', drill: q.drill, level: q.level, item: q.item, answer });
      const u = updateProgress(progress, r.score);
      await learning.saveProgress(u.progress);
      setAllProgress((a) => ({ ...a, [kind]: u.progress }));
      if (u.change) setNotice(u.change === 'up' ? `Subiste de nivel: ${drillInfo(kind).levels[u.progress.level - 1]}.` : `De vuelta al nivel ${u.progress.level} (${drillInfo(kind).levels[u.progress.level - 1]}) para afianzar.`);
      if (q.drill === 'reading') play(q.cues);
      onChanged?.();
    },
    [q, result, progress, kind, play],
  );

  const setLevel = async (level: number) => {
    const p = { ...progress, level, recent: [] };
    await learning.saveProgress(p);
    setAllProgress((a) => ({ ...a, [kind]: p }));
    next(kind, level);
  };

  // ---------- Keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      if (!q) return;
      const k = e.key;
      let handled = true;
      if (k === ' ') play(q.cues);
      else if (k === 'Enter') {
        if (result) next();
        else if (q.slots && given.length === q.slots.count) submit(given.join('-'));
        else if (q.drill === 'dictation' && given.length === q.dictation!.length) submit(given.join(','));
        else handled = false;
      } else if (!result && q.drill === 'reading' && /^[a-gA-G]$/.test(k)) submit(k.toUpperCase());
      else if (!result && q.drill === 'dictation' && /^[1-8]$/.test(k)) addDictation(scaleMidi(q.dictation!.tonic, Number(k) - 1 - (e.altKey ? 7 : 0)));
      else if (!result && q.drill === 'dictation' && k === 'Backspace') setGiven((g) => (g.length > 1 ? g.slice(0, -1) : g));
      else if (!result && q.options && q.drill !== 'reading' && /^[1-9]$/.test(k) && q.options[Number(k) - 1]) submit(q.options[Number(k) - 1].id);
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [q, result, given, play, next, submit]);

  const addDictation = (m: number) => {
    if (!q?.dictation) return;
    setGiven((g) => (g.length < q.dictation!.length ? [...g, String(m)] : g));
    cuePlayer.play([{ midis: [m], start: 0, dur: 0.5 }], timbre).catch(() => {});
  };

  const info = drillInfo(kind);
  return (
    <>
      <div className="toolbar">
        <span className="title">Entrenamiento auditivo</span>
        <span className="muted">{session.answered ? `Esta sesión: ${session.right} de ${session.answered} bien` : 'Espacio: volver a escuchar · Enter: siguiente · los números responden'}</span>
        <div className="grow" />
        <label className="muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Sonido
          <select className="input" value={timbre} onChange={(e) => setTimbre(e.target.value as PlaybackPatch)} style={{ width: 140 }}>
            {TIMBRES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
      </div>
      <div className="learn-grid">
        <aside className="drill-list" aria-label="Prácticas">
          {DRILLS.map((d) => {
            const p = allProgress[d.kind];
            const recent = p?.recent ?? [];
            const right = recent.filter((x) => x === 1).length;
            return (
              <button key={d.kind} className={`drill ${d.kind === kind ? 'active' : ''}`} onClick={() => setKind(d.kind)}>
                <div className="name">{d.name}</div>
                <div className="muted">Nivel {p?.level ?? 1} · {d.levels[(p?.level ?? 1) - 1]}</div>
                {recent.length > 0 && <div className="muted">{right} de las últimas {recent.length} bien en este nivel</div>}
              </button>
            );
          })}
        </aside>
        <main className="drill-main">
          <div className="drill-head">
            <div>
              <h2>{info.name}</h2>
              <p className="muted">{info.description}</p>
            </div>
            <label className="field" style={{ width: 230 }}>
              <span>Nivel (se ajusta solo)</span>
              <select className="input" value={progress.level} onChange={(e) => setLevel(Number(e.target.value))}>
                {info.levels.map((l, i) => <option key={i} value={i + 1}>{i + 1}. {l}</option>)}
              </select>
            </label>
          </div>
          {kind === 'reading' && (
            <div className="row" style={{ gap: 6 }}>
              {(['treble', 'bass', 'both'] as const).map((c) => (
                <button key={c} className={`btn sm ${settings.clefs === c ? 'on' : ''}`} onClick={() => { setSettings({ ...settings, clefs: c }); learning.profile().then((p) => learning.saveProfile({ ...p, clefs: c })); }}>{c === 'both' ? 'Las dos claves' : c === 'treble' ? 'Clave de Sol' : 'Clave de Fa'}</button>
              ))}
            </div>
          )}
          {notice && <div className="notice">{notice}</div>}
          {q && (
            <section className="question" aria-label="Pregunta">
              <div className="prompt">{q.prompt}</div>
              {q.drill !== 'reading' && q.drill !== 'sing' && (
                <button className="btn" onClick={() => play(q.cues)} title="Space">▶ Escuchar de nuevo <span className="kbd">Espacio</span></button>
              )}
              {q.reading && <ReadingNote clef={q.reading.clef} midi={q.reading.midi} />}
              {q.drill === 'sing' ? (
                <SingPanel q={q} disabled={!!result} onPlay={() => play(q.cues)} onHeld={(m) => submit(String(m))} />
              ) : q.slots ? (
                <ProgressionInput q={q} given={given} setGiven={setGiven} disabled={!!result} onSubmit={() => submit(given.join('-'))} />
              ) : q.drill === 'dictation' ? (
                <DictationInput q={q} given={given} onAdd={addDictation} onUndo={() => setGiven((g) => (g.length > 1 ? g.slice(0, -1) : g))} disabled={!!result} onSubmit={() => submit(given.join(','))} />
              ) : (
                <div className="answers">
                  {q.options!.map((o, i) => (
                    <button
                      key={o.id}
                      className={`btn answer ${result && o.id === q.answer ? 'right' : ''} ${result && !result.correct && o.label === result.givenLabel ? 'wrong' : ''}`}
                      disabled={!!result}
                      onClick={() => submit(o.id)}
                    >
                      {o.label}
                      {q.drill !== 'reading' && i < 9 && <span className="kbd">{i + 1}</span>}
                    </button>
                  ))}
                </div>
              )}
              {result && (
                <div className={`result ${result.correct ? 'ok' : result.score > 0 ? 'partial' : 'bad'}`} role="status">
                  <div className="verdict">{result.correct ? 'Bien' : result.score > 0 ? 'En parte' : 'No del todo'}: {result.expectedLabel}{!result.correct && result.givenLabel ? <span className="muted"> · vos: {result.givenLabel}</span> : null}</div>
                  <p>{result.explanation}</p>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn" onClick={() => play(q.cues)}>Escuchar de nuevo</button>
                    {!result.correct && result.compareCues && <button className="btn" onClick={() => play(result.compareCues)}>Escuchar tu respuesta</button>}
                    <div className="grow" />
                    <button className="btn primary" onClick={() => next()} autoFocus>Siguiente <span className="kbd">Enter</span></button>
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>Cuenta como dato para {conceptById(q.conceptId)?.name} ({DIMENSION_LABEL[q.dimension].toLowerCase()}).</div>
                </div>
              )}
            </section>
          )}
          {history.length === 0 && !result && <p className="muted">Primera vez con esta práctica: arranca en el nivel 1 y sube después de 10 respuestas mayormente bien.</p>}
        </main>
      </div>
    </>
  );
}

function ReadingNote({ clef, midi }: { clef: 'treble' | 'bass'; midi: number }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let live = true;
    renderSnippet(readingMusicXML(clef, midi), 70).then((s) => live && setSvg(s)).catch((e) => live && setSvg(`<p>${String(e)}</p>`));
    return () => {
      live = false;
    };
  }, [clef, midi]);
  return <div className="reading-note" aria-label="Nota para leer" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function ProgressionInput({ q, given, setGiven, disabled, onSubmit }: { q: Question; given: string[]; setGiven: React.Dispatch<React.SetStateAction<string[]>>; disabled: boolean; onSubmit: () => void }) {
  const s = q.slots!;
  return (
    <div className="prog-input">
      {Array.from({ length: s.count }, (_, i) => (
        <div key={i} className="slot">
          <div className="slot-label">Acorde {i + 1}</div>
          {i < s.given.length ? <div className="given">{s.given[i]}</div> : (
            <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
              {s.options.map((o) => (
                <button key={o.id} className={`btn sm ${given[i] === o.id ? 'on' : ''}`} disabled={disabled} aria-label={`Acorde ${i + 1}: ${o.label}`}
                  onClick={() => setGiven((prev) => { const g = [...prev]; g[i] = o.id; return g; })}>{o.label}</button>
              ))}
            </div>
          )}
        </div>
      ))}
      <button className="btn primary" disabled={disabled || given.filter(Boolean).length < s.count} onClick={onSubmit}>Corregir <span className="kbd">Enter</span></button>
    </div>
  );
}

function DictationInput({ q, given, onAdd, onUndo, disabled, onSubmit }: { q: Question; given: string[]; onAdd: (m: number) => void; onUndo: () => void; disabled: boolean; onSubmit: () => void }) {
  const d = q.dictation!;
  const keys = Array.from({ length: 25 }, (_, i) => d.tonic - 7 + i); // a fifth below the tonic to an octave and a sixth above
  const names = given.map((m) => notaOct(fromMidi(Number(m), d.keyFifths)));
  return (
    <div className="dictation">
      <div className="notes">
        {Array.from({ length: d.length }, (_, i) => <span key={i} className={`slot-note ${i === 0 ? 'given' : ''}`}>{names[i] ?? '·'}</span>)}
      </div>
      <div className="mini-keys" aria-label="Teclado">
        {keys.map((m) => {
          const black = [1, 3, 6, 8, 10].includes(m % 12);
          return <button key={m} className={`mk ${black ? 'black' : ''} ${m === d.tonic ? 'tonic' : ''}`} disabled={disabled} title={notaOct(fromMidi(m, d.keyFifths))} onClick={() => onAdd(m)} />;
        })}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <span className="muted">Teclas 1–8 = grados desde la tónica (Alt para la octava de abajo). La tónica está marcada.</span>
        <div className="grow" />
        <button className="btn" disabled={disabled || given.length < 2} onClick={onUndo}>Deshacer <span className="kbd">⌫</span></button>
        <button className="btn primary" disabled={disabled || given.length < d.length} onClick={onSubmit}>Corregir <span className="kbd">Enter</span></button>
      </div>
    </div>
  );
}

function SingPanel({ q, disabled, onPlay, onHeld }: { q: Question; disabled: boolean; onPlay: () => void; onHeld: (midi: number) => void }) {
  const mic = useRef<MicPitch | null>(null);
  const hold = useRef(new HoldDetector(900));
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState<PitchReading | null>(null);
  const doneRef = useRef(false);
  const target = q.sing!.target;

  useEffect(() => {
    doneRef.current = false;
    hold.current.reset();
  }, [q]);
  useEffect(() => () => mic.current?.stop(), []);

  const start = async () => {
    setError(null);
    try {
      mic.current = new MicPitch();
      await mic.current.start((r, t) => {
        setReading(r);
        if (doneRef.current) return;
        const held = hold.current.push(t, r);
        if (held !== null) {
          doneRef.current = true;
          onHeld(held);
        }
      });
      setOn(true);
    } catch (e) {
      setError((e as Error).name === 'NotAllowedError' ? 'Se negó el permiso del micrófono. Lo podés habilitar en la configuración del sitio del navegador.' : (e as Error).message);
    }
  };
  const stop = () => {
    mic.current?.stop();
    setOn(false);
    setReading(null);
  };
  const c = reading && reading.clarity >= 0.8 ? centsOff(reading.midi, target) : null;
  return (
    <div className="sing">
      <div className="row" style={{ gap: 8 }}>
        {!on ? <button className="btn primary" onClick={start}>Activar micrófono</button> : <button className="btn" onClick={stop}>Apagar micrófono</button>}
        <button className="btn" onClick={onPlay}>▶ Referencia</button>
        <span className="muted">Se analiza en vivo en esta pestaña: no se graba, no se guarda y no se manda nada.</span>
      </div>
      {error && <div className="notice error">{error}</div>}
      {on && (
        <div className="meter" aria-label="Medidor de afinación">
          <div className="scale"><span>−50</span><span>0</span><span>+50</span></div>
          <div className="bar"><i style={{ left: `${50 + Math.max(-50, Math.min(50, c ?? 0))}%`, opacity: c === null ? 0.15 : 1 }} /></div>
          <div className="now">{reading && reading.clarity >= 0.8 ? `${notaOct(fromMidi(Math.round(reading.midi), 0))} · ${c! > 0 ? '+' : ''}${c} cents` : 'Escuchando…'} {disabled ? '' : '· sostené la nota más o menos un segundo'}</div>
        </div>
      )}
    </div>
  );
}
