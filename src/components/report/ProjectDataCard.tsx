import React, { useState } from 'react';

/**
 * Collapsible card in the project data dialog (Project, Contract, Key figures).
 * The header shows an icon, the title and, while collapsed, a one-line summary
 * of what is filled in. The user's open/closed choice is remembered per card,
 * unless the card says otherwise (`remember={false}`).
 */

const storageKey = (id: string) => `ocs.projectData.open.${id}`;

function storedOpen(id: string): boolean | null {
  try {
    const v = window.localStorage.getItem(storageKey(id));
    return v === '1' ? true : v === '0' ? false : null;
  } catch { return null; }
}

export const ProjectDataCard: React.FC<{
  id: string;
  icon: React.ReactNode;
  title: string;
  /** Shown next to the title while the card is collapsed. */
  summary?: string;
  /** Used until the user opens or closes the card. */
  defaultOpen: boolean;
  /**
   * False: the card starts from `defaultOpen` every time the dialog opens, so a
   * card someone once closed does not stay closed. Default true.
   */
  remember?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ id, icon, title, summary, defaultOpen, remember = true, className, children }) => {
  const [open, setOpen] = useState(() => (remember ? storedOpen(id) : null) ?? defaultOpen);
  const onToggle = (e: React.SyntheticEvent<HTMLDetailsElement>) => {
    const next = e.currentTarget.open;
    if (next === open) return;
    setOpen(next);
    if (!remember) return;
    try { window.localStorage.setItem(storageKey(id), next ? '1' : '0'); } catch { /* private mode: not remembered */ }
  };
  return (
    <details className={`pd-card${className ? ` ${className}` : ''}`} open={open} onToggle={onToggle}>
      <summary className="pd-card__head">
        <span className="pd-card__icon" aria-hidden="true">{icon}</span>
        <span className="pd-card__title">{title}</span>
        {!open && summary && <span className="pd-card__summary">{summary}</span>}
        <svg className="pd-card__chevron" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
      </summary>
      <div className="pd-card__body">{children}</div>
    </details>
  );
};

const icon = (paths: React.ReactNode) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">{paths}</svg>
);
export const projectIcon = icon(<><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /></>);
export const contractIcon = icon(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h4" /></>);
export const figuresIcon = icon(<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />);
/** Gebouw met kantoorramen: je eigen bedrijf. */
export const companyIcon = icon(<><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" /><path d="M16 9h2a2 2 0 0 1 2 2v10" /><path d="M2 21h20" /><path d="M8 7h4M8 11h4M8 15h4" /></>);
/** Liniaal: de afmetingenstaat (#139). */
export const measurementIcon = icon(<><path d="M3 17 17 3l4 4L7 21z" /><path d="m7 13 2 2M10 10l2 2M13 7l2 2" /></>);
