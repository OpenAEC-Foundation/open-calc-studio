import React, { useEffect, useState } from 'react';
import { historyKey, isSaveKey, stepHistory } from './entryKeys';

/** A field that stores its text when you leave it or press Enter; Escape puts back what was there. */
export const Field: React.FC<{
  value: string;
  label: string;
  placeholder?: string;
  /** False when the text cannot be read: the field then keeps it and shows it as wrong. */
  onCommit: (text: string) => boolean;
  className?: string;
  disabled?: boolean;
}> = ({ value, label, placeholder, onCommit, className, disabled }) => {
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  // After a commit the field shows what is stored, which may be nothing new or not exactly what was typed.
  const [commits, setCommits] = useState(0);
  useEffect(() => { setText(value); setInvalid(false); }, [value, commits]);
  const commit = () => {
    if (text === value) return;
    if (onCommit(text)) setCommits(count => count + 1);
    else setInvalid(true);
  };
  return (
    <input
      className={className ?? 'exec-quantity'}
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      onChange={(e) => { setText(e.target.value); setInvalid(false); }}
      onBlur={commit}
      onKeyDown={(e) => {
        const history = historyKey(e);
        if (e.key === 'Enter' || isSaveKey(e)) commit();
        else if (e.key === 'Escape') { setText(value); setInvalid(false); }
        else if (history && text === value) { e.preventDefault(); stepHistory(history); }
      }}
    />
  );
};
