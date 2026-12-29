import React from 'react';

/** Lines of the estimate with one added, or one taken out: work of a variation order. The same sign in the estimate and in the execution. */
export const ExtraWorkIcon: React.FC<{ less?: boolean }> = ({ less }) => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true"><path d={`M1 2.500h10M1 6h4M1 9.500h4M6.500 8h5${less ? '' : 'M9 5.500v5'}`} /></svg>
);
