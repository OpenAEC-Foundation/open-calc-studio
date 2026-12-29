import { confirmAndCloseWindow, resolveUnsavedDocuments, unsavedContent } from './services/file/closeDocuments';
import { useAssistantOn } from './hooks/useOwnAssistant';
import { useHostPresentation } from './hooks/useHostPresentation';
import { CalculationWizard } from './components/wizard/CalculationWizard';
import { HostFileDialog } from './components/common/HostFileDialog';
import { getSiteHost, observeSiteHost, hostRecentPath, type SiteHost } from './services/file/siteHost';
import { openHostedFile } from './services/file/hostFileActions';
import { PLATFORM_BUILD } from './services/buildFlags';
import { localStore } from '@/utils/browserStorage';
import { lazy, Suspense, useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import TitleBar from "./components/layout/TitleBar";
import { WorkspaceNavigation } from './components/layout/WorkspaceNavigation';
import { WorkspaceHeader } from './components/layout/WorkspaceHeader';
import { WorkspaceLayoutBar } from './components/layout/WorkspaceLayoutBar';
import { ReviewCenter, ReviewReturnBar } from './components/review/ReviewCenter';
import { QuantityOriginDialog } from './components/common/QuantityOriginCard';
import { RecoveryBar } from './components/common/RecoveryBar';
import { RevisionDialog } from './components/common/RevisionDialog';
import { PriceUpdateDialog } from './components/library/PriceUpdateDialog';
import { ResourcePriceDialog } from './components/library/ResourcePriceDialog';
import Ribbon from "./components/ribbon/Ribbon";
import StatusBar from "./components/layout/StatusBar";
import Backstage from "./components/backstage/Backstage";
import SettingsDialog, { applyTheme, followSystemTheme } from "./components/settings/SettingsDialog";
import { onPreferencesRequest } from "./components/settings/openPreferences";
import FeedbackDialog from "./components/common/FeedbackDialog";
import UnsavedChangesDialog, { registerUnsavedDialogSetter, handleUnsavedResult, showUnsavedChangesDialog, isUnsavedDialogOpen } from "./components/common/UnsavedChangesDialog";
import { shouldAutoSave, startAutoSaveTimer } from "./services/file/autoSave";
import { FileTabBar } from "./components/layout/FileTabBar";
import { CostGrid } from "./components/grid/CostGrid";
import { ReportPreview } from "./components/report/ReportPreview";
import { IfcPreview } from "./components/report/IfcPreview";
import { OfferteView } from "./components/offerte/OfferteView";
import { SchedulePanel } from "./components/panels/SchedulePanel";
import { PropertiesPanel } from "./components/panels/PropertiesPanel";
import { SidePanelContext } from "./components/layout/sidePanelSlot";
import { ResourcePicker } from "./components/library/ResourcePicker";
import { SpreadsheetReturnBar, SubSheetTabBar } from "./components/grid/SubSheetTabBar";
import WizardModal from "./components/wizard/WizardModal";
import CostRecipeDialog from './components/recipes/CostRecipeDialog';
import { SubSheetEditor } from "./components/grid/SubSheetEditor";
import { SplitGridPane } from "./components/grid/SplitGridPane";
import { ChatPanel } from "./components/chat/ChatPanel";
import { PromptBudgetWorkspace } from "./components/chat/PromptBudgetWorkspace";
import { MobileWorkspace } from "./components/mobile/MobileWorkspace";
import { restoreMobileDraft } from "./components/mobile/mobileDraft";
const ThreeDViewer = lazy(() => import("./components/viewers/ThreeDViewer").then(m => ({ default: m.ThreeDViewer })));
const HelpTour = lazy(() => import("./components/help/HelpTour"));
const WelcomeDialog = lazy(() => import("./components/help/WelcomeDialog"));
const HelpTutorial = lazy(loadHelpTutorial);
const PdfViewer = lazy(() => import("./components/viewers/PdfViewer").then(m => ({ default: m.PdfViewer })));
import { StartSidebar } from "./components/welcome/StartSidebar";
import "./components/welcome/StartSidebar.css";
import { UrenStaartView } from "./components/grid/WpCalcBottomPanel";
import { ExecutionView } from "./components/execution/ExecutionView";
import { useQuantityLinkSync } from "./hooks/useQuantityLinkSync";
import { useAppStore, useAppStoreFields } from "./state/appStore";
import { deserializeProject } from "./services/file/fileService";
import { openProjectJson } from "./services/file/openProject";
import { confirmIfcxSchema } from "./components/common/NewerSchemaDialog";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { onHelpRequest, type HelpRequest } from "./help/helpNavigation";
import { onTourRequest } from "./help/tour";
import { onTutorialRequest } from "./help/tutorial";
import { isAutomatedBrowser, welcomeDue } from "./help/welcome";
import { loadHelpTutorial, preloadHelpWhenIdle } from "./help/preload";
import { preloadWorkbookReaderWhenIdle } from "./services/importers/loadWorkbookReader";
import { LoadFailureBoundary } from "./components/common/LoadFailureBoundary";
import { installBrowserPrintFallback } from "./services/print/browserPrintFallback";
import { useFileOperations } from "./hooks/useFileOperations";
import { fileNameFromPath, openDesktopFiles } from "./services/file/desktopFiles";
import { loadAllExtensions } from "./extensions";
import { registerBuiltinExtensions, syncAssistantExtension } from "./extensions/builtinExtensions";
import i18next, { changeLanguage } from "./i18n/config";
import "./i18n/numberFormatSync";
import { loadSettings } from "./utils/settings";
import { loadRememberedView, startWithRememberedView } from "./services/system/rememberedView";
import { initMcpBridge } from "./services/mcp/mcpBridge";
import { initOsUsername } from "./services/system/osUser";
import { loadSampleBudgetText } from "./services/file/sampleBudget";
import { isEmbedded, getEmbedOptions } from "./lib/hostRoot";
import { isTauriEnvironment } from "./services/file/nativeFileService";
import { sendDockRequest, onWindowBridgeMessage } from "./services/windowBridge";
import "./styles/themes.css";
import "./components/layout/layout.css";
import "./styles/globals.css";
import "./styles/blueprint/openaec-tokens.css";
import "./styles/blueprint/openaec-fonts.css";
import "./styles/blueprint/openaec-components.css";
import { uiText } from "./i18n/uiText";
import { showImportWarnings } from "./components/common/ImportWarningsDialog";
import "./styles/blueprintBridge.css";
import "./components/layout/WorkspaceShell.css";

/**
 * Open de meegeleverde voorbeeldbegroting in de taal van de interface:
 * de Nederlandse voor nl, de Portugese voor pt, anders de Engelse. Ze hebben dezelfde getallen
 * en structuur; alleen omschrijvingen en projectgegevens verschillen.
 */
async function openSampleBudget(): Promise<void> {
  const parsed = deserializeProject(await loadSampleBudgetText(i18next.language || 'en'));
  const store = useAppStore.getState();
  store.addDocument({ id: crypto.randomUUID(), filePath: null, fileName: i18next.t('app.sampleBudget'), isModified: false, untouchedSample: true, items: parsed.items, schedule: parsed.schedule });
  if (parsed.companyInfo) store.setCompanyInfo(parsed.companyInfo);
  if (parsed.spreadsheets?.sheets) store.setSubSheets(parsed.spreadsheets.sheets);
}

const MOBILE_QUERY = '(max-width: 760px), (pointer: coarse) and (max-width: 1024px)';
// De telefoonweergave is voor de webversie. In de desktop-app maakt inzoomen
// (bv. 200%) het venster smal genoeg voor deze query, en dan verdween de
// statusbalk met de zoomknop waarmee je terug kon.
const isDesktopApp = isTauriEnvironment();
const matchesMobile = () => !isDesktopApp && window.matchMedia(MOBILE_QUERY).matches;

/** Where a view that could not be loaded leaves the user: back at the estimate. */
const showGrid = () => useAppStore.getState().setActiveContentTab('grid');

function App() {
  const { t } = useTranslation();
  const assistantOn = useAssistantOn();
  const showChatBubble = useAppStore((s) => s.settings.showChatBubble === true);
  const [hostError, setHostError] = useState('');
  const closingWindow = useRef(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const openedHosts = useRef(new WeakSet<SiteHost>());
  useEffect(() => {
    if (!settingsReady) return;
    return observeSiteHost(host => {
    if (!host || openedHosts.current.has(host)) return;
    openedHosts.current.add(host);
    Promise.resolve().then(() => host.list()).then(files => {
      const state = useAppStore.getState();
      const paths = [...files].sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 10).map(file => {
        localStore.setItem('ocs-host-name:' + file.id, file.name);
        return hostRecentPath(file.id);
      });
      state.updateSettings({ recentFiles: [...new Set([...paths, ...(state.settings.recentFiles ?? [])])].slice(0, 10) });
    }).catch(error => setHostError(String(error)));
    if (host.initialFileId) void openHostedFile(host.initialFileId).catch(error => setHostError(String(error)));
    });
  }, [settingsReady]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<string>();
  useEffect(() => onPreferencesRequest(tab => { setSettingsTab(tab); setSettingsOpen(true); }), []);
  const [backstageOpen, setBackstageOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [unsavedDialog, setUnsavedDialog] = useState({ open: false, fileName: "" });
  const [isMobile, setIsMobile] = useState(matchesMobile);
  useEffect(() => {
    if (isDesktopApp) return;
    const media = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setIsMobile(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  useEffect(() => { registerUnsavedDialogSetter(setUnsavedDialog); }, []);
  const updateSettings = useAppStore((s) => s.updateSettings);
  useQuantityLinkSync();
  const [theme, setTheme] = useState<string>(localStore.getItem("ocs-theme") || "light");
  const hostedPresentation = useHostPresentation(settingsReady, setTheme);
  const { showSchedulePanel, showPropertiesPanel, showChatPanel, activeContentTab, activeDialog, closeDialog, splitView, splitDocumentId, setSplitDocumentId } = useAppStoreFields(
    'showSchedulePanel', 'showPropertiesPanel', 'showChatPanel', 'activeContentTab', 'activeDialog',
    'closeDialog', 'splitView', 'splitDocumentId', 'setSplitDocumentId',
  );
  // Switched off while it was open, or remembered from before: back to the estimate.
  useEffect(() => {
    if (settingsReady && !assistantOn && activeContentTab === 'promptBudget') showGrid();
  }, [settingsReady, assistantOn, activeContentTab]);
  const activeSubSheetId = useAppStore((s) => s.activeSubSheetId);
  const hasActiveSubSheet = useAppStore((s) => !!s.activeSubSheetId && s.subSheets.some((sheet) => sheet.id === s.activeSubSheetId));
  const noDocuments = useAppStore((s) => s.documents.length === 0);

  const { saveFile: saveFileForClose, newFile, openFile } = useFileOperations();

  // Detect if this is a detached window (opened via "Open in nieuw venster")
  const windowLabelRef = useRef<string>('');
  const [isDetachedWindow, setIsDetachedWindow] = useState(false);

  useEffect(() => {
    // Ingebouwd is de query-string van de gastpagina; een component is nooit een
    // losgekoppeld venster (knownbug 182).
    const params = new URLSearchParams(isEmbedded() ? '' : window.location.search);
    const fileParam = params.get('file');
    const tParam = params.get('_t');
    if (fileParam) {
      windowLabelRef.current = tParam ? `window-${tParam}` : `window-${Date.now()}`;
      setIsDetachedWindow(true);
    }
  }, []);

  /** What was not saved, and thrown away on purpose, when this window asked to be docked. */
  const discardedAtDock = useRef<string | null>(null);

  // Listen for close-detached messages from the main window
  useEffect(() => {
    if (!isDetachedWindow) return;
    const cleanup = onWindowBridgeMessage(async (msg) => {
      if (msg.type === 'close-detached' && msg.windowLabel === windowLabelRef.current) {
        if (closingWindow.current) return;
        closingWindow.current = true;
        try {
          const { getCurrentWindow } = await import('@tauri-apps/api/window');
          // Edited while the main window was opening the file: ask again.
          const ask = unsavedContent() === discardedAtDock.current ? async () => 'discard' as const : showUnsavedChangesDialog;
          await confirmAndCloseWindow(ask, saveFileForClose, () => getCurrentWindow().destroy());
        } catch {
          window.close();
        } finally { closingWindow.current = false; }
      }
    });
    return cleanup;
  }, [isDetachedWindow, saveFileForClose]);

  // Click-to-dock: sends dock request via BroadcastChannel to main window.
  // The main window reads the file from disk and this window closes, so ask about unsaved work first.
  const handleDockClick = useCallback(async () => {
    if (closingWindow.current) return;
    const { activeDocumentId: id, documents } = useAppStore.getState();
    const doc = documents.find(d => d.id === id);
    if (!doc) return;
    closingWindow.current = true;
    try {
      if (!await resolveUnsavedDocuments(showUnsavedChangesDialog, saveFileForClose)) return;
      useAppStore.getState().setActiveDocument(id);
      // Never saved: there is nothing the main window can open yet.
      if (!doc.isModified && !doc.filePath) {
        if (await showUnsavedChangesDialog(doc.fileName) !== 'save') return;
        await saveFileForClose();
      }
      const filePath = useAppStore.getState().documents.find(d => d.id === id)?.filePath;
      if (!filePath) return;
      discardedAtDock.current = unsavedContent();
      sendDockRequest(filePath, windowLabelRef.current);
    } finally { closingWindow.current = false; }
  }, [saveFileForClose]);

  // Dock handle drag start for detached windows (for same-window drag)
  const handleDockDragStart = useCallback((e: React.DragEvent) => {
    const { activeDocumentId: id, documents } = useAppStore.getState();
    const filePath = documents.find(d => d.id === id)?.filePath;
    if (!filePath || documents.some(d => d.isModified)) {
      // A drag cannot wait for an answer; the click asks, and docks after that.
      e.preventDefault();
      void handleDockClick();
      return;
    }
    discardedAtDock.current = unsavedContent();
    e.dataTransfer.setData('text/ocs-dock', JSON.stringify({ filePath, windowLabel: windowLabelRef.current }));
    e.dataTransfer.effectAllowed = 'move';
  }, [handleDockClick]);

  useKeyboardShortcuts({ onOpenSettings: () => setSettingsOpen(true) });

  // F1 and help links open File → Help on the requested topic.
  const [helpRequest, setHelpRequest] = useState<HelpRequest | null>(null);
  useEffect(() => onHelpRequest((request) => {
    setHelpRequest({ ...request });
    setBackstageOpen(true);
  }), []);
  // Fetch the help in a quiet moment after the start, so the first F1 opens at
  // once. Not on a phone, which has its own small screen and a metered line.
  useEffect(() => {
    if (!settingsReady || isMobile) return;
    return preloadHelpWhenIdle();
  }, [settingsReady, isMobile]);
  useEffect(() => {
    if (!settingsReady || isMobile) return;
    return preloadWorkbookReaderWhenIdle();
  }, [settingsReady, isMobile]);
  // Print from the browser's own menu gives the chosen report, not the screen (#207).
  useEffect(() => {
    if (!settingsReady) return;
    return installBrowserPrintFallback();
  }, [settingsReady]);
  // The tour of the screen, started from the welcome below and from the help page.
  const [tourOpen, setTourOpen] = useState(false);
  useEffect(() => onTourRequest(() => setTourOpen(true)), []);
  // A tutorial of the help, started from the help page or the ribbon. One at a time.
  const [tutorialId, setTutorialId] = useState<string | null>(null);
  // A new request replaces a running tutorial (the help can start another one while one runs).
  useEffect(() => onTutorialRequest((id) => setTutorialId(id)), []);
  // The welcome of a first start: offers the tour, once per installation.
  const [sampleOpenedAtStart, setSampleOpenedAtStart] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const welcomeSeen = useAppStore((s) => s.settings.welcomeSeen);
  useEffect(() => {
    if (welcomeDue({
      settingsReady, seen: welcomeSeen, sampleOpened: sampleOpenedAtStart,
      mobile: isMobile, hosted: !!hostedPresentation, detached: isDetachedWindow, automated: isAutomatedBrowser(),
    })) setWelcomeOpen(true);
  }, [settingsReady, welcomeSeen, sampleOpenedAtStart, isMobile, hostedPresentation, isDetachedWindow]);
  const answerWelcome = (tour: boolean) => {
    setWelcomeOpen(false);
    updateSettings({ welcomeSeen: true });
    if (tour) setTourOpen(true);
  };

  // Load test-begroting on startup
  const defaultLoaded = useRef(false);
  useEffect(() => {
    if (defaultLoaded.current) return;
    defaultLoaded.current = true;
    // Load persisted settings from Tauri store
    const settingsLoaded = Promise.all([loadSettings(), loadRememberedView()]).then(([loaded, view]) => {
      // Ingebouwd in een andere site winnen het thema en de taal van de
      // gastpagina van de opgeslagen voorkeur.
      const embed = isEmbedded() ? getEmbedOptions() : {};
      const saved = {
        ...loaded,
        ...(embed.theme ? { theme: embed.theme as typeof loaded.theme } : {}),
        ...(embed.locale ? { locale: embed.locale as typeof loaded.locale } : {}),
      };
      const store = useAppStore.getState();
      store.setSettings(saved);
      syncAssistantExtension();
      if (view) startWithRememberedView(view, saved.lastWorkspaceLayoutId);
      applyTheme(saved.theme);
      setTheme(saved.theme);
      if (saved.locale && saved.locale !== 'auto') {
        changeLanguage(saved.locale);
      }
    }).catch(error => setHostError(String(error))).finally(() => setSettingsReady(true));

    // Resolve the Windows username once, so edit-history entries are attributed
    // to the right person (cached synchronously for the store's updateItem).
    initOsUsername();

    // Register built-in extensions and load user-installed extensions
    registerBuiltinExtensions();
    const extensionsLoaded = loadAllExtensions().catch((err) =>
      console.error('[Extensions] Failed to load extensions:', err)
    );

    // Start the MCP bridge (listens for WebSocket mutations via Tauri events)
    let cleanupBridge: (() => void) | undefined;
    initMcpBridge().then((cleanup) => { cleanupBridge = cleanup; });

    // Double-clicked files wait in Rust until this window asks for them, so none is lost however long the start
    // takes. One turn at a time, so two files never open through each other.
    let openedFiles: Promise<unknown> = Promise.resolve();
    const openWaitingFiles = () => {
      openedFiles = openedFiles.then(async () => {
        const { invoke } = await import('@tauri-apps/api/core');
        const paths = await invoke<string[] | null>('take_opened_files');
        if (!paths?.length) return;
        // Settings and extensions first: a file may need an importer from an extension. One that hangs does not hold it up.
        await Promise.all([settingsLoaded, Promise.race([extensionsLoaded, new Promise((r) => setTimeout(r, 3000))])]);
        // Zelfde pad als Openen: inhoud-sniff voor .calc, CSV/Excel via de import (knownbugs 61, 62).
        await openDesktopFiles(paths);
      }).catch((e) => console.warn('[FileAssoc] Could not open the double-clicked file:', e));
      return openedFiles;
    };

    // Auto-open file from query parameter (used by "Open in nieuw venster")
    // Ingebouwd in een andere site is de query-string van de gastpagina;
    // een ?file= daar is niet voor ons.
    const params = new URLSearchParams(isEmbedded() ? '' : window.location.search);
    const fileParam = params.get('file');
    if (fileParam) {
      const filePath = decodeURIComponent(fileParam);
      (async () => {
        try {
          const { readProjectText } = await import('@/services/file/nativeFileService');
          const content = await readProjectText(filePath);
          const fileName = fileNameFromPath(filePath) || 'Begroting';
          if (!await confirmIfcxSchema(content, filePath.split(/[\\/]/).pop() || fileName)) return;
          openProjectJson(content, fileName, filePath, (result) => showImportWarnings(result, fileName));
        } catch (err) {
          console.error('[App] Failed to auto-open file from query param:', err);
          const { showError } = await import('@/services/file/nativeFileService');
          await showError(uiText('files.openFailed', 'Cannot open file: {{error}}', { error: err instanceof Error ? err.message : String(err) }));
        }
      })();
    } else {
      const restoredDraft = isMobile && !('__TAURI_INTERNALS__' in window) && restoreMobileDraft();
      // No file param: auto-open the bundled voorbeeldbegroting on first launch
      // so users see immediate context. Skipped if user has already opened a doc.
      (async () => {
        try {
          // Wait a tick so settings/extensions are initialised first
          await new Promise(r => setTimeout(r, 50));
          if (window.__OCS_CONTAINER__ || PLATFORM_BUILD || getSiteHost() || restoredDraft || useAppStore.getState().documents.length > 0) return;
          // Ingebouwd opent de component (src/lib/index.tsx) het voorbeeld zelf als de
          // gastpagina `sample` zet; hier ook openen gaf twee tabbladen (knownbug 183).
          if (isEmbedded()) return;
          // Started by double-clicking a file: that one, without the sample next to it.
          if (isDesktopApp) await openWaitingFiles();
          if (useAppStore.getState().documents.length > 0) return;
          await openSampleBudget();
          setSampleOpenedAtStart(true);
        } catch (err) {
          console.warn('[App] Could not auto-load voorbeeldbegroting:', err);
        }
      })();
    }

    // ── File association: Rust says that a file was double-clicked while the app runs (macOS) ──
    let unlistenAssoc: (() => void) | undefined;
    (async () => {
      if (!isDesktopApp) return; // Browser and hosted builds have no Tauri events; skip instead of a console warning.
      try {
        const { listen } = await import("@tauri-apps/api/event");
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        if (getCurrentWindow().label !== 'main') return; // Tauri tells every window; only one may open it.
        unlistenAssoc = await listen('file-association-open', openWaitingFiles);
        // A file from before this window listened.
        await openWaitingFiles();
      } catch (e) {
        console.warn('[FileAssoc] Tauri events unavailable:', e);
      }
    })();

    // ── Drag-and-drop file open ──
    // Tauri WebView v2 fires file-drop events through the window object.
    // Frontend HTML5 dragover/drop also catches drops from external file managers.
    let unlistenDrop: (() => void) | undefined;
    (async () => {
      if (!isDesktopApp) return; // HTML5 drop handles the browser; the Tauri window API is desktop-only.
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        unlistenDrop = await win.onDragDropEvent(async (event) => {
          if (event.payload.type !== 'drop') return;
          const paths = (event.payload as any).paths as string[] | undefined;
          if (!paths || paths.length === 0) return;
          await openDesktopFiles(paths);
        });
      } catch (e) {
        // Not in Tauri context
        console.warn('[Drop] Tauri drop events unavailable:', e);
      }
    })();

    return () => {
      cleanupBridge?.();
      unlistenDrop?.();
      unlistenAssoc?.();
    };
  }, []);


  // Load bundled sample voorbeeldbegroting
  const loadVoorbeeldBudget = useCallback(async () => {
    try {
      await openSampleBudget();
    } catch (e) {
      console.error('Failed to load voorbeeldbegroting:', e);
    }
  }, []);

  // Autosave: sla het actieve document op het ingestelde interval stil op als het is
  // gewijzigd én al een bestandspad heeft. Nooit een Opslaan-als-dialoog
  // (documenten zonder pad worden overgeslagen); alleen in de desktop-app.
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    // Het interval volgt de instellingen, ook als die later laden of wijzigen (knownbug 298).
    return startAutoSaveTimer(useAppStore, () => {
      // Alleen native bestanden en niet tijdens "Opslaan / Niet opslaan" (knownbugs 120, 281).
      if (shouldAutoSave(useAppStore.getState(), closingWindow.current || isUnsavedDialogOpen())) {
        void saveFileForClose();
      }
    });
  }, [saveFileForClose]);

  // Intercept window close and show 3-button dialog if unsaved changes
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    (async () => {
      try {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        unlisten = await win.onCloseRequested(async (event) => {
          if (!useAppStore.getState().documents.some(d => d.isModified)) return;
          event.preventDefault();
          if (closingWindow.current) return;
          closingWindow.current = true;
          try {
            await confirmAndCloseWindow(showUnsavedChangesDialog, saveFileForClose, () => win.destroy());
          } finally { closingWindow.current = false; }
        });
      } catch {
        // Not in Tauri environment
      }
    })();
    return () => { unlisten?.(); };
  }, [t]);

  const [startSidebarOpen, setStartSidebarOpen] = useState(false);
  const projectDrawerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!startSidebarOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    projectDrawerRef.current?.querySelector<HTMLButtonElement>('.start-sidebar-close-btn')?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setStartSidebarOpen(false); }
      if (event.key !== 'Tab') return;
      const buttons = projectDrawerRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
      if (!buttons?.length) return;
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handleKey, true);
    return () => { document.removeEventListener('keydown', handleKey, true); previousFocus?.focus(); };
  }, [startSidebarOpen]);

  const leftPanelWidth = useAppStore(s => s.leftPanelWidth);
  const setLeftPanelWidth = useAppStore(s => s.setLeftPanelWidth);
  const leftPanelOpen = showSchedulePanel;
  const setLeftPanelOpen = (open: boolean) => useAppStore.setState({ showSchedulePanel: open });
  const isLeftResizing = useRef(false);
  const rightPanelWidth = useAppStore(s => s.rightPanelWidth);
  const setRightPanelWidth = useAppStore(s => s.setRightPanelWidth);
  const rightPanelOpen = showPropertiesPanel;
  const setRightPanelOpen = (open: boolean) => useAppStore.setState({ showPropertiesPanel: open });
  // In Uitvoering staat de termijnstaat op de plek van Eigenschappen (issue #46): dat paneel gaat over een regel van de begroting.
  const ownSidePanel = activeContentTab === 'uitvoering';
  const [sidePanelElement, setSidePanelElement] = useState<HTMLElement | null>(null);
  const [sidePanelWidth, setSidePanelWidth] = useState(0);
  const sidePanelSlot = useMemo(() => ({ element: sidePanelElement, onWidth: setSidePanelWidth }), [sidePanelElement]);
  const rightInset = ownSidePanel ? sidePanelWidth : rightPanelOpen ? rightPanelWidth : 0;
  const isRightResizing = useRef(false);

  useEffect(() => {
    applyTheme(theme);
    return followSystemTheme(theme);
  }, [theme]);

  // Left panel resize handler
  const handleLeftResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const panelLeft = e.currentTarget.parentElement?.getBoundingClientRect().left ?? 0;
    isLeftResizing.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isLeftResizing.current) return;
      setLeftPanelWidth(Math.max(160, Math.min(480, ev.clientX - panelLeft)));
    };

    const handleMouseUp = () => {
      isLeftResizing.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  }, []);

  // Right panel resize handler
  const handleRightResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isRightResizing.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isRightResizing.current) return;
      setRightPanelWidth(Math.max(200, Math.min(540, window.innerWidth - ev.clientX)));
    };

    const handleMouseUp = () => {
      isRightResizing.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
    };

    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", handleMouseUp);
  }, []);

  if (isMobile && !isDetachedWindow) {
    return (
      <>
        <HostFileDialog />
        <RecoveryBar />
        {activeDialog === 'priceUpdates' && <PriceUpdateDialog />}
        {activeDialog === 'resourcePrices' && <ResourcePriceDialog />}
        {activeDialog === 'revisions' && <RevisionDialog />}
        {hostError && <div className="oa-banner" role="alert">{hostError}</div>}
        <MobileWorkspace />
        <UnsavedChangesDialog open={unsavedDialog.open} fileName={unsavedDialog.fileName} onResult={handleUnsavedResult} />
      </>
    );
  }

  return (
    <div className="oa-app calc-studio-shell">
      <HostFileDialog />
      {activeDialog === 'priceUpdates' && <PriceUpdateDialog />}
      {activeDialog === 'resourcePrices' && <ResourcePriceDialog />}
      {activeDialog === 'revisions' && <RevisionDialog />}
      {!hostedPresentation && <TitleBar onSettingsClick={() => setSettingsOpen(true)} onFeedbackClick={() => setFeedbackOpen(true)} />}
      {/* Onder de titelbalk: het Bestand-menu en Help beginnen vast op 32px en liepen anders door de titelbalk heen. */}
      <RecoveryBar />
      {hostError && <div className="oa-banner" role="alert">{hostError}</div>}
      <Ribbon onFileTabClick={() => setBackstageOpen(true)} />
      <FileTabBar />
      {isDetachedWindow && (
        <div
          className="dock-handle"
          draggable
          onDragStart={handleDockDragStart}
          onClick={() => void handleDockClick()}
          title={t('dragToDock')}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M4 2v12M8 6l-4 4 4 4" />
          </svg>
          <span>{t('dockToMain')}</span>
        </div>
      )}
      <div className="content">
        <WorkspaceNavigation onStart={() => setStartSidebarOpen(value => !value)} onSettings={() => setSettingsOpen(true)} />
        {startSidebarOpen && (
          <div className="workspace-project-drawer" data-help-topic="first-estimate" ref={projectDrawerRef} role="dialog" aria-modal="true" aria-label={t('start')}>
            <button className="workspace-drawer-scrim" aria-label={t('close')} onClick={() => setStartSidebarOpen(false)} />
            <StartSidebar onLoadVoorbeeld={() => { loadVoorbeeldBudget(); setStartSidebarOpen(false); }} onClose={() => setStartSidebarOpen(false)} />
          </div>
        )}

        {noDocuments ? (
          <div className="start-empty-main">
            <h3>{t("appName")}</h3>
            <p>{t('noDocumentHint')}</p>
            <div className="start-empty-actions">
              <button className="oa-button oa-button--primary" onClick={newFile}>{t('newBudget')}</button>
              <button className="oa-button" onClick={() => void openFile()}>{t('open')}</button>
            </div>
          </div>
        ) : (
        <>
        {/* Left panel — Schedule Structure (always collapsible tab visible) */}
        {!leftPanelOpen && (
          <button
            className="left-panel-collapsed-tab"
            onClick={() => setLeftPanelOpen(true)}
            title={t("explorer")}
          >
            <span>{t("explorer")}</span>
          </button>
        )}
        {leftPanelOpen && (
          <aside className="left-panel" style={{ width: leftPanelWidth }}>
            <div className="left-panel-toolbar">
              <span className="left-panel-title">{t("explorer")}</span>
              <button
                className="left-panel-close-btn"
                onClick={() => setLeftPanelOpen(false)}
                title={t('collapse')}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M10.78 4.22a.75.75 0 010 1.06L8.06 8l2.72 2.72a.75.75 0 11-1.06 1.06L6.94 8.53a.75.75 0 010-1.06l2.78-2.78a.75.75 0 011.06 0z"/>
                  <path d="M6.78 4.22a.75.75 0 010 1.06L4.06 8l2.72 2.72a.75.75 0 11-1.06 1.06L2.94 8.53a.75.75 0 010-1.06l2.78-2.78a.75.75 0 011.06 0z"/>
                </svg>
              </button>
            </div>
            <div className="left-panel-body">
              <SchedulePanel />
            </div>
            <div className="left-panel-resize" onMouseDown={handleLeftResizeMouseDown} />
          </aside>
        )}

        <main className="main-view">
          <WorkspaceHeader />
          <WorkspaceLayoutBar />
          <div className="workspace-body">
          {activeContentTab === 'grid' && <ReviewReturnBar />}
          {activeContentTab === 'spreadsheet' && <SpreadsheetReturnBar />}
          {activeContentTab === 'spreadsheet' ? (
            activeSubSheetId && hasActiveSubSheet ? (
              <SubSheetEditor sheetId={activeSubSheetId} />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, gap: 12 }}>
                <span style={{ color: 'var(--theme-text-muted)', fontSize: 14 }}>{t('app.spreadsheetEmpty')}</span>
                <button
                  style={{ padding: '8px 20px', background: '#F08C0A', color: '#1C1917', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}
                  onClick={() => {
                    const id = useAppStore.getState().addSubSheet();
                    useAppStore.getState().setActiveContentTab('spreadsheet');
                    useAppStore.getState().setActiveSubSheet(id);
                  }}
                >
                  {t('app.newSheet')}
                </button>
              </div>
            )
          ) : activeContentTab === 'grid' && splitView && splitDocumentId ? (
            <div className="split-view-container">
              <div className="split-view-left">
                <CostGrid />
              </div>
              <div className="split-divider" />
              <div className="split-view-right">
                <SplitGridPane documentId={splitDocumentId} onClose={() => setSplitDocumentId(null)} />
              </div>
            </div>
          ) : (
            <>
              {activeContentTab === 'grid' && <CostGrid />}
              {activeContentTab === 'review' && <ReviewCenter />}
              {assistantOn && activeContentTab === 'promptBudget' && <PromptBudgetWorkspace />}
              {activeContentTab === 'wizard' && <CalculationWizard />}
              {activeContentTab === 'urenstaart' && <UrenStaartView />}
              {activeContentTab === 'rapport' && <ReportPreview />}
              {activeContentTab === 'uitvoering' && <SidePanelContext.Provider value={sidePanelSlot}><ExecutionView /></SidePanelContext.Provider>}
              {activeContentTab === 'ifc' && <IfcPreview />}
              {activeContentTab === 'offerte' && <OfferteView />}
              {activeContentTab === 'viewer3d' && <LoadFailureBoundary onClose={showGrid}><Suspense fallback={<div role="status">…</div>}><ThreeDViewer /></Suspense></LoadFailureBoundary>}
              {activeContentTab === 'pdf' && <LoadFailureBoundary onClose={showGrid}><Suspense fallback={<div role="status">…</div>}><PdfViewer format="pdf" /></Suspense></LoadFailureBoundary>}
              {activeContentTab === 'cad' && <LoadFailureBoundary onClose={showGrid}><Suspense fallback={<div role="status">…</div>}><PdfViewer format="dxf" /></Suspense></LoadFailureBoundary>}
            </>
          )}
          {/* Bottom tab bar: Begroting + Blad N + "+" — shown on grid & spreadsheet views */}
          <SubSheetTabBar />
          </div>
        </main>

        {/* Right panel — Properties, or the panel of the view itself */}
        {ownSidePanel && <div className="right-panel-slot" ref={setSidePanelElement} />}
        {!ownSidePanel && !rightPanelOpen && (
          <button
            className="right-panel-collapsed-tab"
            onClick={() => setRightPanelOpen(true)}
            title={t("properties")}
          >
            <span>{t("properties")}</span>
          </button>
        )}
        {!ownSidePanel && rightPanelOpen && (
          <aside className="right-panel" style={{ width: rightPanelWidth }}>
            <div className="right-panel-resize" onMouseDown={handleRightResizeMouseDown} />
            <div className="right-panel-toolbar">
              <span className="right-panel-title">{t("properties")}</span>
              <button
                className="right-panel-close-btn"
                onClick={() => setRightPanelOpen(false)}
                title={t('collapse')}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M5.22 4.22a.75.75 0 011.06 0l2.78 2.78a.75.75 0 010 1.06l-2.78 2.78a.75.75 0 11-1.06-1.06L7.94 8 5.22 5.28a.75.75 0 010-1.06z"/>
                  <path d="M9.22 4.22a.75.75 0 011.06 0l2.78 2.78a.75.75 0 010 1.06l-2.78 2.78a.75.75 0 11-1.06-1.06L11.94 8 9.22 5.28a.75.75 0 010-1.06z"/>
                </svg>
              </button>
            </div>
            <div className="right-panel-body">
              <PropertiesPanel />
            </div>
          </aside>
        )}
        </>
        )}
      </div>
      {/* Floating chat button + panel — bottom right */}
      {assistantOn && showChatBubble && !showChatPanel && activeContentTab !== 'promptBudget' && activeContentTab !== 'wizard' && (
        <button
          className="chat-fab"
          data-help-topic="assistant"
          onClick={() => useAppStore.getState().toggleChatPanel()}
          title={t('app.chatAssistant')}
          style={{ right: rightInset + 20 }}
        >
          💬
        </button>
      )}
      {assistantOn && showChatPanel && activeContentTab !== 'promptBudget' && activeContentTab !== 'wizard' && (
        <div className="chat-floating">
          <ChatPanel />
        </div>
      )}
      <StatusBar />
      <Backstage
        open={backstageOpen}
        onClose={() => { setBackstageOpen(false); setHelpRequest(null); }}
        onOpenSettings={() => setSettingsOpen(true)}
        helpRequest={helpRequest}
      />
      {tourOpen && (
        <LoadFailureBoundary onClose={() => setTourOpen(false)}>
          <Suspense fallback={null}>
            <HelpTour onClose={() => setTourOpen(false)} onLoadSample={openSampleBudget} />
          </Suspense>
        </LoadFailureBoundary>
      )}
      {tutorialId && (
        <LoadFailureBoundary key={tutorialId} onClose={() => setTutorialId(null)}>
          <Suspense fallback={null}>
            <HelpTutorial key={tutorialId} id={tutorialId} onClose={() => setTutorialId(null)} />
          </Suspense>
        </LoadFailureBoundary>
      )}
      {welcomeOpen && (
        <LoadFailureBoundary onClose={() => answerWelcome(false)}>
          <Suspense fallback={null}>
            <WelcomeDialog onTour={() => answerWelcome(true)} onClose={() => answerWelcome(false)} />
          </Suspense>
        </LoadFailureBoundary>
      )}
      <SettingsDialog
        open={settingsOpen}
        tab={settingsTab}
        onClose={() => { setSettingsOpen(false); setSettingsTab(undefined); }}
        theme={theme}
        onThemeChange={(t: string) => { setTheme(t as typeof theme); updateSettings({ theme: t as any }); }}
      />
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <UnsavedChangesDialog open={unsavedDialog.open} fileName={unsavedDialog.fileName} onResult={handleUnsavedResult} />
      <ResourcePicker />
      <QuantityOriginDialog />
      <WizardModal open={activeDialog === 'wizard'} onClose={closeDialog} />
      {activeDialog === 'costRecipe' && <CostRecipeDialog open onClose={closeDialog} />}
    </div>
  );
}

export default App;
