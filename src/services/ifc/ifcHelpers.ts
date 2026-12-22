export function generateIfcGuid(): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
  // 22 tekens x 6 bits = 132 bits voor een GUID van 128 bits: het eerste teken draagt maar
  // 2 bits en is dus 0-3 (knownbug 153).
  let result = chars[Math.floor(Math.random() * 4)];
  for (let i = 1; i < 22; i++) {
    result += chars[Math.floor(Math.random() * 64)];
  }
  return result;
}

const IFC_GUID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/**
 * Een opgeslagen ifcGuid als geldige IFC GlobalId (22 tekens, eerste teken 0-3), zonder
 * toeval, zodat elke export dezelfde waarde geeft (knownbugs 151, 153):
 * - al geldig: ongewijzigd;
 * - 22 tekens maar eerste teken boven 3 (oudere generator): alleen de laagste 2 bits van het
 *   eerste teken blijven over;
 * - een UUID van 36 tekens (oudere inschrijfstaat-import): de gewone UUID-naar-GlobalId-omzetting.
 * Anders (leeg of onherkenbaar) `null`.
 */
export function toIfcGlobalId(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^[0-9A-Za-z_$]{22}$/.test(value)) return IFC_GUID_CHARS[IFC_GUID_CHARS.indexOf(value[0]) & 3] + value.slice(1);
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    let n = BigInt('0x' + value.replace(/-/g, ''));
    let out = '';
    for (let i = 0; i < 22; i++) { out = IFC_GUID_CHARS[Number(n & BigInt(63))] + out; n >>= BigInt(6); }
    return out;
  }
  return null;
}

/** De UUID die in een geldige GlobalId zit (kleine letters, met streepjes); anders `null`. */
export function uuidOfGlobalId(globalId: string): string | null {
  if (!/^[0-3][0-9A-Za-z_$]{21}$/.test(globalId)) return null;
  let n = BigInt(0);
  for (const char of globalId) n = (n << BigInt(6)) | BigInt(IFC_GUID_CHARS.indexOf(char));
  return n.toString(16).padStart(32, '0').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export function encodeStepString(str: string): string {
  return str
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    // Per teken (code point, vlag u): buiten het basisvlak (emoji) is \X4\ met 8 hex-cijfers,
    // niet twee helften in \X2\ (ISO 10303-21).
    .replace(/[^\x20-\x7E]/gu, (ch) => {
      const code = ch.codePointAt(0)!;
      if (code > 0xFFFF) {
        return '\\X4\\' + code.toString(16).toUpperCase().padStart(8, '0') + '\\X0\\';
      }
      if (code > 0xFF) {
        return '\\X2\\' + code.toString(16).toUpperCase().padStart(4, '0') + '\\X0\\';
      }
      return '\\X\\' + code.toString(16).toUpperCase().padStart(2, '0');
    });
}

export function decodeStepString(str: string): string {
  let result = str.replace(/''/g, "'");
  // Decode \X2\ hex \X0\ sequences
  result = result.replace(/\\X2\\([0-9A-Fa-f]{4,})\\X0\\/g, (_match, hex: string) => {
    let decoded = '';
    for (let i = 0; i < hex.length; i += 4) {
      decoded += String.fromCharCode(parseInt(hex.substring(i, i + 4), 16));
    }
    return decoded;
  });
  // Decode \X4\ hex \X0\ sequences (8 hex-cijfers per teken)
  result = result.replace(/\\X4\\((?:[0-9A-Fa-f]{8})+)\\X0\\/g, (_match, hex: string) => {
    let decoded = '';
    for (let i = 0; i < hex.length; i += 8) {
      const code = parseInt(hex.substring(i, i + 8), 16);
      decoded += code <= 0x10FFFF ? String.fromCodePoint(code) : String.fromCharCode(0xFFFD);
    }
    return decoded;
  });
  // Decode \X\ two-char hex
  result = result.replace(/\\X\\([0-9A-Fa-f]{2})/g, (_match, hex: string) => {
    return String.fromCharCode(parseInt(hex, 16));
  });
  // Decode \S\c: the character 128 places above c (ISO 8859-1, e.g. \S\i = é)
  result = result.replace(/\\S\\([\x20-\x7E])/g, (_match, ch: string) => {
    return String.fromCharCode(ch.charCodeAt(0) + 128);
  });
  result = result.replace(/\\\\/g, '\\');
  return result;
}

export function formatStepFloat(value: number): string {
  const s = value.toString();
  // Exponent ("1e-7", "1.5e+21"): STEP wil een punt in de mantisse en een hoofdletter E.
  const exp = s.match(/^(-?[\d.]+)e([+-]?\d+)$/i);
  if (exp) return `${exp[1].includes('.') ? exp[1] : exp[1] + '.'}E${exp[2]}`;
  if (!s.includes('.')) return s + '.';
  return s;
}

export function isoTimestamp(): string {
  return new Date().toISOString().replace(/[-:]/g, '').split('.')[0];
}
