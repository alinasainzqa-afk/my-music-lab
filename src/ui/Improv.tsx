import { useEffect, useMemo, useRef, useState } from 'react';
import { now as toneNow } from 'tone';
import { chordName, nota, parseChord, pcName } from '../domain/chords';
import { Key, KeyMode, Progression, SCALES, analyzeChord, keyLabel, resolveChordInput, scalesForChord, suggestNext, transposeProgression } from '../domain/harmony';
import { newId } from '../domain/score';
import { BackingPlayer, Mix, Position, TakeRecorder, backingPlayer } from '../engine/backing';
import { EXERCISES, Exercise } from '../improv/exercises';
import { STYLES, STYLE_IDS, StyleId, TICKS_PER_BAR, defaultProgression, renderBacking } from '../improv/styles';
import { WEIGHT } from '../learning/skills';
import { CreativeRepository, LearningRepository, Take } from '../persistence/db';
import { BOARDS, Board, Fingerboard, markScale } from './Fingerboard';
import { Icon } from './icons';

const TONICS: Record<KeyMode, string[]> = {
  major: ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'],
  minor: ['A', 'E', 'B', 'F#', 'C#', 'G#', 'D', 'G', 'C', 'F', 'Bb', 'Eb'],
};
const pcOf = (t: string) => parseChord(t)!.root;
const pcLabel = (t: string) => pcName(pcOf(t));

interface Jam {
  style: StyleId;
  bpm: number;
  progression: Progression;
}

export function Improv({ creative, learning, onIdeasChanged }: { creative: CreativeRepository; learning: LearningRepository; onIdeasChanged: () => void }) {
  const [jam, setJam] = useState<Jam | null>(null);
  const [selected, setSelected] = useState(0);
  const [follow, setFollow] = useState(true);
  const [pos, setPos] = useState<Position | null>(null);
  const [playing, setPlaying] = useState(false);
  const [countIn, setCountIn] = useState(true);
  const [mix, setMix] = useState<Mix>({ drums: 0.8, bass: 0.8, comp: 0.7 });
  const [board, setBoard] = useState<Board>('violin');
  const [labels, setLabels] = useState<'names' | 'degrees'>('degrees');
  const [choiceIx, setChoiceIx] = useState(0);
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [takes, setTakes] = useState<Take[]>([]);
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const recorder = useRef<TakeRecorder | null>(null);
  const recStart = useRef(0);
  /** Seconds from the start of the recording to the loop's first downbeat */
  const recOffset = useRef(0);
  const player: BackingPlayer = backingPlayer;

  useEffect(() => {
    creative.lastJam().then((j) => setJam(j ?? { style: 'blues-shuffle', bpm: STYLES['blues-shuffle'].tempo.default, progression: defaultProgression('blues-shuffle') }));
    creative.takes().then((ts) => setTakes(ts.filter((t) => t.source !== 'studio')));
    return () => {
      player.stop();
      if (recorder.current?.active) recorder.current.stop().catch(() => {});
    };
  }, []);

  // Persist the setup (debounced)
  useEffect(() => {
    if (!jam) return;
    const t = setTimeout(() => creative.saveJam(jam), 400);
    return () => clearTimeout(t);
  }, [jam]);

  const track = useMemo(() => (jam && jam.progression.chords.length ? renderBacking(jam.style, jam.progression) : null), [jam?.style, jam?.progression]);

  // Restart the loop when the music changes while playing (tempo changes are live)
  const restartKey = useRef('');
  useEffect(() => {
    if (!playing || !track || !jam) return;
    const key = JSON.stringify([jam.style, jam.progression]);
    if (restartKey.current && restartKey.current !== key && !recording) start(false);
    restartKey.current = key;
  }, [track]);

  useEffect(() => {
    if (playing && jam) player.setTempo(jam.bpm);
  }, [jam?.bpm]);
  useEffect(() => player.applyMix(mix), [mix]);

  const current = follow && playing && pos && pos.chord >= 0 ? pos.chord : selected;

  if (!jam) return <div className="placeholder"><div className="muted">Loading…</div></div>;
  const style = STYLES[jam.style];
  const key = jam.progression.key;
  const set = (patch: Partial<Jam>) => setJam({ ...jam, ...patch });
  const setProg = (chords: Progression['chords']) => set({ progression: { ...jam.progression, chords } });

  async function start(withCountIn = countIn): Promise<number | null> {
    if (!track) return null;
    const t = await player.play(track, jam!.bpm, setPos, withCountIn);
    setPlaying(true);
    return t;
  }
  function stop() {
    player.stop();
    setPlaying(false);
    setPos(null);
  }

  async function record() {
    if (recording) {
      const blob = await recorder.current!.stop();
      const dur = (performance.now() - recStart.current) / 1000;
      stop();
      setRecording(false);
      const t = await creative.saveTake({
        title: `${style.name} en ${keyLabel(key)} · ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        blob, mime: blob.type, durationSec: Math.round(dur * 10) / 10, source: 'recorded',
        backing: { style: jam!.style, bpm: jam!.bpm, progression: jam!.progression, countIn: true },
        offsetSec: recOffset.current,
      });
      setTakes([t, ...takes]);
      setNotice('Toma guardada en este navegador. No se subió nada.');
      return;
    }
    try {
      recorder.current = new TakeRecorder();
      const recAt = await recorder.current.start();
      recStart.current = performance.now();
      stop();
      const loopAt = await start(true);
      recOffset.current = loopAt !== null ? Math.max(0, loopAt - recAt) : 0;
      setRecording(true);
      setNotice(null);
    } catch (e) {
      setNotice((e as Error).name === 'NotAllowedError' ? 'Se negó el permiso del micrófono. Lo podés habilitar en la configuración del sitio del navegador.' : `No se pudo grabar: ${(e as Error).message}`);
    }
  }

  const changeKey = (tonic: string, mode: KeyMode) => {
    const to: Key = { tonic: pcOf(tonic), mode };
    if (mode === key.mode) set({ progression: transposeProgression(jam.progression, to) });
    else set({ progression: { key: to, chords: jam.progression.chords } }); // changing mode reinterprets, keeps the chords
  };
  const changeStyle = (s: StyleId) => set({ style: s, bpm: STYLES[s].tempo.default });
  const loadStyleProgression = () => {
    const p = defaultProgression(jam.style);
    set({ progression: key.mode === p.key.mode ? transposeProgression(p, key) : p });
    setSelected(0);
  };
  const addChord = (text: string, at = jam.progression.chords.length) => {
    const sym = resolveChordInput(key, text);
    if (!sym) {
      setInputError(`"${text}" no es un cifrado (Dm7, B♭maj7, F♯ø7) ni un grado en ${keyLabel(key)} (ii7, V7/V, ♭VII).`);
      return false;
    }
    const cs = [...jam.progression.chords];
    cs.splice(at, 0, { id: newId('pc'), symbol: sym, beats: 4 });
    setProg(cs);
    setSelected(at);
    setInputError(null);
    return true;
  };
  const startExercise = (ex: Exercise) => {
    stop();
    const p = ex.progression();
    const prog = p.key.mode === key.mode ? transposeProgression(p, key) : p;
    setJam({ style: ex.style, bpm: STYLES[ex.style].tempo.default, progression: prog });
    setExercise(ex);
    setSelected(0);
    setChoiceIx(0);
  };

  const sel = jam.progression.chords[Math.min(current, jam.progression.chords.length - 1)];
  const selChord = sel ? parseChord(sel.symbol) : null;
  const choices = selChord ? scalesForChord(key, selChord, style.scaleStyle) : [];
  const focusIx = exercise?.focus ? choices.findIndex((c) => c.scale === exercise.focus) : -1;
  const choice = choices[Math.min(choiceIx, choices.length - 1)] ?? choices[focusIx] ?? null;
  const last = jam.progression.chords.at(-1);
  const suggestions = suggestNext(key, last ? parseChord(last.symbol) : null).slice(0, 5);
  const totalBeats = jam.progression.chords.reduce((a, c) => a + c.beats, 0);

  return (
    <ImprovKeys onSpace={() => (playing ? stop() : start())} onRecord={record}>
      <div className="toolbar">
        <span className="title">Improvisación</span>
        <select className="input" aria-label="Estilo" value={jam.style} onChange={(e) => changeStyle(e.target.value as StyleId)} style={{ width: 140 }}>
          {STYLE_IDS.map((s) => <option key={s} value={s}>{STYLES[s].name}</option>)}
        </select>
        <select className="input" aria-label="Tonalidad" value={`${pcName(key.tonic)}|${key.mode}`} onChange={(e) => { const [t, m] = e.target.value.split('|'); changeKey(t.replace('♯', '#').replace('♭', 'b'), m as KeyMode); }} style={{ width: 120 }}>
          {(['major', 'minor'] as KeyMode[]).flatMap((m) => TONICS[m].map((t) => <option key={t + m} value={`${pcLabel(t)}|${m}`}>{nota(pcOf(t))} {m === 'major' ? 'mayor' : 'menor'}</option>))}
        </select>
        <label className="row muted" title="Tempo (cambia en vivo)">♩=
          <input className="input" type="number" aria-label="Tempo" min={style.tempo.min} max={style.tempo.max} value={jam.bpm} onChange={(e) => set({ bpm: Math.max(30, Math.min(300, Number(e.target.value) || style.tempo.default)) })} style={{ width: 58 }} />
          <input type="range" min={style.tempo.min} max={style.tempo.max} value={jam.bpm} onChange={(e) => set({ bpm: Number(e.target.value) })} style={{ width: 90 }} />
        </label>
        <button className={`btn sm ${countIn ? 'on' : ''}`} onClick={() => setCountIn(!countIn)} title="Un compás de clics antes de que entre la banda">Cuenta previa</button>
        <div className="grow" />
        <button className={`btn ${playing ? 'on' : 'primary'}`} onClick={() => (playing ? stop() : start())} disabled={!track || recording} aria-label={playing ? 'Detener' : 'Tocar'}>
          {playing ? <Icon.stop /> : <Icon.play />} {playing ? 'Detener' : 'Tocar'} <span className="kbd">Espacio</span>
        </button>
        <button className={`btn rec ${recording ? 'recording' : ''}`} onClick={record} disabled={!track} title="Grabarte sobre la banda (micrófono; queda en este navegador)">
          ● {recording ? 'Detener grabación' : 'Grabar'} <span className="kbd">R</span>
        </button>
      </div>
      {notice && <div className="notice" style={{ margin: '8px 16px 0' }}>{notice}</div>}
      <div className="improv">
        <aside className="improv-side">
          <section>
            <div className="explain-title">Progresión · {keyLabel(key)} · {totalBeats / 4} compases</div>
            <form className="row" onSubmit={(e) => { e.preventDefault(); if (input.trim() && addChord(input)) setInput(''); }}>
              <input className="input" aria-label="Agregar acorde" placeholder="Agregar: Dm7, B♭, ii7, V7/V…" value={input} onChange={(e) => setInput(e.target.value)} />
              <button className="btn sm" type="submit">Agregar</button>
            </form>
            {inputError && <div className="muted error-text">{inputError}</div>}
            <div className="explain-title" style={{ marginTop: 10 }}>Próximo acorde</div>
            <div className="suggestions">
              {suggestions.map((s) => (
                <button key={s.symbol} className="suggestion" onClick={() => addChord(s.symbol)} title={s.reason}>
                  <b>{s.symbol}</b> <span className="muted">{s.numeral}</span>
                  <span className="why">{s.reason}</span>
                </button>
              ))}
            </div>
            <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={loadStyleProgression}>Cargar la progresión de {style.name.toLowerCase()}</button>
              <button className="btn sm danger" onClick={() => { setProg([]); stop(); }} disabled={!jam.progression.chords.length}>Vaciar</button>
            </div>
          </section>
          <section>
            <div className="explain-title">Ejercicios</div>
            {EXERCISES.map((ex) => (
              <button key={ex.id} className={`exercise ${exercise?.id === ex.id ? 'active' : ''}`} onClick={() => startExercise(ex)}>
                <b>{ex.title}</b>
                <span className="muted">{STYLES[ex.style].name}</span>
              </button>
            ))}
          </section>
        </aside>

        <main className="improv-main">
          {exercise && (
            <section className="exercise-task" aria-label="Ejercicio">
              <div className="row"><div className="explain-title">Ejercicio · {exercise.title}</div><div className="grow" /><button className="btn ghost sm" onClick={() => setExercise(null)} aria-label="Cerrar ejercicio">×</button></div>
              <ol>{exercise.task(jam.progression).map((t, i) => <li key={i}>{t}</li>)}</ol>
              <div className="row">
                <span className="muted">¿Cómo salió?</span>
                {([['Salió bien', 0.9], ['Más o menos', 0.65], ['Me costó', 0.35]] as const).map(([l, score]) => (
                  <button key={l} className="btn sm" onClick={async () => { await learning.addEvidence({ conceptId: exercise.concept, dimension: 'application', score, weight: WEIGHT['practice-log'], at: Date.now(), source: 'practice-log', note: exercise.title }); setNotice(`Registrado en la Academia como práctica autoinformada (${l.toLowerCase()}).`); }}>{l}</button>
                ))}
              </div>
            </section>
          )}

          <section className="timeline" aria-label="Línea de acordes">
            {jam.progression.chords.length === 0 && <p className="muted">Agregá acordes a la izquierda, cargá la progresión de un estilo o elegí un ejercicio.</p>}
            {jam.progression.chords.map((c, i) => {
              const parsed = parseChord(c.symbol)!;
              const a = analyzeChord(key, parsed);
              const isNow = playing && pos?.chord === i;
              return (
                <div key={c.id} className={`tl-chord ${i === current ? 'sel' : ''} ${isNow ? 'now' : ''} ${a.diatonic ? '' : 'outside'}`} style={{ flexGrow: c.beats }} onClick={() => { setSelected(i); setFollow(false); setChoiceIx(0); }}>
                  <div className="tl-sym">{chordName(parsed)}</div>
                  <div className="tl-num" title={a.note}>{a.numeral}</div>
                  <div className="tl-tools" onClick={(e) => e.stopPropagation()}>
                    <button className="btn ghost sm" aria-label={`Acortar ${c.symbol}`} disabled={c.beats <= 1} onClick={() => setProg(jam.progression.chords.map((x, j) => (j === i ? { ...x, beats: x.beats > 4 ? x.beats - 4 : x.beats - 1 } : x)))}>−</button>
                    <span className="muted">{c.beats % 4 === 0 ? `${c.beats / 4} ${c.beats > 4 ? 'compases' : 'compás'}` : `${c.beats} tiempos`}</span>
                    <button className="btn ghost sm" aria-label={`Alargar ${c.symbol}`} onClick={() => setProg(jam.progression.chords.map((x, j) => (j === i ? { ...x, beats: x.beats >= 4 ? x.beats + 4 : x.beats + 1 } : x)))}>+</button>
                    <button className="btn ghost sm" aria-label={`Mover ${c.symbol} a la izquierda`} disabled={i === 0} onClick={() => { const cs = [...jam.progression.chords]; [cs[i - 1], cs[i]] = [cs[i], cs[i - 1]]; setProg(cs); setSelected(i - 1); }}>‹</button>
                    <button className="btn ghost sm" aria-label={`Mover ${c.symbol} a la derecha`} disabled={i === jam.progression.chords.length - 1} onClick={() => { const cs = [...jam.progression.chords]; [cs[i + 1], cs[i]] = [cs[i], cs[i + 1]]; setProg(cs); setSelected(i + 1); }}>›</button>
                    <button className="btn ghost sm danger" aria-label={`Quitar ${c.symbol}`} onClick={() => { setProg(jam.progression.chords.filter((_, j) => j !== i)); setSelected(Math.max(0, i - 1)); }}>×</button>
                  </div>
                </div>
              );
            })}
          </section>
          {playing && pos && (
            <div className="beat-row" aria-label="Pulso">
              {pos.bar < 0 ? <span className="muted">Cuenta: {pos.beat + 1}</span> : <span className="muted">Compás {pos.bar + 1} de {track!.totalTicks / TICKS_PER_BAR} · tiempo {pos.beat + 1}</span>}
              {[0, 1, 2, 3].map((b) => <i key={b} className={pos.beat === b ? 'on' : ''} />)}
            </div>
          )}

          {selChord && choice && (
            <section className="overlay" aria-label="Escalas sobre el acorde">
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <div className="explain-title" style={{ margin: 0 }}>Sobre {chordName(selChord)} ({analyzeChord(key, selChord).numeral})</div>
                <div className="grow" />
                <button className={`btn sm ${follow ? 'on' : ''}`} onClick={() => setFollow(!follow)} title="Mostrar el acorde que está sonando">Seguir la reproducción</button>
                <div className="seg">{BOARDS.map((b) => <button key={b.id} className={`btn sm ${board === b.id ? 'on' : ''}`} onClick={() => setBoard(b.id)}>{b.label}</button>)}</div>
                <div className="seg">
                  <button className={`btn sm ${labels === 'degrees' ? 'on' : ''}`} onClick={() => setLabels('degrees')}>Grados</button>
                  <button className={`btn sm ${labels === 'names' ? 'on' : ''}`} onClick={() => setLabels('names')}>Notas</button>
                </div>
              </div>
              <div className="choices" role="tablist">
                {choices.map((c, i) => (
                  <button key={c.scale + pcName(c.root)} role="tab" aria-selected={c === choice} className={`btn sm ${c === choice ? 'on' : ''}`} onClick={() => setChoiceIx(i)}>
                    {nota(c.root)} {SCALES[c.scale].name.toLowerCase()}
                  </button>
                ))}
              </div>
              <p className="reason">{choice.reason}</p>
              <Fingerboard board={board} marks={markScale(choice, selChord.root)} labels={labels} />
              <div className="legend">
                <span><i className="dot root" /> fundamental</span>
                <span><i className="dot chord" /> notas del acorde: {choice.chordTones.map(nota).join(' ')}</span>
                {choice.tensions.length > 0 && <span><i className="dot tension" /> color: {choice.tensions.filter((t) => !choice.avoid.some((a) => a.pc === t.pc)).map((t) => `${nota(t.pc)} (${t.label})`).join(', ') || '—'}</span>}
                {choice.avoid.map((a) => <span key={nota(a.pc)}><i className="dot avoid" /> {nota(a.pc)}: {a.reason}</span>)}
              </div>
              <p className="muted">Escala: {choice.notes.map(nota).join(' ')} · {SCALES[choice.scale].character}</p>
            </section>
          )}
        </main>

        <aside className="improv-right">
          <section>
            <div className="explain-title">Banda · {style.name}</div>
            {(['drums', 'bass', 'comp'] as const).map((p) => (
              <label key={p} className="mix-row">
                <span>{p === 'comp' ? style.compName : p === 'drums' ? 'Batería' : 'Bajo'}</span>
                <input type="range" min={0} max={1} step={0.05} value={mix[p]} aria-label={`Volumen de ${p === 'comp' ? style.compName.toLowerCase() : p === 'drums' ? 'batería' : 'bajo'}`} onChange={(e) => setMix({ ...mix, [p]: Number(e.target.value) })} />
                <button className={`btn sm ${mix[p] === 0 ? 'on' : ''}`} onClick={() => setMix({ ...mix, [p]: mix[p] === 0 ? 0.8 : 0 })}>M</button>
              </label>
            ))}
            <ul className="style-notes">{style.explanation.map((x, i) => <li key={i}>{x}</li>)}</ul>
            <p className="muted">Banda sintetizada (sin samples): sirve para practicar, no para una mezcla final.</p>
          </section>
          <section>
            <div className="explain-title">Guardar</div>
            <button className="btn sm" disabled={!jam.progression.chords.length} onClick={async () => {
              await creative.saveIdea({ kind: 'progression', title: `${jam.progression.chords.map((c) => c.symbol).slice(0, 6).join(' ')}${jam.progression.chords.length > 6 ? '…' : ''}`, notes: '', tags: [style.name], progression: jam.progression, style: jam.style, bpm: jam.bpm });
              onIdeasChanged();
              setNotice('Guardado en Composición → Ideas.');
            }}>Guardar la progresión como idea</button>
          </section>
          <TakeList takes={takes} setTakes={setTakes} creative={creative} onIdeasChanged={onIdeasChanged} onNotice={setNotice} player={player} stopBand={stop} />
        </aside>
      </div>
    </ImprovKeys>
  );
}

function ImprovKeys({ children, onSpace, onRecord }: { children: React.ReactNode; onSpace: () => void; onRecord: () => void }) {
  const ref = useRef({ onSpace, onRecord });
  ref.current = { onSpace, onRecord };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ') {
        e.preventDefault();
        ref.current.onSpace();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        ref.current.onRecord();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  return <>{children}</>;
}

function TakeList({ takes, setTakes, creative, onIdeasChanged, onNotice, player, stopBand }: {
  takes: Take[]; setTakes: (t: Take[]) => void; creative: CreativeRepository; onIdeasChanged: () => void; onNotice: (s: string) => void; player: BackingPlayer; stopBand: () => void;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const url = useRef<string | null>(null);
  const halt = () => {
    audio.current?.pause();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    setPlayingId(null);
    stopBand();
  };
  useEffect(() => halt, []);
  const play = async (t: Take, withBand: boolean) => {
    halt();
    url.current = URL.createObjectURL(t.blob);
    const a = new Audio(url.current);
    audio.current = a;
    a.onended = halt;
    setPlayingId(t.id);
    if (withBand && t.backing) {
      const loopAt = await player.play(renderBacking(t.backing.style, t.backing.progression), t.backing.bpm, () => {}, false);
      // Start the recording so that its first downbeat lands on the loop's first downbeat
      const wait = loopAt - toneNow() - (t.offsetSec ?? 0);
      if (wait >= 0) setTimeout(() => a.play(), wait * 1000);
      else {
        a.currentTime = -wait;
        a.play();
      }
    } else a.play();
  };
  return (
    <section>
      <div className="explain-title">Tomas</div>
      {takes.length === 0 && <p className="muted">Apretá Grabar (R): un compás de cuenta, después entra la banda y graba tu micrófono. Usá auriculares para que no se grabe también la banda.</p>}
      {takes.map((t) => (
        <div key={t.id} className="take">
          <div className="take-title">{t.title}</div>
          <div className="muted">{t.durationSec.toFixed(1)} s{t.source === 'imported' ? ' · importado' : ''}</div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {playingId === t.id ? <button className="btn sm on" onClick={halt}>Detener</button> : (
              <>
                <button className="btn sm" onClick={() => play(t, false)}>▶ Toma</button>
                {t.backing && <button className="btn sm" onClick={() => play(t, true)}>▶ Con la banda</button>}
              </>
            )}
            <button className="btn sm" onClick={async () => { await creative.saveIdea({ kind: 'improvisation', title: t.title, notes: '', tags: [], takeId: t.id, progression: t.backing?.progression, style: t.backing?.style, bpm: t.backing?.bpm }); onIdeasChanged(); onNotice('Guardado en Composición → Ideas.'); }}>Guardar como idea</button>
            <button className="btn sm" onClick={() => download(t)}>Descargar</button>
            <button className="btn sm danger" aria-label="Borrar toma" onClick={async () => { if (!confirm(`¿Borrar "${t.title}"? La grabación se elimina de este navegador.`)) return; try { await creative.deleteTake(t.id); } catch (e) { onNotice((e as Error).message); return; } setTakes(takes.filter((x) => x.id !== t.id)); onIdeasChanged(); }}>Borrar</button>
          </div>
        </div>
      ))}
      <p className="muted">Las grabaciones quedan en este navegador (IndexedDB) y en tus backups. Todavía no se compensa la latencia, así que una toma puede quedar unos milisegundos atrasada respecto de la banda.</p>
    </section>
  );
}

function download(t: Take) {
  const ext = t.mime.includes('ogg') ? 'ogg' : t.mime.includes('mp4') ? 'm4a' : 'webm';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(t.blob);
  a.download = `${t.title.replace(/[^\w\- ]+/g, '').trim() || 'take'}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
