import type { PageSize } from '@/state/slices/uiSlice';
import { localStore } from './browserStorage';
import { storeGet, storeSet } from './store';
import { migrateRemovedContentTab, type WorkspaceLayout } from '@/types/workspaceLayout';
import type { NumberFormatPreference } from './formatting';

export interface AppSettings {
  theme: string;
  locale: string;
  /**
   * Taal van afdrukken en PDF-rapporten. "auto" = volg de interfacetaal;
   * anders een taalcode uit LANGUAGES. Los van `locale`, zodat een bureau
   * met een Engelse interface toch Nederlandse rapporten kan afdrukken.
   */
  reportLocale: string;
  /**
   * Getalnotatie (issue #65): "auto" = volg de interfacetaal, of vast
   * "nl-NL" (1.234,56) / "en-US" (1,234.56). Zie loadSettings voor de
   * standaard bij bestaande installaties.
   */
  numberFormat: NumberFormatPreference;
  currency: string;
  autoSave: boolean;
  autoSaveInterval: number;
  /**
   * The built-in extension Prompt & Estimate (#307): the assistant and everything that
   * belongs to it. Off by default; while it is off nothing of it shows in the app.
   * The person switches it on, not another program.
   * @internal
   */
  assistantEnabled: boolean;
  /** De ronde chatknop rechtsonder, standaard uit. Uit = alleen nog via de werkplek "Prompt & Begroot". */
  showChatBubble: boolean;
  recentFiles: string[];
  workspaceLayouts?: WorkspaceLayout[];
  /**
   * Country chosen last in Project details (issue #115): new estimates start
   * with it. '' = "Not set" was chosen. Unset: guess from this computer.
   */
  lastCountry?: string;
  /** Explicit report paper preference; absent on first start (#176). */
  reportPageSize?: PageSize;
  lastWorkspaceLayoutId?: string | null;
  /** Expand the closing calculation below the estimate grid (#151). */
  gridTotalsExpanded?: boolean;
  /** The sum of the selected line below the grid (#173), in every view. Off by default. */
  showSumBar: boolean;
  /**
   * The welcome of a first start, which offers the tour, has been answered
   * (#156). See loadSettings for installations from before the welcome.
   */
  welcomeSeen?: boolean;
  /** Exercises of the help the user has finished (ids of `TUTORIALS`); the help marks them as done. */
  tutorialsDone?: string[];
  /** Your own company: every new estimate starts with it (#197 follow-up). */
  companyDefaults?: import('@/services/company/companyDetails').CompanyDefaults;
  /** Changes to your company in an estimate also become the default. Unset = on. */
  companyRemember?: boolean;
  /** New estimates start with these report logos (#192). Only kept while `reportLogoRemember` is on. */
  reportLogoDefaults?: { logoLeft: string; logoRight: string };
  /** Report logos chosen in an estimate become the logos of new estimates. Unset = off. */
  reportLogoRemember?: boolean;
  /**
   * The AI model of the user's own for the assistant; unset = none. Its key is not here but in the credential store of
   * the operating system. Another program cannot set it: it decides where the estimate is sent.
   * @internal
   */
  aiModel?: import('@/services/assistant/ownModel').OwnModel | null;
}

const SETTINGS_KEY = 'settings';

export const defaultSettings: AppSettings = {
  theme: 'light',
  // Engels als standaard: de live demo en nieuwe installaties openen voor
  // iedereen in dezelfde, internationaal leesbare taal. Wie een eerdere
  // keuze heeft opgeslagen, houdt die.
  locale: 'en',
  reportLocale: 'auto',
  numberFormat: 'auto',
  currency: 'EUR',
  autoSave: false,
  autoSaveInterval: 300000,
  assistantEnabled: false,
  showChatBubble: false,
  showSumBar: false,
  recentFiles: [],
};

export async function loadSettings(): Promise<AppSettings> {
  const stored = await storeGet<AppSettings>(SETTINGS_KEY);
  const settings = stored ? { ...defaultSettings, ...stored } : { ...defaultSettings };
  // Bestaande installatie van vóór de instelling: daar las en toonde de app
  // getallen altijd als 1.234,56, ook met een Engelse interface. Houd dat zo,
  // anders wordt "2,500" ineens 2500 in plaats van 2,5. Nieuwe installaties
  // (nog niets opgeslagen) volgen de app-taal.
  if (stored && stored.numberFormat === undefined) settings.numberFormat = 'nl-NL';
  // An installation from before the welcome is not a first start: its user
  // knows the program, so only a new installation is offered the tour.
  if (stored && stored.welcomeSeen === undefined) settings.welcomeSeen = true;
  settings.workspaceLayouts = sanitizeWorkspaceLayouts(settings.workspaceLayouts);
  // Earlier versions read a Claude key from here, without a screen to enter it. A key does not belong in this storage.
  localStore.removeItem('ocs-anthropic-key');
  return settings;
}

export function sanitizeWorkspaceLayouts(input: unknown): WorkspaceLayout[] {
  if (!Array.isArray(input)) return [];
  const views = new Set(['wizard', 'grid', 'review', 'promptBudget', 'urenstaart', 'rapport', 'uitvoering', 'ifc', 'spreadsheet', 'viewer3d', 'pdf']);
  const seen = new Set<string>(['measure', 'estimate', 'review']);
  // Een indeling die op het vervallen scherm Samenvatting stond blijft bewaard en opent Rapporten; Offerte (#129) opent de begroting.
  const migrated = input.map(layout => layout && typeof layout === 'object' ? { ...layout, activeContentTab: layout.activeContentTab === 'offerte' ? 'grid' : migrateRemovedContentTab(layout.activeContentTab) } : layout);
  return migrated.filter((layout): layout is WorkspaceLayout => {
    if (!layout || typeof layout !== 'object' || typeof layout.id !== 'string' || !layout.id || seen.has(layout.id) || typeof layout.name !== 'string' || !layout.name.trim() || !views.has(layout.activeContentTab)) return false;
    if (!['showSchedulePanel', 'showPropertiesPanel', 'showChatPanel'].every(key => typeof layout[key] === 'boolean')) return false;
    if (!['leftPanelWidth', 'rightPanelWidth', 'ifcSplitPercent', 'gridZoom', 'pdfZoom'].every(key => typeof layout[key] === 'number' && Number.isFinite(layout[key]))) return false;
    if (!['st', 'wpcalc', 'inschrijfstaat', 'simple'].includes(layout.gridView)) return false;
    seen.add(layout.id); return true;
  }).slice(0, 20).map(layout => ({ ...layout, name: layout.name.trim().slice(0, 80), leftPanelWidth: Math.max(160, Math.min(480, layout.leftPanelWidth)), rightPanelWidth: Math.max(200, Math.min(540, layout.rightPanelWidth)), ifcSplitPercent: Math.max(30, Math.min(70, layout.ifcSplitPercent)), gridZoom: Math.max(50, Math.min(200, layout.gridZoom)), pdfZoom: Math.max(.25, Math.min(5, layout.pdfZoom)), hiddenColumns: Object.fromEntries(Object.entries(layout.hiddenColumns ?? {}).filter(([key, value]) => key.length < 100 && typeof value === 'boolean').slice(0, 200)) }));
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await storeSet(SETTINGS_KEY, settings);
}
