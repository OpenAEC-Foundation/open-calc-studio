import { describe, it, expect } from 'vitest';
import { toIfcCalcPath, isNativeSavePath, toSavePath } from '@/services/file/desktopFiles';

/**
 * Opslaan (als) — .ifcCalc is het standaardformaat, en een geïmporteerd
 * bronbestand (.xls/.xtb/…) mag nooit in-place met OCS-JSON overschreven
 * worden (regressie: Ctrl+S schreef JSON over het originele Excel-bestand).
 */
describe('Opslaan als → standaard .ifcCalc', () => {
  it('vervangt de bron-extensie door .ifcCalc, map en naam blijven', () => {
    expect(toIfcCalcPath('C:\\Projecten\\begroting Ed\\c_gww_Nieuwe begroting.xls', null))
      .toBe('C:\\Projecten\\begroting Ed\\c_gww_Nieuwe begroting.ifcCalc');
    expect(toIfcCalcPath('/data/project.xtb', null)).toBe('/data/project.ifcCalc');
    expect(toIfcCalcPath('C:\\a\\b.ifcCalc', null)).toBe('C:\\a\\b.ifcCalc');
  });

  it('valt zonder pad terug op de documentnaam + .ifcCalc', () => {
    expect(toIfcCalcPath(null, 'Nieuwbouw fase 2')).toBe('Nieuwbouw fase 2.ifcCalc');
    expect(toIfcCalcPath(null, 'import.xls')).toBe('import.ifcCalc');
    expect(toIfcCalcPath(null, null)).toBe('begroting.ifcCalc');
    expect(toIfcCalcPath(undefined, '')).toBe('begroting.ifcCalc');
  });

  it('stelt .ifcx voor bij een nieuwe begroting, en houdt het formaat van een bestaande (#235)', () => {
    const propose = (filePath: string | null, openedAsIfcx?: boolean) => toSavePath({ filePath, fileName: 'Woning', openedAsIfcx });
    expect(propose(null)).toBe('Woning.ifcx');
    expect(propose('C:\\a\\bron.xls')).toBe('C:\\a\\bron.ifcx');
    expect(propose('C:\\a\\b.ifcx')).toBe('C:\\a\\b.ifcx');
    for (const old of ['ifcCalc', 'ocs', 'json']) expect(propose(`C:\\a\\b.${old}`)).toBe('C:\\a\\b.ifcCalc');
    // In de browser is er geen pad.
    expect(propose(null, true)).toBe('Woning.ifcx');
    expect(propose(null, false)).toBe('Woning.ifcCalc');
  });

  it('mappen met punten in de naam breken het pad niet', () => {
    expect(toIfcCalcPath('C:\\v1.2\\raming', null)).toBe('C:\\v1.2\\raming.ifcCalc');
  });

  it('alleen native formaten mogen in-place opgeslagen worden', () => {
    expect(isNativeSavePath('C:\\a\\b.ifcCalc')).toBe(true);
    expect(isNativeSavePath('C:\\a\\b.IFCX')).toBe(true);
    expect(isNativeSavePath('C:\\a\\b.ocs')).toBe(true);
    expect(isNativeSavePath('C:\\a\\b.json')).toBe(true);
    // Bronformaten: nooit overschrijven
    expect(isNativeSavePath('C:\\a\\b.xls')).toBe(false);
    expect(isNativeSavePath('C:\\a\\b.xlsx')).toBe(false);
    expect(isNativeSavePath('C:\\a\\b.xtb')).toBe(false);
    expect(isNativeSavePath('C:\\a\\b.calc')).toBe(false);
    expect(isNativeSavePath('C:\\a\\b.dnc')).toBe(false);
    expect(isNativeSavePath('C:\\a\\b.rsx')).toBe(false);
  });
});
