import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDecimals, formatNumberForEdit, parseLocaleNumber } from '@/utils/formatting';
import { lineValue, measurementSum, newMeasurementLine } from '@/services/measurement/measurementLines';
import type { MeasurementField, MeasurementLine } from '@/types/costModel';
import { historyKey, isSaveKey, moveInColumn, stepHistory } from './entryKeys';

/**
 * Measurement lines of a post in one term (issue #142): what was measured on
 * the post in this term, line by line. Their sum is what the term books on the
 * post. The row sits under the post, as the measurement lines of the estimate do.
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
        if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); if (commit()) moveInColumn(e.currentTarget, 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (commit()) moveInColumn(e.currentTarget, -1); }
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
  /** The cells of the table of posts this row spans, after the code column. */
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
  const tableRef = useRef<HTMLTableElement>(null);
  /** Set by the button that adds a line: the new line gets the focus. */
  const focusNew = useRef(false);
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    const fields = tableRef.current?.querySelectorAll<HTMLInputElement>('input[data-column="line-description"]');
    fields?.[fields.length - 1]?.focus();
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

  return (
    <tr className="exec-lines-row">
      <td />
      <td colSpan={colSpan} style={{ paddingInlineStart: 22 + depth * 16 }}>
        <table ref={tableRef} className="exec-lines" aria-label={`${heading}: ${name}`}>
          <tbody>
            <tr className="exec-lines-head">
              <th scope="col">{heading}</th>
              {CELLS.map(cell => <th key={cell} scope="col" className="oa-number">{cellLabels[cell]}</th>)}
              <th scope="col" className="oa-number">{tr('measurements.total')}</th>
              <td />
            </tr>
            {lines.map((line, index) => {
              const lineName = line.description.trim() || `${index + 1}`;
              return (
                <tr key={line.id}>
                  <td className="exec-input exec-input--text">
                    <LineField text value={line.description} column="line-description" label={`${tr('columns.description')}: ${index + 1}`} placeholder={tr('columns.description')} disabled={disabled}
                      onCommit={(text) => { if (text.trim() !== line.description) change(line.id, { description: text.trim() }); return true; }} />
                  </td>
                  {CELLS.map(cell => (
                    <td key={cell} className="exec-input">
                      <LineField value={line[cell] === null ? '' : formatNumberForEdit(line[cell] as number)} column={`line-${cell}`} label={`${cellLabels[cell]}: ${lineName}`} disabled={disabled}
                        onCommit={(text) => {
                          const typed = text.trim() ? parseLocaleNumber(text.trim()) : null;
                          if (text.trim() && typed === null) return false;
                          if (typed !== line[cell]) change(line.id, { [cell]: typed } as Partial<MeasurementLine>);
                          return true;
                        }} />
                    </td>
                  ))}
                  <td className="oa-number">{quantityText(lineValue(line, decimals))}</td>
                  <td className="exec-line-remove">
                    {!disabled && (
                      <button type="button" className="oa-button oa-button--quiet oa-button--compact" aria-label={`${t('delete')}: ${lineName}`} title={t('delete')}
                        onClick={() => onLines(itemId, lines.filter(other => other.id !== line.id))}>×</button>
                    )}
                  </td>
                </tr>
              );
            })}
            <tr className="exec-lines-sum">
              <td colSpan={5}>
                {!disabled && <button type="button" className="oa-button oa-button--quiet oa-button--compact" onClick={add}>{t('addRow')}</button>}
              </td>
              <td className="oa-number">{lines.length > 0 && `${quantityText(measurementSum(lines, decimals))} ${unit}`.trim()}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
};
