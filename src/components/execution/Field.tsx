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
}> = ({ value, label, placeholder, onCommit, className }) => {
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(value); setInvalid(false); }, [value]);
  const commit = () => { if (text !== value) setInvalid(!onCommit(text)); };
  return (
    <input
      className={className ?? 'exec-quantity'}
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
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
