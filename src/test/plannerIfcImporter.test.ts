import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importPlannerIfc, isPlannerIfc } from '@/services/importers/plannerIfcImporter';
import { importBudget } from '@/lib/importers';
import { recalculateItems } from '@/services/calculation/calculator';
import type { CostItem } from '@/types/costModel';

/**
 * Een planning uit Open Planner Studio als begroting (#155).
 *
 * De twee bestanden onder fixtures/imports zijn voorbeeldplanningen uit de
 * repository van Open Planner Studio (examples/03-kantoorgebouw-zuidas.ifc en
 * examples/showcase-rijwoningen-de-akkers.ifc, LGPL-3.0, commit 514f3059). De
 * verwachte uren en bedragen zijn nagerekend met de som die de planner zelf
 * gebruikt: eenheden per dag × werkdagen × uren per werkdag × uurtarief.
 */

const fixture = (name: string) => readFileSync(resolve(__dirname, 'fixtures/imports', name), 'utf8');

const HEAD = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [SchedulingView]'),'2;1');
FILE_NAME('Test.ifc','2026-12-07T10:00:00',('A'),('B'),'Open Planner Studio 0.1','Open Planner Studio','');
FILE_SCHEMA(('IFC4X3_ADD2'));
ENDSEC;
DATA;`;

/** Kleine planning: één fase met drie taken en een mijlpaal, en een losse taak op een eigen kalender. */
const MINI = `${HEAD}
#1=IFCPERSON($,'Jansen','Piet',$,$,$,$,$);
#5=IFCAPPLICATION(#4,'0.2','Open Planner Studio','OPS');
#13=IFCPROJECT('0proj',#6,'Testwoning','Een woning',$,$,$,$,$);
#17=IFCTIMEPERIOD('07:00:00','12:00:00');
#18=IFCTIMEPERIOD('13:00:00','16:00:00');
#19=IFCRECURRENCEPATTERN(.WEEKLY.,$,(1,2,3,4,5),$,$,$,$,(#17,#18));
#20=IFCWORKTIME('Week',.PREDICTED.,$,#19,$,$);
#39=IFCWORKCALENDAR('0cal',#6,'Bouwkalender',$,$,$,(#20),$,.FIRSTSHIFT.);
#30=IFCTIMEPERIOD('07:00:00','17:00:00');
#31=IFCRECURRENCEPATTERN(.WEEKLY.,$,(1,2,3,4),$,$,$,$,(#30));
#32=IFCWORKTIME('Lang',.PREDICTED.,$,#31,$,$);
#40=IFCWORKCALENDAR('0cal2',#6,'Vierdaags',$,$,$,(#32),$,.FIRSTSHIFT.);
#46=IFCWORKPLAN('0plan',#6,'Testwoning','Omschrijving van het plan',$,$,'2026-12-07T10:00:00',$,$,$,$,'2027-03-01T07:00:00','2027-04-01T16:00:00',.PLANNED.);
#47=IFCWORKSCHEDULE('0live',#6,'Construction schedule v1.0',$,$,$,'2026-12-07T10:00:00',$,$,$,$,'2027-03-01T07:00:00','2027-04-01T16:00:00',.PLANNED.);
#48=IFCWORKSCHEDULE('0base',#6,'Contract',$,$,$,'2026-12-07T10:00:00',$,$,$,$,'2027-03-01T07:00:00','2027-04-01T16:00:00',.BASELINE.);
#49=IFCTASKTIME('Ruwbouw Time',.PREDICTED.,$,.WORKTIME.,'P0Y0M15D','2027-03-01T07:00:00','2027-03-19T16:00:00','2027-03-01T07:00:00','2027-03-19T16:00:00',$,$,$,$,.T.,$,$,$,$,$,$);
#50=IFCTASK('0t1',#6,'Ruwbouw','Alles in beton',$,'1',$,$,$,.F.,$,#49,.CONSTRUCTION.);
#51=IFCTASKTIME('Fundering Time',.PREDICTED.,$,.WORKTIME.,'P0Y0M5D','2027-03-01T07:00:00','2027-03-05T16:00:00','2027-03-08T07:00:00','2027-03-12T16:00:00',$,$,$,$,.T.,$,$,$,$,$,$);
#52=IFCTASK('0t2',#6,'Fundering','Stroken en poeren',$,'1.1',$,$,$,.F.,$,#51,.CONSTRUCTION.);
#53=IFCTASKTIME('Wanden Time',.PREDICTED.,$,.WORKTIME.,'PT52H0M0S','2027-03-15T07:00:00','2027-03-23T11:00:00','2027-03-15T07:00:00','2027-03-23T11:00:00',$,$,$,$,.T.,$,$,$,$,$,$);
#54=IFCTASK('0t3',#6,'Wanden begane grond',$,$,'1.2',$,$,$,.F.,$,#53,.CONSTRUCTION.);
#55=IFCTASKTIME('Hoogste punt Time',.PREDICTED.,$,.WORKTIME.,'P0Y0M0D','2027-03-23T07:00:00','2027-03-23T07:00:00','2027-03-23T07:00:00','2027-03-23T07:00:00',$,$,$,$,.T.,$,$,$,$,$,$);
#56=IFCTASK('0t4',#6,'Hoogste punt',$,$,'1.3',$,$,$,.T.,$,#55,.CONSTRUCTION.);
#57=IFCTASKTIME('Dak Time',.PREDICTED.,$,.WORKTIME.,'P0Y0M4D','2027-03-24T07:00:00','2027-03-30T17:00:00','2027-03-24T07:00:00','2027-03-30T17:00:00',$,$,$,$,.T.,$,$,$,$,$,$);
#58=IFCTASK('0t5',#6,'Dak',$,$,'2',$,$,$,.F.,$,#57,.CONSTRUCTION.);
#60=IFCRELNESTS('0n1',#6,'WBS Hoofd',$,#47,( #50,#58));
#61=IFCRELNESTS('0n2',#6,'WBS Ruwbouw',$,#50,( #52,#54,#56));
#62=IFCRELASSIGNSTOCONTROL('0c1',#6,$,$,(#50,#52,#54,#56,#58),$,#47);
#63=IFCRELASSIGNSTOCONTROL('0c2',#6,$,$,(#58),$,#40);
#70=IFCLABORRESOURCE('RLABOR',#6,'Betonwerkers','Ploeg van vier',$,$,$,$,$,$,.NOTDEFINED.);
#71=IFCSUBCONTRACTRESOURCE('RSUB',#6,'Heier',$,$,$,$,$,$,$,.NOTDEFINED.);
#72=IFCCONSTRUCTIONEQUIPMENTRESOURCE('REQ',#6,'Kraan',$,$,$,$,$,$,$,.NOTDEFINED.);
#73=IFCCONSTRUCTIONMATERIALRESOURCE('RMAT',#6,'Beton C20/25',$,$,$,$,$,$,$,.NOTDEFINED.);
#74=IFCCONSTRUCTIONMATERIALRESOURCE('RCOST',#6,'Leges',$,'COST',$,$,$,$,$,.USERDEFINED.);
#75=IFCLABORRESOURCE('RNORATE',#6,'Stagiair',$,$,$,$,$,$,$,.NOTDEFINED.);
#80=IFCPROPERTYSINGLEVALUE('CostPerHour',$,IFCMONETARYMEASURE(50.),$);
#81=IFCPROPERTYSET('0p1',#6,'OPS_Resource',$,(#80));
#82=IFCRELDEFINESBYPROPERTIES('0d1',#6,$,$,(#70),#81);
#83=IFCPROPERTYSINGLEVALUE('CostPerHour',$,IFCMONETARYMEASURE(80.),$);
#84=IFCPROPERTYSET('0p2',#6,'OPS_Resource',$,(#83));
#85=IFCRELDEFINESBYPROPERTIES('0d2',#6,$,$,(#71),#84);
#86=IFCPROPERTYSINGLEVALUE('CostPerHour',$,IFCMONETARYMEASURE(110.),$);
#87=IFCPROPERTYSET('0p3',#6,'OPS_Resource',$,(#86));
#88=IFCRELDEFINESBYPROPERTIES('0d3',#6,$,$,(#72),#87);
#89=IFCPROPERTYSINGLEVALUE('CostPerHour',$,IFCMONETARYMEASURE(2.),$);
#90=IFCPROPERTYSINGLEVALUE('UnitOfMeasure',$,IFCLABEL('m\\X2\\00B3\\X0\\'),$);
#91=IFCPROPERTYSET('0p4',#6,'OPS_Resource',$,(#89,#90));
#92=IFCRELDEFINESBYPROPERTIES('0d4',#6,$,$,(#73),#91);
#100=IFCRELASSIGNSTOPROCESS('0a1',#6,$,$,(#70,#71,#73),$,#52,$);
#101=IFCPROPERTYSINGLEVALUE('RLABOR#0',$,IFCTEXT('4|UNIFORM'),$);
#102=IFCPROPERTYSINGLEVALUE('RSUB#1',$,IFCTEXT('1|BELL'),$);
#103=IFCPROPERTYSINGLEVALUE('RMAT#2',$,IFCTEXT('45|UNIFORM'),$);
#104=IFCPROPERTYSET('0p5',#6,'OPS_Assignments',$,(#101,#102,#103));
#105=IFCRELDEFINESBYPROPERTIES('0d5',#6,$,$,(#52),#104);
#110=IFCRELASSIGNSTOPROCESS('0a2',#6,$,$,(#70,#70,#75),$,#54,$);
#111=IFCPROPERTYSINGLEVALUE('RLABOR#0',$,IFCTEXT('2|UNIFORM'),$);
#112=IFCPROPERTYSINGLEVALUE('RLABOR#1',$,IFCTEXT('0.5|UNIFORM'),$);
#113=IFCPROPERTYSET('0p6',#6,'OPS_Assignments',$,(#111,#112));
#114=IFCRELDEFINESBYPROPERTIES('0d6',#6,$,$,(#54),#113);
#120=IFCRELASSIGNSTOPROCESS('0a3',#6,$,$,(#72,#74),$,#58,$);
#121=IFCPROPERTYSINGLEVALUE('REQ#0',$,IFCTEXT('1|UNIFORM'),$);
#122=IFCPROPERTYSINGLEVALUE('RCOST#1',$,IFCTEXT('1|UNIFORM'),$);
#123=IFCPROPERTYSET('0p7',#6,'OPS_Assignments',$,(#121,#122));
#124=IFCRELDEFINESBYPROPERTIES('0d7',#6,$,$,(#58),#123);
#125=IFCPROPERTYSINGLEVALUE('Windows',$,IFCTEXT('{"RCOST#1":{"costAmount":1250}}'),$);
#126=IFCPROPERTYSET('0p8',#6,'OPS_Timephased',$,(#125));
#127=IFCRELDEFINESBYPROPERTIES('0d8',#6,$,$,(#58),#126);
#130=IFCRELASSIGNSTOPROCESS('0a4',#6,$,$,(#75),$,#50,$);
#131=IFCPROPERTYSINGLEVALUE('Notes',$,IFCTEXT('[{"id":"n1","text":"Bemaling regelen","done":false}]'),$);
#132=IFCPROPERTYSET('0p9',#6,'OPS_TaskNotes',$,(#131));
#133=IFCRELDEFINESBYPROPERTIES('0d9',#6,$,$,(#52),#132);
#134=IFCPROPERTYSINGLEVALUE('Bouwnummer',$,IFCTEXT('12'),$);
#135=IFCPROPERTYSET('0p10',#6,'OPS_CustomFields',$,(#134));
#136=IFCRELDEFINESBYPROPERTIES('0d10',#6,$,$,(#52),#135);
ENDSEC;
END-ISO-10303-21;`;

const byDescription = (items: CostItem[], description: string) => {
  const item = items.find((i) => i.description === description);
  if (!item) throw new Error(`no row "${description}"`);
  return item;
};
const childrenOf = (items: CostItem[], parent: CostItem) => items.filter((i) => i.parentId === parent.id);
/** Het totaal exclusief btw. */
const grandTotal = (items: CostItem[]) => items.filter((i) => i.parentId === null && !i.rowType.startsWith('staart_btw')).reduce((sum, i) => sum + i.total, 0);
const sum = (items: CostItem[], pick: (item: CostItem) => number) => Math.round(items.reduce((s, i) => s + pick(i), 0) * 100) / 100;
const lines = (items: CostItem[], resourceType: CostItem['resourceType']) =>
  items.filter((i) => i.rowType === 'regel' && i.resourceType === resourceType);

describe('isPlannerIfc', () => {
  it('recognises an IFC with tasks and no cost schedule', () => {
    expect(isPlannerIfc(MINI)).toBe(true);
    expect(isPlannerIfc(fixture('planner-kantoorgebouw-zuidas.ifc'))).toBe(true);
  });

  it('leaves a cost schedule and a model to the other readers', () => {
    expect(isPlannerIfc(`${HEAD}\n#1=IFCCOSTSCHEDULE('g',$,'Begroting',$,$,$,$,$,$,.BUDGET.);\n#2=IFCCOSTITEM('h',$,'Post',$,$,$,$,$,$);\nENDSEC;`)).toBe(false);
    // Een kostenplan met taken eraan gekoppeld blijft een kostenplan.
    expect(isPlannerIfc(`${MINI}\n#900=IFCCOSTITEM('h',$,'Post',$,$,$,$,$,$);`)).toBe(false);
    expect(isPlannerIfc(`${HEAD}\n#1=IFCWALL('g',$,'Wand',$,$,$,$,$,$);\nENDSEC;`)).toBe(false);
  });
});

describe('importPlannerIfc — small planning', () => {
  const result = importPlannerIfc(MINI);
  const items = recalculateItems(result.items);

  it('turns the task tree into chapters, items and a milestone, in the planner order', () => {
    expect(items.filter((i) => i.rowType !== 'regel' && !i.rowType.startsWith('staart_')).map((i) => [i.rowType, i.code, i.description, i.depth])).toEqual([
      ['chapter', '1', 'Ruwbouw', 0],
      ['begrotingspost', '1.1', 'Fundering', 1],
      ['begrotingspost', '1.2', 'Wanden begane grond', 1],
      ['tekstregel', '1.3', 'Milestone: Hoogste punt (Mar 23, 2027)', 1],
      ['begrotingspost', '2', 'Dak', 0],
    ]);
    const chapter = byDescription(items, 'Ruwbouw');
    expect(childrenOf(items, chapter).map((i) => i.description)).toEqual(['Fundering', 'Wanden begane grond', 'Milestone: Hoogste punt (Mar 23, 2027)']);
    expect(byDescription(items, 'Fundering')).toMatchObject({ unit: 'post', quantity: 1 });
  });

  it('counts hours as units per day × working days × hours per working day', () => {
    const [labour, subcontractor, material] = childrenOf(items, byDescription(items, 'Fundering'));
    // 4 mensen × 5 dagen × 8 uur = 160 uur à 50
    expect(labour).toMatchObject({ description: 'Betonwerkers', resourceType: 'arbeid', unit: 'uur', quantity: 160, normQuantity: 1, normUnitPrice: 50, total: 8000 });
    // 1 × 5 × 8 = 40 uur à 80; geen arbeidsuren (norm 0)
    expect(subcontractor).toMatchObject({ description: 'Heier', resourceType: 'onderaannemer', unit: 'uur', quantity: 40, normQuantity: 0, normUnitPrice: 80, total: 3200 });
    // 45 m³ per dag × 5 dagen = 225 m³; de planner rekent het tarief per uur: 2 × 8 = 16 per m³
    expect(material).toMatchObject({ description: 'Beton C20/25', resourceType: 'materiaal', unit: 'm³', quantity: 225, normUnitPrice: 16, total: 3600 });
    expect(byDescription(items, 'Fundering').total).toBe(14800);
  });

  it('reads a duration in hours and the same resource assigned twice', () => {
    const [first, second, trainee] = childrenOf(items, byDescription(items, 'Wanden begane grond'));
    // 52 uur werk = 6,5 werkdag van 8 uur
    expect(first).toMatchObject({ description: 'Betonwerkers', quantity: 104, total: 5200 });
    expect(second).toMatchObject({ description: 'Betonwerkers', quantity: 26, total: 1300 });
    // Geen gegevens bij de toewijzing: 1 per dag. Geen tarief: bedrag 0.
    expect(trainee).toMatchObject({ description: 'Stagiair', quantity: 52, normUnitPrice: null, total: 0 });
    expect(first.notes).toContain('Hours = 2 (per day) × 6.5 (working days) × 8 (hours per day).');
  });

  it("uses the hours per day of the task's own calendar, and takes a fixed amount as it is", () => {
    const [crane, fees] = childrenOf(items, byDescription(items, 'Dak'));
    // Eigen kalender van 10 uur per dag: 1 × 4 × 10 = 40 uur à 110
    expect(crane).toMatchObject({ description: 'Kraan', resourceType: 'materieel', quantity: 40, normQuantity: 0, total: 4400 });
    expect(fees).toMatchObject({ description: 'Leges', resourceType: 'overig', unit: 'post', quantity: 1, normUnitPrice: 1250, total: 1250 });
    expect(grandTotal(items)).toBe(26950);
  });

  it('puts dates, duration, description, checklist and own fields in the note', () => {
    // De berekende datums (8–12 maart), niet de ingevoerde (1–5 maart).
    expect(byDescription(items, 'Fundering').notes).toBe(
      'Planned: Mar 8, 2027 to Mar 12, 2027. Working days: 5.\nStroken en poeren\n- Bemaling regelen\nBouwnummer: 12');
    expect(byDescription(items, 'Ruwbouw').notes).toBe('Planned: Mar 1, 2027 to Mar 19, 2027. Working days: 15.\nAlles in beton');
  });

  it('takes the project data from the planning', () => {
    expect(result.schedule).toEqual({ name: 'Testwoning', projectName: 'Testwoning', description: 'Omschrijving van het plan', author: 'Piet Jansen',
      uitvoeringskosten: 0, algemeneKosten: 0, winstRisico: 0 });
    expect(result.format).toBe('planner-ifc');
  });

  it('says what was read and what was left out', () => {
    expect(result.warnings[0]).toContain('Tasks: 5. Chapters: 1, items: 3, lines for assigned resources: 8.');
    expect(result.warnings.join('\n')).toContain('Not carried over');
    // Stagiair zonder tarief
    expect(result.warnings.join('\n')).toContain('Lines without a rate in the planning: 1.');
    expect(result.warnings.join('\n')).toContain('Material lines with a rate in the planning: 1.');
    // De toewijzing op de fase Ruwbouw telt in de planner niet mee.
    expect(result.warnings.join('\n')).toContain('Assignments skipped: 1.');
    expect(result.warnings.join('\n')).not.toContain('This planning has progress');
  });
});

describe('importPlannerIfc — older and other files', () => {
  it('reads assignment data stored under the bare resource id', () => {
    const items = recalculateItems(importPlannerIfc(MINI.replace("'RLABOR#0',$,IFCTEXT('4|UNIFORM')", "'RLABOR',$,IFCTEXT('4|UNIFORM')")).items);
    expect(childrenOf(items, byDescription(items, 'Fundering'))[0]).toMatchObject({ quantity: 160, total: 8000 });
  });

  it('reads a task written with twelve arguments', () => {
    const old = MINI.replace("#58=IFCTASK('0t5',#6,'Dak',$,$,'2',$,$,$,.F.,$,#57,.CONSTRUCTION.);", "#58=IFCTASK('0t5',#6,'Dak',$,$,'2',$,$,.F.,$,#57,.CONSTRUCTION.);");
    expect(old).not.toBe(MINI);
    const items = recalculateItems(importPlannerIfc(old).items);
    expect(byDescription(items, 'Dak').total).toBe(5650);
  });

  it('decodes escaped text, except in files of the first writer that wrote text literally', () => {
    const escaped = MINI.replace("'Fundering','Stroken", "'Caf\\X2\\00E9\\X0\\','Stroken");
    expect(importPlannerIfc(escaped).items.some((i) => i.description === 'Café')).toBe(true);
    const literal = escaped.replace("'0.2','Open Planner Studio','OPS'", "'0.1','Open Planner Studio','OPS'");
    expect(importPlannerIfc(literal).items.some((i) => i.description === 'Caf\\X2\\00E9\\X0\\')).toBe(true);
  });

  it('skips task copies under a baseline schedule', () => {
    const withBaseline = MINI.replace('ENDSEC;\nEND-ISO', [
      "#200=IFCTASKTIME('Kopie Time',.PREDICTED.,$,.WORKTIME.,'P0Y0M5D','2027-03-01T07:00:00','2027-03-05T16:00:00',$,$,$,$,$,$,.F.,$,$,$,$,$,$);",
      "#201=IFCTASK('0b1',#6,'Fundering (baseline)',$,$,'1.1',$,$,$,.F.,$,#200,.CONSTRUCTION.);",
      "#202=IFCRELNESTS('0n9',#6,$,$,#48,(#201));",
      'ENDSEC;\nEND-ISO',
    ].join('\n'));
    expect(withBaseline).not.toBe(MINI);
    expect(importPlannerIfc(withBaseline).items.some((i) => i.description === 'Fundering (baseline)')).toBe(false);
  });

  it('reads tasks without a schedule, calendar or resources', () => {
    const bare = `${HEAD}
#1=IFCTASK('a',$,'Fase',$,$,'A',$,$,$,.F.,$,$,.NOTDEFINED.);
#2=IFCTASK('b',$,'Werk',$,$,'A.1',$,$,$,.F.,$,$,.NOTDEFINED.);
#3=IFCRELNESTS('n',$,$,$,#1,(#2));
ENDSEC;`;
    const result = importPlannerIfc(bare);
    expect(result.items.filter((i) => !i.rowType.startsWith('staart_')).map((i) => [i.rowType, i.code, i.description])).toEqual([['chapter', 'A', 'Fase'], ['begrotingspost', 'A.1', 'Werk']]);
    expect(result.items[1].notes).toBe('');
    expect(grandTotal(recalculateItems(result.items))).toBe(0);
  });

  it('reports a file without tasks under a live schedule', () => {
    expect(importPlannerIfc(`${HEAD}\nENDSEC;`).warnings).toEqual(['No tasks were found in this planning.']);
  });
});

describe('importPlannerIfc — example plannings from Open Planner Studio', () => {
  it('office building: the totals the planner itself shows', () => {
    const result = importPlannerIfc(fixture('planner-kantoorgebouw-zuidas.ifc'));
    const items = recalculateItems(result.items);
    expect(items.filter((i) => i.rowType === 'chapter')).toHaveLength(7);
    expect(items.filter((i) => i.rowType === 'begrotingspost')).toHaveLength(46);
    expect(items.filter((i) => i.rowType === 'tekstregel')).toHaveLength(4);
    expect(items.filter((i) => i.rowType === 'regel')).toHaveLength(77);

    expect(sum(lines(items, 'arbeid'), (i) => i.quantity ?? 0)).toBe(17584);
    expect(sum(lines(items, 'arbeid'), (i) => i.total)).toBe(814864);
    expect(sum(lines(items, 'onderaannemer'), (i) => i.quantity ?? 0)).toBe(6920);
    expect(sum(lines(items, 'onderaannemer'), (i) => i.total)).toBe(484064);
    expect(sum(lines(items, 'materieel'), (i) => i.quantity ?? 0)).toBe(672);
    expect(sum(lines(items, 'materieel'), (i) => i.total)).toBe(73920);
    // Beton zonder tarief: wel de hoeveelheid (m³), geen bedrag.
    expect(sum(lines(items, 'materiaal'), (i) => i.quantity ?? 0)).toBe(6410);
    expect(sum(lines(items, 'materiaal'), (i) => i.total)).toBe(0);
    expect(lines(items, 'materiaal').every((i) => i.unit === 'm³')).toBe(true);
    expect(grandTotal(items)).toBe(1372848);

    // Het overzicht in het meldingenvenster telt hetzelfde als de berekening.
    const summary = result.plannerSummary!.rows;
    expect(summary.map((r) => r.resourceType)).toEqual(['arbeid', 'onderaannemer', 'materieel', 'materiaal']);
    for (const row of summary) {
      expect(row.lines).toBe(lines(items, row.resourceType).length);
      expect(row.amount).toBe(sum(lines(items, row.resourceType), (i) => i.total));
    }
    expect(summary.map((r) => r.hours)).toEqual([17584, 6920, 672, null]);

    // 5 dagen, 2 mensen à 95: 2 × 5 × 8 = 80 uur
    const post = byDescription(items, 'Stakeholder management');
    expect(post).toMatchObject({ code: '1.2', total: 7600 });
    expect(childrenOf(items, post)).toHaveLength(1);
    expect(childrenOf(items, post)[0]).toMatchObject({ description: 'Project management', quantity: 80, normUnitPrice: 95, total: 7600 });
    expect(post.notes).toContain('Planned: Mar 11, 2027 to Mar 17, 2027. Working days: 5.');

    expect(result.schedule).toMatchObject({ name: 'Zuidas Office Building', author: 'Mark Bakker' });
    expect(result.warnings[0]).toContain('Tasks: 57. Chapters: 7, items: 46, lines for assigned resources: 77.');
  });

  it('terraced houses: baselines do not double the tasks, progress is reported', () => {
    const result = importPlannerIfc(fixture('planner-rijwoningen-de-akkers.ifc'));
    const items = recalculateItems(result.items);
    expect(items.filter((i) => i.rowType === 'chapter')).toHaveLength(6);
    expect(items.filter((i) => i.rowType === 'begrotingspost')).toHaveLength(73);
    expect(items.filter((i) => i.rowType === 'tekstregel')).toHaveLength(10);
    expect(items.filter((i) => i.rowType === 'regel')).toHaveLength(50);
    expect(grandTotal(items)).toBe(123168);
    expect(result.warnings.join('\n')).toContain('This planning has progress');
    // De ploeg zelf heeft geen tarief (de leden wel): 6 regels zonder bedrag.
    expect(result.warnings.join('\n')).toContain('Lines without a rate in the planning: 6.');
  });
});

describe('importBudget — .ifc through File › Open, drag and drop and the assistant', () => {
  const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;

  it('opens a planning as an estimate', async () => {
    const result = await importBudget(bytes(MINI), 'Testwoning.ifc');
    expect(result.format).toBe('planner-ifc');
    expect(grandTotal(recalculateItems(result.items))).toBe(26950);
  });

  it('opens a cost schedule with the existing reader', async () => {
    const cost = `${HEAD}\n#1=IFCCOSTSCHEDULE('0sched',$,'Begroting woning',$,$,$,$,$,$,.BUDGET.);\nENDSEC;`;
    const result = await importBudget(bytes(cost), 'begroting.ifc');
    expect(result.format).toBe('ifc');
    expect(result.schedule.name).toBe('Begroting woning');
    expect(result.warnings).toEqual([]);
  });

  it('refuses a building model with a plain message', async () => {
    const model = `${HEAD}\n#1=IFCWALL('g',$,'Wand',$,$,$,$,$,$);\nENDSEC;`;
    await expect(importBudget(bytes(model), 'model.ifc')).rejects.toThrow('holds no planning and no cost schedule');
    // Herkenbaar, zodat slepen van een gebouwmodel stil blijft.
    await expect(importBudget(bytes(model), 'model.ifc')).rejects.toMatchObject({ name: 'IfcWithoutEstimate' });
  });
});
