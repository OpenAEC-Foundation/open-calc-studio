import { describe, it, expect } from 'vitest';
import { isCleanIfcxPath, isIfcxPath, toIfcxPath } from '@/services/file/ownFormat';

/**
 * Opslaan (als) — .ifcx is het standaardformaat, en een geïmporteerd
 * bronbestand (.xls/.xtb/…) mag nooit in-place met OCS-JSON overschreven
 * worden (regressie: Ctrl+S schreef JSON over het originele Excel-bestand).
 */
describe('Opslaan als → standaard .ifcx', () => {
  it('vervangt de bron-extensie door .ifcx, map en naam blijven', () => {
    expect(toIfcxPath('C:\\Projecten\\begroting Ed\\c_gww_Nieuwe begroting.xls', null))
      .toBe('C:\\Projecten\\begroting Ed\\c_gww_Nieuwe begroting.ifcx');
    expect(toIfcxPath('/data/project.xtb', null)).toBe('/data/project.ifcx');
    expect(toIfcxPath('C:\\a\\b.ifcCalc', null)).toBe('C:\\a\\b.ifcx');
  });

  it('valt zonder pad terug op de documentnaam + .ifcx', () => {
    expect(toIfcxPath(null, 'Nieuwbouw fase 2')).toBe('Nieuwbouw fase 2.ifcx');
    expect(toIfcxPath(null, 'import.xls')).toBe('import.ifcx');
    expect(toIfcxPath(null, null)).toBe('begroting.ifcx');
    expect(toIfcxPath(undefined, '')).toBe('begroting.ifcx');
  });

  it('mappen met punten in de naam breken het pad niet', () => {
    expect(toIfcxPath('C:\\v1.2\\raming', null)).toBe('C:\\v1.2\\raming.ifcx');
  });

  it('alleen native formaten mogen in-place opgeslagen worden', () => {
    expect(isIfcxPath('C:\\a\\b.ifcx')).toBe(true);
    expect(isIfcxPath('C:\\a\\b.ifcCalc')).toBe(false);
    expect(isIfcxPath('C:\\a\\b.IFCX')).toBe(true);
    expect(isIfcxPath('C:\\a\\b.ocs')).toBe(false);
    expect(isIfcxPath('C:\\a\\b.json')).toBe(false);
    // Bronformaten: nooit overschrijven
    expect(isIfcxPath('C:\\a\\b.xls')).toBe(false);
    expect(isIfcxPath('C:\\a\\b.xlsx')).toBe(false);
    expect(isIfcxPath('C:\\a\\b.xtb')).toBe(false);
    expect(isIfcxPath('C:\\a\\b.calc')).toBe(false);
    expect(isIfcxPath('C:\\a\\b.dnc')).toBe(false);
    expect(isIfcxPath('C:\\a\\b.rsx')).toBe(false);
  });

  it.each([
    ['a.ifcCalc.ifcCalc', 'a.ifcx'], ['a.IFCCALC', 'a.ifcx'], ['a.ifcCalc.ifcx', 'a.ifcx'], ['a.OCS.ifcx', 'a.ifcx'], ['a.ifcx.ifcx', 'a.ifcx'], ['Raming v1.2.ocs', 'Raming v1.2.ifcx'],
  ])('een dubbele extensie of andere hoofdletters: %s wordt %s', (from, to) => {
    expect(toIfcxPath(`C:\\v1.2\\${from}`)).toBe(`C:\\v1.2\\${to}`);
    expect(toIfcxPath(null, from)).toBe(to);
    expect(isCleanIfcxPath(from)).toBe(false);
    expect(isCleanIfcxPath(to)).toBe(true);
  });
});
