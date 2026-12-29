import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { entryRowsOf, historyKey, isSaveKey, moveToField, stepHistory } from './entryKeys';

/**
 * A field that stores its text when you leave it or press Enter; Escape puts back what was there.
 * On the row of an order or a milestone Enter also goes to the next field, and Shift+Enter to the one before.
 */
export const Field: React.FC<{
  value: string;
  label: string;
  placeholder?: string;
  /** What the field shows while you are not in it, e.g. the amount with its currency. */
  display?: string;
  /** False when the text cannot be read: the field then keeps it and shows it as wrong. */
  onCommit: (text: string) => boolean;
  className?: string;
  disabled?: boolean;
  /** In a list that only draws what is in view: text that is not stored yet is stored when the field scrolls away. */
  keepText?: boolean;
}> = ({ value, label, placeholder, display, onCommit, className, disabled, keepText }) => {
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  const [focused, setFocused] = useState(false);
  // After a commit the field shows what is stored, which may be nothing new or not exactly what was typed.
  const [commits, setCommits] = useState(0);
  // Before anything else happens: Enter leaves the field right after, and that must not store the text again.
  useLayoutEffect(() => { setText(value); setInvalid(false); }, [value, commits]);
  /** False when the text is refused. */
  const commit = (): boolean => {
    if (text === value) return true;
    const stored = onCommit(text);
    if (stored) setCommits(count => count + 1);
    else setInvalid(true);
    return stored;
  };
  const pending = useRef<(() => void) | null>(null);
  useLayoutEffect(() => { pending.current = keepText && text !== value ? () => { onCommit(text); } : null; });
  useEffect(() => () => pending.current?.(), []);
  return (
    <input
      className={className ?? 'exec-quantity'}
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
      disabled={disabled}
      value={display !== undefined && !focused && !invalid && text === value ? display : text}
      onFocus={() => setFocused(true)}
      onChange={(e) => { setText(e.target.value); setInvalid(false); }}
      onBlur={() => { setFocused(false); commit(); }}
      onKeyDown={(e) => {
        const history = historyKey(e);
        // An Enter that picks a word (Japanese, Chinese) is not one to go on with.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && entryRowsOf(e.currentTarget)) {
          const field = e.currentTarget;
          e.preventDefault();
          if (flushSync(commit)) moveToField(field, e.shiftKey ? -1 : 1);
        } else if (e.key === 'Enter' || isSaveKey(e)) commit();
        else if (e.key === 'Escape') { setText(value); setInvalid(false); }
        else if (history && text === value) { e.preventDefault(); stepHistory(history); }
      }}
    />
  );
};
