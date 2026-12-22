import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { importBc3 } from '@/services/importers/bc3Importer';
import { buildDncImport, type DbfRecord } from '@/services/importers/dncImporter';
import { importInschrijfstaatFile } from '@/services/importers/inschrijfstaatImporter';
import { importTradxml } from '@/services/importers/tradxmlImporter';
import { importCuf } from '@/services/importers/cufImporter';
import { importRsx } from '@/services/importers/rsxImporter';
import { staartLabelWarnings } from '@/services/importers/wpcalcImporter';
import { parseNumber, readNumber, withUnreadableNumbers } from '@/services/importers/core';

const mentions = (warnings: string[], text: string) => warnings.filter((w) => w.includes('could not be read as a number') && w.includes(text));

describe('onleesbare bedragen geven een melding (knownbug 278)', () => {
  it('telt alleen wat via readNumber binnen een import gelezen wordt', () => {
    const result = withUnreadableNumbers(() => {
      parseNumber('geen getal'); // aftasten, telt niet mee
      return { values: [readNumber('12,5'), readNumber(''), readNumber('n.v.t.'), readNumber('p.m.')], warnings: [] as string[] };
    });
    expect(result.values).toEqual([12.5, 0, 0, 0]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('2 values');
    expect(result.warnings[0]).toContain('n.v.t.');
    // Buiten een import: geen melding, geen fout.
    expect(readNumber('n.v.t.')).toBe(0);
  });

  it('TradXML', () => {
    const xml = (prijs: string) => `<?xml version="1.0"?><Begroting><Kop><Projectnaam>T</Projectnaam></Kop>
      <Hoofdstuk code="H" omschrijving="H"><Activiteit code="A" omschrijving="A"><Hoeveelheid>2</Hoeveelheid><Eenheid>m3</Eenheid><Eenheidsprijs>${prijs}</Eenheidsprijs></Activiteit></Hoofdstuk></Begroting>`;
    expect(mentions(importTradxml(xml('op aanvraag')).warnings, 'op aanvraag')).toHaveLength(1);
    expect(mentions(importTradxml(xml('10,00')).warnings, '')).toHaveLength(0);
  });

  it('CUF (eigen schema)', () => {
    const xml = `<?xml version="1.0"?><Calculatie version="4.003"><Naam>T</Naam>
      <Hoofdstuk code="1" omschrijving="H"><Post code="1.1" omschrijving="P"><Hoeveelheid>1</Hoeveelheid><Eenheid>st</Eenheid><Prijs>n.t.b.</Prijs></Post></Hoofdstuk></Calculatie>`;
    expect(mentions(importCuf(xml).warnings, 'n.t.b.')).toHaveLength(1);
  });

  it('RSX (eenvoudig schema)', () => {
    const xml = `<?xml version="1.0"?><RSX><Bestek><Naam>T</Naam></Bestek><Deelraming code="1" omschrijving="D">
      <Resultaatsverplichting besteksnummer="1.1"><Omschrijving>R</Omschrijving><Hoeveelheid>3</Hoeveelheid><Eenheid>m</Eenheid><Prijs>volgt</Prijs></Resultaatsverplichting>
      </Deelraming></RSX>`;
    const result = importRsx(xml);
    expect(result.items.some((i) => i.code === '1.1')).toBe(true);
    expect(mentions(result.warnings, 'volgt')).toHaveLength(1);
  });

  it('BC3', () => {
    const src = (price: string) => [
      '~V||FIEBDC-3/2004|X||ANSI|',
      '~C|PR##||Obra|0||0|',
      '~C|CAP#||Capítulo|0||0|',
      `~C|0001|m2|Partida|${price}||0|`,
      '~D|PR##|CAP#\\1\\1\\|',
      '~D|CAP#|0001\\1\\1\\|',
    ].join('\r\n');
    expect(mentions(importBc3(src('s/p')).warnings, 's/p')).toHaveLength(1);
    expect(mentions(importBc3(src('10.60')).warnings, '')).toHaveLength(0);
  });

  it('DNC', () => {
    const kk = (totaal: string): DbfRecord => ({ CODE2: '21.01', TITEL: 'Wand', HOEV1: '10', EENH: 'm2', TOT1: '0', TOT2: totaal, TOT3: '0', TOT4: '0', TOTAAL: totaal });
    expect(mentions(buildDncImport({ KK: [kk('*******')] }).warnings, '*******')).toHaveLength(1);
    expect(mentions(buildDncImport({ KK: [kk('250.00')] }).warnings, '')).toHaveLength(0);
  });

  it('inschrijfstaat', async () => {
    const rows: unknown[][] = Array.from({ length: 13 }, () => ['', '', '', '', '', '', '', '', '']);
    rows.push(['vr', '', '01', 'Hoofdstuk', '', '', '', '', '']);
    rows.push(['vr', '', '0101', 'Paragraaf', '', '', '', '', '']);
    rows.push(['vr', '', '010110', 'Post', 2, 'm2', 'V', 'zie bijlage', 'zie bijlage']);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Bijlage');
    const result = await importInschrijfstaatFile(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer);
    expect(result.items.length).toBeGreaterThan(0);
    expect(mentions(result.warnings ?? [], 'zie bijlage')).toHaveLength(1);
  });
});

describe('staartregels met een onbekend label geven een melding (knownbug 280)', () => {
  const row = (omschrijving: string | null, itemtype: number) => ({ omschrijving, itemtype });

  it('meldt elk onbekend label één keer', () => {
    const warnings = staartLabelWarnings([
      row('Totaal kolommen:', 32), row('Algemene kosten:', 1), row('Site overheads:', 1), row('Site overheads:', 1),
      row('Contingency', 2), row('Btw hoog:', 64), row('Totaal excl. btw.:', 4), row('Aanneemsom', 4), row('', 1), row(null, 2),
    ]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('Site overheads:');
    expect(warnings[1]).toContain('Contingency');
  });

  it('geeft niets bij een staart met alleen bekende labels', () => {
    expect(staartLabelWarnings([row('Uitvoeringskosten:', 1), row('Winst & risico:', 2), row('B.T.W.', 64), row('Afronding', 128)])).toEqual([]);
  });
});
