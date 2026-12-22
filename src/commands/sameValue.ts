const empty = (value: unknown) => value === null || value === undefined;

/** Whether two values hold the same. Null and undefined are both "nothing", as is a field that is not there. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b) || (empty(a) && empty(b))) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((entry, index) => sameValue(entry, (b as unknown[])[index]));
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  return Object.keys(left).every(key => sameValue(left[key], right[key])) && Object.keys(right).every(key => empty(right[key]) || !empty(left[key]));
}
