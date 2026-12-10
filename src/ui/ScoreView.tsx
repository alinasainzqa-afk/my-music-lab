import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { renderContinuous } from '../engine/verovio';

interface Props {
  musicxml: string;
  knownIds: Set<string>;
  selection: string | null;
  cursorId: string | null;
  playingIds: string[];
  zoom: number;
  onSelect: (id: string) => void;
}

const TAB = '-tab';

/** Elements to highlight for an event: the note (or its whole chord) and its TAB twin, if any. */
function targets(root: HTMLElement, id: string): Element[] {
  return [id, id + TAB].flatMap((x) => {
    const el = root.querySelector(`[id="${CSS.escape(x)}"]`);
    return el ? [el.parentElement?.closest('g.chord, g.tabGrp') ?? el] : [];
  });
}
const target = (root: HTMLElement, id: string) => targets(root, id)[0] ?? null;
/** Event id for an SVG id (TAB notes carry a suffix). */
const eventId = (id: string) => (id.endsWith(TAB) ? id.slice(0, -TAB.length) : id);

export function ScoreView({ musicxml, knownIds, selection, cursorId, playingIds, zoom, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [renderCount, setRenderCount] = useState(0);

  useLayoutEffect(() => {
    const el = host.current!;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width / 40) * 40));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!width) return;
    let cancelled = false;
    renderContinuous(musicxml, { widthPx: width, scale: zoom })
      .then((svg) => {
        if (cancelled || !host.current) return;
        host.current.innerHTML = svg;
        setError(null);
        setLoading(false);
        setRenderCount((n) => n + 1);
      })
      .catch((e) => !cancelled && setError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
    };
  }, [musicxml, width, zoom]);

  // Selection, cursor and playback highlights — DOM classes, no re-render of the SVG.
  useEffect(() => {
    const root = host.current;
    if (!root) return;
    root.querySelectorAll('.sel, .cur, .playing').forEach((e) => e.classList.remove('sel', 'cur', 'playing'));
    if (cursorId && cursorId !== selection) targets(root, cursorId).forEach((x) => x.classList.add('cur'));
    if (selection) targets(root, selection).forEach((x) => x.classList.add('sel'));
    for (const id of playingIds) targets(root, id).forEach((x) => x.classList.add('playing'));
  }, [selection, cursorId, playingIds, renderCount]);

  useEffect(() => {
    if (!selection || !host.current || playingIds.length) return;
    const el = target(host.current, selection);
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selection, renderCount]);

  const onClick = (e: React.MouseEvent) => {
    // Give the keyboard back to the score (inspector fields would otherwise swallow note entry).
    (document.activeElement as HTMLElement | null)?.blur?.();
    let el = e.target as Element | null;
    while (el && el !== host.current) {
      if (el.id && knownIds.has(eventId(el.id))) return onSelect(eventId(el.id));
      if (el.matches('g.chord, g.tabGrp')) {
        const inner = Array.from(el.querySelectorAll('[id]')).find((x) => knownIds.has(eventId(x.id)));
        if (inner) return onSelect(eventId(inner.id));
      }
      el = el.parentElement;
    }
  };

  return (
    <div className="paper" onMouseDown={onClick}>
      {error && <div className="render-error">Error al dibujar la partitura: {error}</div>}
      {loading && !error && <div className="loading">Cargando el motor de partituras…</div>}
      <div ref={host} />
    </div>
  );
}
