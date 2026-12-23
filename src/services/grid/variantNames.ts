import type { Branch } from '@/types/costModel';

/**
 * The name of a variant with the variants above it: "Option set 6 › Option A".
 * The base (`main`) is above everything and is left out, so a variant directly
 * on top of it keeps its plain name.
 */
export function variantPath(branches: readonly Branch[], branch: Branch): string {
  const names = [branch.name];
  const seen = new Set([branch.id]);
  let above = branches.find(b => b.id === branch.parentId);
  while (above && above.id !== 'main' && !seen.has(above.id)) {
    seen.add(above.id);
    names.unshift(above.name);
    const next = above.parentId;
    above = branches.find(b => b.id === next);
  }
  return names.join(' › ');
}

const sameName = (name: string) => name.trim().toLowerCase();

/**
 * A name that no variant has yet: `wanted` if that is free, otherwise
 * `numbered(n)` with a number above the highest one in use. The numbers are
 * read with `numbered` itself, so this works in every language, wherever the
 * number stands in the name. Names the user changed do not count, unless they
 * would clash.
 */
export function freeVariantName(branches: readonly Branch[], numbered: (n: number) => string, wanted?: string): string {
  const taken = new Set(branches.map(branch => sameName(branch.name)));
  if (wanted !== undefined && !taken.has(sameName(wanted))) return wanted;
  let highest = wanted === undefined ? 0 : 1;
  for (const name of taken) {
    // Longer numbers are not ours, and would not fit in a number.
    for (const digits of name.match(/\d+/g) ?? []) {
      const n = Number(digits);
      if (digits.length <= 9 && n > highest && sameName(numbered(n)) === name) highest = n;
    }
  }
  return numbered(highest + 1);
}
