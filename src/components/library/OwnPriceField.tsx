import React, { useEffect, useId, useRef, useState } from 'react';
import { uiText } from '@/i18n/uiText';
import type { ResourceLibraryItem } from '@/types/costModel';
import { decimalSeparator, formatMoneyKeepZero } from '@/utils/formatting';
import { formatInputNumber } from '@/utils/numberInput';
import { parseNumericInput } from '@/utils/numericInput';

/** A typed price: a number of 0 or more, null for an empty field, undefined for anything else. */
export function parsePriceInput(text: string): number | null | undefined {
  if (!text.trim()) return null;
  const price = parseNumericInput(text);
  return price === null || price < 0 ? undefined : price;
}

/** What a finished price field asks for: nothing changed, back to the library price, or a price of your own. */
export type OwnPriceChange = { kind: 'none' } | { kind: 'clear' } | { kind: 'set'; price: number };

/**
 * The price of an article as a text field in its row. Enter and leaving the
 * field finish it; Escape is handled by the window, which has it first.
 */
export const OwnPriceField: React.FC<{
  item: ResourceLibraryItem;
  /** Currency of the estimate: the currency of what is typed. */
  currency: string;
  /** `byEnter`: focus must go somewhere, the field disappears. */
  onDone: (change: OwnPriceChange, byEnter: boolean) => void;
  /** The text is no price: the field stays open. */
  onInvalid: () => void;
}> = ({ item, currency, onDone, onInvalid }) => {
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [invalid, setInvalid] = useState(false);
  // A price in another currency is no starting point: it only shows as an example.
  const otherCurrency = !!item.currency && item.currency !== currency;
  const [initial] = useState(() => (otherCurrency ? '' : formatInputNumber(item.defaultUnitPrice, decimalSeparator() === ',')));
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);

  const finish = (byEnter: boolean) => {
    const text = input.current?.value ?? '';
    if (text.trim() === initial) return onDone({ kind: 'none' }, byEnter);
    const price = parsePriceInput(text);
    if (price === undefined) { setInvalid(true); onInvalid(); return; }
    if (price === null) return onDone({ kind: item.libraryPrice ? 'clear' : 'none' }, byEnter);
    onDone(!otherCurrency && price === item.defaultUnitPrice ? { kind: 'none' } : { kind: 'set', price }, byEnter);
  };

  return (
    <>
      <input
        ref={input}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className="rp-cell-input rp-price-input"
        aria-label={uiText('pricing.ownPriceField', 'Price of {{name}}', { name: item.description || item.code })}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        defaultValue={initial}
        placeholder={otherCurrency && item.defaultUnitPrice !== null ? formatMoneyKeepZero(item.defaultUnitPrice, item.currency) : undefined}
        onChange={() => setInvalid(false)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } }}
        onBlur={() => finish(false)}
      />
      {invalid && <span id={errorId} role="alert" className="rp-price-error">{uiText('pricing.ownPriceInvalid', 'Enter a number of 0 or more.')}</span>}
    </>
  );
};
