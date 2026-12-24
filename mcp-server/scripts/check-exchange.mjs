import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const tmp = await mkdtemp(join(tmpdir(), 'ocs-exchange-'));
const args = process.argv.includes('--bundled') ? ['dist/ocs-mcp.mjs'] : ['--import', 'tsx', 'src/index.ts'];
const transport = new StdioClientTransport({ command: process.execPath, args, cwd, stderr: 'pipe', env: { ...process.env, OCS_DISABLE_BRIDGE: '1' } });
const client = new Client({ name: 'exchange-parity', version: '1.0.0' });
async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, JSON.stringify(result));
  return JSON.parse(result.content[0].text);
}
try {
  await client.connect(transport);
  const capabilities = await call('get_capabilities');
  assert.ok(capabilities.importFiles.includes('.x83'));
  assert.ok(capabilities.exportFiles.includes('.bc3'));
  const sample = await readFile(new URL('../../public/data/voorbeeld.ifcCalc', import.meta.url));
  const nativePath = join(tmp, 'sample.ocs');
  await writeFile(nativePath, sample);
  const source = await call('open_budget', { filePath: nativePath });
  assert.ok(source.itemCount > 0);
  for (const [format, extension] of [['bc3', 'bc3'], ['onlv', 'onlv'], ['cuf', 'cuf']]) {
    const outputPath = join(tmp, `sample.${extension}`);
    const exported = await call('export_exchange_file', { format, outputPath });
    assert.ok(exported.byteCount > 100, format);
    const imported = await call('open_budget', { filePath: outputPath });
    assert.ok(imported.itemCount > 0, format);
    console.log(`${format}: ${imported.itemCount} imported items`);
  }
  const x83Path = join(tmp, 'tender.x83');
  await writeFile(x83Path, `<?xml version="1.0"?><GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"><PrjInfo><NamePrj>Bridge</NamePrj><Cur>EUR</Cur></PrjInfo><Award><DP>83</DP><BoQ><BoQBody><BoQCtgy RNoPart="01"><LblTx>Concrete</LblTx><BoQBody><Itemlist><Item RNoPart="0010"><Qty>12.5</Qty><QU>m3</QU><Description><CompleteText><OutlineText><OutlTxt><TextOutlTxt><p>Concrete C30</p></TextOutlTxt></OutlTxt></OutlineText></CompleteText></Description></Item></Itemlist></BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>`);
  const gaeb = await call('open_budget', { filePath: x83Path });
  // Chapter and item, plus the markup rows of a new estimate (at 0 %, #197).
  assert.equal((await call('get_items')).items.filter(i => !i.rowType.startsWith('staart_')).length, 2);
  assert.ok(gaeb.itemCount > 2);
  assert.equal((await call('get_items')).items.find(i => i.rowType === 'begrotingspost').quantity, 12.5);
  const x84Path = join(tmp, 'offer.x84');
  await writeFile(x84Path, `<?xml version="1.0"?><GAEB><Award><DP>84</DP><BoQ><BoQBody><BoQCtgy RNoPart="01"><BoQBody><Itemlist><Item RNoPart="0010"><UP>145.50</UP></Item></Itemlist></BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>`);
  const priced = await call('apply_gaeb_x84', { filePath: x84Path });
  assert.equal(priced.pricedCount, 1);
  assert.equal((await call('get_items')).items.find(i => i.rowType === 'begrotingspost').total, 1818.75);
  const bid = await call('export_gaeb_x84', { outputPath: join(tmp, 'bid.x84'), bidder: { name: 'Bau GmbH', street: 'Hauptstr. 1', postalCode: '70327', city: 'Stuttgart' } });
  assert.equal(bid.total, 1818.75);
  assert.match(await readFile(join(tmp, 'bid.x84'), 'utf8'), /<DP>84<\/DP>[\s\S]*<UP>145\.500<\/UP>/);
  const unsafeSave = await client.callTool({ name: 'save_budget', arguments: {} });
  assert.equal(unsafeSave.isError, true, 'imported GAEB must not be overwritten by native JSON');
  assert.match(await readFile(x83Path, 'utf8'), /^<\?xml/);
  await call('save_budget', { filePath: join(tmp, 'tender.ifcCalc') });
  console.log('gaeb: chapter and quantity imported');
  const ifcxPath = join(tmp, 'shared.ifcx');
  const shared = JSON.stringify({ data: [
    { path: '/estimates/p', attributes: {
      'openaec::cost::estimateItem': { quantity: '/quantities/p', currency: 'EUR', rate: 125, total: 250, unit: 'EUR/m³' },
      'openaec::links': [{ relation: 'costs', target: '/elements/a' }, { relation: 'costs', target: '/elements/b' }],
    } },
    { path: '/quantities/p', attributes: { 'openaec::quantity': { value: 2, unit: 'm³' } } },
  ] });
  await writeFile(ifcxPath, shared);
  const ifcx = await call('open_budget', { filePath: ifcxPath });
  // One item, plus markups at 0 %, tax and rounding: the file has none (completeTail). Without tax the total is that of the file.
  const ifcxRows = (await call('get_items')).items;
  assert.equal(ifcxRows.filter(i => !i.rowType.startsWith('staart_')).length, 1);
  assert.ok(ifcx.itemCount > 1);
  assert.equal(ifcxRows.find(i => i.rowType === 'begrotingspost').total, 250);
  const { breakdown } = await call('get_staart');
  assert.equal(breakdown.aanneemsomAfgerond - breakdown.btwAmount, 250);
  const importedItem = (await call('get_items')).items[0];
  assert.equal(importedItem.id, '/estimates/p');
  assert.equal(importedItem.unit, 'm³');
  // Saving in place is allowed since #235, as long as the file of the other tool loses nothing.
  await call('save_budget');
  assert.equal(await readFile(ifcxPath, 'utf8'), shared, 'saving without a change must not change a byte');
  await call('add_chapter', { description: 'Added in Calc' });
  await call('save_budget');
  const extendedShared = JSON.parse(await readFile(ifcxPath, 'utf8'));
  for (const { path, attributes } of JSON.parse(shared).data) {
    // What Calc adds to a node is fine; what was there stays.
    const now = extendedShared.data.find((node) => node.path === path)?.attributes;
    assert.deepEqual(Object.fromEntries(Object.keys(attributes).map((key) => [key, now?.[key]])), attributes, `${path} must stay as it was`);
  }
  await call('open_budget', { filePath: ifcxPath });
  assert.ok((await call('get_items')).items.some((i) => i.description === 'Added in Calc'));
  // The complete budget as IFCX: written, reopened with the same total, and saved in place.
  const before = await call('open_budget', { filePath: nativePath });
  const fullIfcx = join(tmp, 'full.ifcx');
  await call('save_budget', { filePath: fullIfcx });
  assert.equal(JSON.parse(await readFile(fullIfcx, 'utf8')).header.ifcxVersion, 'ifcx_alpha');
  const reopened = await call('open_budget', { filePath: fullIfcx });
  assert.deepEqual([reopened.itemCount, reopened.grandTotal], [before.itemCount, before.grandTotal]);
  await call('save_budget');
  // A node from another tool stays, without and with a change in Calc.
  const extended = JSON.parse(await readFile(fullIfcx, 'utf8'));
  extended.data.push({ path: 'wall', attributes: { 'openaec::label': 'Wall' } });
  const foreign = JSON.stringify(extended);
  await writeFile(fullIfcx, foreign);
  await call('open_budget', { filePath: fullIfcx });
  await call('save_budget');
  assert.equal(await readFile(fullIfcx, 'utf8'), foreign, 'saving without a change must not change a byte');
  await call('add_chapter', { description: 'Added in Calc' });
  await call('save_budget');
  assert.deepEqual(JSON.parse(await readFile(fullIfcx, 'utf8')).data.find((node) => node.path === 'wall'), extended.data.at(-1), 'additions of another tool must stay');
  console.log('full ifcx: save, reopen, save in place and foreign additions verified');
  console.log('shared ifcx: identities, amounts and source-file protection verified');

  // #88: import_excel_csv uses the app importer, so a formula never calculated
  // in Excel is reported with its address instead of silently becoming 0.
  const openpyxl = fileURLToPath(new URL('../../src/test/fixtures/imports/issue88-openpyxl-formula-without-result.xlsx', import.meta.url));
  const inspected = await call('import_excel_csv', { filePath: openpyxl, dryRun: true });
  assert.ok(inspected.cells.unusableCells > 0, JSON.stringify(inspected.cells));
  const excel = await call('import_excel_csv', { filePath: openpyxl, replace: true });
  assert.equal(excel.cellDiagnostics.unusableCells, inspected.cells.unusableCells);
  assert.ok(excel.cellDiagnostics.cells.some((c) => c.address === 'Begroting!C3' && c.kind === 'noCachedValue'), JSON.stringify(excel.cellDiagnostics));
  assert.ok(excel.warnings.some((w) => w.includes('Begroting!C3')), JSON.stringify(excel.warnings));
  const csv = await call('import_excel_csv', { csvContent: 'Omschrijving;Hoeveelheid;Prijs\nBeton;2;10', replace: true });
  assert.equal(csv.importedCount, 1);
  assert.equal(csv.cellDiagnostics, undefined);
  console.log('import_excel_csv: formula without a stored result reported');
} finally {
  await client.close();
  await rm(tmp, { recursive: true, force: true });
}
