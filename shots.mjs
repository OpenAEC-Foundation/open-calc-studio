import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('screens', { recursive: true });
const browser = await chromium.launch();
const page = await (await browser.newContext({ locale: 'nl-NL', viewport: { width: 1500, height: 900 } })).newPage();
page.on('pageerror', e => console.log('PAGEERROR', e.message));
page.on('dialog', d => { console.log('DIALOG', d.message()); void d.accept(); });
const wait = ms => page.waitForTimeout(ms);
page.setDefaultTimeout(8000);
let n = 0;
const shot = async (name, clip) => {
  await wait(700);
  const file = `screens/${String(++n).padStart(2, '0')}-${name}`;
  await page.screenshot({ path: `${file}.png`, ...(clip ? { clip } : {}) });
  const text = await page.evaluate(() => document.body.innerText + '\n\n== hovertekst ==\n' + [...document.querySelectorAll('[title]')].filter(e => e.offsetParent).map(e => `${(e.innerText || e.getAttribute('aria-label') || e.tagName).slice(0, 60).replace(/\s+/g, ' ')} -> ${e.title}`).filter((v, i, a) => a.indexOf(v) === i).join('\n'));
  writeFileSync(`${file}.txt`, text);
  console.log('shot', file);
};
const step = async (name, fn) => { try { await fn(); } catch (e) { console.log('FAILED', name, String(e).slice(0, 400)); await page.screenshot({ path: `screens/fail-${name}.png` }).catch(() => {}); } };
await page.goto('http://localhost:3000/', { timeout: 180000 });
await wait(25000);
await page.reload({ timeout: 180000 });
await wait(12000);
const seed = kind => page.evaluate(async kind => {
  const { useAppStore } = await import('/src/state/appStore.ts');
  const { recalculateItems } = await import('/src/services/calculation/calculator.ts');
  const ex = await import('/src/services/execution/executionStatement.ts');
  const { paymentTermsOf } = await import('/src/services/execution/paymentTerms.ts');
  const va = await import('/src/services/execution/variations.ts');
  const { makeCostItem } = await import('/src/services/importers/core.ts');
  window.__store = useAppStore;
  const s = () => useAppStore.getState();
  s().updateSettings({ welcomeSeen: true, locale: 'nl' }); await (await import('/src/i18n/config.ts')).changeLanguage('nl');
  const post = (id, parentId, code, description, unit, quantity, price) => makeCostItem({ id, code, description, rowType: 'begrotingspost', depth: 1, parentId, unit, quantity, materialPrice: price, unitPrice: price });
  const chapter = (id, code, description) => makeCostItem({ id, code, description, rowType: 'chapter', depth: 0, parentId: null });
  const tail = (rowType, description, staartPercentage) => makeCostItem({ id: rowType, description, rowType, depth: 0, parentId: null, staartPercentage });
  const base = [chapter('h1', '21', 'Betonwerk'), post('a', 'h1', '21.10', 'Wand beton, dik 200 mm', 'm²', 100, 50), post('b', 'h1', '21.20', 'Vloer beton', 'm²', 80, 65),
    chapter('h2', '22', 'Metselwerk'), post('c', 'h2', '22.10', 'Metselwerk schoon', 'm²', 240, 92.5), post('d', 'h2', '22.20', 'Lateien', 'st', 12, 140),
    chapter('h5', '30', 'Kozijnen'), post('g', 'h5', '30.10', 'Raamkozijn hardhout', 'st', 8, 950), post('i', 'h5', '30.20', 'Buitendeur', 'st', 2, 1450)];
  const tails = [tail('staart_ak', 'Algemene kosten', 8), tail('staart_wr', 'Winst en risico', 5), tail('staart_btw', 'BTW hoog', 21)];
  const calc = (...items) => recalculateItems([...items, ...tails]);
  const before = calc(...base);
  const full = kind !== 'start';
  const now = full ? calc(...base, chapter('h3', 'MW-01', 'Dakkapel'), post('e', 'h3', '1', 'Dakkapel plaatsen', 'st', 1, 5200), chapter('h4', 'MW-03', 'Schutting'), post('f', 'h4', '1', 'Schutting plaatsen', 'm', 20, 85)) : before;
  const contract = { contractor: 'Bouwbedrijf Voorbeeld', contractNumber: 'OK-2026-14', retentionPercent: 5, advancePayment: 4000 };
  for (const d of [...s().documents]) s().removeDocument(d.id);
  s().addDocument({ id: 'doc-' + kind, filePath: null, fileName: 'Woonhuis Voorbeeldstraat', isModified: false, items: now });
  s().setSchedule({ name: 'Woonhuis Voorbeeldstraat', projectName: 'Woonhuis Voorbeeldstraat', projectNumber: '2026-042', client: 'Familie Voorbeeld', author: 'Calculator', contract: kind === 'start' ? undefined : contract });
  if (!full) return;
  const sum = paymentTermsOf(contract, before).contractSum;
  let data = { terms: [{ id: 't1', number: 1, description: 'ruwbouw', periodStart: '2026-10-01', periodEnd: '2026-10-31', quantities: {} }, { id: 't2', number: 2, description: '', periodStart: '2026-11-01', periodEnd: '2026-11-30', quantities: {} }] };
  data = ex.layContract(data, before, sum, true, '2026-10-01');
  data = ex.setTermQuantities(data, 't1', { a: 60, b: 40 });
  data = ex.lockTerm(data, 't1', now, paymentTermsOf(contract, now), '2026-11-02');
  data = ex.setTermQuantities(data, 't2', { a: 40, b: 40, c: 130, e: 0.5 });
  const rows = ex.buildExecutionStatement(now, data, 't2').rows;
  data = va.setVariations(data, [
    va.agreeOrder({ id: 'v1', number: 'MW-01', description: 'Dakkapel', chapterId: 'h3' }, '2026-11-05', rows, 1.134),
    va.agreeOrder({ id: 'v2', number: 'MW-02', description: 'Buitendeur vervalt', less: true, droppedId: 'i' }, '2026-11-06', rows, 1.134),
    { id: 'v3', number: 'MW-03', description: 'Schutting', chapterId: 'h4' },
    va.agreeOrder({ id: 'v4', number: 'MW-04', description: 'Extra schilderwerk', amount: 750 }, '2026-11-10', rows, 1.134)]);
  if (kind === 'milestones') data = { ...data, settleBy: 'milestones', milestones: [{ id: 'x', description: 'Start bouw', percent: 20 }, { id: 'y', description: 'Ruwbouw gereed', percent: 50 }, { id: 'z', description: 'Oplevering', percent: 30 }], terms: [data.terms[0], { ...data.terms[1], milestones: ['x', 'y'] }] };
  s().setSchedule({ execution: data });
}, kind);
const tab = (name) => page.evaluate(name => window.__store.getState().setActiveContentTab(name), name);
await step('start', async () => {
  await seed('start'); await tab('grid'); await page.keyboard.press('Escape'); await shot('begroting-zonder-uitvoering');
  await tab('uitvoering'); await shot('uitvoering-leeg');
  await page.getByRole('button', { name: 'Nieuwe termijn' }).first().click(); await shot('na-klik-nieuwe-termijn');
  await page.keyboard.press('Escape'); await wait(300); await shot('eerste-termijn-nog-leeg');
});
await step('invullen', async () => {
  const inputs = page.locator('.exec-table tbody tr:not(.exec-chapter) input');
  console.log('inputs', await inputs.evaluateAll(l => l.slice(0, 8).map(i => i.getAttribute('aria-label'))));
  const row = page.locator('.exec-table tbody tr', { hasText: 'Wand beton' }).first();
  const fields = row.locator('input');
  console.log('row inputs', await fields.evaluateAll(l => l.map(i => i.getAttribute('aria-label') + '|' + i.value)));
  await fields.first().fill('500'); await fields.first().press('Enter'); await shot('500-ingevuld-bij-100-begroot');
});
await step('rechtsklik', async () => {
  await page.locator('.exec-table tbody tr', { hasText: 'Buitendeur' }).first().click({ button: 'right' }); await shot('rechtermuisknop-op-post');
  await page.keyboard.press('Escape');
});
await step('meerwerk', async () => {
  const more = page.getByRole('button', { name: /meerwerk|Meerwerk/ });
  console.log('meerwerk-knoppen', await more.evaluateAll(l => l.map(b => b.innerText || b.getAttribute('aria-label'))));
  await more.first().click(); await shot('na-klik-meerwerk');
});
await step('vol', async () => {
  await seed('vol'); await tab('uitvoering'); await shot('termijn-2-met-meer-en-minderwerk');
  await page.evaluate(() => document.querySelectorAll('.exec-table-wrap').forEach(e => { e.scrollTop = 99999; })); await shot('termijn-2-naar-beneden');
  await page.getByText(/Termijn 1/).first().click(); await shot('termijn-1-vastgezet');
  await page.keyboard.press('Escape');
  await page.getByText('Alle termijnen').first().click(); await shot('alle-termijnen');
  await tab('grid'); await shot('begroting-met-meerwerk');
  await page.setViewportSize({ width: 1920, height: 1000 }); await tab('uitvoering'); await page.getByText(/Termijn 2/).first().click(); await page.keyboard.press('Escape'); await shot('termijn-2-breed-scherm');
});
await step('tekenen', async () => {
  await tab('uitvoering'); await page.getByText(/Termijn 2/).first().click(); await page.keyboard.press('Escape'); await page.locator('.exec-panel-signing').click(); await shot('contractgegevens-ondertekening');
  await page.keyboard.press('Escape');
});
await step('rapport', async () => {
  await page.evaluate(() => { window.__store.getState().setReportView('termijnstaat'); window.__store.getState().setActiveContentTab('rapport'); }); await wait(4000); await shot('rapport-termijnstaat');
  const r = page.getByText('Rapporten', { exact: true }).first(); await r.click().catch(() => {}); await shot('lint-rapporten');
});
await step('mijlpalen', async () => {
  await page.setViewportSize({ width: 1500, height: 900 }); await seed('milestones'); await tab('uitvoering'); await shot('mijlpalen');
  await page.evaluate(() => document.querySelectorAll('.exec-table-wrap').forEach(e => { e.scrollTop = 99999; })); await shot('mijlpalen-naar-beneden');
});
await step('help', async () => { await page.keyboard.press('F1'); await wait(3000); await shot('help'); });
await browser.close();
