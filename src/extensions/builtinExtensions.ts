/**
 * Built-in extensions that ship with Open Calc Studio.
 * These wrap existing importers as extensions so they appear
 * in the Extension Manager and can be enabled/disabled.
 */
import type { InstalledExtension, ExtensionManifest } from './types';
import { useAppStore } from '../state/appStore';
import { ASSISTANT_EXTENSION_ID } from './extensionLoader';
import { runImportWorker } from '../services/importers/importWorkerClient';
import type { ImportResult } from '../services/importers/types';
import { importRsx } from '../services/importers/rsxImporter';
// WpCalc importer is lazy-loaded because mdb-reader needs Buffer polyfill
// import { importWpCalcFile } from '../services/importers/wpcalcImporter';
import { effectiveTarieven, recalculateItems } from '../services/calculation/calculator';
import type { TabularData } from '../services/importers/genericTabularImporter';

/**
 * Open een Excel-bestand dat geen BasCalc-bestand is als gewone tabel (#40):
 * de gebruiker controleert de (vooraf geraden) kolommen in het koppelvenster.
 * Zonder bruikbare kolommen blijft de oorspronkelijke BasCalc-fout staan.
 */
async function importSpreadsheetTable(file: File, originalError: unknown): Promise<ImportResult> {
  let table: TabularData;
  try {
    table = await runImportWorker<TabularData>('tabular', await file.arrayBuffer(), file.name);
  } catch {
    throw originalError; // ook als tabel onleesbaar: toon de oorspronkelijke fout
  }
  if (table.headers.every((h) => !h)) throw originalError;
  const { buildFromMapping } = await import('../services/importers/genericTabularImporter');
  const { askTableMapping, ImportCancelledError } = await import('../components/backstage/askColumnMapping');
  const chosen = await askTableMapping(table, { chooseSheet: true });
  if (!chosen) throw new ImportCancelledError();
  // De kolomdialoog heeft de formule-uitkomsten al getoond (#88).
  const result = buildFromMapping(chosen.table, chosen.mapping, { formulaValuesReviewed: true });
  return { ...result, items: recalculateItems(result.items, undefined, result.schedule?.priceRounding, result.schedule?.measurementDecimals) };
}


const bc3Manifest: ExtensionManifest = {
  id: 'builtin-bc3-importer',
  name: 'FIEBDC-3 Importer',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Importeer Spaanse FIEBDC-3-begrotingen en prijzenboeken (.bc3): hoofdstukken, partida’s met metingen en decomposities met arbeid/materieel/materiaal.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events'],
  tags: ['bc3', 'fiebdc', 'spanje', 'import'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>',
};

const onlvManifest: ExtensionManifest = {
  id: 'builtin-onlv-importer',
  name: 'ÖNORM A 2063 Importer',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Importeer Oostenrijkse ÖNORM A 2063-bestanden: Leistungsverzeichnisse (.onlv) met Leistungsgruppen, posities, hoeveelheden en Lohn/Sonstiges-prijzen, en Leistungsbücher (.onlb) als catalogus van standaardteksten.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events'],
  tags: ['onlv', 'onlb', 'önorm', 'a2063', 'oostenrijk', 'import'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#b91c1c" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 12h8M8 15h8M8 18h5"/></svg>',
};

// ── BasCalc Importer ──

const bascalcManifest: ExtensionManifest = {
  id: 'builtin-bascalc-importer',
  name: 'BasCalc Importer',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Importeer begrotingen uit BasCalc/BasData Excel-bestanden (.xls, .xlsx). Ondersteunt kostprijsblad, staartkosten en bedrijfsgegevens.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events'],
  tags: ['bascalc', 'basdata', 'excel', 'xls', 'import'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2d8a4e" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h3M8 17h3M13 13h3M13 17h3"/></svg>',
};

const wpcalcManifest: ExtensionManifest = {
  id: 'builtin-wpcalc-importer',
  name: 'WpCalc Importer',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Importeer begrotingen uit WpCalc (.calc) bestanden. Leest hoofdstukken, posten, staartkosten en tariefgroepen uit de Access-database.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events'],
  tags: ['wpcalc', 'calc', 'access', 'mdb', 'import', 'bouw'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>',
};

const inschrijfstaatManifest: ExtensionManifest = {
  id: 'builtin-inschrijfstaat-importer',
  name: 'Inschrijfstaat Importer',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Importeer inschrijfstaten uit RAW Excel-bestanden (.xls, .xlsx). Leest besteksposten, hoeveelheden en prijzen.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events'],
  tags: ['inschrijfstaat', 'raw', 'excel', 'xls', 'import'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>',
};

const wpcalcExporterManifest: ExtensionManifest = {
  id: 'builtin-wpcalc-exporter',
  name: 'WpCalc Exporter',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Exporteer begrotingen naar WpCalc (.calc) Access-bestanden. Schrijft hoofdstukken, posten, staartkosten en tariefgroepen.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events', 'filesystem'],
  tags: ['wpcalc', 'calc', 'access', 'mdb', 'export', 'bouw'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><polyline points="17 8 12 3 7 8" stroke="#f59e0b" stroke-width="1.5"/></svg>',
};

const xtbManifest: ExtensionManifest = {
  id: 'builtin-xtb-importer',
  name: 'IBIS-TRAD Importer',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Importeer begrotingen uit IBIS-TRAD (.xtb) SQLite-bestanden. Leest hoofdstukken, posten, kostenposten, middelen (arbeid/materiaal/materieel/onderaanneming) en uurloon-codes.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events'],
  tags: ['ibis', 'ibis-trad', 'xtb', 'sqlite', 'import', 'bouw'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><ellipse cx="12" cy="14" rx="4" ry="2"/><path d="M8 14v3a4 2 0 008 0v-3"/></svg>',
};

const dncManifest: ExtensionManifest = {
  id: 'builtin-dnc-importer',
  name: 'DNC Importer',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Importeer STABU-directiebegrotingen uit .dnc-bestanden (7z-archief met dBASE-tabellen). Leest hoofdstukken, posten en middelen (arbeid/materiaal/onderaanneming), uurtarief, staartpercentages en kengetallen.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events'],
  tags: ['dnc', 'stabu', 'directiebegroting', 'dbase', '7z', 'import', 'bouw'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0891b2" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>',
};

const rsxManifest: ExtensionManifest = {
  id: 'builtin-rsx-importer',
  name: 'RAW Bestek Importer',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'Importeer RAW bestekken uit .rsx bestanden. Converteert besteksposten, hoofdstukken en hoeveelheden naar Open Calc Studio formaat.',
  category: 'Import/Export',
  main: 'builtin',
  permissions: ['commands', 'events'],
  tags: ['raw', 'bestek', 'rsx', 'import', 'gww'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" stroke-width="1.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M9 15l2 2 4-4"/></svg>',
};

// ── Prompt & Estimate ──

const assistantManifest: ExtensionManifest = {
  id: ASSISTANT_EXTENSION_ID,
  name: 'Prompt & Estimate',
  version: __APP_VERSION__,
  minAppVersion: __APP_VERSION__,
  author: 'Open Calc Studio',
  description: 'An assistant beside your estimate. It answers questions and proposes lines that you check first. In the desktop app you can connect an AI model of your own.',
  category: 'Utility',
  main: 'builtin',
  permissions: [],
  tags: ['ai', 'assistant', 'prompt', 'chat', 'claude', 'openai', 'ollama'],
  icon: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 4h16v12H9l-5 4zM8 8h8M8 12h5"/></svg>',
};

/** The switch of Prompt & Estimate follows the setting; call it once the settings are loaded. */
export function syncAssistantExtension(): void {
  const store = useAppStore.getState();
  store.setExtensionStatus(ASSISTANT_EXTENSION_ID, store.settings.assistantEnabled ? 'enabled' : 'disabled');
}

/**
 * Register built-in extensions on first startup.
 * Unlike user extensions (stored in IndexedDB), these are always available
 * and are registered directly in the Zustand store.
 */
export function registerBuiltinExtensions(): void {
  const store = useAppStore.getState();

  store.registerExtension({ id: ASSISTANT_EXTENSION_ID, manifest: assistantManifest, status: store.settings.assistantEnabled ? 'enabled' : 'disabled' });

  // BasCalc Importer
  const bascalcExt: InstalledExtension = {
    id: 'builtin-bascalc-importer',
    manifest: bascalcManifest,
    status: 'enabled',
  };
  store.registerExtension(bascalcExt);
  store.addExtensionImporter({
    extensionId: 'builtin-bascalc-importer',
    id: 'bascalc-import',
    name: 'BasCalc / BasData (.xls)',
    description: 'Importeer begrotingen uit BasCalc/BasData Excel-bestanden',
    fileExtensions: ['.xls', '.xlsx'],
    icon: bascalcManifest.icon,
    handler: async (file: File) => {
      if (file.size > 64 * 1024 * 1024) throw Error('Spreadsheet exceeds 64 MiB.');
      let result: ImportResult;
      try {
        result = await runImportWorker<ImportResult>('bascalc', await file.arrayBuffer(), file.name);
      } catch (bascalcError) {
        // Alleen als het geen BasCalc-bestand is: probeer het als gewone tabel (#40).
        // Een echt BasCalc-bestand dat misgaat, toont de echte fout.
        if (!(bascalcError instanceof Error) || bascalcError.name !== 'NotBasCalcError') throw bascalcError;
        // Gewone Error, zodat een eventuele melding niet "NotBasCalcError: …" toont.
        return importSpreadsheetTable(file, Error(bascalcError.message));
      }
      return {
        schedule: result.schedule,
        items: recalculateItems(result.items, undefined, result.schedule?.priceRounding, result.schedule?.measurementDecimals),
        companyInfo: result.companyInfo,
        format: 'bascalc',
      };
    },
  });

  // WpCalc Importer
  const wpcalcExt: InstalledExtension = {
    id: 'builtin-wpcalc-importer',
    manifest: wpcalcManifest,
    status: 'enabled',
  };
  store.registerExtension(wpcalcExt);
  store.addExtensionImporter({
    extensionId: 'builtin-wpcalc-importer',
    id: 'wpcalc-import',
    name: 'WpCalc (.calc)',
    description: 'Importeer begrotingen uit WpCalc Access-bestanden',
    fileExtensions: ['.calc', '.mdb'],
    icon: wpcalcManifest.icon,
    handler: async (file: File) => {
      const { importWpCalcFile } = await import('../services/importers/wpcalcImporter');
      const buffer = await file.arrayBuffer();
      const result = importWpCalcFile(buffer);
      return {
        schedule: result.schedule,
        items: recalculateItems(result.items, undefined, result.schedule?.priceRounding, result.schedule?.measurementDecimals),
        companyInfo: result.companyInfo,
        warnings: result.warnings,
        format: 'wpcalc',
      };
    },
  });

  // RSX Importer
  const rsxExt: InstalledExtension = {
    id: 'builtin-rsx-importer',
    manifest: rsxManifest,
    status: 'enabled',
  };
  store.registerExtension(rsxExt);
  store.addExtensionImporter({
    extensionId: 'builtin-rsx-importer',
    id: 'rsx-import',
    name: 'RAW Bestek (.rsx)',
    description: 'Importeer RAW bestekken uit .rsx bestanden',
    fileExtensions: ['.rsx'],
    icon: rsxManifest.icon,
    handler: async (file: File) => {
      const text = await file.text();
      const result = importRsx(text);
      return {
        schedule: result.schedule,
        items: recalculateItems(result.items, undefined, result.schedule?.priceRounding, result.schedule?.measurementDecimals),
        companyInfo: result.companyInfo,
        warnings: result.warnings,
        format: result.format,
      };
    },
  });

  // Inschrijfstaat Importer
  const inschrijfstaatExt: InstalledExtension = {
    id: 'builtin-inschrijfstaat-importer',
    manifest: inschrijfstaatManifest,
    status: 'enabled',
  };
  store.registerExtension(inschrijfstaatExt);
  store.addExtensionImporter({
    extensionId: 'builtin-inschrijfstaat-importer',
    id: 'inschrijfstaat-import',
    name: 'Inschrijfstaat (.xls)',
    description: 'Importeer inschrijfstaten uit RAW Excel-bestanden',
    fileExtensions: ['.xls', '.xlsx'],
    icon: inschrijfstaatManifest.icon,
    handler: async (file: File) => {
      if (file.size > 64 * 1024 * 1024) throw Error('Spreadsheet exceeds 64 MiB.');
      const buffer = await file.arrayBuffer();
      const result = await runImportWorker<ImportResult>('inschrijfstaat', buffer, file.name);
      return {
        schedule: result.schedule,
        items: recalculateItems(result.items, undefined, result.schedule?.priceRounding, result.schedule?.measurementDecimals),
        companyInfo: result.companyInfo,
        warnings: result.warnings,
        format: 'inschrijfstaat',
      };
    },
  });

  // WpCalc Exporter (informational registration — export is handled in Backstage)
  const wpcalcExporterExt: InstalledExtension = {
    id: 'builtin-wpcalc-exporter',
    manifest: wpcalcExporterManifest,
    status: 'enabled',
  };
  store.registerExtension(wpcalcExporterExt);

  // DNC (STABU-directiebegroting) Importer
  const dncExt: InstalledExtension = {
    id: 'builtin-dnc-importer',
    manifest: dncManifest,
    status: 'enabled',
  };
  store.registerExtension(dncExt);
  store.addExtensionImporter({
    extensionId: 'builtin-dnc-importer',
    id: 'dnc-import',
    name: 'STABU-directiebegroting (.dnc)',
    description: 'Importeer STABU-directiebegrotingen uit .dnc-bestanden',
    fileExtensions: ['.dnc'],
    icon: dncManifest.icon,
    handler: async (file: File) => {
      const { importDncFile } = await import('../services/importers/dncImporter');
      const buffer = await file.arrayBuffer();
      const result = await importDncFile(buffer, file.name);
      // Een .dnc is een STABU-directiebegroting → toon meteen het bijpassende
      // directiebegroting-rapport in plaats van het standaard (Bouw 1) rapport.
      useAppStore.getState().setReportView('directie');
      return {
        schedule: result.schedule,
        items: recalculateItems(result.items, effectiveTarieven(result.schedule), result.schedule?.priceRounding, result.schedule?.measurementDecimals),
        warnings: result.warnings,
        format: 'dnc',
      };
    },
  });

  // IBIS-TRAD .xtb Importer
  const xtbExt: InstalledExtension = {
    id: 'builtin-xtb-importer',
    manifest: xtbManifest,
    status: 'enabled',
  };
  store.registerExtension(xtbExt);
  store.addExtensionImporter({
    extensionId: 'builtin-xtb-importer',
    id: 'xtb-import',
    name: 'IBIS-TRAD (.xtb)',
    description: 'Importeer IBIS-TRAD begrotingen uit .xtb SQLite-bestanden',
    fileExtensions: ['.xtb'],
    icon: xtbManifest.icon,
    handler: async (file: File) => {
      const { importXtbFile } = await import('../services/importers/xtbImporter');
      const buffer = await file.arrayBuffer();
      const result = await importXtbFile(buffer);
      return {
        schedule: result.schedule,
        items: recalculateItems(result.items, undefined, result.schedule?.priceRounding, result.schedule?.measurementDecimals),
        warnings: result.warnings,
        format: 'xtb',
      };
    },
  });

  // FIEBDC-3 (.bc3) Importer
  const bc3Ext: InstalledExtension = {
    id: 'builtin-bc3-importer',
    manifest: bc3Manifest,
    status: 'enabled',
  };
  store.registerExtension(bc3Ext);
  store.addExtensionImporter({
    extensionId: 'builtin-bc3-importer',
    id: 'bc3-import',
    name: 'FIEBDC-3 (.bc3)',
    description: 'Importeer Spaanse FIEBDC-3-begrotingen (.bc3)',
    fileExtensions: ['.bc3'],
    icon: bc3Manifest.icon,
    handler: async (file: File) => {
      const { importBc3File } = await import('../services/importers/bc3Importer');
      const buffer = await file.arrayBuffer();
      const result = importBc3File(buffer);
      return {
        schedule: result.schedule,
        items: recalculateItems(result.items, undefined, result.schedule?.priceRounding, result.schedule?.measurementDecimals),
        // Meldingen (o.a. "geen prijzen") + vertaalbare codes naar de UI.
        warnings: result.warnings,
        warningCodes: result.warningCodes,
        format: result.format,
        // Bedragen uit het bestand voor het controlevenster vóór de import (#161).
        bc3Review: result.bc3Review,
      };
    },
  });

  // ÖNORM A 2063 (.onlv / .onlb) Importer
  const onlvExt: InstalledExtension = {
    id: 'builtin-onlv-importer',
    manifest: onlvManifest,
    status: 'enabled',
  };
  store.registerExtension(onlvExt);
  store.addExtensionImporter({
    extensionId: 'builtin-onlv-importer',
    id: 'onlv-import',
    name: 'ÖNORM A 2063 (.onlv, .onlb)',
    description: 'Importeer Oostenrijkse Leistungsverzeichnisse (.onlv) en Leistungsbücher (.onlb)',
    fileExtensions: ['.onlv', '.onlb'],
    icon: onlvManifest.icon,
    handler: async (file: File) => {
      const { importOnlvFile } = await import('../services/importers/onlvImporter');
      // Als bytes lezen: UTF-8 met of zonder BOM (en UTF-16 met BOM).
      const result = importOnlvFile(await file.arrayBuffer());
      return {
        schedule: result.schedule,
        items: recalculateItems(result.items, undefined, result.schedule?.priceRounding, result.schedule?.measurementDecimals),
        warnings: result.warnings,
        warningCodes: result.warningCodes,
        format: result.format,
      };
    },
  });
}
