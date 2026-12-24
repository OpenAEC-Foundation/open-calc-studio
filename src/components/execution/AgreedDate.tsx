import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { getNumberLocale } from '@/utils/formatting';
import { parseLocalIsoDate } from '@/utils/localDate';
import { FIRST_DAY, LAST_DAY, unfinishedDate } from './dateInput';
import { historyKey, isSaveKey, moveToField, stepHistory } from './entryKeys';
import './agreedDate.css';

/** Opens the calendar of the system; false where it cannot, e.g. inside the page of another site. */
function openCalendar(input: HTMLInputElement): boolean {
  try { input.showPicker(); return true; } catch { return false; }
}

/** Keys that change nothing in a date. */
const IDLE_KEYS = ['Enter', 'Tab', 'Escape', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta'];

/**
 * The day the client agreed, as text in the date format of the app. Over it lies
 * a date field, out of sight until you type: a click opens the calendar, as do
 * the space bar and Alt+Down. Picked with the mouse it is stored at once, typed
 * when you leave it or press Enter.
 */
export const AgreedDate: React.FC<{ value: string | undefined; label: string; /** False when it was not stored after all: the field then shows what was there. */ onCommit: (value: string) => boolean }> = ({ value, label, onCommit }) => {
  const [text, setText] = useState(value ?? '');
  /** Reached or changed with the keyboard: then the field itself shows, with the part you are typing in. */
  const [byKeyboard, setByKeyboard] = useState(false);
  const typing = useRef(false);
  const pointer = useRef(false);
  const locale = getNumberLocale();
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }), [locale]);
  useEffect(() => { setText(value ?? ''); }, [value]);
  const day = parseLocalIsoDate(text) ?? parseLocalIsoDate(value);
  const back = (input: HTMLInputElement) => { input.value = value ?? ''; setText(value ?? ''); };
  const commit = (input: HTMLInputElement, next = text) => { if (next !== (value ?? '') && !onCommit(next)) back(input); };
  /** A date that is not whole reads as no date: put back what was there, so an agreed order does not come undone by it. */
  const leave = (input: HTMLInputElement) => {
    if (unfinishedDate(input)) back(input);
    else commit(input);
  };
  return (
    <span className={`exec-agreed-date${byKeyboard ? ' is-typing' : ''}`}>
      <span aria-hidden="true">{day ? dateFormat.format(day) : value}</span>
      <input className="exec-variation-date" type="date" aria-label={label} value={text} min={FIRST_DAY} max={LAST_DAY}
        onChange={(e) => { setText(e.target.value); if (!typing.current) commit(e.currentTarget, e.target.value); }}
        onPointerDown={() => { typing.current = false; pointer.current = true; setByKeyboard(false); }}
        onFocus={() => { if (!pointer.current) setByKeyboard(true); }}
        onClick={(e) => {
          e.currentTarget.focus();
          // Where this fails the click goes on to the button of the browser, which lies unseen over the whole field.
          if (openCalendar(e.currentTarget)) e.preventDefault();
        }}
        onBlur={(e) => { typing.current = false; pointer.current = false; setByKeyboard(false); leave(e.currentTarget); }}
        onKeyDown={(e) => {
          const input = e.currentTarget;
          const step = historyKey(e);
          if (step && text === (value ?? '') && !input.validity.badInput) { e.preventDefault(); stepHistory(step); return; }
          typing.current = true;
          if (e.key === 'Enter') { e.preventDefault(); flushSync(() => leave(input)); moveToField(input, e.shiftKey ? -1 : 1); }
          else if (isSaveKey(e)) leave(input);
          else if (e.key === ' ' || (e.altKey && e.key === 'ArrowDown')) { if (openCalendar(input)) e.preventDefault(); }
          else if (!e.ctrlKey && !e.metaKey && !IDLE_KEYS.includes(e.key)) setByKeyboard(true);
        }} />
    </span>
  );
};
