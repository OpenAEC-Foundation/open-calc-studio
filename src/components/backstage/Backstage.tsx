import { runImportWorker } from '@/services/importers/importWorkerClient';
import { uiText } from '@/i18n/uiText';
import { importXmlBudget, exportXmlBudget } from '../../services/exchange/xmlBudget';
import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAppStore, useAppStoreFields } from "../../state/appStore";
import { useFileOperations } from "../../hooks/useFileOperations";
import { recentFileLabel } from "../../services/file/recentFiles";
import { generateIfcCostFile } from "../../services/ifc/ifcCostGenerator";
import { parseIfcCostFile } from "../../services/ifc/ifcCostParser";
import { holdsCalcProject } from "@/services/ifcx/ifcxFile";
import { IFCX_SCHEMA_VERSION } from "@/services/ifcx/schemaVersion";
import { confirmIfcxSchema } from "@/components/common/NewerSchemaDialog";
import { useRecentSchemas } from "@/hooks/useRecentSchemas";
import { openImportResult, openProjectJson } from "@/services/file/openProject";
import { importPlannerIfc, isPlannerIfc } from "../../services/importers/plannerIfcImporter";
import { importPlannerCsv, isPlannerCsv } from "../../services/importers/plannerCsvImporter";
import { effectiveTarieven, recalculateItems } from "../../services/calculation/calculator";
import { exportInschrijfstaatAsync } from "../../services/export/inschrijfstaatExporter";
import { exportWpCalcFile, wpcalcCurrencyWarning } from "../../services/export/wpcalcExporter";
import { outputCurrentReport } from "@/services/report/reportOutput";
import { variantCalculatedItems } from "@/services/grid/variantTotals";
import { isTauriEnvironment } from "../../services/file/nativeFileService";
import {
  importCuf, importTradxml, importRsx, importRsu, importZsx, importNsx, importS01, importSufx, importBmecat, importOnlv, importGaeb,
  buildFromMapping,
  type ImportResult, type TabularData, type ColumnMapping,
} from "../../services/importers";
import { decodeCsvText } from "../../services/importers/genericTabularImporter";
import { exportCuf, exportTradxml, exportRsx, exportOnlv, type ExportInput, type ExportResult } from "../../services/exporters";
import { applyGaebX84 } from '../../services/importers/gaebImporter';
import ExtensionManagerPanel from "./ExtensionManagerPanel";
import { CloudPanel } from "./CloudPanel";
import ColumnMappingDialog from "./ColumnMappingDialog";
import { openTemplates, saveAsTemplate } from "../templates/TemplatesDialog";
import { showImportWarnings } from "../common/ImportWarningsDialog";
import { confirmBc3Import } from "../common/Bc3ReviewDialog";
import { looksLikePriceList, OWN_LIBRARY_FILE_TYPES, prepareOwnLibrary, prepareOwnLibraryFromTable } from '@/services/pricing/ownLibraryImport';
import { installOwnLibrary, ownLibraryImportedMessage } from '@/services/pricing/installOwnLibrary';
import type { PreparedOwnLibrary } from '@/services/pricing/ownLibraryImport';
import { askLibraryColumnMapping, defaultListCurrency } from '@/components/library/askLibraryColumnMapping';
import { importOwnLibraryFile } from '@/components/library/importOwnLibraryFile';
import { withReadingFile } from '@/components/common/BusyIndicator';
import { isLoadFailure, loadFailureText } from '@/utils/loadFailure';
import { rememberLibraryMapping } from '@/services/pricing/libraryColumnMappings';
import { OPENAEC_ENABLED, USER_EXTENSIONS_ENABLED, allowsExternalServices } from "../../services/buildFlags";
import appIcon from '@/assets/app-icon-192.png';
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { topmostOpenDialog } from "@/help/contextTopic";
import { loadHelpPanel } from "@/help/preload";
import type { HelpRequest } from "@/help/helpNavigation";
import "./Backstage.css";
import GaebBidderDialog from "./GaebBidderDialog";
import type { GaebBidder } from "@/services/export/gaebX84Exporter";
import { sameCompanyDetails, withCompanyDefaults } from "@/services/company/companyDetails";
import { rememberCompany } from "@/services/company/rememberCompany";

// The help page and its topic texts load on first use, not at start-up.
const HelpPanel = lazy(loadHelpPanel);

/**
 * Native open dialog for an XML file, read as bytes: UTF-8, or else Windows-1252.
 * As text a list with other accents than UTF-8 would arrive garbled.
 */
const openXmlFileNative = async (filterName: string, extensions: string[]): Promise<{ path: string; content: string } | null> => {
  const { openBinaryFileNative } = await import('../../services/file/nativeFileService');
  const res = await openBinaryFileNative(filterName, extensions);
  return res && { path: res.path, content: decodeCsvText(res.data) };
};

/** After a price-library import: open the library dialog, with what was imported in it. */
const showImportedLibrary = (prepared: PreparedOwnLibrary) =>
  useAppStore.getState().openResourcePicker(null, ownLibraryImportedMessage(prepared));

const ICONS = {
  new: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M12 18v-6m-3 3h6"/></svg>',
  open: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/></svg>',
  cloud: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 116.71-9h1.79a4.5 4.5 0 110 9z"/></svg>',
  save: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V7l-4-4z"/><path d="M17 3v4a1 1 0 01-1 1H8"/><path d="M7 14h10v7H7z"/></svg>',
  import: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  export: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
  print: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
  preferences: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
  help: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  about: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
  exit: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
  extensions: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z"/></svg>',
};

function MenuItem({ icon, label, shortcut, active, disabled, onClick }: {
  icon: string; label: string; shortcut?: string; active?: boolean; disabled?: boolean; onClick: () => void;
}) {
  return (
    <button className={`backstage-item${active ? " active" : ""}`} disabled={disabled} onClick={onClick}>
      <span className="backstage-item-icon" dangerouslySetInnerHTML={{ __html: icon }} />
      <span className="backstage-item-label">{label}</span>
      {shortcut && <span className="backstage-item-shortcut">{shortcut}</span>}
    </button>
  );
}

function Divider() {
  return <div className="backstage-divider" />;
}

interface BackstageProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  /** Set to open straight on the help page (F1, a help link); a new object re-opens it. */
  helpRequest?: HelpRequest | null;
}

export default function Backstage({ open, onClose, onOpenSettings, helpRequest }: BackstageProps) {
  const { t } = useTranslation("backstage");
  const { t: tHelp } = useTranslation("help");
  const [activePanel, setActivePanel] = useState<string>("none");
  const [visible, setVisible] = useState(false);
  /** Open bidder dialog of a GAEB X84 export (#197); x83 only when the estimate has none embedded. */
  const [gaebExport, setGaebExport] = useState<{ x83?: string; initial: GaebBidder; warnings: string[] } | null>(null);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    if (open) {
      setVisible(true);
      // Double rAF to ensure the DOM has rendered before triggering the transition
      requestAnimationFrame(() => {
        requestAnimationFrame(() => setAnimating(true));
      });
    } else if (visible) {
      setAnimating(false);
      const timer = setTimeout(() => setVisible(false), 300);
      return () => clearTimeout(timer);
    }
  }, [open]);
  const { newFile, saveFile, saveFileAs, openFile, openRecentFile } = useFileOperations();
  const {
    schedule, items, companyInfo, offerte, settings,
  } = useAppStoreFields('schedule', 'items', 'companyInfo', 'offerte', 'settings');
  const hasEstimate = useAppStore((s) => !!s.activeDocumentId);
  const allExtensionImporters = useAppStore((s) => s.extensionImporters);
  const installedExtensions = useAppStore((s) => s.installedExtensions);
  // Only show importers for enabled extensions
  const extensionImporters = useMemo(
    () => allExtensionImporters.filter((imp) => {
      const ext = installedExtensions[imp.extensionId];
      return ext && ext.status === 'enabled';
    }),
    [allExtensionImporters, installedExtensions]
  );

  const actionAndClose = useCallback(
    (fn?: () => void) => { onClose(); fn?.(); },
    [onClose]
  );


  const recentSchemas = useRecentSchemas(settings.recentFiles, open && activePanel === "open");

  // Paneel-default alléén bij het open-gaan zetten. Niet samenvoegen met het
  // keydown-effect hieronder: dat heeft onClose als dependency en her-runt bij
  // elke parent-render — dan springt het actieve paneel telkens terug naar
  // "open" zodra iets in de store wijzigt (bv. het cloud-paneel dat laadt).
  useEffect(() => {
    if (!open) { setActivePanel("none"); return; }
    if (helpRequest) return; // opened for help: the effect below picks the panel
    // Default to "open" panel when backstage opens if there are recent files
    if ((settings.recentFiles?.length ?? 0) > 0) {
      setActivePanel("open");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // F1 or a help link shows the help page, also when the menu is already open.
  // Asked from inside a dialog, help opens on top of that dialog as its own
  // keyboard scope and without the rest of the File menu: starting "New" or an
  // import underneath an open dialog would pull the rug from under it.
  const overlayRef = useRef<HTMLDivElement>(null);
  const [helpOverDialog, setHelpOverDialog] = useState(false);
  useEffect(() => {
    if (!open || !helpRequest) { setHelpOverDialog(false); return; }
    setActivePanel("help");
    setHelpOverDialog(!!topmostOpenDialog());
  }, [open, helpRequest]);
  useDialogFocus(overlayRef, open && visible && helpOverDialog, onClose);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const handleImportIfc = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.ifc,.ifcx';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        // Een kapot bestand geeft een melding, geen stille fout (knownbug 68).
        try {
          const content = reader.result as string;
          // .ifcx is JSON (IfcX-alpha), .ifc is STEP — kies op extensie/inhoud.
          const isIfcx = /\.ifcx$/i.test(file.name) || content.trimStart().startsWith('{');
          if (isIfcx && !await confirmIfcxSchema(content, file.name)) return;
          // Een .ifcx opent met alles erin, niet alleen de regels.
          if (isIfcx) {
            const id = await withReadingFile(file.name, () => openProjectJson(content, file.name.replace(/\.ifcx?$/i, ''), null, (result) => showImportWarnings(result, file.name)));
            if (!holdsCalcProject(content)) useAppStore.getState().updateDocument(id, { isModified: true });
            return;
          }
          // Een .ifc met taken en zonder kostenplan is een planning (#155).
          if (isPlannerIfc(content)) {
            const planning = await withReadingFile(file.name, () => importPlannerIfc(content));
            const id = openImportResult(planning, file.name.replace(/\.ifc$/i, ''));
            useAppStore.getState().updateDocument(id, { isModified: true });
            showImportWarnings(planning, file.name);
            return;
          }
          const { schedule: s, items: i } = await withReadingFile(file.name, () => parseIfcCostFile(content));
          newFile();
          const store = useAppStore.getState();
          store.setSchedule(s);
          store.setItems(recalculateItems(i, undefined, s.priceRounding, s.measurementDecimals));
          store.updateDocument(store.activeDocumentId, {
            fileName: file.name.replace(/\.ifcx?$/i, ''),
            isModified: true,
          });
        } catch (err: any) {
          console.error('[Import IFC] failed:', err);
          alert(t('importPanel.importFailed', { error: err?.message || err }));
        }
      };
      reader.readAsText(file);
    };
    input.click();
    onClose();
  }, [newFile, onClose, t]);

  const handleExtensionImport = useCallback(async (importerId: string) => {
    const imp = extensionImporters.find((i) => i.id === importerId);
    if (!imp) return;
    onClose();

    // Helper: after handler returns data, load it into the app
    const loadImportResult = async (
      result: { schedule: any; items: any; companyInfo?: any; warnings?: string[]; warningCodes?: ImportResult['warningCodes']; format?: string; bc3Review?: ImportResult['bc3Review'] },
      fileName: string,
    ) => {
      // A FIEBDC-3 file is checked first (#161); the findings are in that window.
      if (!await confirmBc3Import(result, fileName)) return;
      // First create a new document via newFile so everything is properly initialized
      newFile();
      // Now set the imported data
      const store = useAppStore.getState();
      store.setSchedule(result.schedule);
      store.setItems(result.items);
      if (result.companyInfo) store.setCompanyInfo(result.companyInfo);
      store.updateDocument(store.activeDocumentId, {
        fileName,
        isModified: true,
      });
      if (!result.bc3Review) showImportWarnings(result, fileName);
    };

    try {
      if (isTauriEnvironment()) {
        const extensions = imp.fileExtensions.map(e => e.replace(/^\./, ''));
        const { openBinaryFileNative, openTextFileNative } = await import('../../services/file/nativeFileService');
        const isText = extensions.some(e => ['rsx', 'xml', 'txt'].includes(e));

        if (isText) {
          const res = await openTextFileNative(imp.name, extensions);
          if (!res) return;
          const file = new File([res.content], res.path.split(/[\\/]/).pop() || 'import', { type: 'text/plain' });
          const result = await withReadingFile(file.name, () => imp.handler(file));
          const name = (res.path.split(/[\\/]/).pop() || '').replace(/\.[^.]+$/, '');
          await loadImportResult(result, name);
        } else {
          const res = await openBinaryFileNative(imp.name, extensions);
          if (!res) return;
          const name = (res.path.split(/[\\/]/).pop() || '').replace(/\.[^.]+$/, '');
          const file = new File([res.data], name);
          const result = await withReadingFile(file.name, () => imp.handler(file));
          await loadImportResult(result, name);
        }
      } else {
        // Browser fallback
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = imp.fileExtensions.join(',');
        input.onchange = async (e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (!file) return;
          try {
            const result = await withReadingFile(file.name, () => imp.handler(file));
            const name = file.name.replace(/\.[^.]+$/, '');
            await loadImportResult(result, name);
          } catch (err: any) {
            if (err?.name === 'ImportCancelledError') return; // koppelvenster gesloten (#40)
            console.error(`[Import] ${imp.name} failed:`, err);
            alert(t('importPanel.importFailed', { error: err?.message || err }));
          }
        };
        input.click();
      }
    } catch (err: any) {
      if (err?.name === 'ImportCancelledError') return; // koppelvenster gesloten (#40)
      console.error(`[Import] ${imp.name} failed:`, err);
      alert(t('importPanel.importFailed', { error: err?.message || err }));
    }
  }, [extensionImporters, newFile, onClose, t]);

  /**
   * Issue #104: a supplier catalogue (BMEcat) or price list (ZSX) becomes its
   * own price library, kept on this computer and used by this estimate,
   * instead of being merged by code into the other libraries.
   */
  const importAsOwnLibrary = async (xml: string, fileName: string, result: { warnings: string[] }, format: 'bmecat' | 'zsx') => {
    const label = format === 'zsx' ? 'ZSX' : 'BMEcat';
    const prepared = prepareOwnLibrary(fileName, xml, { format, currency: defaultListCurrency() });
    if (!await installOwnLibrary(prepared)) return;
    if (result.warnings.length > 0) {
      console.warn(`[Import ${label}] waarschuwingen:`, result.warnings);
      showImportWarnings(result, fileName);
    }
    // The warnings are in the dialog above already.
    showImportedLibrary({ ...prepared, warnings: [] });
  };

  /**
   * #203: an .xml price list that is neither ZSX nor BMEcat (a supplier's own
   * article export) goes the way of Import → Price list: read as a table of
   * its repeating element, with the column dialog. When that finds no list
   * either, the user gets the message why.
   */
  const importOtherXmlPriceList = async (xml: string, fileName: string): Promise<boolean> => {
    if (!/\.xml$/i.test(fileName)) return false;
    const prepared = await importOwnLibraryFile(new File([xml], fileName, { type: 'text/xml' }));
    if (prepared) showImportedLibrary(prepared);
    return true;
  };

  const handleZsxImport = useCallback(async () => {
    onClose();
    const applyResult = async (xml: string, fileName: string) => {
      try {
        const result = await withReadingFile(fileName, () => importZsx(xml));
        if (result.resources.length === 0) {
          if (!await importOtherXmlPriceList(xml, fileName)) alert(t('importPanel.zsxNoResources', { fileName }));
          return;
        }
        await importAsOwnLibrary(xml, fileName, result, 'zsx');
      } catch (err: any) {
        console.error('[Import ZSX] failed:', err);
        alert(t('importPanel.importFailed', { error: err?.message || err }));
      }
    };

    try {
      if (isTauriEnvironment()) {
        const res = await openXmlFileNative(t('importPanel.zsxTitle'), ['zsx', 'xml']);
        if (!res) return;
        const baseName = (res.path.split(/[\\/]/).pop() || 'import');
        await applyResult(res.content, baseName);
      } else {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.zsx,.xml';
        input.onchange = async (e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (!file) return;
          const xml = decodeCsvText(await file.arrayBuffer());
          await applyResult(xml, file.name);
        };
        input.click();
      }
    } catch (err: any) {
      console.error('[Import ZSX] failed:', err);
      alert(t('importPanel.importFailed', { error: err?.message || err }));
    }
  }, [onClose, t]);

  const handleNsxImport = useCallback(async () => {
    onClose();
    const applyResult = async (xml: string, fileName: string) => {
      try {
        const result = await withReadingFile(fileName, () => importNsx(xml));
        if (result.norms.length === 0) {
          alert(t('importPanel.nsxNoNorms', { fileName }));
          return;
        }
        // NOTE: no norms slice yet — v0.7.0 follow-up will persist these into
        // the resource library. For now we log + show a status dialog.
        console.log(`[Import NSX] ${result.norms.length} normen geladen uit ${fileName}`, result);
        if (result.warnings.length > 0) {
          console.warn(`[Import NSX] ${result.warnings.length} waarschuwingen:`, result.warnings);
          showImportWarnings(result, fileName);
        }
        alert(t('importPanel.nsxImported', { count: result.norms.length }));
      } catch (err: any) {
        console.error('[Import NSX] failed:', err);
        alert(t('importPanel.importFailed', { error: err?.message || err }));
      }
    };

    try {
      if (isTauriEnvironment()) {
        const res = await openXmlFileNative(t('importPanel.nsxFilterName'), ['nsx', 'xml']);
        if (!res) return;
        const baseName = (res.path.split(/[\\/]/).pop() || 'import');
        await applyResult(res.content, baseName);
      } else {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.nsx,.xml';
        input.onchange = async (e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (!file) return;
          const xml = decodeCsvText(await file.arrayBuffer());
          await applyResult(xml, file.name);
        };
        input.click();
      }
    } catch (err: any) {
      console.error('[Import NSX] failed:', err);
      alert(t('importPanel.importFailed', { error: err?.message || err }));
    }
  }, [onClose, t]);

  // ── Generieke Excel/CSV-import met kolom-mapping ──
  const [mappingData, setMappingData] = useState<TabularData | null>(null);

  // Een ingelezen tabel openen: een CSV uit Open Planner Studio heeft een vaste
  // indeling en wordt direct een begroting (#155); al het andere gaat naar het koppelscherm.
  const openTable = useCallback((data: TabularData) => {
    if (!isPlannerCsv(data.headers)) { setMappingData(data); return; }
    const result = importPlannerCsv(data);
    const id = openImportResult(result, result.schedule.name ?? data.sourceName);
    useAppStore.getState().updateDocument(id, { isModified: true });
    showImportWarnings(result, data.sourceName);
    onClose();
  }, [onClose]);

  const handleGenericImport = useCallback(async () => {
    const extensions = ['xlsx', 'xls', 'csv'];
    try {
      if (isTauriEnvironment()) {
        const { openBinaryFileNative } = await import('../../services/file/nativeFileService');
        const res = await openBinaryFileNative('Excel/CSV', extensions);
        if (!res) return;
        const fileName = res.path.split(/[\\/]/).pop() || 'import';
        const bytes = res.data instanceof Uint8Array ? res.data : new Uint8Array(res.data);
        const data = await withReadingFile(fileName, () => runImportWorker<TabularData>('tabular', Uint8Array.from(bytes).buffer, fileName));
        if (data.headers.length === 0) { alert(t('importPanel.noColumnsFound')); return; }
        openTable(data);
      } else {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.xlsx,.xls,.csv';
        input.onchange = async (e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (!file) return;
          if (file.size > 64 * 1024 * 1024) { alert(t('importPanel.importFailed', { error: 'Spreadsheet exceeds 64 MiB.' })); return; }
          // Een kapotte xlsx of een volle importrij geeft een melding (knownbug 68).
          try {
            const data = await withReadingFile(file.name, async () => runImportWorker<TabularData>('tabular', await file.arrayBuffer(), file.name));
            if (data.headers.length === 0) { alert(t('importPanel.noColumnsFound')); return; }
            openTable(data);
          } catch (err: any) {
            console.error('[Import Excel/CSV] failed:', err);
            alert(t('importPanel.importFailed', { error: err?.message || err }));
          }
        };
        input.click();
      }
    } catch (err: any) {
      console.error('[Import Excel/CSV] failed:', err);
      alert(t('importPanel.importFailed', { error: err?.message || err }));
    }
  }, [t, openTable]);

  // A supplier price list opened as an estimate: offer the price library
  // instead, with the same table, so the user does not pick the file again.
  const priceListHint = useMemo(() => (mappingData ? looksLikePriceList(mappingData) : false), [mappingData]);
  const importMappingAsLibrary = useCallback(async () => {
    const table = mappingData;
    if (!table) return;
    setMappingData(null);
    onClose();
    try {
      const choice = await askLibraryColumnMapping(table);
      if (choice === null) return;
      const prepared = prepareOwnLibraryFromTable(table, table.sourceName, choice);
      if (!await installOwnLibrary(prepared)) return;
      rememberLibraryMapping(table.headers, choice.columnMapping);
      showImportedLibrary(prepared);
    } catch (err: any) {
      console.error('[Import price list] failed:', err);
      alert(t('importPanel.importFailed', { error: err?.message || err }));
    }
  }, [mappingData, onClose, t]);

  const handleMappingConfirm = useCallback((mapping: ColumnMapping) => {
    if (!mappingData) return;
    // De kolomdialoog heeft de formule-uitkomsten al getoond (#88).
    const result = buildFromMapping(mappingData, mapping, { formulaValuesReviewed: true });
    newFile();
    const store = useAppStore.getState();
    store.setSchedule(result.schedule);
    store.setItems(recalculateItems(result.items, undefined, result.schedule.priceRounding, result.schedule.measurementDecimals));
    store.updateDocument(store.activeDocumentId, { fileName: mappingData.sourceName, isModified: true });
    if (result.warnings.length > 0) {
      console.warn('[Import Excel/CSV] waarschuwingen:', result.warnings);
      showImportWarnings(result, mappingData.sourceName);
    }
    setMappingData(null);
    onClose();
  }, [mappingData, newFile, onClose]);

  // Import → Price library → Price list: straight to the file, like ZSX and
  // BMEcat, through the same path as the library dialog (column preview for
  // a table, then kept on this computer and switched on). Also a BC3 price
  // database (#127).
  const handleLibraryFileImport = useCallback(() => {
    onClose();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = OWN_LIBRARY_FILE_TYPES;
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const prepared = await importOwnLibraryFile(file);
        if (prepared) showImportedLibrary(prepared);
      } catch (err: any) {
        console.error('[Import price list] failed:', err);
        alert(t('importPanel.importFailed', { error: err?.message || err }));
      }
    };
    input.click();
  }, [onClose, t]);

  const handleBmecatImport = useCallback(async () => {
    onClose();
    const applyResult = async (xml: string, fileName: string) => {
      try {
        const result = await withReadingFile(fileName, () => importBmecat(xml));
        if (result.resources.length === 0) {
          if (!await importOtherXmlPriceList(xml, fileName)) alert(t('importPanel.bmecatNoResources', { fileName }));
          return;
        }
        await importAsOwnLibrary(xml, fileName, result, 'bmecat');
      } catch (err: any) {
        console.error('[Import BMEcat] failed:', err);
        alert(t('importPanel.importFailed', { error: err?.message || err }));
      }
    };
    try {
      if (isTauriEnvironment()) {
        const res = await openXmlFileNative(t('importPanel.bmecatFilterName'), ['xml', 'bmecat']);
        if (!res) return;
        applyResult(res.content, res.path.split(/[\\/]/).pop() || 'import');
      } else {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.xml,.bmecat';
        input.onchange = async (e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (!file) return;
          applyResult(decodeCsvText(await file.arrayBuffer()), file.name);
        };
        input.click();
      }
    } catch (err: any) {
      console.error('[Import BMEcat] failed:', err);
      alert(t('importPanel.importFailed', { error: err?.message || err }));
    }
  }, [onClose, t]);

  const handleXmlImport = useCallback(
    async (
      formatLabel: string,
      extensions: string[],
      run: (xml: string) => ImportResult,
    ) => {
      onClose();
      const loadResult = (result: ImportResult, fileName: string) => {
        newFile();
        const store = useAppStore.getState();
        store.setSchedule(result.schedule);
        store.setItems(recalculateItems(result.items, undefined, result.schedule.priceRounding, result.schedule.measurementDecimals));
        store.updateDocument(store.activeDocumentId, {
          fileName,
          isModified: true,
        });
        if (result.warnings.length > 0) {
          console.warn(`[Import ${formatLabel}] ${result.warnings.length} waarschuwingen:`, result.warnings);
          showImportWarnings(result, fileName || formatLabel);
        }
      };

      try {
        if (isTauriEnvironment()) {
          const res = await openXmlFileNative(formatLabel, extensions);
          if (!res) return;
          const baseName = (res.path.split(/[\\/]/).pop() || 'import').replace(/\.[^.]+$/, '');
          await withReadingFile(baseName, () => loadResult(run(res.content), baseName));
        } else {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = extensions.map((e) => `.${e}`).join(',');
          input.onchange = async (e) => {
            const file = (e.target as HTMLInputElement).files?.[0];
            if (!file) return;
            try {
              await withReadingFile(file.name, async () => loadResult(run(decodeCsvText(await file.arrayBuffer())), file.name.replace(/\.[^.]+$/, '')));
            } catch (err: any) {
              console.error(`[Import ${formatLabel}] failed:`, err);
              alert(t('importPanel.importFailed', { error: err?.message || err }));
            }
          };
          input.click();
        }
      } catch (err: any) {
        console.error(`[Import ${formatLabel}] failed:`, err);
        alert(t('importPanel.importFailed', { error: err?.message || err }));
      }
    },
    [newFile, onClose, t],
  );

  const handleGaebOffer = useCallback(async () => {
    const apply = async (xml: string, fileName: string) => {
      // The estimate as it is once the notice stands: something may have been typed until then.
      const { store, result } = await withReadingFile(fileName, () => {
        const store = useAppStore.getState();
        if (!store.activeDocumentId) throw new Error(uiText("import.gaebBase", "Open the matching GAEB X83 bill of quantities first."));
        return { store, result: applyGaebX84(xml, store.items) };
      });
      store.setItems(recalculateItems(result.items, effectiveTarieven(store.schedule), store.schedule.priceRounding, store.schedule.measurementDecimals));
      store.updateDocument(store.activeDocumentId, { isModified: true });
      onClose();
      const applied = uiText("import.offerApplied", "{{count}} GAEB bid prices applied.", { count: result.pricedCount });
      alert(`${applied}${result.warnings.length ? '\n' + result.warnings.join('\n') : ''}`);
    };
    try {
      if (isTauriEnvironment()) {
        const { openTextFileNative } = await import('../../services/file/nativeFileService');
        const selected = await openTextFileNative(uiText("import.offerFileType", "GAEB X84 bid"), ['x84']);
        if (selected) await apply(selected.content, selected.path.split(/[\\/]/).pop() || 'x84');
      } else {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.x84';
        input.onchange = async () => {
          const file = input.files?.[0];
          if (!file) return;
          try { await apply(await file.text(), file.name); }
          catch (error) { alert((error as Error).message); }
        };
        input.click();
      }
    } catch (error) { alert((error as Error).message); }
  }, [onClose]);

  // FIEBDC-3 (.bc3) is Windows-1252/CP850-gecodeerd → als bytes lezen en de
  // tekenset uit het ~V-record laten bepalen (importBc3File).
  const handleBc3Import = useCallback(async () => {
    onClose();
    const loadBc3 = async (buffer: ArrayBuffer, fileName: string) => {
      const result = await withReadingFile(fileName, async () => (await import('@/services/importers/bc3Importer')).importBc3File(buffer));
      // First show what the file holds; the findings are in that window (#161).
      if (!await confirmBc3Import(result, fileName || 'FIEBDC-3')) return;
      newFile();
      const store = useAppStore.getState();
      store.setSchedule(result.schedule);
      store.setItems(recalculateItems(result.items, undefined, result.schedule.priceRounding, result.schedule.measurementDecimals));
      store.updateDocument(store.activeDocumentId, { fileName, isModified: true });
      if (!result.bc3Review && result.warnings.length > 0) {
        console.warn(`[Import FIEBDC-3] ${result.warnings.length} waarschuwingen:`, result.warnings);
        showImportWarnings(result, fileName || 'FIEBDC-3');
      }
    };
    try {
      if (isTauriEnvironment()) {
        const { openBinaryFileNative } = await import('../../services/file/nativeFileService');
        const res = await openBinaryFileNative('FIEBDC-3', ['bc3']);
        if (!res) return;
        await loadBc3(res.data, (res.path.split(/[\\/]/).pop() || 'import').replace(/\.[^.]+$/, ''));
      } else {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.bc3';
        input.onchange = async (e) => {
          const file = (e.target as HTMLInputElement).files?.[0];
          if (!file) return;
          try {
            await loadBc3(await file.arrayBuffer(), file.name.replace(/\.[^.]+$/, ''));
          } catch (err: any) {
            console.error('[Import FIEBDC-3] failed:', err);
            alert(t('importPanel.importFailed', { error: err?.message || err }));
          }
        };
        input.click();
      }
    } catch (err: any) {
      console.error('[Import FIEBDC-3] failed:', err);
      alert(t('importPanel.importFailed', { error: err?.message || err }));
    }
  }, [newFile, onClose, t]);

  if (!visible) return null;

  // Een export bevat de gekozen variant, net als het grid en de rapporten.
  const exportItems = variantCalculatedItems(items, schedule);

  const handleExportIfc = () => {
    const ifc = generateIfcCostFile(schedule, exportItems, offerte);
    const blob = new Blob([ifc], { type: 'application/x-step' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${schedule.name || 'begroting'}.ifc`;
    a.click();
    URL.revokeObjectURL(url);
    onClose();
  };

  const handleExportInschrijfstaat = async () => {
    try {
      const blob = await exportInschrijfstaatAsync(schedule, exportItems, companyInfo);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${schedule.name || 'inschrijfstaat'}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error('[Export] Inschrijfstaat failed:', err);
      alert(t('exportPanel.exportFailed', { error: isLoadFailure(err) ? loadFailureText(err) : err?.message || err }));
    }
    onClose();
  };

  const handleXmlExport = async (
    format: 'cuf' | 'tradxml' | 'rsx' | 'onlv' | 'xpwe' | 'xc4',
    formatLabel: string,
  ) => {
    onClose();
    const ext = format === 'xpwe' ? 'xpwe' : format === 'xc4' ? 'xml' : format === 'rsx' ? 'rsx' : format === 'tradxml' ? 'xml' : format === 'onlv' ? 'onlv' : 'cuf';
    const baseName = (schedule.projectName || schedule.name || 'begroting').replace(/\.(ifcCalc|ifcx|ocs)$/i, '');
    const defaultPath = `${baseName}.${ext}`;

    const input: ExportInput = { schedule, items: exportItems };
    let result: Pick<ExportResult, 'xml' | 'warnings'>;
    try {
      if (format === 'xpwe' || format === 'xc4') {
        const converted = exportXmlBudget(schedule,items,format);
        result = {xml:converted.text,warnings:converted.warnings};
      } else result =
        format === 'cuf' ? exportCuf(input) :
        format === 'tradxml' ? exportTradxml(input) :
        format === 'onlv' ? exportOnlv(input) :
        exportRsx(input);
    } catch (err: any) {
      console.error(`[Export ${formatLabel}] failed:`, err);
      alert(t('exportPanel.exportFailed', { error: err?.message || err }));
      return;
    }

    await saveExportText(result.xml, result.warnings, defaultPath, ext, formatLabel);
  };

  /** Write an exported XML file (save dialog on desktop, download in the browser), then show its warnings. */
  const saveExportText = async (xml: string, warnings: string[], defaultPath: string, ext: string, formatLabel: string) => {
    try {
      if (isTauriEnvironment()) {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const { writeTextFile } = await import('@tauri-apps/plugin-fs');
        const picked = await save({
          defaultPath,
          filters: [{ name: formatLabel, extensions: [ext] }],
        });
        if (!picked) return;
        await writeTextFile(picked as string, xml);
      } else {
        const blob = new Blob([xml], { type: 'application/xml' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultPath;
        a.click();
        URL.revokeObjectURL(url);
      }
      if (warnings.length > 0) {
        console.warn(`[Export ${formatLabel}] ${warnings.length} waarschuwingen:`, warnings);
        alert(warnings.join('\n'));
      }
    } catch (err: any) {
      console.error(`[Export ${formatLabel}] failed:`, err);
      alert(t('exportPanel.exportFailed', { error: err?.message || err }));
    }
  };

  /**
   * GAEB X84 bid (#197): written on the X83 the estimate came from. An
   * estimate without an embedded X83 (imported before #197) asks for it.
   * Then the bidder dialog asks who submits the bid (prefilled from the
   * company details); the export runs when that is confirmed.
   */
  const handleGaebX84Export = async () => {
    const pickX83 = async (): Promise<string | null> => {
      if (isTauriEnvironment()) {
        const { openTextFileNative } = await import('../../services/file/nativeFileService');
        return (await openTextFileNative(uiText('export.gaebX83FileType', 'GAEB X83 bill of quantities'), ['x83']))?.content ?? null;
      }
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.x83';
        input.onchange = () => {
          const file = input.files?.[0];
          if (!file) { resolve(null); return; }
          file.text().then(resolve, () => resolve(null));
        };
        input.click();
      });
    };
    try {
      let x83: string | undefined;
      if (!schedule.gaebSource) {
        alert(uiText('export.gaebX84PickX83', 'This estimate has no GAEB X83 attached. Choose the X83 bill of quantities the bid answers.'));
        const picked = await pickX83();
        if (!picked) return;
        x83 = picked;
      }
      const { exportGaebX84, bidderFromCompany } = await import('@/services/export/gaebX84Exporter');
      // Eerst controleren wat niet aan de inschrijver ligt (fase, versie, valuta), dan pas de inschrijver vragen.
      // De waarschuwingen (geen prijs, andere hoeveelheid ...) staan dan al in hetzelfde venster, vóór Exporteren.
      const { warnings } = exportGaebX84({ schedule, items: exportItems, x83, bidder: { name: '-', street: '-', postalCode: '', city: '-' } });
      // An estimate without a company (an older file) offers the one from the preferences.
      setGaebExport({ x83, warnings, initial: bidderFromCompany(withCompanyDefaults(companyInfo, settings.companyDefaults)) });
    } catch (err: any) {
      console.error('[Export GAEB X84] failed:', err);
      alert(t('exportPanel.exportFailed', { error: err?.message || err }));
    }
  };

  const finishGaebX84Export = async (bidder: GaebBidder) => {
    const pending = gaebExport;
    setGaebExport(null);
    if (!pending) return;
    // Wat je invulde gaat terug naar de bedrijfsgegevens, zodat het de volgende keer klaarstaat,
    // en (tenzij "onthouden" uit staat) naar de voorkeuren, als standaard voor nieuwe begrotingen.
    const store = useAppStore.getState();
    const company = {
      ...store.companyInfo,
      name: bidder.name.trim(),
      postalAddress: bidder.street.trim(),
      postalCode: bidder.postalCode.trim(),
      postalCity: bidder.city.trim(),
      phone: bidder.phone?.trim() ?? store.companyInfo.phone,
      email: bidder.email?.trim() ?? store.companyInfo.email,
    };
    store.setCompanyInfo(company);
    if (!sameCompanyDetails(company, store.companyInfo)) store.updateDocument(store.activeDocumentId, { isModified: true });
    rememberCompany();
    onClose();
    try {
      const { exportGaebX84 } = await import('@/services/export/gaebX84Exporter');
      const result = exportGaebX84({ schedule, items: exportItems, x83: pending.x83, bidder, appVersion: __APP_VERSION__ });
      const baseName = (schedule.gaebSource?.fileName || schedule.projectName || schedule.name || 'angebot').replace(/\.(x83|ifcCalc|ifcx|ocs)$/i, '');
      // Wat het venster al toonde, niet nog eens als melding na het opslaan.
      const unseen = result.warnings.filter((w) => !pending.warnings.includes(w));
      await saveExportText(result.xml, unseen, `${baseName}.x84`, 'x84', uiText('export.gaebX84FileType', 'GAEB X84 bid'));
    } catch (err: any) {
      console.error('[Export GAEB X84] failed:', err);
      alert(t('exportPanel.exportFailed', { error: err?.message || err }));
    }
  };

  const handleExportWpCalc = async () => {
    const currencyWarning = wpcalcCurrencyWarning(schedule.currency);
    if (currencyWarning) alert(currencyWarning);
    try {
      const result = await exportWpCalcFile(schedule, exportItems, companyInfo);
      if (result) {
        console.log('[Export] WPCalc saved to:', result.path);
        if (result.warnings.length > 0) alert(result.warnings.join('\n'));
      }
    } catch (err: any) {
      console.error('[Export] WPCalc failed:', err);
      alert(t('exportPanel.wpcalcExportFailed', { error: err?.message || err }));
    }
    onClose();
  };

  return (
    <div
      className={`backstage-overlay${animating ? ' backstage-open' : ''}${activePanel !== 'none' ? ' has-panel' : ''}${activePanel === 'help' ? ' panel-help' : ''}${helpOverDialog ? ' help-over-dialog' : ''}`}
      ref={overlayRef}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="backstage-sidebar">
        <button className="backstage-back" onClick={onClose}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          <span>{t("file")}</span>
        </button>
        <div className="backstage-items">
          <MenuItem icon={ICONS.new} label={t("new")} shortcut="Ctrl+N" onClick={() => actionAndClose(newFile)} />
          <MenuItem icon={ICONS.new} label={uiText('templates.newFrom', 'New from template')} onClick={() => actionAndClose(() => void openTemplates())} />
          <MenuItem icon={ICONS.open} label={t("open")} shortcut="Ctrl+O" active={activePanel === "open"} onClick={() => setActivePanel("open")} />
          <MenuItem icon={ICONS.save} label={t("save")} shortcut="Ctrl+S" onClick={() => { onClose(); void saveFile(); }} />
          <MenuItem icon={ICONS.save} label={t("saveAs")} shortcut="Ctrl+Shift+S" onClick={() => { onClose(); void saveFileAs(); }} />
          <MenuItem icon={ICONS.save} label={uiText('templates.saveAs', 'Save as template')} disabled={!hasEstimate} onClick={() => actionAndClose(() => void saveAsTemplate())} />
          <Divider />
          <MenuItem icon={ICONS.print} label={t("printMenu")} shortcut="Ctrl+P" onClick={() => { onClose(); void outputCurrentReport('print').catch(error => alert(String(error))); }} />
          <Divider />
          <MenuItem icon={ICONS.import} label={t("import")} active={activePanel === "import"} onClick={() => setActivePanel("import")} />
          <MenuItem icon={ICONS.export} label={t("export")} active={activePanel === "export"} onClick={() => setActivePanel("export")} />
          {OPENAEC_ENABLED && allowsExternalServices() && (
            <MenuItem icon={ICONS.cloud} label="OpenAEC Cloud" active={activePanel === "cloud"} onClick={() => setActivePanel("cloud")} />
          )}
          <Divider />
          {USER_EXTENSIONS_ENABLED && allowsExternalServices() && <MenuItem icon={ICONS.extensions} label={t("extensions")} active={activePanel === "extensions"} onClick={() => setActivePanel("extensions")} />}
          <Divider />
          <MenuItem icon={ICONS.preferences} label={t("preferences")} shortcut="Ctrl+," onClick={() => actionAndClose(onOpenSettings)} />
          <Divider />
          <MenuItem icon={ICONS.help} label={tHelp("menu")} shortcut="F1" active={activePanel === "help"} onClick={() => setActivePanel("help")} />
          <MenuItem icon={ICONS.about} label={t("about")} active={activePanel === "about"} onClick={() => setActivePanel("about")} />
          <Divider />
          <MenuItem icon={ICONS.exit} label={t("exit")} disabled={!isTauriEnvironment()} shortcut="Alt+F4" onClick={() => {
            onClose();
            import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().close()).catch(() => {});
          }} />
        </div>
      </div>
      <div className="backstage-content" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        {activePanel === "open" && (
          <div className="bs-panel" data-help-topic="save-and-recover">
            <h2 className="bs-panel-title">{t("open")}</h2>
            <div className="bs-panel-options">
              <button className="bs-panel-option" onClick={() => { onClose(); void openFile(); }}>
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.open }} />
                <div className="bs-panel-option-text">
                  <strong>{t("open")}</strong>
                  <span>Ctrl+O</span>
                </div>
              </button>
            </div>
            {(settings.recentFiles?.length ?? 0) > 0 && (
              <>
                <h3 className="bs-recent-title">{t("recentFiles")}</h3>
                <div className="bs-recent-list">
                  {settings.recentFiles.map((filePath) => {
                    const { name, dir, isHost } = recentFileLabel(filePath, t('common:host.file'));
                    return (
                      <button
                        key={filePath}
                        className="bs-recent-item"
                        onClick={() => { onClose(); void openRecentFile(filePath); }}
                        title={isHost ? name : filePath}
                      >
                        <div className="bs-recent-item-icon">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>
                        </div>
                        <div className="bs-recent-item-text">
                          <span className="bs-recent-item-name">{name}</span>
                          <span className="bs-recent-item-path">{dir}</span>
                        </div>
                        {recentSchemas[filePath] && <span className="bs-recent-item-schema">{uiText('files.ifcxSchema', 'IFCX schema')} {recentSchemas[filePath]}</span>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
        {activePanel === "help" && (
          <Suspense fallback={null}>
            <HelpPanel topicId={helpRequest?.topicId} place={helpRequest ?? undefined} onClose={onClose} standalone={helpOverDialog} />
          </Suspense>
        )}
        {activePanel === "about" && <AboutPanel />}
        {USER_EXTENSIONS_ENABLED && allowsExternalServices() && activePanel === "extensions" && <ExtensionManagerPanel />}
        {OPENAEC_ENABLED && allowsExternalServices() && activePanel === "cloud" && <CloudPanel onClose={onClose} />}
        {activePanel === "import" && (
          <div className="bs-panel" data-help-topic="import">
            <h2 className="bs-panel-title">{t("importPanel.title")}</h2>
            <div className="bs-panel-groups">
              <section className="bs-panel-group" data-import-group="estimate" aria-labelledby="bs-import-estimate">
                <h3 className="bs-panel-group-title" id="bs-import-estimate">{t("importPanel.groupEstimate")}</h3>
                <p className="bs-panel-group-hint">{t("importPanel.groupEstimateHint")}</p>
                <div className="bs-panel-options">
                  <button className="bs-panel-option" onClick={handleImportIfc}>
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>{t("importPanel.fromTemplate")}</strong>
                      <span>{t("importPanel.fromTemplateDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleXmlImport('CUF-XML', ['cuf', 'xml'], importCuf)}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>CUF-XML</strong>
                      <span>{t("importPanel.cufDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleGenericImport()}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>Excel / CSV</strong>
                      <span>{t("importPanel.excelCsvDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleXmlImport(t('importPanel.stabuTitle'), ['s01'], importS01)}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>{t("importPanel.stabuTitle")}</strong>
                      <span>{t("importPanel.stabuDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleXmlImport('STABU SUFX', ['sufx', 'xml'], importSufx)}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>STABU SUFX</strong>
                      <span>{t("importPanel.sufxDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleXmlImport('IBIS-TRAD XML', ['xml'], importTradxml)}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>IBIS-TRAD XML</strong>
                      <span>{t("importPanel.tradDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleXmlImport('RAW RSX', ['rsx', 'xml'], importRsx)}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>RAW RSX (CROW GWW)</strong>
                      <span>{t("importPanel.rsxDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleXmlImport('RAW RSU (legacy)', ['rsu', 'xml'], importRsu)}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>RAW RSU (legacy)</strong>
                      <span>{t("importPanel.rsuDesc")}</span>
                    </div>
                  </button>
                  <button className="bs-panel-option" onClick={() => void handleBc3Import()}>
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>FIEBDC-3 (.bc3)</strong>
                      <span>{t("importPanel.bc3Desc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleXmlImport('ÖNORM A 2063', ['onlv', 'onlb'], importOnlv)}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>ÖNORM A 2063 (.onlv, .onlb)</strong>
                      <span>{t("importPanel.onlvDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleXmlImport('GAEB DA XML', ['x81', 'x82', 'x83', 'x84', 'x86', 'x87'], importGaeb)}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>GAEB DA XML (.x83)</strong>
                      <span>{uiText("import.gaebHelp", "Import a German bill of quantities; X84 prices require the matching X83 file.")}</span>
                    </div>
                  </button>
                  <button className="bs-panel-option" onClick={() => void handleXmlImport('XPWE / XC4', ['xpwe', 'xc4', 'xml'], importXmlBudget)}>
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>XPWE / XC4</strong>
                      <span>{uiText("import.xmlHelp", "Italian and Czech estimates, retaining the source file for export.")}</span>
                    </div>
                  </button>
                  {extensionImporters.map((imp) => (
                    <button key={imp.id} className="bs-panel-option" onClick={() => handleExtensionImport(imp.id)}>
                      <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: imp.icon || ICONS.import }} />
                      <div className="bs-panel-option-text">
                        <strong>{imp.name}</strong>
                        <span>{imp.description || ''}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
              <section className="bs-panel-group" data-import-group="open" aria-labelledby="bs-import-open">
                <h3 className="bs-panel-group-title" id="bs-import-open">{t("importPanel.groupOpenEstimate")}</h3>
                <p className="bs-panel-group-hint">{t("importPanel.groupOpenEstimateHint")}</p>
                <div className="bs-panel-options">
                  <button className="bs-panel-option" onClick={() => void handleGaebOffer()}>
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>{uiText("import.offer", "GAEB offer (.x84)")}</strong>
                      <span>{uiText("import.offerHelp", "Apply bid prices to the open X83 bill of quantities.")}</span>
                    </div>
                  </button>
                </div>
              </section>
              <section className="bs-panel-group" data-import-group="library" aria-labelledby="bs-import-library">
                <h3 className="bs-panel-group-title" id="bs-import-library">{t("importPanel.groupLibrary")}</h3>
                <p className="bs-panel-group-hint">{t("importPanel.groupLibraryHint")}</p>
                <div className="bs-panel-options">
                  <button className="bs-panel-option" data-library-import onClick={handleLibraryFileImport}>
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>{t("importPanel.libraryTableTitle")}</strong>
                      <span>{t("importPanel.libraryTableDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleZsxImport()}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>{t("importPanel.zsxTitle")}</strong>
                      <span>{t("importPanel.zsxDesc")}</span>
                    </div>
                  </button>
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleBmecatImport()}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>{t("importPanel.bmecatTitle")}</strong>
                      <span>{t("importPanel.bmecatDesc")}</span>
                    </div>
                  </button>
                </div>
              </section>
              <section className="bs-panel-group" data-import-group="other" aria-labelledby="bs-import-other">
                <h3 className="bs-panel-group-title" id="bs-import-other">{t("importPanel.groupOther")}</h3>
                <div className="bs-panel-options">
                  <button
                    className="bs-panel-option"
                    onClick={() => void handleNsxImport()}
                  >
                    <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.import }} />
                    <div className="bs-panel-option-text">
                      <strong>{t("importPanel.nsxTitle")}</strong>
                      <span>{t("importPanel.nsxDesc")}</span>
                    </div>
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}
        {activePanel === "export" && (
          <div className="bs-panel" data-help-topic="export">
            <h2 className="bs-panel-title">{t("exportPanel.title")}</h2>
            <GaebBidderDialog
              open={!!gaebExport}
              initial={gaebExport?.initial ?? { name: '', street: '', postalCode: '', city: '' }}
              warnings={gaebExport?.warnings ?? []}
              onCancel={() => setGaebExport(null)}
              onConfirm={(bidder) => void finishGaebX84Export(bidder)}
            />
            <div className="bs-panel-options">
              <button className="bs-panel-option" onClick={handleExportIfc}>
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                <div className="bs-panel-option-text">
                  <strong>{t("exportPanel.asHtml")}</strong>
                  <span>{t("exportPanel.asHtmlDesc")}</span>
                </div>
              </button>
              <button className="bs-panel-option" onClick={handleExportInschrijfstaat}>
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                <div className="bs-panel-option-text">
                  <strong>{t("exportInschrijfstaat")}</strong>
                  <span>{t("exportPanel.asImageDesc")}</span>
                </div>
              </button>
              {schedule.budgetExchange && (
                <button className="bs-panel-option" onClick={() => void handleXmlExport(schedule.budgetExchange!.format, 'XPWE / XC4')}>
                  <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                  <div className="bs-panel-option-text">
                    <strong>{uiText("export.back", "Back to {{format}}", { format: schedule.budgetExchange.format.toUpperCase() })}</strong>
                    <span>{uiText("export.sourceHelp", "Write supported changes back to the source file.")}</span>
                  </div>
                </button>
              )}
              <button
                className="bs-panel-option"
                onClick={() => void handleXmlExport('cuf', 'CUF-XML')}
              >
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                <div className="bs-panel-option-text">
                  <strong>CUF-XML</strong>
                  <span>{t("exportPanel.cufDesc")}</span>
                </div>
              </button>
              <button
                className="bs-panel-option"
                onClick={async () => {
                  const { exportBc3, bc3MarkupsLeftOut } = await import('@/services/export/bc3Exporter');
                  if (bc3MarkupsLeftOut(exportItems)) {
                    alert(uiText('export.bc3MarkupsLeftOut', 'The markups are not in the BC3 file. BC3 holds only one overheads percentage and one profit percentage on the direct costs; this estimate has other markups.'));
                  }
                  exportBc3(schedule, exportItems);
                  onClose();
                }}
              >
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                <div className="bs-panel-option-text">
                  <strong>FIEBDC-3 (.bc3)</strong>
                  <span>{t("exportPanel.bc3Desc")}</span>
                </div>
              </button>
              <button
                className="bs-panel-option"
                data-export="gaeb-x84"
                onClick={() => void handleGaebX84Export()}
              >
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                <div className="bs-panel-option-text">
                  <strong>{uiText('export.gaebX84', 'GAEB bid (.x84)')}</strong>
                  <span>{uiText('export.gaebX84Help', 'Priced bid on the GAEB X83 bill of quantities, with its item numbers and structure.')}</span>
                </div>
              </button>
              <button
                className="bs-panel-option"
                onClick={() => void handleXmlExport('onlv', 'ÖNORM A 2063')}
              >
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                <div className="bs-panel-option-text">
                  <strong>ÖNORM A 2063 (.onlv)</strong>
                  <span>{t("exportPanel.onlvDesc")}</span>
                </div>
              </button>
              <button
                className="bs-panel-option"
                onClick={() => void handleXmlExport('tradxml', 'IBIS-TRAD XML')}
              >
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                <div className="bs-panel-option-text">
                  <strong>IBIS-TRAD XML</strong>
                  <span>{t("exportPanel.tradDesc")}</span>
                </div>
              </button>
              <button
                className="bs-panel-option"
                onClick={() => void handleXmlExport('rsx', 'RAW RSX')}
              >
                <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: ICONS.export }} />
                <div className="bs-panel-option-text">
                  <strong>RAW RSX</strong>
                  <span>{t("exportPanel.rsxDesc")}</span>
                </div>
              </button>
              {isTauriEnvironment() && (
                <button className="bs-panel-option" onClick={handleExportWpCalc}>
                  <div className="bs-panel-option-icon" dangerouslySetInnerHTML={{ __html: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>' }} />
                  <div className="bs-panel-option-text">
                    <strong>{t("exportPanel.asWpCalc")}</strong>
                    <span>{t("exportPanel.asWpCalcDesc")}</span>
                  </div>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      <ColumnMappingDialog
        open={!!mappingData}
        data={mappingData}
        onClose={() => setMappingData(null)}
        onConfirm={handleMappingConfirm}
        suggestion={priceListHint ? {
          text: uiText('pricing.looksLikePriceList', 'This looks like a price list: codes and prices, no quantities.'),
          action: uiText('pricing.importAsLibrary', 'Import as price library instead'),
          onAction: () => void importMappingAsLibrary(),
        } : undefined}
      />
    </div>
  );
}

function AboutPanel() {
  const { t } = useTranslation("backstage");
  return (
    <div className="bs-about-panel">
      <h2 className="bs-about-title">{t("aboutPanel.title")}</h2>
      <div className="bs-about-app">
        <div className="bs-about-logo">
          <img src={appIcon} alt="" width="48" height="48" draggable={false} />
        </div>
        <div className="bs-about-app-info">
          <h1 className="bs-about-app-name">{t("aboutPanel.appName")}</h1>
          <p className="bs-about-version">{t("aboutPanel.version")} {__APP_VERSION__}</p>
          <p className="bs-about-version">{uiText('files.ifcxSchema', 'IFCX schema')} {IFCX_SCHEMA_VERSION}</p>
        </div>
      </div>
      <p className="bs-about-tagline">{t("aboutPanel.tagline")}</p>
      <p className="bs-about-description">{t("aboutPanel.description")}</p>
      <div className="bs-about-company">
        <h3 className="bs-about-company-name">{t("aboutPanel.companyName")}</h3>
        <p className="bs-about-company-desc">{t("aboutPanel.companyDescription")}</p>
      </div>
      <div className="bs-about-footer">
        <p className="bs-about-copyright">{t("aboutPanel.copyright")}</p>
      </div>
    </div>
  );
}
