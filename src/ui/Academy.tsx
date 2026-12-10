import { useEffect, useMemo, useState } from 'react';
import { AREAS, Concept, DIMENSIONS, DIMENSION_LABEL, Dimension } from '../learning/concepts';
import { DrillKind, drillInfo } from '../learning/drills';
import { ConceptState, Evidence, STATUS_LABEL, Status, WEIGHT, ago, conceptStates, levelWord, recommendationTitle, recommendations } from '../learning/skills';
import { LearningRepository } from '../persistence/db';

const STATUS_ORDER: Status[] = ['refresh', 'theory-only', 'developing', 'new', 'solid'];
const STATUS_HELP: Record<Status, string> = {
  solid: 'Datos firmes y recientes.',
  refresh: 'Estuvo firme, pero los datos son viejos o pocos. Un chequeo rápido lo aclara.',
  'theory-only': 'Lo sabés en teoría; todavía no lo mostraste de oído ni en el instrumento.',
  developing: 'Hay algunos datos, todavía no es constante.',
  new: 'Todavía no hay datos.',
};

export function Academy({ learning, onPractice, refreshKey }: { learning: LearningRepository; onPractice: (d: DrillKind) => void; refreshKey: number }) {
  const [evidence, setEvidence] = useState<Evidence[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const now = Date.now();

  const load = async () => {
    await learning.profile(); // seeds the brief's self-report on first use
    setEvidence(await learning.allEvidence());
  };
  useEffect(() => {
    load();
  }, [refreshKey]);

  const states = useMemo(() => (evidence ? conceptStates(evidence, now) : []), [evidence]);
  const recs = useMemo(() => (evidence ? recommendations(evidence, now, 4) : []), [evidence]);
  if (!evidence) return <div className="placeholder"><div className="muted">Loading…</div></div>;

  const counts = Object.fromEntries(STATUS_ORDER.map((s) => [s, states.filter((x) => x.status === s).length])) as Record<Status, number>;
  const add = async (e: Omit<Evidence, 'id'>) => {
    await learning.addEvidence(e);
    await load();
  };

  return (
    <>
      <div className="toolbar">
        <span className="title">Academia</span>
        <div className="row" style={{ gap: 4 }}>
          <button className={`btn sm ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>Todos ({states.length})</button>
          {STATUS_ORDER.map((s) => (
            <button key={s} className={`btn sm ${filter === s ? 'on' : ''}`} onClick={() => setFilter(s)} title={STATUS_HELP[s]}>
              {STATUS_LABEL[s]} ({counts[s]})
            </button>
          ))}
        </div>
      </div>
      <div className="academy">
        <section className="recs" aria-label="Recomendado ahora">
          <div className="explain-title">Recomendado ahora</div>
          {recs.length === 0 ? <p className="muted">Nada urgente. Elegí cualquier cosa de abajo.</p> : (
            <div className="rec-grid">
              {recs.map((r) => (
                <div key={r.concept.id} className="rec">
                  <div className="rec-name">{recommendationTitle(r)}</div>
                  <p>{r.reason}</p>
                  {r.drill && <button className="btn primary sm" onClick={() => onPractice(r.drill!)}>Practicar: {drillInfo(r.drill).name}</button>}
                </div>
              ))}
            </div>
          )}
          <p className="muted" style={{ margin: '8px 0 0' }}>
            Las recomendaciones salen solo de datos: tus respuestas en las prácticas, las lecciones que marcaste como leídas, la práctica que registraste y tu autoevaluación en el Perfil. Los niveles se muestran en palabras a propósito: un porcentaje sugeriría más precisión de la que dan unas pocas decenas de respuestas.
          </p>
        </section>

        {AREAS.map((area) => {
          const items = states.filter((s) => s.concept.area === area && (filter === 'all' || s.status === filter));
          if (!items.length) return null;
          return (
            <section key={area} className="area">
              <h3>{area}</h3>
              {items.map((s) => (
                <ConceptRow key={s.concept.id} s={s} now={now} open={open === s.concept.id} onToggle={() => setOpen(open === s.concept.id ? null : s.concept.id)} onPractice={onPractice} onEvidence={add} />
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}

function ConceptRow({ s, now, open, onToggle, onPractice, onEvidence }: {
  s: ConceptState; now: number; open: boolean; onToggle: () => void; onPractice: (d: DrillKind) => void; onEvidence: (e: Omit<Evidence, 'id'>) => void;
}) {
  const c = s.concept;
  const shown = DIMENSIONS.filter((d) => s.dims[d].level !== null);
  return (
    <div className={`concept ${open ? 'open' : ''}`}>
      <div className="concept-head" onClick={onToggle} role="button" aria-expanded={open}>
        <span className={`status ${s.status}`} title={STATUS_HELP[s.status]}>{STATUS_LABEL[s.status]}</span>
        <div className="concept-name">
          <b>{c.name}</b>
          <span className="muted">{c.summary}</span>
        </div>
        <div className="dims">
          {shown.length === 0 ? <span className="muted">todavía sin datos</span> : shown.map((d) => (
            <span key={d} className="dim" title={`${s.dims[d].count} dato(s), el último ${ago(s.dims[d].lastAt!, now)}${s.dims[d].selfReportedOnly ? ' (autoinformado)' : ''}`}>
              {DIMENSION_LABEL[d]}: <b>{levelWord(s.dims[d])}</b>
            </span>
          ))}
        </div>
        {c.drills.length > 0 && <button className="btn sm" onClick={(e) => { e.stopPropagation(); onPractice(c.drills[0]); }}>Practicar</button>}
      </div>
      {open && <ConceptDetail c={c} s={s} now={now} onEvidence={onEvidence} />}
    </div>
  );
}

function ConceptDetail({ c, s, now, onEvidence }: { c: Concept; s: ConceptState; now: number; onEvidence: (e: Omit<Evidence, 'id'>) => void }) {
  const [dim, setDim] = useState<Dimension>(c.selfLog?.[0] ?? 'execution');
  const [note, setNote] = useState('');
  const readToday = s.dims.familiarity.lastAt && now - s.dims.familiarity.lastAt < 86_400_000;
  return (
    <div className="concept-body">
      <div className="lesson">
        {c.lesson.map((p, i) => <p key={i}>{p}</p>)}
        <button className="btn sm" disabled={!!readToday} onClick={() => onEvidence({ conceptId: c.id, dimension: 'familiarity', score: 1, weight: WEIGHT.lesson, at: Date.now(), source: 'lesson' })}>
          {readToday ? 'Marcada como leída hoy' : 'Marcar la lección como leída'}
        </button>
        <span className="muted" style={{ marginLeft: 8 }}>Leer solo mueve la familiaridad, no las otras dimensiones.</span>
      </div>
      <div className="evidence-table">
        {DIMENSIONS.map((d) => {
          const x = s.dims[d];
          return (
            <div key={d} className="ev-row">
              <span>{DIMENSION_LABEL[d]}</span>
              <b>{levelWord(x)}</b>
              <span className="muted">{x.count ? `${x.count} dato(s) · el último ${ago(x.lastAt!, now)}${x.selfReportedOnly ? ' · autoinformado' : ''}` : '—'}</span>
            </div>
          );
        })}
      </div>
      {c.selfLog && (
        <div className="practice-log">
          <div className="explain-title">Registrar práctica</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <select className="input" value={dim} onChange={(e) => setDim(e.target.value as Dimension)} style={{ width: 140 }}>
              {c.selfLog.map((d) => <option key={d} value={d}>{DIMENSION_LABEL[d]}</option>)}
            </select>
            <input className="input" placeholder="Qué hiciste (opcional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
            {([['Salió bien', 0.9], ['Más o menos', 0.65], ['Me costó', 0.35]] as const).map(([label, score]) => (
              <button key={label} className="btn sm" onClick={() => { onEvidence({ conceptId: c.id, dimension: dim, score, weight: WEIGHT['practice-log'], at: Date.now(), source: 'practice-log', note }); setNote(''); }}>{label}</button>
            ))}
          </div>
          <span className="muted">La app todavía no puede escuchar esto, así que se registra como autoinformado y pesa menos que el resultado de una práctica.</span>
        </div>
      )}
    </div>
  );
}
