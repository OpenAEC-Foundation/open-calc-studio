import { describe, it, expect } from 'vitest';
import { classifyWpCalcStaartLabel, staartLabelWarnings } from '@/services/importers/wpcalcImporter';

// Knownbug 280: "B.T.W." en "Omzetbelasting" werden geen btw-regel, en
// "Risicoverzekering" werd risico in plaats van verzekering.
describe('elke weggelaten opslag geeft een melding (knownbug 280)', () => {
  const row = (omschrijving: string | null, percentage: number | null, itemtype = 1, subtotaal = 0) => ({ omschrijving, percentage, itemtype, subtotaal });

  it('zwijgt over een gewone staart met totaalregels', () => {
    expect(staartLabelWarnings([
      row('Totaal kolommen:', 0, 32), row('Algemene kosten:', 0.08), row('Totaal kostprijs:', null, 4, 1080),
      row('Btw laag:', 0.09, 64), row('Btw hoog:', 0.21, 64), row('Totaalprijs incl. btw.:', 0, 4), row(null, 0),
    ])).toEqual([]);
  });

  it('meldt een opslag die op een totaalregel lijkt', () => {
    const warnings = staartLabelWarnings([row('Opslag over totaal', 0.025), row('Bouwplaats', 0.03, 4), row('', 0.01)]);
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toMatch(/Opslag over totaal \(2[.,]5%\)/);
    expect(warnings[1]).toContain('Bouwplaats (3%)');
  });

  it('meldt de tweede opslag van dezelfde soort, maar niet als die leeg is', () => {
    const warnings = staartLabelWarnings([row('Winst:', 0.05), row('Winst onderaannemers:', 0.03), row('Winst oud:', 0), row('Winst vast:', 0, 1, 250)]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('Winst onderaannemers: (3%)');
    expect(warnings[1]).toContain('Winst vast:');
  });

  it('zwijgt over dubbele soorten in ons eigen bestand: die komen allemaal terug (#219)', () => {
    const own = (label: string, position: number) => ({ ...row(label, 0.02), code: `ocs:${position}:staart_ukk` });
    expect(staartLabelWarnings([own('Kraan:', 0), own('Keet:', 1), row('Uitvoeringskosten:', 0.01)])).toEqual([]);
  });
});

describe('WpCalc-staartlabels (knownbug 280)', () => {
  it.each([
    ['B.T.W.:', 'btw'],
    ['B.T.W. hoog', 'btw'],
    ['B.T.W. laag:', 'btw_laag'],
    ['Omzetbelasting 21%', 'btw'],
    ['Omzetbelasting laag', 'btw_laag'],
    ['VAT', 'btw'],
    ['Risicoverzekering:', 'verzekering'],
    ['CAR-verzekering', 'verzekering'],
  ] as const)('%s → %s', (label, kind) => {
    expect(classifyWpCalcStaartLabel(label)).toBe(kind);
  });

  it('laat de bestaande labels en totaalregels ongemoeid', () => {
    expect(classifyWpCalcStaartLabel('Risico:')).toBe('risico');
    expect(classifyWpCalcStaartLabel('Winst & risico:')).toBe('wr');
    expect(classifyWpCalcStaartLabel('Verzekering:')).toBe('verzekering');
    expect(classifyWpCalcStaartLabel('Btw hoog:')).toBe('btw');
    expect(classifyWpCalcStaartLabel('Totaal excl. btw.:')).toBeNull();
    expect(classifyWpCalcStaartLabel('Totaalprijs incl. B.T.W.:')).toBeNull();
    expect(classifyWpCalcStaartLabel('Evacuatieplan')).toBeNull();
  });

  // Review-follow-up: Engelse totaalregels met "VAT" zijn geen btw-regel;
  // anders werd "Total excl. VAT:" (leeg percentage) de btw-regel → 0 % btw.
  it.each(['Total excl. VAT:', 'Total incl. VAT:', 'Subtotal excl. VAT', 'Grand total incl. VAT'])(
    '%s is een totaalregel', (label) => {
      expect(classifyWpCalcStaartLabel(label)).toBeNull();
    },
  );

  it('herkent in een Engelse staart de echte VAT-regel als btw', () => {
    const labels = ['Total columns:', 'Total excl. VAT:', 'VAT high:', 'Total incl. VAT:'];
    expect(labels.map((l) => classifyWpCalcStaartLabel(l))).toEqual([null, null, 'btw', null]);
  });
});
