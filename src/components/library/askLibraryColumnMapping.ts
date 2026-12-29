import i18n from '@/i18n/config';
import { uiText } from '@/i18n/uiText';
import { askColumnMapping } from '@/components/backstage/askColumnMapping';
import type { TabularData } from '@/services/importers';
import { detectLibraryMapping, LIBRARY_COLUMN_FIELDS, type LibraryColumnField, type LibraryColumnMapping } from '@/services/pricing/ownLibraryImport';
import { recalledLibraryMapping } from '@/services/pricing/libraryColumnMappings';
import { useAppStore } from '@/state/appStore';
import type { ResourceType } from '@/types/costModel';

/** The columns the user chose for a price list, and what applies when the file does not tell. */
export interface LibraryTableChoice {
  columnMapping: LibraryColumnMapping;
  resourceType?: ResourceType;
  currency?: string;
}

/** Currency of a list that does not state one: the open estimate's, or the library's own on an update. */
export const defaultListCurrency = (libraryCurrency?: string): string => libraryCurrency ?? useAppStore.getState().schedule.currency;

export async function askLibraryColumnMapping(data: TabularData, libraryCurrency?: string): Promise<LibraryTableChoice | null> {
  const labels: Partial<Record<LibraryColumnField, string>> = {
    type: i18n.t('common:propertiesPanel.fields.resourceType'),
    category: i18n.t('common:workspace.pricing.category'),
    priceDate: i18n.t('common:workspace.pricing.date'),
    source: i18n.t('common:workspace.pricing.source'),
    currency: i18n.t('common:projectInfo.currency'),
    vatBasis: i18n.t('common:workspace.pricing.vatBasis'),
    priceQuantity: uiText('pricing.priceQuantity', 'Price is per (number)'),
  };
  const columnMapping = await askColumnMapping<LibraryColumnField>(data, {
    fields: LIBRARY_COLUMN_FIELDS.map(field => ({ field, label: labels[field] ?? String(i18n.t(`dialogs:columnMapping.fields.${field}`)) })),
    initialMapping: recalledLibraryMapping(data.headers) ?? detectLibraryMapping(data.headers),
    requiredFields: ['code', 'description'],
    introduction: `${i18n.t('common:workspace.pricing.library')} — ${data.sourceName}`,
    requiredHint: `${i18n.t('dialogs:columnMapping.fields.code')} + ${i18n.t('dialogs:columnMapping.fields.description')}`,
  });
  // A supplier's list is material; what the file says about an article goes first.
  return columnMapping && { columnMapping, resourceType: 'materiaal', currency: defaultListCurrency(libraryCurrency) };
}
