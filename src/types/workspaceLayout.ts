import type { ContentTab, GridView } from '@/state/slices/uiSlice';

/**
 * Het scherm Samenvatting is vervallen (#128): de bedragen staan ook in het
 * Bouw 1-rapport. Een bewaarde indeling of een oude MCP-aanroep die er nog
 * naar wijst, komt uit bij Rapporten.
 */
export const migrateRemovedContentTab = (tab: unknown): unknown => tab === 'samenvatting' ? 'rapport' : tab;

export interface WorkspaceLayout {
  id: string;
  name: string;
  activeContentTab: ContentTab;
  showSchedulePanel: boolean;
  showPropertiesPanel: boolean;
  showChatPanel: boolean;
  leftPanelWidth: number;
  rightPanelWidth: number;
  ifcSplitPercent: number;
  gridView: GridView;
  gridZoom: number;
  pdfZoom: number;
  hiddenColumns: Record<string, boolean>;
}
