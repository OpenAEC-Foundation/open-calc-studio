/**
 * Een planning als CSV uit Open Planner Studio inlezen als opbouw van een
 * begroting (#155), zonder dat de gebruiker kolommen hoeft te koppelen.
 *
 * Dezelfde indeling als de IFC-route (plannerIfcImporter): taak met
 * onderliggende taken → hoofdstuk; laagste taak → begrotingspost (1 post);
 * laagste taak met duur 0 → tekstregel (mijlpaal). Datums en duur komen in de
 * notitie van de rij.
 *
 * De CSV van de planner heeft geen middelen, toewijzingen of kosten; alle
 * bedragen blijven 0. De samenvatting verwijst daarom naar het .ifc-bestand.
 */
import { uiText } from '../../i18n/uiText';
import { importedTail, NO_MARKUPS } from '@/services/project/importedTail';
import { BudgetBuilder, parseAmount } from './core';
import type { TabularData } from './genericTabularImporter';
import { milestoneText, scheduleNote } from './plannerNotes';
import type { ImportResult } from './types';

/** Kopnaam zoals we hem vergelijken: zonder BOM en witruimte, kleine letters. */
const headerKey = (header: string): string => header.replace(/^\uFEFF/, '').trim().toLowerCase();

/** De kolommen die samen een planner-CSV herkenbaar maken. */
const REQUIRED_HEADERS = ['ops task id', 'wbs', 'outline level', 'name'];

/** Is dit de kopregel van een CSV uit Open Planner Studio? De volgorde telt niet. */
export function isPlannerCsv(headers: string[]): boolean {
  const keys = new Set(headers.map(headerKey));
  return REQUIRED_HEADERS.every((key) => keys.has(key));
}

interface PlannerCsvRow {
  wbs: string;
  name: string;
  description: string;
  /** Outline Level uit het bestand, anders afgeleid; zie `importPlannerCsv`. */
  level: number;
  levelKnown: boolean;
  /** Duur in werkdagen; null als hij leeg of onleesbaar is. */
  days: number | null;
  start: string;
  finish: string;
}

export function importPlannerCsv(data: TabularData): ImportResult {
  const keys = data.headers.map(headerKey);
  const column = (name: string) => keys.indexOf(name);
  const at = {
    wbs: column('wbs'),
    level: column('outline level'),
    name: column('name'),
    duration: column('duration (days)'),
    start: column('start'),
    finish: column('finish'),
    actualStart: column('actual start'),
    actualFinish: column('actual finish'),
    description: column('description'),
  };
  const cell = (row: string[], index: number): string => (index >= 0 ? (row[index] ?? '').trim() : '');

  // ── Rijen lezen ─────────────────────────────────────────────────────────
  const rows: PlannerCsvRow[] = [];
  let unreadableDurations = 0;
  for (const raw of data.rows) {
    const wbs = cell(raw, at.wbs);
    const name = cell(raw, at.name);
    if (!wbs && !name) continue;

    const durationRaw = cell(raw, at.duration);
    const duration = parseAmount(durationRaw);
    if (durationRaw && duration.invalid) unreadableDurations += 1;

    // Zonder leesbaar Outline Level: het aantal delen van de WBS-code,
    // anders hetzelfde niveau als de vorige rij.
    const levelValue = parseInt(cell(raw, at.level), 10);
    const levelKnown = Number.isFinite(levelValue) && levelValue >= 1;
    const level = levelKnown ? levelValue : wbs ? wbs.split('.').length : rows[rows.length - 1]?.level ?? 1;

    rows.push({
      wbs,
      name,
      description: cell(raw, at.description),
      level,
      levelKnown,
      days: durationRaw && !duration.invalid ? duration.value : null,
      // De datums die de planner toont: werkelijk als die er is, anders gepland.
      start: cell(raw, at.actualStart) || cell(raw, at.start),
      finish: cell(raw, at.actualFinish) || cell(raw, at.finish),
    });
  }

  /** Heeft deze rij onderliggende taken? Volgende rij dieper, of (zonder niveau) een WBS-code eronder. */
  const hasChildren = (index: number): boolean => {
    const row = rows[index];
    const next = rows[index + 1];
    if (next && next.level > row.level) return true;
    return !row.levelKnown && row.wbs !== '' && rows.some((other) => other.wbs.startsWith(`${row.wbs}.`));
  };

  // ── Opbouw ──────────────────────────────────────────────────────────────
  const builder = new BudgetBuilder();
  const counts = { chapters: 0, posts: 0, milestones: 0 };
  // Open hoofdstukken, van boven naar beneden, met hun planningsniveau.
  const stack: { level: number; id: string; depth: number }[] = [];

  rows.forEach((row, index) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= row.level) stack.pop();
    const parent = stack[stack.length - 1];
    const place = { parentId: parent?.id ?? null, depth: parent ? parent.depth + 1 : 0, code: row.wbs };
    const description = row.name || row.wbs;
    const notes = [scheduleNote(row.start, row.finish, row.days), row.description].filter(Boolean).join('\n');

    if (hasChildren(index)) {
      const chapter = builder.add({ ...place, rowType: 'chapter', description, notes });
      stack.push({ level: row.level, id: chapter.id, depth: chapter.depth });
      counts.chapters += 1;
      return;
    }
    const isMilestone = row.days === 0 || (row.days == null && row.start !== '' && row.start === row.finish);
    if (isMilestone) {
      builder.add({ ...place, rowType: 'tekstregel', description: milestoneText(description, row.start || row.finish), notes: row.description });
      counts.milestones += 1;
      return;
    }
    builder.add({ ...place, rowType: 'begrotingspost', description, unit: 'post', quantity: 1, notes });
    counts.posts += 1;
  });

  // ── Meldingen ───────────────────────────────────────────────────────────
  const warnings: string[] = [];
  if (rows.length === 0) {
    warnings.push(uiText('diagnostics.plannerCsvImporter.noTasks', 'No tasks were found in this CSV.'));
  } else {
    warnings.push(uiText('diagnostics.plannerCsvImporter.summary',
      'Planning read from CSV. Tasks: {{tasks}}. Chapters: {{chapters}}, items: {{posts}}. A CSV from the planner has no resources, hours or rates; open the planning file itself (.ifc) to get those.',
      { tasks: rows.length, chapters: counts.chapters, posts: counts.posts }));
  }
  if (unreadableDurations > 0) {
    warnings.push(uiText('diagnostics.plannerCsvImporter.unreadableDurations',
      'Tasks with a duration that could not be read: {{count}}.', { count: unreadableDurations }));
  }

  const name = data.sourceName.replace(/\.[^./\\]+$/, '').trim();
  return {
    schedule: { name: name || uiText('diagnostics.plannerIfcImporter.defaultName', 'Planning'), ...NO_MARKUPS },
    // Een planning heeft geen opslagen of btw: de staart van een nieuwe begroting, op 0 % (#330).
    items: [...builder.items, ...importedTail(null)],
    isNewEstimate: true,
    warnings,
    format: 'planner-csv',
  };
}
