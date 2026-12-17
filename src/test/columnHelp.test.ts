import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getColumnsForView } from '@/components/grid/gridConstants';
import { columnHelpTarget, findHelpTarget } from '@/help/columnHelp';

// Rechtsklik op een kolomkop → "Uitleg over kolom …" springt naar het kopje
// (## telt vanaf 0) en de tabelrij van die kolom op de hulppagina.
const headings = (lang: string, topic: string) =>
  readFileSync(resolve(__dirname, `../help/topics/${lang}/${topic}.md`), 'utf8')
    .split('\n').filter((l) => /^##\s/.test(l)).map((l) => l.replace(/^##\s+/, '').trim());

describe('uitleg over een kolom', () => {
  it('NL en EN hebben dezelfde kopjes, zodat het kopjesnummer in beide klopt', () => {
    for (const topic of ['columns', 'columns-ui2']) {
      expect(headings('en', topic).length).toBe(headings('nl', topic).length);
    }
    expect(headings('nl', 'columns')).toEqual(['Rekenregel en post', 'Kolommen in elke weergave', 'UI-1', 'Simple']);
    expect(headings('nl', 'columns-ui2')[3]).toBe('Uren');
  });

  it('elke kolom van UI-1, UI-2 en Simple wijst naar een bestaand kopje', () => {
    for (const view of ['st', 'wpcalc', 'simple']) {
      for (const col of getColumnsForView(view as 'st')) {
        const target = columnHelpTarget(col.key, view);
        expect(headings('nl', target.topicId)[target.section], `${view}:${col.key}`).toBeDefined();
      }
    }
  });

  it('kiest het kopje dat de kolom uitlegt', () => {
    expect(columnHelpTarget('uren', 'wpcalc')).toEqual({ topicId: 'columns-ui2', section: 3 });
    expect(columnHelpTarget('arbeidTotal', 'wpcalc')).toEqual({ topicId: 'columns-ui2', section: 1 });
    expect(columnHelpTarget('unit', 'wpcalc')).toEqual({ topicId: 'columns', section: 1 });
    expect(columnHelpTarget('productienorm', 'st')).toEqual({ topicId: 'columns', section: 2 });
    expect(columnHelpTarget('normUnitPrice', 'simple')).toEqual({ topicId: 'columns', section: 3 });
  });

  it('vindt de rij met de kolomnaam onder het kopje, anders het kopje zelf', () => {
    const article = document.createElement('div');
    article.innerHTML = `
      <h3>Kolommen in elke weergave</h3><table><tr><td><strong>Eenheid</strong></td><td>m²</td></tr></table>
      <h3>UI-1</h3><table><tr><td><strong>Prod.norm</strong></td><td>…</td></tr><tr><td><strong>Eenheid</strong></td></tr></table>`;
    const first = findHelpTarget(article, 0, 'Eenheid');
    expect(first?.tagName).toBe('TR');
    expect(first?.textContent).toContain('m²');
    expect(findHelpTarget(article, 1, 'Prod. norm')?.tagName).toBe('TR');
    expect(findHelpTarget(article, 1, 'Bestaat niet')?.textContent).toBe('UI-1');
  });
});
