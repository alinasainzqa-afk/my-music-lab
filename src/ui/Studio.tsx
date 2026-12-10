import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditError } from '../domain/operations';
import { PEAKS_PER_SEC, StudioEngine } from '../engine/studio';
import { CreativeRepository, StudioRepository, Take } from '../persistence/db';
import { exportBundle, exportMix, exportRange } from '../studio/exporting';
import {
  Clip, MAX_DB, MIN_CLIP, MIN_DB, StudioSession, addClip, addTrack, barSec, beatSec, clipEnd, createSession, deleteClip, duplicateClip,
  findClip, moveClip, removeTrack, sessionEnd, setClip, setLoopRegion, setLoops, setTempo, setTrack, snap, splitClip, trimEnd, trimStart, validateSession,
} from '../studio/session';
import { BitDepth, encodeWav } from '../studio/wav';
import { downloadBlob, safeName } from './files';
import { Icon } from './icons';

const LANE_H = 66;
const HEADER_W = 214;
const fmt = (t: number) => {
  const s = Math.max(0, t);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
};
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const dbLabel = (db: number) => (db <= MIN_DB ? '−∞' : `${db > 0 ? '+' : ''}${db.toFixed(1)}`);

type Drag = { kind: 'move' | 'left' | 'right'; clipId: string; x0: number; y0: number; base: StudioSession; clip: Clip; trackIx: number };

export function Studio({ creative, studio }: { creative: CreativeRepository; studio: StudioRepository }) {
  const engine = useMemo(() => new StudioEngine(), []);
  const [sessions, setSessions] = useState<StudioSession[]>([]);
  const [s, setS] = useState<StudioSession | null>(null);
  const [past, setPast] = useState<StudioSession[]>([]);
  const [future, setFuture] = useState<StudioSession[]>([]);
  const [takes, setTakes] = useState<Take[]>([]);
  const [rev, setRev] = useState(0); // bumps when audio finishes decoding
  const [sel, setSel] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [head, setHead] = useState(0);
  const [pos, setPos] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [zoom, setZoom] = useState(40); // px per second
  const [snapOn, setSnapOn] = useState(true);
  const [metro, setMetro] = useState(false);
  const [cycle, setCycle] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [saved, setSaved] = useState(true);
  const [dialog, setDialog] = useState<'export' | 'calibrate' | null>(null);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const drag = useRef<Drag | null>(null);
  const rec = useRef<{ from: number; t0: number; trackId: string } | null>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // ---------------------------------------------------------------- loading and saving
  useEffect(() => {
    (async () => {
      let list = await studio.list();
      if (!list.length) list = [await studio.save(createSession('Sesión 1'))];
      setSessions(list);
      open(list[0]);
      setTakes(await creative.takes());
      setLatency(await studio.latencyMs());
    })();
    return () => {
      engine.stop();
      if (engine.capturing) engine.stopCapture().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = (x: StudioSession) => {
    engine.stop();
    setPos(null);
    setS(x);
    setPast([]);
    setFuture([]);
    setSel(null);
    setArmed(x.tracks[0]?.id ?? null);
    setHead(0);
  };

  const takeById = useMemo(() => new Map(takes.map((t) => [t.id, t])), [takes]);

  // decode every recording the session uses
  useEffect(() => {
    if (!s) return;
    const need = [...new Set(s.tracks.flatMap((t) => t.clips.map((c) => c.takeId)))].filter((id) => !engine.has(id) && !failed.has(id));
    for (const id of need) {
      const t = takeById.get(id);
      if (!t) continue;
      engine.load(id, t.blob).then(() => setRev((r) => r + 1), () => setFailed((f) => new Set(f).add(id)));
    }
  }, [s, takeById, engine, failed]);

  useEffect(() => {
    if (!s) return;
    setSaved(false);
    const h = setTimeout(async () => {
      const next = await studio.save(s);
      setSessions((xs) => [next, ...xs.filter((x) => x.id !== next.id)].sort((a, b) => b.updatedAt - a.updatedAt));
      setSaved(true);
    }, 400);
    return () => clearTimeout(h);
  }, [s, studio]);

  useEffect(() => {
    if (s) engine.updateMix(s);
  }, [s, engine]);

  // ---------------------------------------------------------------- editing
  const sRef = useRef<StudioSession | null>(null);
  sRef.current = s;
  const apply = useCallback((f: (x: StudioSession) => StudioSession, undoable = true) => {
    const cur = sRef.current;
    if (!cur) return;
    let next: StudioSession;
    try {
      next = f(cur);
    } catch (e) {
      if (e instanceof EditError) return setNotice({ text: e.message, error: true });
      throw e;
    }
    if (next === cur) return;
    if (undoable) {
      setPast((p) => [...p.slice(-99), cur]);
      setFuture([]);
    }
    sRef.current = next;
    setS(next);
  }, []);

  const undo = () => {
    if (!past.length || !s) return;
    setFuture((f) => [s, ...f]);
    setS(past[past.length - 1]);
    setPast((p) => p.slice(0, -1));
  };
  const redo = () => {
    if (!future.length || !s) return;
    setPast((p) => [...p, s]);
    setS(future[0]);
    setFuture((f) => f.slice(1));
  };

  // ---------------------------------------------------------------- transport
  useEffect(() => {
    engine.onEnd = () => setPos(null);
    let raf = 0;
    const tick = () => {
      setPos(engine.position());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  const playing = pos !== null;
  const play = async () => {
    if (!s) return;
    await engine.play(s, head, { cycle, metronome: metro });
  };
  const stop = () => {
    const p = engine.position();
    engine.stop();
    setPos(null);
    if (p !== null && !cycle) setHead(Math.max(0, p));
  };

  const record = async () => {
    if (!s) return;
    if (recording) return finishRecording();
    const trackId = armed ?? s.tracks[0].id;
    try {
      await engine.startCapture();
    } catch (e) {
      setNotice({ text: (e as Error).name === 'NotAllowedError' ? 'Se negó el permiso del micrófono. Lo podés habilitar en la configuración del sitio del navegador.' : `No se pudo grabar: ${(e as Error).message}`, error: true });
      return;
    }
    const t0 = await engine.play(s, head, { cycle: false, metronome: metro, countInBars: 1 });
    rec.current = { from: head, t0, trackId };
    setRecording(true);
    setNotice(null);
  };

  const finishRecording = async () => {
    const r = rec.current;
    rec.current = null;
    setRecording(false);
    engine.stop();
    setPos(null);
    if (!r || !s) return;
    let cap;
    try {
      cap = await engine.stopCapture();
    } catch (e) {
      setNotice({ text: (e as Error).message, error: true });
      return;
    }
    const lat = (latency ?? 0) / 1000;
    let start = r.from + (cap.startTime - r.t0) - lat;
    let data = cap.data;
    if (start < 0) {
      data = data.subarray(Math.round(-start * cap.sampleRate));
      start = 0;
    }
    if (data.length < cap.sampleRate * 0.2) {
      setNotice({ text: 'La toma quedó demasiado corta: grabá al menos un compás después de la cuenta.', error: true });
      return;
    }
    const track = s.tracks.find((t) => t.id === r.trackId) ?? s.tracks[0];
    const n = takes.filter((t) => t.source === 'studio').length + 1;
    const { bytes } = encodeWav([data], cap.sampleRate, 16);
    const take = await creative.saveTake({ title: `${track.name} · toma ${n}`, blob: new Blob([bytes], { type: 'audio/wav' }), mime: 'audio/wav', durationSec: data.length / cap.sampleRate, source: 'studio' });
    engine.adopt(take.id, await engine.toBuffer(data, cap.sampleRate));
    setTakes((ts) => [take, ...ts]);
    apply((x) => {
      const res = addClip(x, track.id, take, start);
      setSel(res.clipId);
      return res.session;
    });
    setNotice({ text: `Toma guardada en este navegador; no se subió nada. ${latency === null ? 'La latencia no está calibrada, así que puede quedar un poco atrasada: calibrala en el panel de la izquierda.' : `Se corrió ${latency} ms para compensar la latencia.`}` });
  };

  // ---------------------------------------------------------------- import
  const importFiles = async (files: File[]) => {
    if (!s) return;
    const done: string[] = [];
    let session = s;
    for (const f of files) {
      try {
        const buf = await engine.decode(f);
        const take = await creative.saveTake({ title: f.name.replace(/\.[^.]+$/, ''), blob: f, mime: f.type || 'audio/mpeg', durationSec: buf.duration, source: 'imported' });
        engine.adopt(take.id, buf);
        setTakes((ts) => [take, ...ts]);
        // each file gets its own track, unless the armed track is still empty
        const target = session.tracks.find((t) => t.id === armed && !t.clips.length) ?? null;
        if (!target) session = addTrack(session, take.title.slice(0, 24));
        else if (/^Pista \d+$/.test(target.name)) session = setTrack(session, target.id, { name: take.title.slice(0, 24) });
        const trackId = target?.id ?? session.tracks[session.tracks.length - 1].id;
        session = addClip(session, trackId, take, 0).session;
        done.push(f.name);
      } catch (e) {
        setNotice({ text: `${f.name}: ${(e as Error).message}`, error: true });
      }
    }
    if (done.length) {
      const next = session;
      apply(() => next);
      setNotice({ text: `${done.length === 1 ? `"${done[0]}" importado` : `${done.length} archivos importados`} en pistas nuevas. Se guardan solo en este navegador.` });
    }
  };

  const addFromPool = (t: Take) => {
    if (!s) return;
    const trackId = armed ?? s.tracks[0].id;
    engine.load(t.id, t.blob).then(
      () => {
        setRev((r) => r + 1);
        apply((x) => {
          const res = addClip(x, trackId, t, snapOn ? snap(head, x) : head);
          setSel(res.clipId);
          return res.session;
        });
      },
      (e) => setNotice({ text: (e as Error).message, error: true }),
    );
  };

  // ---------------------------------------------------------------- keyboard
  const keys = useRef<Record<string, () => void>>({});
  keys.current = {
    space: () => (recording ? finishRecording() : playing ? stop() : play()),
    r: () => record(),
    s: () => sel && apply((x) => splitClip(x, sel, head).session),
    del: () => sel && (apply((x) => deleteClip(x, sel)), setSel(null)),
    dup: () => sel && apply((x) => { const r = duplicateClip(x, sel); setSel(r.clipId); return r.session; }),
    l: () => setCycle((c) => !c),
    home: () => setHead(0),
    undo,
    redo,
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
      const k = keys.current;
      const ctrl = e.ctrlKey || e.metaKey;
      const run = (f: () => void) => {
        e.preventDefault();
        f();
      };
      if (e.key === ' ') run(k.space);
      else if (ctrl && e.key.toLowerCase() === 'z') run(e.shiftKey ? k.redo : k.undo);
      else if (ctrl && e.key.toLowerCase() === 'y') run(k.redo);
      else if (ctrl && e.key.toLowerCase() === 'd') run(k.dup);
      else if (ctrl || e.altKey) return;
      else if (e.key === 'r' || e.key === 'R') run(k.r);
      else if (e.key === 's' || e.key === 'S') run(k.s);
      else if (e.key === 'l' || e.key === 'L') run(k.l);
      else if (e.key === 'Delete' || e.key === 'Backspace') run(k.del);
      else if (e.key === 'Home') run(k.home);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // ---------------------------------------------------------------- mouse editing on the timeline
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dt = (e.clientX - d.x0) / zoom;
      const free = !snapOn || e.altKey;
      const sn = (t: number) => (free ? t : snap(t, d.base, 0.5));
      if (d.kind === 'move') {
        const rows = Math.round((e.clientY - d.y0) / LANE_H);
        const ix = Math.max(0, Math.min(d.base.tracks.length - 1, d.trackIx + rows));
        apply(() => moveClip(d.base, d.clipId, sn(d.clip.start + dt), d.base.tracks[ix].id), false);
      } else if (d.kind === 'left') apply(() => trimStart(d.base, d.clipId, sn(d.clip.start + dt)), false);
      else {
        const src = engine.sources().get(d.clip.takeId);
        const dur = src ? src.channels[0].length / src.sampleRate : d.clip.offset + d.clip.length;
        const end = sn(clipEnd(d.clip) + dt);
        apply(() => trimEnd(d.base, d.clipId, (end - d.clip.start) / d.clip.loops, dur), false);
      }
    };
    const up = () => {
      const d = drag.current;
      drag.current = null;
      if (!d) return;
      if (sRef.current && sRef.current !== d.base) {
        setPast((p) => [...p.slice(-99), d.base]);
        setFuture([]);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [zoom, snapOn, apply, engine]);

  if (!s) return <div className="placeholder"><div className="muted">Cargando…</div></div>;

  const selected = sel ? (() => { try { return findClip(s, sel); } catch { return null; } })() : null;
  const end = sessionEnd(s);
  const width = Math.max(end + 30, 90) * zoom;
  const sourceInfo = new Map([...takeById].map(([id, t]) => [id, { durationSec: engine.sources().get(id) ? engine.sources().get(id)!.channels[0].length / engine.sources().get(id)!.sampleRate : t.durationSec }]));
  const issues = validateSession(s, sourceInfo);
  const now = pos ?? head;
  const bar = barSec(s);
  void rev;

  const startDrag = (e: React.PointerEvent, kind: Drag['kind'], clip: Clip, trackIx: number) => {
    e.stopPropagation();
    e.preventDefault();
    setSel(clip.id);
    drag.current = { kind, clipId: clip.id, x0: e.clientX, y0: e.clientY, base: s, clip, trackIx };
  };

  const seek = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const t = Math.max(0, (e.clientX - rect.left) / zoom);
    setHead(snapOn && !e.altKey ? snap(t, s, 1) : r3(t));
    if (playing) engine.play(s, snapOn ? snap(t, s, 1) : t, { cycle, metronome: metro });
  };

  return (
    <>
      <div className="toolbar">
        <span className="title">Estudio</span>
        <select className="input" aria-label="Sesión" value={s.id} style={{ width: 150 }} onChange={(e) => open(sessions.find((x) => x.id === e.target.value)!)}>
          {sessions.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </select>
        <input className="input" aria-label="Nombre de la sesión" value={s.title} style={{ width: 130 }} onChange={(e) => apply((x) => ({ ...x, title: e.target.value }), false)} />
        <button className="btn sm" title="Sesión nueva" onClick={async () => { const n = await studio.save(createSession(`Sesión ${sessions.length + 1}`, s.bpm)); setSessions((xs) => [n, ...xs]); open(n); }}>+ Sesión</button>
        <button className="btn ghost sm danger" aria-label="Borrar sesión" disabled={sessions.length < 2} onClick={async () => {
          if (!confirm(`¿Borrar la sesión "${s.title}"? Las grabaciones quedan en la lista de audio.`)) return;
          await studio.remove(s.id);
          const rest = sessions.filter((x) => x.id !== s.id);
          setSessions(rest);
          open(rest[0]);
        }}><Icon.trash /></button>
        <div className="sep-v" />
        <label className="row muted" title="Tempo de la grilla y del metrónomo">♩=
          <input className="input" type="number" aria-label="Tempo" min={30} max={300} value={s.bpm} style={{ width: 54 }} onChange={(e) => apply((x) => setTempo(x, Number(e.target.value) || x.bpm))} />
        </label>
        <label className="row muted" title="Tiempos por compás">
          <input className="input" type="number" aria-label="Tiempos por compás" min={1} max={12} value={s.beatsPerBar} style={{ width: 40 }} onChange={(e) => apply((x) => setTempo(x, x.bpm, Number(e.target.value) || x.beatsPerBar))} />/4
        </label>
        <div className="sep-v" />
        <button className="btn ghost sm" aria-label="Al principio" title="Al principio (Inicio)" onClick={() => setHead(0)}>⏮</button>
        <button className={`btn ${playing && !recording ? 'on' : 'primary'}`} aria-label={playing ? 'Detener' : 'Tocar'} disabled={recording} onClick={() => (playing ? stop() : play())}>
          {playing ? <Icon.stop /> : <Icon.play />} {playing ? 'Detener' : 'Tocar'} <span className="kbd">Espacio</span>
        </button>
        <button className={`btn rec ${recording ? 'recording' : ''}`} onClick={record} title="Grabar en la pista armada, con un compás de cuenta. El micrófono no se escucha: usá auriculares.">
          ● {recording ? 'Detener grabación' : 'Grabar'} <span className="kbd">R</span>
        </button>
        <span className="mono time" aria-label="Posición">{now < 0 ? `cuenta ${Math.ceil(-now / beatSec(s))}` : fmt(now)}</span>
        <span className="muted mono">c.{Math.floor(Math.max(0, now) / bar) + 1}</span>
        <button className={`btn sm ${cycle ? 'on' : ''}`} onClick={() => setCycle(!cycle)} disabled={!s.loop} title={s.loop ? 'Repetir la región de loop (L)' : 'Primero marcá una región de loop (en el inspector)'}>Loop <span className="kbd">L</span></button>
        <button className={`btn sm ${metro ? 'on' : ''}`} onClick={() => setMetro(!metro)} title="Metrónomo (no se exporta)"><Icon.metronome /></button>
        <button className={`btn sm ${snapOn ? 'on' : ''}`} onClick={() => setSnapOn(!snapOn)} title="Ajustar a la grilla de corcheas (Alt mientras arrastrás lo desactiva)">Grilla</button>
        <button className="btn ghost sm" aria-label="Alejar" onClick={() => setZoom((z) => Math.max(8, z / 1.5))}>−</button>
        <button className="btn ghost sm" aria-label="Acercar" onClick={() => setZoom((z) => Math.min(400, z * 1.5))}>+</button>
        <div className="grow" />
        <button className="btn ghost sm" aria-label="Deshacer" disabled={!past.length} onClick={undo}><Icon.undo /></button>
        <button className="btn ghost sm" aria-label="Rehacer" disabled={!future.length} onClick={redo}><Icon.redo /></button>
        <button className="btn sm" disabled={!end} onClick={() => setDialog('export')}><Icon.download /> Exportar…</button>
        <span className={`status-dot ${saved ? '' : 'saving'}`}>{saved ? 'Guardado localmente' : 'Guardando…'}</span>
      </div>
      {notice && <div className={`notice ${notice.error ? 'error' : ''}`} style={{ margin: '8px 16px 0' }} role="status">{notice.text} <button className="btn ghost sm" aria-label="Cerrar aviso" onClick={() => setNotice(null)}>×</button></div>}

      <div className="studio">
        <aside className="studio-side">
          <section>
            <div className="row">
              <div className="explain-title" style={{ margin: 0 }}>Audio</div>
              <div className="grow" />
              <button className="btn sm" onClick={() => fileRef.current?.click()} title="Grabaciones del celular (m4a, mp3, wav, ogg/opus) y otros archivos de audio. Quedan en este navegador.">Importar…</button>
              <input ref={fileRef} type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.opus,.flac,.aac" multiple hidden aria-label="Importar audio" onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (fs.length) importFiles(fs); }} />
            </div>
            {takes.length === 0 && <p className="muted">Todavía no hay audio. Importá grabaciones del celular o grabá directamente en una pista.</p>}
            <ul className="pool" aria-label="Grabaciones">
              {takes.map((t) => (
                <li key={t.id}>
                  <div className="pool-title" title={t.title}>{t.title}</div>
                  <div className="muted">{t.durationSec.toFixed(1)} s · {t.source === 'imported' ? 'importado' : t.source === 'studio' ? 'Estudio' : 'Improvisación'}</div>
                  <button className="btn ghost sm" title="Agregar a la pista armada, en el cursor" aria-label={`Agregar ${t.title} a la pista`} onClick={() => addFromPool(t)}><Icon.plus /></button>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <div className="explain-title">Latencia de grabación</div>
            <p className="muted">
              {latency === null ? 'Sin calibrar: las tomas pueden quedar unos milisegundos atrasadas respecto de lo que ya estaba grabado.' : `${latency} ms: cada toma nueva se corre ese tiempo hacia atrás.`}
            </p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button className="btn sm" onClick={() => setDialog('calibrate')}>Calibrar…</button>
              <label className="row muted">a mano
                <input className="input" type="number" aria-label="Latencia en milisegundos" min={0} max={500} step={0.1} value={latency ?? ''} placeholder="ms" style={{ width: 64 }}
                  onChange={(e) => { const v = e.target.value === '' ? null : Math.max(0, Math.min(500, Number(e.target.value))); setLatency(v); studio.setLatencyMs(v); }} />
              </label>
            </div>
          </section>
          <section className="muted small">
            <b>Teclas:</b> Espacio tocar/detener · R grabar · S cortar en el cursor · Ctrl+D duplicar · Supr borrar · L loop · Inicio · Ctrl+Z/Ctrl+Y. Arrastrá un clip para moverlo (también a otra pista) y sus bordes para recortarlo.
          </section>
        </aside>

        <main className="studio-main" ref={lanesRef}>
          <div className="st-scroll">
            <div className="st-row st-ruler-row">
              <div className="st-head st-corner">
                <button className="btn sm" onClick={() => apply((x) => addTrack(x))}><Icon.plus /> Pista</button>
              </div>
              <div className="st-ruler" style={{ width }} onMouseDown={seek} aria-label="Regla">
                {Array.from({ length: Math.ceil(width / zoom / bar) + 1 }, (_, i) => (
                  <span key={i} className="st-bar" style={{ left: i * bar * zoom }}>{bar * zoom >= 28 || i % 4 === 0 ? i + 1 : ''}</span>
                ))}
                {s.loop && <div className={`st-loop ${cycle ? 'on' : ''}`} style={{ left: s.loop.start * zoom, width: (s.loop.end - s.loop.start) * zoom }} />}
              </div>
            </div>
            {s.tracks.map((t, ti) => (
              <div key={t.id} className={`st-row ${armed === t.id ? 'armed' : ''}`} role="group" aria-label={`Pista ${t.name}`}>
                <div className="st-head">
                  <div className="row">
                    <button className={`btn sm arm ${armed === t.id ? 'on' : ''}`} aria-label={`Armar ${t.name} para grabar`} title="Pista donde se graba y se agregan clips" onClick={() => setArmed(t.id)}>●</button>
                    <input className="input st-name" aria-label="Nombre de la pista" value={t.name} onChange={(e) => apply((x) => setTrack(x, t.id, { name: e.target.value }), false)} />
                    <button className={`btn sm ${t.mute ? 'on' : ''}`} aria-label={`Silenciar ${t.name}`} onClick={() => apply((x) => setTrack(x, t.id, { mute: !t.mute }))}>M</button>
                    <button className={`btn sm ${t.solo ? 'on' : ''}`} aria-label={`Solo ${t.name}`} onClick={() => apply((x) => setTrack(x, t.id, { solo: !t.solo }))}>S</button>
                    <button className="btn ghost sm danger" aria-label={`Borrar pista ${t.name}`} onClick={() => { if (t.clips.length && !confirm(`¿Borrar la pista "${t.name}" y sus ${t.clips.length} clip(s)? Las grabaciones quedan en la lista de audio.`)) return; apply((x) => removeTrack(x, t.id)); }}>×</button>
                  </div>
                  <label className="row st-fader" title="Volumen de la pista (dB); doble clic vuelve a 0">
                    <span className="muted">Vol</span>
                    <input type="range" min={MIN_DB} max={MAX_DB} step={0.5} value={t.volumeDb} aria-label={`Volumen de ${t.name}`} onDoubleClick={() => apply((x) => setTrack(x, t.id, { volumeDb: 0 }))} onChange={(e) => apply((x) => setTrack(x, t.id, { volumeDb: Number(e.target.value) }), false)} />
                    <span className="mono">{dbLabel(t.volumeDb)}</span>
                  </label>
                  <label className="row st-fader" title="Paneo; doble clic lo centra">
                    <span className="muted">Pan</span>
                    <input type="range" min={-1} max={1} step={0.05} value={t.pan} aria-label={`Paneo de ${t.name}`} onDoubleClick={() => apply((x) => setTrack(x, t.id, { pan: 0 }))} onChange={(e) => apply((x) => setTrack(x, t.id, { pan: Number(e.target.value) }), false)} />
                    <span className="mono">{t.pan === 0 ? 'C' : `${t.pan < 0 ? 'I' : 'D'}${Math.round(Math.abs(t.pan) * 100)}`}</span>
                  </label>
                </div>
                <div className="st-lane" style={{ width }} onMouseDown={(e) => { setArmed(t.id); setSel(null); seek(e); }}>
                  {Array.from({ length: Math.ceil(width / zoom / bar) }, (_, i) => <i key={i} className="st-grid" style={{ left: i * bar * zoom }} />)}
                  {t.clips.map((c) => (
                    <ClipView key={c.id} clip={c} zoom={zoom} selected={sel === c.id} peaks={engine.peaks(c.takeId)} missing={!takeById.has(c.takeId) || failed.has(c.takeId)}
                      onDown={(e, kind) => startDrag(e, kind, c, ti)} />
                  ))}
                </div>
              </div>
            ))}
            <div className="st-playhead" style={{ left: HEADER_W + Math.max(0, now) * zoom }} />
          </div>
        </main>

        <aside className="studio-right">
          {selected ? (
            <ClipInspector key={selected.clip.id} clip={selected.clip} trackName={selected.track.name} source={sourceInfo.get(selected.clip.takeId)?.durationSec ?? 0}
              onChange={(f) => apply(f)} head={head} onSelect={setSel} onNotice={(t) => setNotice({ text: t })} session={s} />
          ) : (
            <section>
              <div className="explain-title">Sesión</div>
              <label className="row st-fader" title="Volumen master (dB)">
                <span className="muted">Master</span>
                <input type="range" min={MIN_DB} max={MAX_DB} step={0.5} value={s.masterDb} aria-label="Volumen master" onDoubleClick={() => apply((x) => ({ ...x, masterDb: 0 }))} onChange={(e) => apply((x) => ({ ...x, masterDb: Number(e.target.value) }), false)} />
                <span className="mono">{dbLabel(s.masterDb)}</span>
              </label>
              <p className="muted">{s.tracks.length} pista(s) · {fmt(end)} · {s.tracks.reduce((a, t) => a + t.clips.length, 0)} clip(s)</p>
              <div className="explain-title">Región de loop</div>
              <LoopEditor s={s} onChange={(r) => apply((x) => setLoopRegion(x, r))} head={head} />
              <p className="muted">Elegí un clip para editarlo: inicio, recorte, repeticiones, ganancia y fundidos.</p>
            </section>
          )}
          {issues.length > 0 && (
            <section>
              <div className="explain-title">Revisión</div>
              <ul className="issues">{issues.map((i, k) => <li key={k} className={i.level}>{i.message}</li>)}</ul>
            </section>
          )}
        </aside>
      </div>

      {dialog === 'export' && <ExportDialog s={s} engine={engine} titles={new Map(takes.map((t) => [t.id, t.title]))} onClose={() => setDialog(null)} />}
      {dialog === 'calibrate' && <CalibrateDialog engine={engine} onClose={() => setDialog(null)} onResult={(ms) => { setLatency(ms); studio.setLatencyMs(ms); }} />}
    </>
  );
}

function ClipView({ clip: c, zoom, selected, peaks, missing, onDown }: { clip: Clip; zoom: number; selected: boolean; peaks: Float32Array | null; missing: boolean; onDown: (e: React.PointerEvent, k: Drag['kind']) => void }) {
  const passW = c.length * zoom;
  const total = passW * c.loops;
  const path = useMemo(() => {
    if (!peaks) return '';
    const w = Math.max(1, Math.round(passW));
    const h = (LANE_H - 18) / 2;
    let top = '';
    let bottom = '';
    for (let x = 0; x <= w; x++) {
      const i = Math.floor((c.offset + x / zoom) * PEAKS_PER_SEC);
      const v = Math.min(1, peaks[i] ?? 0) * h;
      top += `${x},${(h - v).toFixed(1)} `;
      bottom = `${x},${(h + v).toFixed(1)} ` + bottom;
    }
    return top + bottom;
  }, [peaks, passW, c.offset, zoom]);
  const fi = c.fadeIn * zoom;
  const fo = c.fadeOut * zoom;
  return (
    <div className={`st-clip ${selected ? 'sel' : ''} ${missing ? 'missing' : ''}`} style={{ left: c.start * zoom, width: Math.max(4, total) }} onPointerDown={(e) => onDown(e, 'move')} aria-label={`Clip ${c.name}`} data-clip={c.id}>
      <div className="st-clip-name">{c.name}{c.loops > 1 ? ` ×${c.loops}` : ''}{c.gainDb ? ` · ${dbLabel(c.gainDb)} dB` : ''}</div>
      <svg className="st-wave" width={Math.max(4, total)} height={LANE_H - 18} aria-hidden>
        {Array.from({ length: c.loops }, (_, i) => (
          <g key={i} transform={`translate(${i * passW},0)`}>
            {path && <polygon points={path} />}
            {i > 0 && <line x1={0} x2={0} y1={0} y2={LANE_H - 18} className="st-pass" />}
          </g>
        ))}
        {fi > 0 && <polygon className="st-fade" points={`0,0 ${fi},0 0,${LANE_H - 18}`} />}
        {fo > 0 && <polygon className="st-fade" points={`${total},0 ${total - fo},0 ${total},${LANE_H - 18}`} />}
      </svg>
      {missing && <div className="st-missing">audio no disponible</div>}
      <div className="st-edge left" onPointerDown={(e) => onDown(e, 'left')} title="Recortar el comienzo" />
      <div className="st-edge right" onPointerDown={(e) => onDown(e, 'right')} title="Recortar el final" />
    </div>
  );
}

function Num({ label, value, onCommit, min, max, step = 0.01, unit }: { label: string; value: number; onCommit: (v: number) => void; min?: number; max?: number; step?: number; unit?: string }) {
  const [v, setV] = useState(String(r3(value)));
  useEffect(() => setV(String(r3(value))), [value]);
  const commit = () => {
    const n = Number(v.replace(',', '.'));
    if (Number.isFinite(n) && n !== r3(value)) onCommit(n);
    else setV(String(r3(value)));
  };
  return (
    <label className="field"><span>{label}</span>
      <span className="row"><input className="input" type="number" aria-label={label} value={v} min={min} max={max} step={step} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} style={{ width: 90 }} />{unit && <span className="muted">{unit}</span>}</span>
    </label>
  );
}

function ClipInspector({ clip: c, trackName, source, onChange, head, onSelect, onNotice, session }: {
  clip: Clip; trackName: string; source: number; onChange: (f: (s: StudioSession) => StudioSession) => void; head: number; onSelect: (id: string | null) => void; onNotice: (t: string) => void; session: StudioSession;
}) {
  return (
    <section aria-label="Inspector de clip">
      <div className="explain-title">Clip · {trackName}</div>
      <label className="field"><span>Nombre</span><input className="input" aria-label="Nombre del clip" defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && onChange((s) => setClip(s, c.id, { name: e.target.value.trim() }))} /></label>
      <Num label="Inicio" unit="s" value={c.start} min={0} onCommit={(v) => onChange((s) => moveClip(s, c.id, v))} />
      <Num label="Desde (fuente)" unit="s" value={c.offset} min={0} onCommit={(v) => onChange((s) => trimStart(s, c.id, c.start + (v - c.offset)))} />
      <Num label="Largo" unit="s" value={c.length} min={MIN_CLIP} onCommit={(v) => onChange((s) => trimEnd(s, c.id, v, source))} />
      <Num label="Repeticiones" value={c.loops} min={1} max={64} step={1} onCommit={(v) => onChange((s) => setLoops(s, c.id, v))} />
      <Num label="Ganancia" unit="dB" value={c.gainDb} min={MIN_DB} max={MAX_DB} step={0.5} onCommit={(v) => onChange((s) => setClip(s, c.id, { gainDb: v }))} />
      <Num label="Fundido de entrada" unit="s" value={c.fadeIn} min={0} onCommit={(v) => onChange((s) => setClip(s, c.id, { fadeIn: v }))} />
      <Num label="Fundido de salida" unit="s" value={c.fadeOut} min={0} onCommit={(v) => onChange((s) => setClip(s, c.id, { fadeOut: v }))} />
      <p className="muted">Fuente: {source.toFixed(2)} s · termina en {fmt(clipEnd(c))} · c.{Math.floor(c.start / barSec(session)) + 1}</p>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn sm" onClick={() => onChange((s) => splitClip(s, c.id, head).session)} title="Cortar en el cursor (S)">Cortar en el cursor</button>
        <button className="btn sm" onClick={() => onChange((s) => { const r = duplicateClip(s, c.id); onSelect(r.clipId); return r.session; })} title="Ctrl+D">Duplicar</button>
        <button className="btn sm" onClick={() => { onChange((s) => setLoopRegion(s, { start: c.start, end: clipEnd(c) })); onNotice('Región de loop = este clip. Activá Loop (L) para repetirla.'); }}>Usar como loop</button>
        <button className="btn sm danger" onClick={() => { onChange((s) => deleteClip(s, c.id)); onSelect(null); }}>Borrar clip</button>
      </div>
      <button className="btn ghost sm" onClick={() => onSelect(null)}>← Sesión</button>
    </section>
  );
}

function LoopEditor({ s, onChange, head }: { s: StudioSession; onChange: (r: { start: number; end: number } | null) => void; head: number }) {
  const r = s.loop;
  return (
    <div className="loop-editor">
      {r ? (
        <>
          <Num label="Desde" unit="s" value={r.start} min={0} onCommit={(v) => onChange({ start: v, end: r.end })} />
          <Num label="Hasta" unit="s" value={r.end} min={0} onCommit={(v) => onChange({ start: r.start, end: v })} />
          <button className="btn ghost sm" onClick={() => onChange(null)}>Quitar loop</button>
        </>
      ) : (
        <button className="btn sm" onClick={() => onChange({ start: snap(head, s), end: snap(head, s) + barSec(s) * 4 })}>Marcar 4 compases desde el cursor</button>
      )}
    </div>
  );
}

function ExportDialog({ s, engine, titles, onClose }: { s: StudioSession; engine: StudioEngine; titles: Map<string, string>; onClose: () => void }) {
  const [bits, setBits] = useState<BitDepth>(24);
  const [useLoop, setUseLoop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const missing = s.tracks.flatMap((t) => t.clips).filter((c) => !engine.has(c.takeId));
  const run = async (kind: 'mix' | 'bundle') => {
    setBusy(true);
    setError(null);
    setResult(null);
    await new Promise((r) => setTimeout(r, 20)); // let the dialog repaint before the CPU work
    try {
      const sr = engine.sampleRate!; // set: there is audio to export, so the context exists
      if (kind === 'mix') {
        const m = exportMix(s, engine.sources(), sr, bits, exportRange(s, useLoop));
        downloadBlob(m.wav, `${safeName(s.title)} - mezcla.wav`, 'audio/wav');
        setResult(`WAV de ${m.seconds.toFixed(1)} s, ${sr} Hz, ${bits} bits. Pico: ${Number.isFinite(m.peakDb) ? `${m.peakDb.toFixed(1)} dBFS` : 'silencio'}.${m.clipped ? ` Ojo: ${m.clipped} muestras pasaron de 0 dBFS y se recortaron; bajá el master y exportá de nuevo.` : ''}`);
      } else {
        const b = exportBundle(s, engine.sources(), titles, sr, bits);
        downloadBlob(b.zip, `${safeName(s.title)} - REAPER.zip`, 'application/zip');
        setResult(`ZIP con ${b.files.length} archivos: el proyecto .rpp, ${b.files.filter((f) => f.name.startsWith('media/')).length} grabación(es) en media/, ${b.files.filter((f) => f.name.startsWith('stems/')).length} stem(s) y la mezcla.`);
      }
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="backdrop" onMouseDown={onClose}>
      <div className="dialog" role="dialog" aria-label="Exportar" onMouseDown={(e) => e.stopPropagation()}>
        <header>Exportar “{s.title}”</header>
        <div className="body">
          <label className="field"><span>Resolución</span>
            <select className="input" value={bits} onChange={(e) => setBits(Number(e.target.value) as BitDepth)}><option value={24}>24 bits</option><option value={16}>16 bits</option></select>
          </label>
          <label className="row"><input type="checkbox" checked={useLoop} disabled={!s.loop} onChange={(e) => setUseLoop(e.target.checked)} /> Solo la región de loop (mezcla WAV)</label>
          {missing.length > 0 && <div className="notice error">Falta el audio de {missing.length} clip(s); van a exportarse en silencio.</div>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button className="btn primary" disabled={busy} onClick={() => run('mix')}>Mezcla en WAV</button>
            <button className="btn" disabled={busy} onClick={() => run('bundle')} title="Proyecto de REAPER con las grabaciones originales en WAV, más un stem por pista y la mezcla">Paquete para REAPER (.zip)</button>
          </div>
          <p className="muted">La mezcla suena igual que la reproducción (sin metrónomo). El paquete trae el proyecto .rpp con un ítem por clip, las grabaciones en WAV, un stem por pista y la mezcla. El .rpp está escrito según el formato de texto de REAPER pero todavía no se probó abriéndolo en REAPER; los stems sirven en cualquier DAW.</p>
          {busy && <div className="muted">Mezclando…</div>}
          {result && <div className="notice" role="status">{result}</div>}
          {error && <div className="notice error">{error}</div>}
        </div>
        <footer><button className="btn" onClick={onClose}>Cerrar</button></footer>
      </div>
    </div>
  );
}

function CalibrateDialog({ engine, onClose, onResult }: { engine: StudioEngine; onClose: () => void; onResult: (ms: number) => void }) {
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const run = async () => {
    setState('running');
    try {
      const r = await engine.calibrate();
      onResult(r.ms);
      setMsg(`Latencia medida: ${r.ms} ms (${r.detected} de ${r.total} clics, variación ±${r.spreadMs} ms). Las tomas nuevas del Estudio se corren ese tiempo.`);
      setState('done');
    } catch (e) {
      if (engine.capturing) await engine.stopCapture().catch(() => {});
      setMsg((e as Error).name === 'NotAllowedError' ? 'Se negó el permiso del micrófono.' : (e as Error).message);
      setState('error');
    }
  };
  return (
    <div className="backdrop" onMouseDown={onClose}>
      <div className="dialog" role="dialog" aria-label="Calibrar latencia" onMouseDown={(e) => e.stopPropagation()}>
        <header>Calibrar la latencia de grabación</header>
        <div className="body">
          <p>Se tocan 8 clics por los <b>parlantes</b> y se graban con el micrófono, por el mismo camino que las tomas. La demora entre cada clic y cuándo llega es lo que hay que compensar.</p>
          <ul className="muted">
            <li>Sacate los auriculares (el micrófono tiene que escuchar los parlantes).</li>
            <li>Volumen medio-alto, sin ruido de fondo; tarda unos 5 segundos.</li>
            <li>Si cambiás de micrófono, placa o auriculares, volvé a calibrar.</li>
          </ul>
          {state === 'running' && <div className="muted">Midiendo…</div>}
          {msg && <div className={`notice ${state === 'error' ? 'error' : ''}`} role="status">{msg}</div>}
        </div>
        <footer>
          <button className="btn" onClick={onClose}>Cerrar</button>
          <button className="btn primary" disabled={state === 'running'} onClick={run}>{state === 'idle' ? 'Empezar' : 'Medir de nuevo'}</button>
        </footer>
      </div>
    </div>
  );
}
