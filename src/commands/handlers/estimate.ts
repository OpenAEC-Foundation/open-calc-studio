import i18next from 'i18next';
import type { CompanyInfo, ContractInfo, CostItem, CostSchedule, ProjectSnapshot } from '@/types/costModel';
import { isStagartRowType } from '@/types/costModel';
import { effectiveTarieven } from '@/services/calculation/calculator';
import { normHours, regelHours } from '@/services/calculation/labourHours';
import { markupBlocks } from '@/services/calculation/markupBlocks';
import { hasContractInfo, readContractInfo } from '@/services/contract/contractInfo';
import { planIncorporation } from '@/services/grid/branchIncorporation';
import { estimateTotals } from '@/services/grid/estimateTotals';
import { freeVariantName } from '@/services/grid/variantNames';
import { variantCalculatedItems } from '@/services/grid/variantTotals';
import { MEASUREMENT_DECIMALS, measurementDecimalsOf } from '@/services/measurement/measurementLines';
import { chooseProjectCountry, planCountryChange, projectCountryOf } from '@/services/project/projectCountry';
import { ownTaxCaptions } from '@/services/project/taxCaption';
import { useAppStore } from '@/state/appStore';
import { COUNTRY_CODES } from '@/utils/countries';
import { allCurrencyCodes } from '@/utils/currencies';
import { safeCurrency } from '@/utils/formatting';
import { ROW_KIND, rowOutput } from '../rowFields';
import { byId, fail, filled, row, store, type Handlers } from './common';
import { countedRows, indirectCosts, markupList, total } from './markups';

const STATUS = { draft: 'DRAFT', final: 'FINAL', revised: 'REVISED' } as const;
const PROJECT_KIND = { budget: 'BUDGET', estimate: 'ESTIMATE', tender: 'TENDER' } as const;
const VERSION_KIND = { draft: 'concept', sent: 'verstuurd', final: 'definitief', changed: 'gewijzigd' } as const;
/** The word of a command for a value of the store. */
const wordOf = <T extends string>(words: Record<T, string>, stored: string) => (Object.keys(words) as T[]).find(word => words[word] === stored);

/** 2026-02-31 has the right form but is no day. */
export function realDate(date: string | null | undefined): void {
  if (date == null) return;
  const read = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(read.getTime()) || read.toISOString().slice(0, 10) !== date) fail(`${date} is not a date.`);
}

// ── The project ──

function contract() {
  const { retentionPercent, ...rest } = readContractInfo(store().schedule.contract);
  return { ...rest, retentionPercentage: retentionPercent };
}

function projectData() {
  const { schedule } = store();
  return {
    ...filled({
      estimateName: schedule.name, description: schedule.description, status: wordOf(STATUS, schedule.status), kind: wordOf(PROJECT_KIND, schedule.predefinedType),
      projectName: schedule.projectName, projectNumber: schedule.projectNumber, client: schedule.client, author: schedule.author, reportDate: schedule.reportDate,
      country: projectCountryOf(schedule),
    }),
    currency: safeCurrency(schedule.currency),
    measurementDecimals: measurementDecimalsOf(schedule),
  };
}

function summary() {
  const { schedule } = store();
  const items = countedRows();
  const totals = estimateTotals(items);
  const { markups, costPriceRows } = markupBlocks(items);
  return {
    ...projectData(),
    ...filled({ variantId: activeVariant(schedule) }),
    labourRates: effectiveTarieven(schedule),
    ...(hasContractInfo(schedule.contract) ? { contract: contract() } : {}),
    chapters: items.filter(item => item.parentId === null && !isStagartRowType(item.rowType))
      .map(item => filled({ id: item.id, kind: item.rowType === 'chapter' ? null : ROW_KIND[item.rowType], number: item.nr, code: item.code, description: item.description, total: item.total })),
    hours: hoursOf(() => true),
    directCosts: totals.direct,
    ...indirectCosts(),
    ...(costPriceRows ? { costPrice: totals.direct + markups.slice(0, costPriceRows).reduce((sum, item) => sum + item.total, 0) } : {}),
    markups: markupList(),
    totalWithoutVat: totals.excl, vat: totals.vat, totalWithVat: totals.incl,
  };
}

type ProjectValues = Partial<Record<'estimateName' | 'description' | 'projectName' | 'projectNumber' | 'client' | 'author' | 'currency', string>>
  & { reportDate?: string | null; status?: keyof typeof STATUS; kind?: keyof typeof PROJECT_KIND; measurementDecimals?: number };

function setProject({ values }: { values: ProjectValues }) {
  const { estimateName, reportDate, status, kind, measurementDecimals: decimals, ...rest } = values;
  realDate(reportDate);
  if (rest.currency !== undefined && !allCurrencyCodes().includes(rest.currency)) fail(`${rest.currency} is not a currency.`);
  const patch: Partial<CostSchedule> = {
    ...rest,
    ...(estimateName !== undefined ? { name: estimateName } : {}),
    ...(reportDate !== undefined ? { reportDate: reportDate ?? undefined } : {}),
    ...(status ? { status: STATUS[status] } : {}),
    ...(kind ? { predefinedType: PROJECT_KIND[kind] } : {}),
    // 3 is the standard, and then there is no setting in the file, as in the project data.
    ...(decimals !== undefined && decimals !== measurementDecimalsOf(store().schedule) ? { measurementDecimals: decimals === MEASUREMENT_DECIMALS ? undefined : decimals } : {}),
  };
  store().setSchedule(patch);
  return { ...projectData(), totalWithoutVat: total() };
}

function setCountry({ country, replaceOwnValues = false, replaceOwnCaptions = false }: { country: string; replaceOwnValues?: boolean; replaceOwnCaptions?: boolean }) {
  const code = country.trim().toUpperCase();
  if (code && !(COUNTRY_CODES as readonly string[]).includes(code)) fail(`${country} is not a country code; use the ISO code of two letters, such as NL or ES.`);
  const { schedule, items } = store();
  const plan = planCountryChange(schedule, items, code, i18next.language);
  // A choice right after another one joins its undo step, for the list on the screen; a command has a step of its own.
  useAppStore.setState({ schedule: { ...schedule } });
  chooseProjectCountry(code, () => replaceOwnValues, () => replaceOwnCaptions);
  const after = store();
  return {
    country: projectCountryOf(after.schedule), currency: safeCurrency(after.schedule.currency),
    ...(plan.replacesOwnValues && !replaceOwnValues ? { note: 'Currency and tax rates that a person changed were kept; replaceOwnValues replaces them.' } : {}),
    ownTaxCaptions: ownTaxCaptions(after.items).map(item => item.description),
  };
}

// ── Hours ──

const hoursOf = (counts: (item: CostItem) => boolean) => countedRows().filter(counts).reduce((sum, item) => sum + regelHours(item), 0);
const round = (value: number) => Math.round(value * 100) / 100;

/** Scale, and count again: where nothing can scale, the store leaves the hours as they were. Without hours to share out it would make up norms. */
function scaleHours(hours: number, counts: (item: CostItem) => boolean, scale: () => void) {
  if (!countedRows().some(item => counts(item) && normHours(item) > 0)) fail('there is no labour here with a norm; give a labour resource a quantity and a norm first.');
  scale();
  const reached = hoursOf(counts);
  if (Math.abs(reached - hours) > 1e-6 * Math.max(1, hours)) {
    fail(`it stays at ${round(reached)} hours. Only labour with a norm scales; hours typed as a quantity stay, so the total cannot be below those.`);
  }
  return { hours: round(reached), totalWithoutVat: total() };
}

/** Rows somewhere below this one. */
function isBelow(id: string): (item: CostItem) => boolean {
  const parents = new Map(store().items.map(item => [item.id, item.parentId]));
  return item => {
    const seen = new Set<string>();
    for (let parent = item.parentId; parent && !seen.has(parent); parent = parents.get(parent) ?? null) {
      if (parent === id) return true;
      seen.add(parent);
    }
    return false;
  };
}

// ── Company ──

const COMPANY_FIELDS = ['name', 'postalAddress', 'postalCode', 'postalCity', 'visitAddress', 'visitCity', 'phone', 'fax', 'email'] as const satisfies readonly (keyof CompanyInfo)[];
const company = () => Object.fromEntries(COMPANY_FIELDS.map(field => [field, store().companyInfo[field] ?? '']));

// ── Variants ──

const activeVariant = (schedule: CostSchedule) => (schedule.branchesEnabled && schedule.activeBranchId) || null;

function variants() {
  const { schedule } = store();
  return {
    enabled: schedule.branchesEnabled === true,
    activeId: activeVariant(schedule),
    variants: (schedule.branches ?? []).map(({ id, name, parentId }) => ({ id, name, parentId })),
  };
}
const variant = (id: string) => byId(store().schedule.branches, id, 'variant', 'variant.list');
function variantsOn(): void {
  if (!store().schedule.branchesEnabled) fail('variants are off; variant.setEnabled turns them on.');
}
function notMain(id: string, what: string): void {
  if (id === 'main') fail(`the main variant cannot be ${what}.`);
}

// ── Versions ──

const version = (id: string) => byId(store().snapshots, id, 'version', 'version.list');
const versionOutput = (kept: ProjectSnapshot) => ({
  id: kept.id, name: kept.label, date: kept.timestamp, kind: wordOf(VERSION_KIND, kept.type), ...filled({ note: kept.notitie }), totalWithoutVat: kept.totaalExclBtw,
});

/** More than this does not help an assistant; the counts are always complete. */
const COMPARE_ROWS = 200;
/** The fields of a row under the names of row.get. Its number changes with the rows above it. */
function compared(item: CostItem): Record<string, unknown> {
  const { id: _id, kind: _kind, number: _number, ...fields } = rowOutput(item, true);
  return isStagartRowType(item.rowType) ? { ...fields, percentage: item.staartPercentage } : fields;
}
const differs = (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) > 1e-6 : (a ?? null) !== (b ?? null);

/** The rows of a kept version and their total, over the variant that is on the screen now. */
function keptRows(kept: ProjectSnapshot): { items: CostItem[]; total: number } {
  const { schedule } = store();
  const { branchesEnabled, activeBranchId, branches } = schedule;
  const items = variantCalculatedItems(kept.items, { ...kept.schedule, branchesEnabled, activeBranchId, branches });
  // The kept total is of the variant that was on the screen then.
  return { items, total: activeVariant(schedule) === activeVariant(kept.schedule) ? kept.totaalExclBtw : estimateTotals(items).excl };
}

function compareRows(from: CostItem[], to: CostItem[]) {
  const old = new Map(from.map(item => [item.id, item])), ids = new Set(to.map(item => item.id));
  const name = (item: CostItem) => filled({ id: item.id, kind: ROW_KIND[item.rowType], number: item.nr, description: item.description });
  const added = to.filter(item => !old.has(item.id)).map(item => ({ ...name(item), total: item.total }));
  const removed = from.filter(item => !ids.has(item.id)).map(item => ({ ...name(item), total: item.total }));
  const changed = to.flatMap(item => {
    const before = old.get(item.id);
    if (!before) return [];
    const was = compared(before), is = compared(item);
    const changes = Object.fromEntries(Object.keys({ ...was, ...is }).filter(field => differs(was[field], is[field]))
      .map(field => [field, { before: was[field] ?? null, after: is[field] ?? null }]));
    return Object.keys(changes).length ? [{ ...name(item), changes }] : [];
  });
  const counts = { added: added.length, removed: removed.length, changed: changed.length };
  return {
    counts, added: added.slice(0, COMPARE_ROWS), removed: removed.slice(0, COMPARE_ROWS), changed: changed.slice(0, COMPARE_ROWS),
    ...(Object.values(counts).some(count => count > COMPARE_ROWS) ? { note: `Only the first ${COMPARE_ROWS} of each are here.` } : {}),
  };
}

export const estimateHandlers: Handlers = {
  'project.summary': summary,
  'project.set': setProject,
  'project.setContract': ({ values: { retentionPercentage, ...values } }: { values: Partial<Omit<ContractInfo, 'contractDate'>> & { contractDate?: string | null; retentionPercentage?: number } }) => {
    realDate(values.contractDate);
    const old = readContractInfo(store().schedule.contract);
    store().setSchedule({ contract: readContractInfo({ ...old, ...values, retentionPercent: retentionPercentage ?? old.retentionPercent }) });
    return contract();
  },
  'project.setCountry': setCountry,
  'project.setLabourRates': ({ labourRates }: { labourRates: Record<string, number> }) => {
    store().updateTarieven({ ...effectiveTarieven(store().schedule), ...labourRates });
    return { labourRates: effectiveTarieven(store().schedule), totalWithoutVat: total() };
  },
  'project.scalePrices': ({ factor }: { factor: number }) => {
    store().scaleAllPrices(factor);
    return { labourRates: effectiveTarieven(store().schedule), totalWithoutVat: total() };
  },
  'project.recalculate': () => {
    store().recalculate();
    const totals = estimateTotals(countedRows());
    return { directCosts: totals.direct, totalWithoutVat: totals.excl, vat: totals.vat, totalWithVat: totals.incl };
  },

  'hours.setTotal': ({ hours }: { hours: number }) => scaleHours(hours, () => true, () => store().prorateUrenTotal(hours)),
  'hours.setGroupTotal': ({ labourRateGroup, hours }: { labourRateGroup: 'A' | 'B' | 'C'; hours: number }) =>
    scaleHours(hours, item => item.tariefGroep === labourRateGroup, () => store().prorateUrenByTariefGroep(labourRateGroup, hours)),
  'hours.setChapterTotal': ({ chapterId, hours }: { chapterId: string; hours: number }) => {
    if (row(chapterId).rowType !== 'chapter') fail('chapterId is not a chapter.');
    return scaleHours(hours, isBelow(chapterId), () => store().prorateUrenForChapter(chapterId, hours));
  },

  'company.get': company,
  'company.set': ({ values }: { values: Partial<CompanyInfo> }) => {
    store().setCompanyInfo({ ...store().companyInfo, ...values });
    return company();
  },

  'variant.list': variants,
  'variant.setEnabled': ({ on }: { on: boolean }) => {
    if (on !== (store().schedule.branchesEnabled === true)) store().toggleBranchesEnabled();
    // A file can have variants on with an empty list; the main one is where they start.
    if (on && !store().schedule.branches?.some(({ parentId }) => parentId === null)) store().addBranch('main', null, 'main');
    return variants();
  },
  'variant.add': ({ name, parentId = 'main' }: { name: string; parentId?: string }) => {
    variantsOn();
    return { id: store().addBranch(name.trim(), variant(parentId).id) };
  },
  'variant.addOptionSet': ({ name, options }: { name: string; options: string[] }) => {
    if (!store().schedule.branchesEnabled) store().toggleBranchesEnabled();
    const wanted = name.trim();
    const free = freeVariantName(store().schedule.branches ?? [], n => `${wanted} (${n})`, wanted);
    const id = store().addBranch(free, 'main');
    return { id, name: free, optionIds: options.map(option => store().addBranch(option.trim(), id)) };
  },
  'variant.rename': ({ id, name }: { id: string; name: string }) => {
    notMain(id, 'renamed');
    store().renameBranch(variant(id).id, name.trim());
    const { parentId, name: now } = variant(id);
    return { id, name: now, parentId };
  },
  'variant.remove': ({ id }: { id: string }) => {
    notMain(id, 'removed');
    variant(id);
    const { variants: before } = variants();
    store().removeBranch(id);
    const after = variants();
    return { removedIds: before.filter(old => !after.variants.some(left => left.id === old.id)).map(old => old.id), activeId: after.activeId, totalWithoutVat: total() };
  },
  'variant.incorporate': ({ id }: { id: string }) => {
    variantsOn();
    notMain(id, 'added to the estimate');
    variant(id);
    const { items, schedule } = store();
    const plan = planIncorporation(items, schedule.branches ?? [], id)
      ?? fail(`${id} has options on top of it; add one of those options instead.`);
    const gone = new Set([...plan.incorporated, ...plan.discarded]);
    store().setItems(plan.items);
    // The variant on the screen is gone: show main, which now holds the chosen option.
    store().setSchedule({ branches: plan.branches, ...(gone.has(schedule.activeBranchId ?? '') ? { activeBranchId: 'main' } : {}) });
    return { movedRowIds: plan.movedIds, deletedRowIds: plan.deletedIds, removedIds: [...plan.incorporated, ...plan.discarded], totalWithoutVat: total() };
  },
  'variant.activate': ({ id }: { id?: string }) => {
    variantsOn();
    store().setActiveBranch(id === undefined ? undefined : variant(id).id);
    return { activeId: id ?? null, totalWithoutVat: total() };
  },
  'variant.assignRows': ({ variantId, rowIds }: { variantId: string; rowIds: string[] }) => {
    variantsOn();
    variant(variantId);
    for (const id of rowIds) if (isStagartRowType(row(id).rowType)) fail(`${id} is a markup, VAT or rounding row; these count for every variant.`);
    store().assignItemsToBranch(rowIds, variantId);
    return { totalWithoutVat: total() };
  },

  'changes.setTracking': ({ on }: { on: boolean }) => {
    if (on !== !!store().schedule.changeTrackingSince) store().toggleChangeTracking();
    return { on, since: store().schedule.changeTrackingSince ?? null };
  },
  'changes.clear': () => {
    if (!store().schedule.changeTrackingSince) fail('changes are not being marked; changes.setTracking turns it on.');
    store().clearChangeMarks();
    return { since: store().schedule.changeTrackingSince };
  },
  'changes.setDisplay': ({ mode }: { mode: 'row' | 'cell' }) => { store().setChangeDisplayMode(mode); return { mode }; },
  'changes.setInReport': ({ on }: { on: boolean }) => { store().setReportShowChanges(on); return { on }; },

  'version.list': () => ({ versions: store().snapshots.map(versionOutput) }),
  'version.add': ({ name, kind = 'draft', note }: { name: string; kind?: keyof typeof VERSION_KIND; note?: string }) => {
    store().createSnapshot(name.trim(), VERSION_KIND[kind], note);
    const { snapshots } = store();
    return versionOutput(snapshots[snapshots.length - 1]);
  },
  'version.remove': ({ id }: { id: string }) => {
    store().deleteSnapshot(version(id).id);
    return { removedIds: [id] };
  },
  'version.compare': ({ fromId, toId }: { fromId: string; toId?: string }) => {
    const before = keptRows(version(fromId)), after = toId === undefined ? { items: countedRows(), total: total() } : keptRows(version(toId));
    return { totalWithoutVat: { before: before.total, after: after.total }, ...compareRows(before.items, after.items) };
  },
};
