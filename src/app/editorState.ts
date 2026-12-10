/**
 * Editor state machine: score history (undo/redo), insertion cursor, selection, input duration.
 * Pure reducer — no React, no DOM — so it is unit-tested.
 */
import { Duration, dur } from '../domain/duration';
import { Cursor, EditError, changeDuration, findEventCursor, getEvent } from '../domain/operations';
import { Score } from '../domain/score';

export interface EditorState {
  past: Score[];
  present: Score;
  future: Score[];
  cursor: Cursor;
  /** Selected event id (the thing arrows/accidentals act on) */
  selection: string | null;
  /** 'entry' = just written; duration keys then change only the NEXT note (MuseScore input semantics) */
  selectionSource: 'click' | 'entry' | null;
  inputDuration: Duration;
  message: { text: string; level: 'info' | 'error' } | null;
  /** Bumped on every score change (for autosave) */
  revision: number;
  lastCoalesce?: string;
}

export const HISTORY_LIMIT = 200;

export function initEditor(score: Score): EditorState {
  return {
    past: [],
    present: score,
    future: [],
    cursor: { partId: score.parts[0]?.id ?? '', measureIndex: 0, eventIndex: 0 },
    selection: null,
    selectionSource: null,
    inputDuration: dur('quarter'),
    message: null,
    revision: 0,
  };
}

export type EditFn = (score: Score, st: EditorState) => { score: Score; cursor?: Cursor; selection?: string | null; source?: 'click' | 'entry' | null; message?: string };

export type EditorAction =
  | { type: 'edit'; fn: EditFn; /** consecutive edits with the same key share one undo step (sliders) */ coalesce?: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'setCursor'; cursor: Cursor; select?: boolean }
  | { type: 'selectEvent'; eventId: string }
  | { type: 'setInputDuration'; duration: Duration }
  /** Duration key / palette: sets the input value; also re-values a clicked (not just-entered) event. */
  | { type: 'duration'; duration: Duration | 'toggleDot' }
  | { type: 'message'; text: string; level?: 'info' | 'error' }
  | { type: 'reset'; score: Score };

/** Keep cursor inside the score after structural changes (undo, delete, part removal). */
export function clampCursor(s: Score, c: Cursor): Cursor {
  const part = s.parts.find((p) => p.id === c.partId) ?? s.parts[0];
  if (!part) return { partId: '', measureIndex: 0, eventIndex: 0 };
  const mi = Math.min(Math.max(0, c.measureIndex), part.measures.length - 1);
  const ei = Math.min(Math.max(0, c.eventIndex), part.measures[mi].events.length - 1);
  return { partId: part.id, measureIndex: mi, eventIndex: ei };
}

/** Cursor positions remembered per immutable score snapshot, so undo/redo put the cursor back where the edit happened. */
const cursorBefore = new WeakMap<Score, Cursor>();
const cursorAfter = new WeakMap<Score, Cursor>();

export function editorReducer(st: EditorState, a: EditorAction): EditorState {
  switch (a.type) {
    case 'edit': {
      try {
        const r = a.fn(st.present, st);
        if (r.score === st.present && r.cursor === undefined && r.selection === undefined) return r.message ? { ...st, message: { text: r.message, level: 'info' } } : st;
        const changed = r.score !== st.present;
        const cursor = clampCursor(r.score, r.cursor ?? st.cursor);
        if (changed) {
          cursorBefore.set(st.present, st.cursor);
          cursorAfter.set(r.score, cursor);
        }
        const selection = r.selection !== undefined ? r.selection : st.selection && findEventCursor(r.score, st.selection) ? st.selection : null;
        return {
          ...st,
          past: changed && !(a.coalesce && a.coalesce === st.lastCoalesce) ? [...st.past, st.present].slice(-HISTORY_LIMIT) : st.past,
          lastCoalesce: a.coalesce,
          present: r.score,
          future: changed ? [] : st.future,
          cursor,
          selection,
          selectionSource: r.source !== undefined ? r.source : selection ? st.selectionSource : null,
          message: r.message ? { text: r.message, level: 'info' } : null,
          revision: changed ? st.revision + 1 : st.revision,
        };
      } catch (e) {
        if (e instanceof EditError) return { ...st, message: { text: e.message, level: 'error' } };
        throw e;
      }
    }
    case 'undo': {
      const prev = st.past.at(-1);
      if (!prev) return { ...st, message: { text: 'No hay nada para deshacer', level: 'info' } };
      return {
        ...st,
        past: st.past.slice(0, -1),
        present: prev,
        future: [st.present, ...st.future],
        lastCoalesce: undefined,
        cursor: clampCursor(prev, cursorBefore.get(prev) ?? st.cursor),
        selection: st.selection && findEventCursor(prev, st.selection) ? st.selection : null,
        message: null,
        revision: st.revision + 1,
      };
    }
    case 'redo': {
      const next = st.future[0];
      if (!next) return { ...st, message: { text: 'No hay nada para rehacer', level: 'info' } };
      return {
        ...st,
        past: [...st.past, st.present],
        present: next,
        future: st.future.slice(1),
        lastCoalesce: undefined,
        cursor: clampCursor(next, cursorAfter.get(next) ?? st.cursor),
        selection: st.selection && findEventCursor(next, st.selection) ? st.selection : null,
        message: null,
        revision: st.revision + 1,
      };
    }
    case 'setCursor': {
      const cursor = clampCursor(st.present, a.cursor);
      const ev = getEvent(st.present, cursor);
      return { ...st, cursor, selection: a.select ? ev?.id ?? null : st.selection, selectionSource: a.select ? 'click' : st.selectionSource, message: null };
    }
    case 'selectEvent': {
      const c = findEventCursor(st.present, a.eventId);
      if (!c) return st;
      const ev = getEvent(st.present, c)!;
      return { ...st, cursor: c, selection: a.eventId, selectionSource: 'click', inputDuration: ev.kind === 'rest' && ev.measureRest ? st.inputDuration : ev.duration, message: null };
    }
    case 'setInputDuration':
      return { ...st, inputDuration: a.duration };
    case 'duration': {
      const d = a.duration === 'toggleDot' ? dur(st.inputDuration.type, st.inputDuration.dots ? 0 : 1) : a.duration;
      const next = { ...st, inputDuration: d };
      const sel = st.selection ? findEventCursor(st.present, st.selection) : null;
      const ev = sel ? getEvent(st.present, sel) : undefined;
      if (st.selectionSource !== 'click' || !sel || !ev || (ev.kind === 'rest' && ev.measureRest)) return next;
      return editorReducer(next, {
        type: 'edit',
        fn: (s) => {
          const r = changeDuration(s, sel, d);
          return { score: r.score, cursor: sel, selection: getEvent(r.score, sel)!.id, source: 'click' };
        },
      });
    }
    case 'message':
      return { ...st, message: { text: a.text, level: a.level ?? 'info' } };
    case 'reset':
      return initEditor(a.score);
  }
}
