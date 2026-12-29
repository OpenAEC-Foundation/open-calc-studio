import React, { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { formatDecimals, formatNumberForEdit, parseLocaleNumber } from '@/utils/formatting';
import { lineValue, measurementSum, newMeasurementLine } from '@/services/measurement/measurementLines';
import type { MeasurementField, MeasurementLine } from '@/types/costModel';
import { historyKey, isSaveKey, moveInColumn, stepHistory } from './entryKeys';

/**
 * Measurement lines of a post in one term (issue #142): what was measured on
 * the post in this term, line by line. Their sum is what the term books on the
 * post. They are rows of the table itself, under the post: what a line comes to
 * and the sum stand in the column "this term, quantity", right under the
 * quantity of the post they make up.
 */

const CELLS: readonly MeasurementField[] = ['count', 'length', 'width', 'height'];
const quantityText = (value: number) => formatDecimals(value, 2, 3);

/** A field that stores its text when you leave it or press Enter; Enter and the arrow keys go to the line below or above. */
const LineField: React.FC<{
  value: string;
  column: string;
  label: string;
  placeholder?: string;
  text?: boolean;
  disabled: boolean;
  /** False when the text cannot be read: the field then keeps it and shows it as wrong. */
  onCommit: (text: string) => boolean;
}> = ({ value, column, label, placeholder, text: isText, disabled, onCommit }) => {
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  // After a commit the field shows what is stored, which may be nothing new ("5,0" for 5).
  const [commits, setCommits] = useState(0);
  useEffect(() => { setText(value); setInvalid(false); }, [value, commits]);
  const commit = (): boolean => {
    if (text === value) return true;
    if (!onCommit(text)) { setInvalid(true); return false; }
    setCommits(count => count + 1);
    return true;
  };
  return (
    <input
      className={`exec-quantity${isText ? ' exec-line-text' : ''}`}
      data-column={column}
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
      disabled={disabled}
      value={text}
      onChange={(e) => { setText(e.target.value); setInvalid(false); }}
      onBlur={commit}
      onKeyDown={(e) => {
        const history = historyKey(e);
        if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); const field = e.currentTarget; if (flushSync(commit)) moveInColumn(field, 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); const field = e.currentTarget; if (flushSync(commit)) moveInColumn(field, -1); }
        else if (e.key === 'Escape') { setText(value); setInvalid(false); }
        else if (isSaveKey(e)) commit();
        else if (history && text === value) { e.preventDefault(); stepHistory(history); }
      }}
    />
  );
};

export const TermLinesRow: React.FC<{
  itemId: string;
  lines: readonly MeasurementLine[];
  /** The cells of the table of posts, after the code column. */
  colSpan: number;
  depth: number;
  unit: string;
  /** Code and description of the post, for a screen reader. */
  name: string;
  /** What the term books on the post now; the first line takes it over, so nothing typed is lost. */
  termQuantity: number;
  /** Decimals a line and the sum are rounded to, as in the estimate. */
  decimals: number;
  /** A term that can no longer change: to read. */
  disabled: boolean;
  onLines: (itemId: string, lines: MeasurementLine[]) => void;
}> = ({ itemId, lines, colSpan, depth, unit, name, termQuantity, decimals, disabled, onLines }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  // Enter and the arrow keys stay within the lines of this post.
  const uid = useId();
  const sumRef = useRef<HTMLTableRowElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  /** Set by the button that adds a line: the new line, right above the sum, gets the focus. */
  const focusNew = useRef(false);
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    sumRef.current?.previousElementSibling?.querySelector('input')?.focus();
  }, [lines.length]);

  const change = (id: string, patch: Partial<MeasurementLine>) => onLines(itemId, lines.map(line => (line.id === id ? { ...line, ...patch } : line)));
  const add = () => {
    focusNew.current = true;
    onLines(itemId, [...lines, newMeasurementLine(lines.length === 0 && termQuantity !== 0 ? { count: termQuantity } : {})]);
  };
  const cellLabels: Record<MeasurementField, string> = {
    count: tr('measurements.count'), length: tr('measurements.length'), width: tr('measurements.width'), height: tr('measurements.height'),
  };
  const heading = `${t('workspace.origin.kind.measurement')} · ${t('execution.thisTerm')}`;

  // The columns after "this term, quantity": amount, the three of the total, and what is left.
  const after = 5;
  const indent = { paddingInlineStart: 22 + depth * 16 };

  return (
    <>
      <tr className="exec-lines-row exec-lines-head">
        <td />
        <td colSpan={colSpan - after - 1} style={indent}>
          <div className="exec-line-fields">
            <span>{heading}</span>
            {CELLS.map(cell => <span key={cell}>{cellLabels[cell]}</span>)}
          </div>
        </td>
        <td className="oa-number">{tr('measurements.total')}</td>
        <td colSpan={after} />
      </tr>
      {lines.map((line, index) => {
        const lineName = `${line.description.trim() || index + 1}, ${name}`;
        return (
          <tr key={line.id} className="exec-lines-row">
            <td />
            <td colSpan={colSpan - after - 1} style={indent}>
              <div className="exec-line-fields">
                <LineField text value={line.description} column={`line-description${uid}`} label={`${tr('columns.description')}: ${index + 1}, ${name}`} placeholder={tr('columns.description')} disabled={disabled}
                  onCommit={(text) => { if (text.trim() !== line.description) change(line.id, { description: text.trim() }); return true; }} />
                {CELLS.map(cell => (
                  <LineField key={cell} value={line[cell] === null ? '' : formatNumberForEdit(line[cell] as number)} column={`line-${cell}${uid}`} label={`${cellLabels[cell]}: ${lineName}`} disabled={disabled}
                    onCommit={(text) => {
                      const typed = text.trim() ? parseLocaleNumber(text.trim()) : null;
                      if (text.trim() && typed === null) return false;
                      if (typed !== line[cell]) change(line.id, { [cell]: typed } as Partial<MeasurementLine>);
                      return true;
                    }} />
                ))}
              </div>
            </td>
            <td className="oa-number">{quantityText(lineValue(line, decimals))}</td>
            <td colSpan={after} className="exec-line-rest">
              {!disabled && (
                <button type="button" className="oa-button oa-button--quiet oa-button--compact" aria-label={`${t('delete')}: ${lineName}`} title={t('delete')}
                  onClick={() => { addRef.current?.focus(); onLines(itemId, lines.filter(other => other.id !== line.id)); }}>×</button>
              )}
            </td>
          </tr>
        );
      })}
      <tr ref={sumRef} className="exec-lines-row exec-lines-sum">
        <td />
        <td colSpan={colSpan - after - 1} style={indent}>
          <div>
            {!disabled && <button ref={addRef} type="button" className="oa-button oa-button--quiet oa-button--compact exec-add" onClick={add}>{t('addRow')}</button>}
            {lines.length > 0 && <span>{t('execution.linesSum')}</span>}
          </div>
        </td>
        <td className="oa-number">{lines.length > 0 && `${quantityText(measurementSum(lines, decimals))} ${unit}`.trim()}</td>
        <td colSpan={after} />
      </tr>
    </>
  );
};
