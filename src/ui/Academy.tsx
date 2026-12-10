import { useEffect, useMemo, useState } from 'react';
import { AREAS, Concept, DIMENSIONS, DIMENSION_LABEL, Dimension } from '../learning/concepts';
import { DrillKind, drillInfo } from '../learning/drills';
import { ConceptState, Evidence, STATUS_LABEL, Status, WEIGHT, ago, conceptStates, levelWord, recommendationTitle, recommendations } from '../learning/skills';
import { LearningRepository } from '../persistence/db';

const STATUS_ORDER: Status[] = ['refresh', 'theory-only', 'developing', 'new', 'solid'];
const STATUS_HELP: Record<Status, string> = {
  solid: 'Strong, recent evidence.',
  refresh: 'Strong once, but the evidence is old or thin. A quick check will tell.',
  'theory-only': 'Known in theory; not yet shown by ear or on the instrument.',
  developing: 'Some evidence, not yet consistent.',
  new: 'No evidence yet.',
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
        <span className="title">Academy</span>
        <div className="row" style={{ gap: 4 }}>
          <button className={`btn sm ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')}>All ({states.length})</button>
          {STATUS_ORDER.map((s) => (
            <button key={s} className={`btn sm ${filter === s ? 'on' : ''}`} onClick={() => setFilter(s)} title={STATUS_HELP[s]}>
              {STATUS_LABEL[s]} ({counts[s]})
            </button>
          ))}
        </div>
      </div>
      <div className="academy">
        <section className="recs" aria-label="Recommended now">
          <div className="explain-title">Recommended now</div>
          {recs.length === 0 ? <p className="muted">Nothing pressing. Pick anything below.</p> : (
            <div className="rec-grid">
              {recs.map((r) => (
                <div key={r.concept.id} className="rec">
                  <div className="rec-name">{recommendationTitle(r)}</div>
                  <p>{r.reason}</p>
                  {r.drill && <button className="btn primary sm" onClick={() => onPractice(r.drill!)}>Practice: {drillInfo(r.drill).name}</button>}
                </div>
              ))}
            </div>
          )}
          <p className="muted" style={{ margin: '8px 0 0' }}>
            Recommendations come only from evidence: your answers in the drills, lessons you marked as read, practice you logged, and the self-assessment in your Profile. Levels are shown in words on purpose: a percentage would suggest more precision than a few dozen answers can give.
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
          {shown.length === 0 ? <span className="muted">no evidence yet</span> : shown.map((d) => (
            <span key={d} className="dim" title={`${s.dims[d].count} piece(s) of evidence, last ${ago(s.dims[d].lastAt!, now)}${s.dims[d].selfReportedOnly ? ' (self-reported)' : ''}`}>
              {DIMENSION_LABEL[d]}: <b>{levelWord(s.dims[d])}</b>
            </span>
          ))}
        </div>
        {c.drills.length > 0 && <button className="btn sm" onClick={(e) => { e.stopPropagation(); onPractice(c.drills[0]); }}>Practice</button>}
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
          {readToday ? 'Marked as read today' : 'Mark lesson as read'}
        </button>
        <span className="muted" style={{ marginLeft: 8 }}>Reading moves only familiarity, not the other dimensions.</span>
      </div>
      <div className="evidence-table">
        {DIMENSIONS.map((d) => {
          const x = s.dims[d];
          return (
            <div key={d} className="ev-row">
              <span>{DIMENSION_LABEL[d]}</span>
              <b>{levelWord(x)}</b>
              <span className="muted">{x.count ? `${x.count} item(s) · last ${ago(x.lastAt!, now)}${x.selfReportedOnly ? ' · self-reported' : ''}` : '—'}</span>
            </div>
          );
        })}
      </div>
      {c.selfLog && (
        <div className="practice-log">
          <div className="explain-title">Log practice</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <select className="input" value={dim} onChange={(e) => setDim(e.target.value as Dimension)} style={{ width: 140 }}>
              {c.selfLog.map((d) => <option key={d} value={d}>{DIMENSION_LABEL[d]}</option>)}
            </select>
            <input className="input" placeholder="What you did (optional)" value={note} onChange={(e) => setNote(e.target.value)} style={{ flex: 1, minWidth: 160 }} />
            {([['Went well', 0.9], ['OK', 0.65], ['Struggled', 0.35]] as const).map(([label, score]) => (
              <button key={label} className="btn sm" onClick={() => { onEvidence({ conceptId: c.id, dimension: dim, score, weight: WEIGHT['practice-log'], at: Date.now(), source: 'practice-log', note }); setNote(''); }}>{label}</button>
            ))}
          </div>
          <span className="muted">The app can't hear this yet, so it is recorded as self-reported and weighs less than a drill result.</span>
        </div>
      )}
    </div>
  );
}
