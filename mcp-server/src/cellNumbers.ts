import { parseLocaleNumber } from '../../src/utils/formatting';

export type DecimalSign = ',' | '.';

/** What "1,250" can mean: 1.25 with a decimal comma, 1250 with a decimal point. Null: both read the same. */
function twoReadings(value: string): Record<DecimalSign, number | null> | null {
  if (value.trim().startsWith('=')) return null; // formulas read numbers the same in every notation
  const readings = { ',': parseLocaleNumber(value, ','), '.': parseLocaleNumber(value, '.') };
  return readings[','] === readings['.'] ? null : readings;
}

/**
 * The decimal sign to read new cell values with (knownbug 303). `app` is asked only when a value depends on it, and
 * answers null when the app is not there to tell. Throws instead of guessing.
 */
export async function decimalSignFor(
  cells: Record<string, { value?: unknown; computed?: unknown }>,
  values: Record<string, string>,
  app: () => Promise<DecimalSign | null>,
  given?: DecimalSign,
): Promise<DecimalSign | undefined> {
  const unclear = Object.entries(values).flatMap(([ref, value]) => {
    // The same text again keeps the number the cell already has, as in the app.
    if (cells[ref]?.value === value && cells[ref]?.computed !== undefined) return [];
    const readings = twoReadings(value);
    return readings ? [{ ref, value, readings }] : [];
  });
  if (unclear.length === 0) return undefined;
  const sign = await app();
  if (sign && given && given !== sign) {
    throw new Error(`The app uses "${sign}" as the decimal sign, not "${given}". Nothing was changed; write the numbers in the notation of the app.`);
  }
  const chosen = sign ?? given;
  if (chosen) return chosen;
  const say = (n: number | null) => (n === null ? 'text' : String(n));
  const list = unclear.slice(0, 5).map(({ ref, value, readings }) =>
    `${ref} "${value}" is ${say(readings[','])} with a decimal comma and ${say(readings['.'])} with a decimal point`).join('; ');
  throw new Error(`Nothing was changed: ${list}${unclear.length > 5 ? `; and ${unclear.length - 5} more` : ''}. Pass decimalSign ("," or ".") to say which one is meant.`);
}
