const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const Icon = {
  library: () => (<svg viewBox="0 0 24 24" {...s}><path d="M4 4v16M8 4v16M12 5l4 15M17 4h3v16h-3z" /></svg>),
  score: () => (<svg viewBox="0 0 24 24" {...s}><path d="M3 6h18M3 10h18M3 14h18M3 18h18" opacity=".45" /><ellipse cx="9" cy="16" rx="2.4" ry="1.8" fill="currentColor" /><path d="M11.3 16V5l5 2" /></svg>),
  academy: () => (<svg viewBox="0 0 24 24" {...s}><path d="M2 9l10-5 10 5-10 5z" /><path d="M6 11v5c3 2 9 2 12 0v-5" /></svg>),
  ear: () => (<svg viewBox="0 0 24 24" {...s}><path d="M7 9a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-5 2" /><path d="M10 10a2 2 0 0 1 4 0" /></svg>),
  improv: () => (<svg viewBox="0 0 24 24" {...s}><path d="M3 15c2-6 4-6 6 0s4 6 6 0 4-6 6 0" /></svg>),
  compose: () => (<svg viewBox="0 0 24 24" {...s}><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 7l3 3" /></svg>),
  studio: () => (<svg viewBox="0 0 24 24" {...s}><path d="M6 4v16M12 4v16M18 4v16" /><rect x="4" y="13" width="4" height="3" rx="1" fill="currentColor" /><rect x="10" y="7" width="4" height="3" rx="1" fill="currentColor" /><rect x="16" y="11" width="4" height="3" rx="1" fill="currentColor" /></svg>),
  assistant: () => (<svg viewBox="0 0 24 24" {...s}><path d="M4 5h16v11H9l-5 4z" /></svg>),
  profile: () => (<svg viewBox="0 0 24 24" {...s}><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></svg>),
  play: () => (<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z" /></svg>),
  stop: () => (<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="1" /></svg>),
  undo: () => (<svg viewBox="0 0 24 24" {...s}><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>),
  redo: () => (<svg viewBox="0 0 24 24" {...s}><path d="M15 14l5-5-5-5" /><path d="M20 9H10a6 6 0 0 0 0 12h3" /></svg>),
  plus: () => (<svg viewBox="0 0 24 24" {...s}><path d="M12 5v14M5 12h14" /></svg>),
  chevron: () => (<svg viewBox="0 0 24 24" {...s}><path d="M6 9l6 6 6-6" /></svg>),
  download: () => (<svg viewBox="0 0 24 24" {...s}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>),
  upload: () => (<svg viewBox="0 0 24 24" {...s}><path d="M12 20V9M7 14l5-5 5 5M5 4h14" /></svg>),
  trash: () => (<svg viewBox="0 0 24 24" {...s}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>),
  metronome: () => (<svg viewBox="0 0 24 24" {...s}><path d="M9 3h6l4 18H5z" /><path d="M12 15l5-8" /></svg>),
};
