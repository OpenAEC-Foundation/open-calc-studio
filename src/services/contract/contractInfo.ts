import type { ContractInfo } from '@/types/costModel';

/**
 * Contract data for settlement during construction (issue #46).
 *
 * The project file, MCP and older versions may hold anything here: these
 * helpers always return usable values, so screens and later payment
 * certificates never have to check each field themselves.
 */

export function createDefaultContractInfo(): ContractInfo {
  return { contractor: '', contractNumber: '', contractSum: null, retentionPercent: 0, advancePayment: 0 };
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Read stored contract data; missing or invalid fields fall back to the defaults. */
export function readContractInfo(raw: unknown): ContractInfo {
  const base = createDefaultContractInfo();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const sum = finite(r.contractSum);
  const retention = finite(r.retentionPercent);
  const advance = finite(r.advancePayment);
  const date = text(r.contractDate);
  return {
    contractor: text(r.contractor),
    contractNumber: text(r.contractNumber),
    ...(ISO_DATE.test(date) ? { contractDate: date } : {}),
    // A contract sum of zero means none was agreed: follow the estimate.
    contractSum: sum !== null && sum > 0 ? sum : null,
    retentionPercent: retention !== null ? Math.min(100, Math.max(0, retention)) : 0,
    advancePayment: advance !== null && advance > 0 ? advance : 0,
    ...(text(r.signContractor) ? { signContractor: text(r.signContractor) } : {}),
    ...(text(r.signClient) ? { signClient: text(r.signClient) } : {}),
    ...(text(r.signPlace) ? { signPlace: text(r.signPlace) } : {}),
    ...(r.signBoxes === true ? { signBoxes: true } : {}),
  };
}

/** True when the user entered any contract data. */
export function hasContractInfo(raw: unknown): boolean {
  const c = readContractInfo(raw);
  return !!(c.contractor.trim() || c.contractNumber.trim() || c.contractDate || c.contractSum !== null || c.retentionPercent || c.advancePayment || c.signContractor?.trim() || c.signClient?.trim() || c.signPlace?.trim() || c.signBoxes);
}

/** Contract sum excl. VAT: the agreed amount, or else the estimate total. */
export function effectiveContractSum(raw: unknown, estimateTotalExcl: number): number {
  return readContractInfo(raw).contractSum ?? estimateTotalExcl;
}
