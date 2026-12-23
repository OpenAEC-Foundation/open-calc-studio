/**
 * Een planning (IFC met IfcTask, zoals Open Planner Studio die opslaat) inlezen
 * als opbouw van een begroting (#155).
 *
 * - Taak met onderliggende taken → hoofdstuk; laagste taak → begrotingspost
 *   (1 post); mijlpaal → tekstregel.
 * - Toewijzing van een middel aan een taak → rekenregel onder de post. De uren
 *   volgen de som van de planner zelf: eenheden per dag × werkdagen × uren per
 *   werkdag van de kalender van de taak; het bedrag is uren × uurtarief.
 * - Duur, datums, omschrijving, checklist en eigen velden van een taak komen in
 *   de notitie van de rij.
 *
 * Wat een planning niet heeft (hoeveelheden van het werk, materiaalprijzen)
 * blijft leeg. Relaties, kalenders, constraints, baselines en voortgang gaan
 * niet mee; de meldingen zeggen dat.
 */
import type { CostItem, CostUnit, ResourceType } from '@/types/costModel';
import { uiText } from '../../i18n/uiText';
import { decodeStepString } from '../ifc/ifcHelpers';
import { parseStepFile, splitStepArgs, extractRef, extractRefs } from '../ifc/stepReader';
import type { StepEntity } from '../ifc/stepReader';
import { importedTail, NO_MARKUPS } from '@/services/project/importedTail';
import { BudgetBuilder, matchUnit } from './core';
import { milestoneText, numberText, scheduleNote } from './plannerNotes';
import type { ImportResult, PlannerImportSummary, PlannerSummaryRow } from './types';

/** Uren per werkdag als de planning er geen noemt. */
const DEFAULT_HOURS_PER_DAY = 8;

const RESOURCE_KINDS: Record<string, PlannerResourceKind> = {
  IFCLABORRESOURCE: 'labor',
  IFCCREWRESOURCE: 'crew',
  IFCSUBCONTRACTRESOURCE: 'subcontract',
  IFCCONSTRUCTIONEQUIPMENTRESOURCE: 'equipment',
  IFCCONSTRUCTIONPRODUCTRESOURCE: 'equipment',
  IFCCONSTRUCTIONMATERIALRESOURCE: 'material',
};

type PlannerResourceKind = 'labor' | 'crew' | 'subcontract' | 'equipment' | 'material' | 'cost';

interface PlannerResource {
  guid: string;
  name: string;
  description: string;
  kind: PlannerResourceKind;
  /** Tarief per uur (Open Planner kent alleen een uurtarief), of null. */
  rate: number | null;
  /** Eenheid van een materiaal, zoals de planner hem toont. */
  unit: string;
}

interface PlannerTask {
  id: number;
  guid: string;
  name: string;
  description: string;
  wbs: string;
  isMilestone: boolean;
  /** Duur in werkuren en in werkdagen van de eigen kalender; null zonder duur. */
  workHours: number | null;
  days: number | null;
  hoursPerDay: number;
  start: string;
  finish: string;
  hasProgress: boolean;
}

/**
 * Is dit IFC-bestand een planning? Ja als er taken in staan en geen
 * kostenplan: een IFC met IfcCostSchedule blijft naar de kostenlezer gaan.
 */
export function isPlannerIfc(content: string): boolean {
  return /=\s*IFCTASK\s*\(/i.test(content) && !/=\s*IFCCOST(?:SCHEDULE|ITEM)\s*\(/i.test(content);
}

/** Een getal zonder zwevende-komma-ruis (uren, hoeveelheden). */
function tidy(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

/**
 * ISO 8601-duur zoals in IfcTaskTime: 'P0Y0M8D', 'PT52H30M0S', de oude vorm
 * 'P0Y0M2.5D'. Geeft het D-deel en het tijddeel in uren; null bij onleesbaar.
 */
function parseDuration(raw: string): { days: number; hours: number } | null {
  const match = /^(-)?P(?:([\d.]+)Y)?(?:([\d.]+)M)?(?:([\d.]+)W)?(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/i.exec(raw.trim());
  if (!match) return null;
  const n = (value: string | undefined) => (value ? parseFloat(value) || 0 : 0);
  // Jaren en maanden schrijft een planner niet als werkduur; weken tellen als 5 werkdagen.
  const days = n(match[4]) * 5 + n(match[5]);
  const hours = n(match[6]) + n(match[7]) / 60 + n(match[8]) / 3600;
  // Een negatieve duur bestaat alleen als rekenresultaat; als werk telt hij niet.
  return match[1] ? { days: 0, hours: 0 } : { days, hours };
}

/** 'HH:MM:SS' → uren sinds middernacht. */
function clockHours(raw: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(raw);
  return match ? parseInt(match[1]) + parseInt(match[2]) / 60 + (match[3] ? parseInt(match[3]) / 3600 : 0) : null;
}

export function importPlannerIfc(content: string): ImportResult {
  const entities = parseStepFile(content);
  const byId = new Map<number, StepEntity>();
  const argsCache = new Map<number, string[]>();
  for (const entity of entities) byId.set(entity.id, entity);
  const argsOf = (entity: StepEntity): string[] => {
    let args = argsCache.get(entity.id);
    if (!args) { args = splitStepArgs(entity.args); argsCache.set(entity.id, args); }
    return args;
  };
  const ofType = (...types: string[]) => entities.filter((entity) => types.includes(entity.type));

  // Open Planner Studio tot eind september 2026 (applicatieversie '0.1') schreef
  // tekst letterlijk: alleen '' is een aanhalingsteken, een backslash is zichzelf.
  const literalText = ofType('IFCAPPLICATION').some((app) => {
    const args = argsOf(app);
    return /^'0\.1'$/.test(args[1] ?? '') && /^'OPS'$/.test(args[3] ?? '');
  });
  const text = (value: string | undefined): string => {
    if (!value || value === '$' || value === '*') return '';
    if (!(value.startsWith("'") && value.endsWith("'"))) return value;
    const inner = value.slice(1, -1);
    return literalText ? inner.replace(/''/g, "'") : decodeStepString(inner);
  };
  /** Waarde van een IFCPROPERTYSINGLEVALUE: IFCTEXT('x') → 'x', IFCREAL(8.) → 8, .T. → true. */
  const typedValue = (value: string | undefined): string | number | boolean | null => {
    const match = /^IFC\w+\(([\s\S]*)\)$/i.exec((value ?? '').trim());
    const inner = (match ? match[1] : value ?? '').trim();
    if (inner === '$' || inner === '') return null;
    if (inner.startsWith("'")) return text(inner);
    if (/^\.(T|F)\.$/i.test(inner)) return inner.toUpperCase() === '.T.';
    const number = parseFloat(inner);
    return Number.isNaN(number) ? null : number;
  };

  // Property sets per object: setnaam → eigenschap → waarde.
  type Props = Map<string, string | number | boolean | null>;
  const psets = new Map<number, Map<string, Props>>();
  for (const rel of ofType('IFCRELDEFINESBYPROPERTIES')) {
    const relArgs = argsOf(rel);
    const pset = byId.get(extractRef(relArgs[5] ?? '') ?? -1);
    if (!pset || pset.type !== 'IFCPROPERTYSET') continue;
    const psetArgs = argsOf(pset);
    const props: Props = new Map();
    for (const ref of extractRefs(psetArgs[4] ?? '')) {
      const prop = byId.get(ref);
      if (prop?.type !== 'IFCPROPERTYSINGLEVALUE') continue;
      const propArgs = argsOf(prop);
      props.set(text(propArgs[0]), typedValue(propArgs[2]));
    }
    const name = text(psetArgs[2]);
    for (const objectRef of extractRefs(relArgs[4] ?? '')) {
      const sets = psets.get(objectRef) ?? new Map<string, Props>();
      // Twee sets met dezelfde naam op één object: samenvoegen, de laatste wint.
      sets.set(name, new Map([...(sets.get(name) ?? []), ...props]));
      psets.set(objectRef, sets);
    }
  }
  const prop = (objectId: number, set: string, name: string) => psets.get(objectId)?.get(set)?.get(name) ?? null;
  const jsonProp = (objectId: number, set: string, name: string): unknown => {
    const raw = prop(objectId, set, name);
    if (typeof raw !== 'string') return null;
    try { return JSON.parse(raw); } catch { return null; }
  };

  // ── Kalenders: uren per werkdag ─────────────────────────────────────────
  let usedDefaultHours = false;
  const calendarHours = new Map<number, number>();
  const hoursOfCalendar = (calendar: StepEntity): number => {
    const cached = calendarHours.get(calendar.id);
    if (cached != null) return cached;
    // De meest voorkomende dagsom van de werktijden (per weekdag geteld).
    const weight = new Map<number, number>();
    const workingTimes = argsOf(calendar).find((arg) => arg.startsWith('(')) ?? '';
    for (const ref of extractRefs(workingTimes)) {
      const workTime = byId.get(ref);
      if (workTime?.type !== 'IFCWORKTIME') continue;
      const pattern = byId.get(extractRef(argsOf(workTime)[3] ?? '') ?? -1);
      if (pattern?.type !== 'IFCRECURRENCEPATTERN') continue;
      const patternArgs = argsOf(pattern);
      let sum = 0;
      for (const periodRef of extractRefs(patternArgs[7] ?? '')) {
        const period = byId.get(periodRef);
        if (period?.type !== 'IFCTIMEPERIOD') continue;
        const from = clockHours(text(argsOf(period)[0]));
        const to = clockHours(text(argsOf(period)[1]));
        if (from != null && to != null && to > from) sum += to - from;
      }
      if (sum <= 0) continue;
      const weekdays = (patternArgs[2] ?? '').match(/\d+/g)?.length ?? 1;
      const key = tidy(sum);
      weight.set(key, (weight.get(key) ?? 0) + weekdays);
    }
    const fromPeriods = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const stated = prop(calendar.id, 'OPS_Calendar', 'HoursPerDay');
    const isHourCalendar = prop(calendar.id, 'OPS_Calendar', 'IsHourCalendar') === true;
    let hours = !isHourCalendar && typeof stated === 'number' && stated > 0 ? stated : fromPeriods;
    if (hours == null && typeof stated === 'number' && stated > 0) hours = stated;
    if (hours == null) { hours = DEFAULT_HOURS_PER_DAY; usedDefaultHours = true; }
    calendarHours.set(calendar.id, hours);
    return hours;
  };
  const calendars = ofType('IFCWORKCALENDAR');
  const projectCalendar = calendars[0] ?? null;

  // ── Besturing: werkschema's en eigen kalenders per taak ─────────────────
  const schedules = ofType('IFCWORKSCHEDULE');
  const isBaseline = (schedule: StepEntity) => /^\.BASELINE\.$/i.test(argsOf(schedule).slice(-1)[0] ?? '');
  const liveSchedules = new Set(schedules.filter((s) => !isBaseline(s)).map((s) => s.id));
  const baselineSchedules = new Set(schedules.filter(isBaseline).map((s) => s.id));
  const taskCalendar = new Map<number, StepEntity>();
  const controlledByLive: number[] = [];
  const baselineMembers: number[] = [];
  for (const rel of ofType('IFCRELASSIGNSTOCONTROL')) {
    const relArgs = argsOf(rel);
    const control = byId.get(extractRef(relArgs[6] ?? '') ?? -1);
    if (!control) continue;
    const related = extractRefs(relArgs[4] ?? '');
    if (control.type === 'IFCWORKCALENDAR') for (const ref of related) taskCalendar.set(ref, control);
    else if (liveSchedules.has(control.id)) controlledByLive.push(...related);
    else if (baselineSchedules.has(control.id)) baselineMembers.push(...related);
  }

  // ── Taken ───────────────────────────────────────────────────────────────
  const tasks = new Map<number, PlannerTask>();
  let unreadableDurations = 0;
  for (const entity of ofType('IFCTASK')) {
    const args = argsOf(entity);
    // IFC4: 13 argumenten. Oudere eigen bestanden: 12 (geen WorkMethod). IFC2x3: 10, zonder TaskTime.
    const modern = args.length >= 13;
    const milestoneAt = modern ? 9 : 8;
    const timeAt = modern ? 11 : args.length === 12 ? 10 : -1;
    const calendar = taskCalendar.get(entity.id) ?? projectCalendar;
    const hoursPerDay = calendar ? hoursOfCalendar(calendar) : DEFAULT_HOURS_PER_DAY;
    if (!calendar) usedDefaultHours = true;

    const time = timeAt >= 0 ? byId.get(extractRef(args[timeAt] ?? '') ?? -1) : undefined;
    const timeArgs = time?.type === 'IFCTASKTIME' ? argsOf(time) : [];
    const stamp = (index: number) => text(timeArgs[index]);
    const durationRaw = stamp(4);
    const duration = durationRaw ? parseDuration(durationRaw) : null;
    if (durationRaw && !duration) unreadableDurations += 1;
    const workHours = duration ? tidy(duration.days * hoursPerDay + duration.hours) : null;
    const completion = parseFloat(timeArgs[19] ?? '');
    const complete = completion >= 1 || stamp(17) !== '';

    tasks.set(entity.id, {
      id: entity.id,
      guid: text(args[0]),
      name: text(args[2]),
      description: text(args[3]),
      wbs: text(args[5]),
      isMilestone: /^\.T\.$/i.test(args[milestoneAt] ?? ''),
      workHours,
      days: workHours != null && hoursPerDay > 0 ? tidy(workHours / hoursPerDay) : null,
      hoursPerDay,
      // De datums die de planner toont: werkelijk, anders berekend, anders ingevoerd.
      start: stamp(16) || stamp(7) || stamp(5),
      finish: (complete ? stamp(17) : '') || stamp(8) || stamp(6),
      hasProgress: completion > 0 || stamp(16) !== '',
    });
  }

  // ── Boom ────────────────────────────────────────────────────────────────
  const children = new Map<number, number[]>();
  const hasParent = new Set<number>();
  const scheduleRoots: number[] = [];
  const baselineRoots: number[] = [...baselineMembers];
  for (const rel of ofType('IFCRELNESTS')) {
    const relArgs = argsOf(rel);
    const parentRef = extractRef(relArgs[4] ?? '') ?? -1;
    const related = extractRefs(relArgs[5] ?? '').filter((ref) => tasks.has(ref));
    if (tasks.has(parentRef)) {
      children.set(parentRef, [...(children.get(parentRef) ?? []), ...related]);
      for (const ref of related) hasParent.add(ref);
    } else if (liveSchedules.has(parentRef)) {
      scheduleRoots.push(...related);
    } else if (baselineSchedules.has(parentRef)) {
      baselineRoots.push(...related);
    }
  }
  // Taken onder een baseline-werkschema (andere programma's schrijven ze zo) zijn kopieën.
  const baselineCopies = new Set<number>();
  const markBaseline = (id: number) => {
    if (baselineCopies.has(id) || !tasks.has(id)) return;
    baselineCopies.add(id);
    for (const child of children.get(id) ?? []) markBaseline(child);
  };
  const liveMembers = new Set([...scheduleRoots, ...controlledByLive]);
  for (const id of baselineRoots) if (!liveMembers.has(id)) markBaseline(id);

  const fileOrder = [...tasks.keys()];
  let roots = [...new Set(scheduleRoots)].filter((id) => !hasParent.has(id));
  if (roots.length === 0) roots = fileOrder.filter((id) => !hasParent.has(id) && controlledByLive.includes(id));
  if (roots.length === 0) roots = fileOrder.filter((id) => !hasParent.has(id));
  roots = roots.filter((id) => !baselineCopies.has(id));

  // ── Middelen ────────────────────────────────────────────────────────────
  const resources = new Map<number, PlannerResource>();
  for (const entity of entities) {
    const baseKind = RESOURCE_KINDS[entity.type];
    if (!baseKind) continue;
    const args = argsOf(entity);
    const rate = prop(entity.id, 'OPS_Resource', 'CostPerHour');
    const unit = prop(entity.id, 'OPS_Resource', 'UnitOfMeasure');
    resources.set(entity.id, {
      guid: text(args[0]),
      name: text(args[2]),
      description: text(args[3]),
      // Een vast bedrag is in de planner een materiaal met objecttype 'COST'.
      kind: baseKind === 'material' && text(args[4]).toUpperCase() === 'COST' ? 'cost' : baseKind,
      rate: typeof rate === 'number' && rate > 0 ? rate : null,
      unit: typeof unit === 'string' ? unit : '',
    });
  }
  const assignments = new Map<number, number[]>();
  for (const rel of ofType('IFCRELASSIGNSTOPROCESS')) {
    const relArgs = argsOf(rel);
    const taskRef = extractRef(relArgs[6] ?? '') ?? -1;
    if (!tasks.has(taskRef)) continue;
    const assigned = extractRefs(relArgs[4] ?? '').filter((ref) => resources.has(ref));
    if (assigned.length > 0) assignments.set(taskRef, [...(assignments.get(taskRef) ?? []), ...assigned]);
  }

  // ── Opbouw ──────────────────────────────────────────────────────────────
  const builder = new BudgetBuilder();
  const counts = { tasks: 0, chapters: 0, posts: 0, lines: 0, milestones: 0, noRate: 0, materialRate: 0, skippedAssignments: 0 };
  let hasProgress = false;
  const fallbackName = (task: PlannerTask) => task.name || task.wbs || `#${task.id}`;

  const taskNotes = (task: PlannerTask): string => {
    const lines: string[] = [];
    const scheduled = scheduleNote(task.start, task.finish, task.days);
    if (scheduled) lines.push(scheduled);
    if (task.description) lines.push(task.description);
    const checklist = jsonProp(task.id, 'OPS_TaskNotes', 'Notes');
    if (Array.isArray(checklist)) {
      for (const entry of checklist) {
        const entryText = typeof entry?.text === 'string' ? entry.text.trim() : '';
        if (entryText) lines.push(`- ${entryText}`);
      }
    }
    for (const [name, value] of psets.get(task.id)?.get('OPS_CustomFields') ?? []) {
      if (value == null || value === '') continue;
      const shown = typeof value === 'number' ? numberText(value) : typeof value === 'boolean' ? (value ? '✓' : '✗') : value;
      lines.push(`${name}: ${shown}`);
    }
    return lines.join('\n');
  };

  const addAssignmentLines = (task: PlannerTask, post: CostItem) => {
    const assigned = assignments.get(task.id) ?? [];
    const meta = psets.get(task.id)?.get('OPS_Assignments');
    const windows = jsonProp(task.id, 'OPS_Timephased', 'Windows') as Record<string, { costAmount?: unknown }> | null;
    assigned.forEach((resourceRef, position) => {
      const resource = resources.get(resourceRef)!;
      // Sleutel: GlobalId van het middel plus de plek in de toewijzingen van de taak;
      // oudere bestanden gebruiken alleen de GlobalId. Zonder gegevens: 1 eenheid per dag.
      const key = `${resource.guid}#${position}`;
      const stored = meta?.get(key) ?? meta?.get(resource.guid);
      const units = typeof stored === 'string' ? parseFloat(stored.split('|')[0]) : typeof stored === 'number' ? stored : NaN;
      const unitsPerDay = Number.isFinite(units) && units >= 0 ? units : 1;
      const base = { parentId: post.id, depth: post.depth + 1, rowType: 'regel' as const, description: resource.name || resource.guid, normFactor: 1, normDivisor: 1 };

      if (resource.kind === 'cost') {
        const amount = Number(windows?.[key]?.costAmount);
        builder.add({
          ...base, unit: 'post', quantity: 1, normQuantity: 0, resourceType: 'overig',
          normUnitPrice: Number.isFinite(amount) ? amount : null, notes: resource.description,
        });
        counts.lines += 1;
        if (!Number.isFinite(amount)) counts.noRate += 1;
        return;
      }
      if (task.workHours == null || task.days == null) { counts.skippedAssignments += 1; return; }

      if (resource.kind === 'material') {
        // Een hoeveelheid per dag in de eenheid van het materiaal. De planner rekent het
        // tarief ook hier per uur (hoeveelheid × uren per dag × tarief); dat bedrag volgen we.
        const unit: CostUnit | null = matchUnit(resource.unit);
        const note = uiText('diagnostics.plannerIfcImporter.noteMaterial', 'Quantity = {{units}} (per day) × {{days}} (working days).', { units: numberText(unitsPerDay), days: numberText(task.days) });
        builder.add({
          ...base, unit: unit ?? 'st', quantity: tidy(unitsPerDay * task.days), normQuantity: 0, resourceType: 'materiaal',
          description: !unit && resource.unit ? `${base.description} (${resource.unit})` : base.description,
          normUnitPrice: resource.rate != null ? tidy(resource.rate * task.hoursPerDay) : null,
          notes: [note, resource.description].filter(Boolean).join('\n'),
        });
        counts.lines += 1;
        if (resource.rate != null) counts.materialRate += 1;
        return;
      }

      const hours = tidy(unitsPerDay * task.workHours);
      const note = uiText('diagnostics.plannerIfcImporter.noteHours', 'Hours = {{units}} (per day) × {{days}} (working days) × {{hoursPerDay}} (hours per day).', {
        units: numberText(unitsPerDay), days: numberText(task.days), hoursPerDay: numberText(task.hoursPerDay),
      });
      const resourceType: ResourceType = resource.kind === 'subcontract' ? 'onderaannemer' : resource.kind === 'equipment' ? 'materieel' : 'arbeid';
      builder.add({
        ...base, unit: 'uur', quantity: hours, resourceType,
        // Arbeid met norm 1: de urenkolom en het urenoverzicht tonen dan de uren.
        // Onderaannemer en materieel met norm 0: wel het bedrag, geen arbeidsuren.
        normQuantity: resourceType === 'arbeid' ? 1 : 0,
        normUnitPrice: resource.rate,
        notes: [note, resource.description].filter(Boolean).join('\n'),
      });
      counts.lines += 1;
      if (resource.rate == null) counts.noRate += 1;
    });
  };

  const visited = new Set<number>();
  const addTask = (id: number, parent: CostItem | null) => {
    const task = tasks.get(id);
    if (!task || visited.has(id) || baselineCopies.has(id)) return;
    visited.add(id);
    counts.tasks += 1;
    if (task.hasProgress) hasProgress = true;
    const place = { parentId: parent?.id ?? null, depth: parent ? parent.depth + 1 : 0 };
    const kids = (children.get(id) ?? []).filter((child) => !visited.has(child));
    const isSummary = kids.length > 0 || prop(id, 'OPS_Summary', 'IsSummary') === true;

    if (isSummary) {
      const chapter = builder.add({ ...place, rowType: 'chapter', code: task.wbs, description: fallbackName(task), notes: taskNotes(task) });
      counts.chapters += 1;
      if (assignments.has(id)) counts.skippedAssignments += assignments.get(id)!.length;
      for (const child of kids) addTask(child, chapter);
      return;
    }
    if (task.isMilestone) {
      builder.add({
        ...place, rowType: 'tekstregel', code: task.wbs,
        description: milestoneText(fallbackName(task), task.start || task.finish),
        notes: task.description,
      });
      counts.milestones += 1;
      return;
    }
    const post = builder.add({ ...place, rowType: 'begrotingspost', code: task.wbs, description: fallbackName(task), unit: 'post', quantity: 1, notes: taskNotes(task) });
    counts.posts += 1;
    addAssignmentLines(task, post);
  };
  for (const id of roots) addTask(id, null);

  // ── Projectgegevens ─────────────────────────────────────────────────────
  const project = ofType('IFCPROJECT')[0];
  const plan = ofType('IFCWORKPLAN')[0];
  const person = ofType('IFCPERSON')[0];
  const setting = (name: string) => {
    const value = project ? prop(project.id, 'OPS_ProjectSettings', name) : null;
    return typeof value === 'string' ? value : '';
  };
  const projectName = setting('ProjectName') || (plan ? text(argsOf(plan)[2]) : '') || (project ? text(argsOf(project)[2]) : '');
  const description = setting('ProjectDescription') || (plan ? text(argsOf(plan)[3]) : '') || (project ? text(argsOf(project)[3]) : '');
  const author = setting('Author') || (person ? [text(argsOf(person)[2]), text(argsOf(person)[1])].filter(Boolean).join(' ') : '');

  // ── Meldingen ───────────────────────────────────────────────────────────
  const warnings: string[] = [];
  if (counts.tasks === 0) {
    warnings.push(uiText('diagnostics.plannerIfcImporter.noTasks', 'No tasks were found in this planning.'));
  } else {
    warnings.push(uiText('diagnostics.plannerIfcImporter.summary',
      'Planning read. Tasks: {{tasks}}. Chapters: {{chapters}}, items: {{posts}}, lines for assigned resources: {{lines}}. Quantities of the work and material prices are not in a planning; fill those in yourself.',
      { tasks: counts.tasks, chapters: counts.chapters, posts: counts.posts, lines: counts.lines }));
    warnings.push(uiText('diagnostics.plannerIfcImporter.notCarriedOver',
      'Not carried over: relations between tasks, calendars, constraints, baselines and progress. Duration and dates are in the note of each row.'));
  }
  if (counts.noRate > 0) {
    warnings.push(uiText('diagnostics.plannerIfcImporter.linesWithoutRate',
      'Lines without a rate in the planning: {{count}}. Their amount is 0 until you enter a price.', { count: counts.noRate }));
  }
  if (counts.materialRate > 0) {
    warnings.push(uiText('diagnostics.plannerIfcImporter.materialWithRate',
      'Material lines with a rate in the planning: {{count}}. The planner counts that rate per hour, so the price per unit here is the rate × the hours per day. Check these prices.', { count: counts.materialRate }));
  }
  if (hasProgress) {
    warnings.push(uiText('diagnostics.plannerIfcImporter.hasProgress',
      'This planning has progress. The hours here are the planned hours of the whole task, not the remaining work.'));
  }
  if (counts.skippedAssignments > 0) {
    warnings.push(uiText('diagnostics.plannerIfcImporter.assignmentsSkipped',
      'Assignments skipped: {{count}}. They are on a summary task or on a task without a duration.', { count: counts.skippedAssignments }));
  }
  if (unreadableDurations > 0) {
    warnings.push(uiText('diagnostics.plannerIfcImporter.unreadableDurations',
      'Tasks with a duration that could not be read: {{count}}. They have no hours.', { count: unreadableDurations }));
  }
  if (usedDefaultHours && counts.lines > 0) {
    warnings.push(uiText('diagnostics.plannerIfcImporter.defaultHoursPerDay',
      'The planning does not say how many hours a working day has; {{hours}} hours per day is assumed.', { hours: DEFAULT_HOURS_PER_DAY }));
  }

  return {
    schedule: {
      name: projectName || uiText('diagnostics.plannerIfcImporter.defaultName', 'Planning'),
      projectName,
      description,
      author,
      ...NO_MARKUPS,
    },
    // Een planning heeft geen opslagen of btw: de staart van een nieuwe begroting, op 0 % (#330).
    items: [...builder.items, ...importedTail(null)],
    isNewEstimate: true,
    warnings,
    format: 'planner-ifc',
    plannerSummary: summarizeLines(builder.items),
  };
}

const SUMMARY_ORDER: ResourceType[] = ['arbeid', 'onderaannemer', 'materieel', 'materiaal', 'overig'];

/** Telt de regels per middelsoort: aantal, uren en bedrag (hoeveelheid × prijs). */
export function summarizeLines(items: CostItem[]): PlannerImportSummary {
  const rows = new Map<ResourceType, PlannerSummaryRow>();
  for (const item of items) {
    if (item.rowType !== 'regel' || !item.resourceType) continue;
    const row = rows.get(item.resourceType) ?? { resourceType: item.resourceType, lines: 0, hours: null, amount: 0 };
    row.lines += 1;
    if (item.unit === 'uur') row.hours = tidy((row.hours ?? 0) + (item.quantity ?? 0));
    row.amount = Math.round((row.amount + (item.quantity ?? 0) * (item.normUnitPrice ?? 0)) * 100) / 100;
    rows.set(item.resourceType, row);
  }
  return { rows: SUMMARY_ORDER.flatMap((type) => rows.get(type) ?? []) };
}
