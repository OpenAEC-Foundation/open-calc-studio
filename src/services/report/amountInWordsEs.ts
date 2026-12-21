/**
 * Bedrag in Spaanse woorden, voor het Cuadro de precios nº 1 (#161): elke
 * eenheidsprijs staat daar in cijfers én in letters ("DIECIOCHO EUROS CON
 * CUARENTA Y CINCO CÉNTIMOS"). Altijd in het Spaans: het is een Spaans of
 * Mexicaans contractstuk, ook als het rapport in een andere taal staat.
 */

const UNITS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve',
  'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve',
  'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** 0–999. */
function belowThousand(n: number): string {
  if (n === 100) return 'cien';
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(HUNDREDS[hundreds]);
  if (rest >= 30) {
    const unit = rest % 10;
    parts.push(unit ? `${TENS[Math.floor(rest / 10)]} y ${UNITS[unit]}` : TENS[Math.floor(rest / 10)]);
  } else if (rest || !hundreds) {
    parts.push(UNITS[rest]);
  }
  return parts.join(' ');
}

/** "uno" wordt "un" voor een zelfstandig naamwoord of "mil": veintiún euros, un millón, ciento un mil. */
function apocope(words: string): string {
  return words.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');
}

/** Hele getallen tot onder de 10^12, in woorden (voor een mannelijk zelfstandig naamwoord: "un", "veintiún"). */
export function integerInWordsEs(n: number): string {
  const value = Math.floor(Math.abs(n));
  if (value === 0) return 'cero';
  const millions = Math.floor(value / 1_000_000);
  const thousands = Math.floor((value % 1_000_000) / 1000);
  const rest = value % 1000;
  const parts: string[] = [];
  if (millions) {
    parts.push(millions === 1 ? 'un millón' : `${apocope(integerInWordsEs(millions))} millones`);
  }
  if (thousands) {
    parts.push(thousands === 1 ? 'mil' : `${apocope(belowThousand(thousands))} mil`);
  }
  if (rest) parts.push(apocope(belowThousand(rest)));
  return parts.join(' ');
}

/**
 * Op centen afgerond zoals de cijfers het tonen: via de exponent, niet x * 100
 * (1,005 * 100 is 100,4999…, dus 1,005 zou anders 1,00 worden).
 */
export function toCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const text = String(value);
  if (text.includes('e')) return Math.round(value * 100) / 100;
  return Number(`${Math.round(Number(`${text}e2`))}e-2`);
}

/** Een bedrag in woorden met de munt: euro, peso, dollar; een andere munt met zijn code. */
export function amountInWordsEs(amount: number, currency: string = 'EUR'): string {
  const cents = Math.round(toCents(Math.abs(amount)) * 100);
  const whole = Math.floor(cents / 100);
  const fraction = cents % 100;
  const sign = amount < 0 && cents > 0 ? 'menos ' : '';
  const wholeWords = integerInWordsEs(whole);
  // "un millón de euros", "dos millones de pesos": na een rond miljoen komt "de".
  const of = whole >= 1_000_000 && whole % 1_000_000 === 0 ? ' de' : '';
  const code = currency.toUpperCase();
  const name = (singular: string, plural: string) => `${wholeWords}${of} ${whole === 1 ? singular : plural}`;
  const centsWords = (singular: string, plural: string) => `${integerInWordsEs(fraction)} ${fraction === 1 ? singular : plural}`;

  let text: string;
  if (code === 'MXN') {
    // Mexicaanse notatie: "DIECIOCHO PESOS 45/100 M.N."
    text = `${name('peso', 'pesos')} ${String(fraction).padStart(2, '0')}/100 M.N.`;
  } else if (code === 'EUR') {
    text = fraction ? `${name('euro', 'euros')} con ${centsWords('céntimo', 'céntimos')}` : name('euro', 'euros');
  } else if (code === 'USD') {
    text = fraction ? `${name('dólar', 'dólares')} con ${centsWords('centavo', 'centavos')}` : name('dólar', 'dólares');
  } else {
    text = `${wholeWords} ${code}${fraction ? ` ${String(fraction).padStart(2, '0')}/100` : ''}`;
  }
  return (sign + text).toUpperCase();
}
