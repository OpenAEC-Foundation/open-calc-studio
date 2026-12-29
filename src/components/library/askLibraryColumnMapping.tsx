import i18n from '@/i18n/config';
import { uiText } from '@/i18n/uiText';
import { askColumnMapping } from '@/components/backstage/askColumnMapping';
import type { TabularData } from '@/services/importers';
import { detectLibraryMapping, LIBRARY_COLUMN_FIELDS, type LibraryColumnField, type LibraryColumnMapping } from '@/services/pricing/ownLibraryImport';
import { recalledLibraryMapping } from '@/services/pricing/libraryColumnMappings';
import { useAppStore } from '@/state/appStore';
import type { ResourceType } from '@/types/costModel';
import { CURRENCY_CODES } from '@/utils/currencies';

/** What the user chose for a price list: its columns, and what the file itself does not tell. */
export interface LibraryTableChoice {
  columnMapping: LibraryColumnMapping;
  resourceType?: ResourceType;
  currency?: string;
}

const TYPES: ResourceType[] = ['materiaal', 'arbeid', 'materieel', 'onderaannemer', 'overig'];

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
  // A supplier's list is material; what the file says about an article goes first.
  let resourceType: ResourceType = 'materiaal';
  let currency = defaultListCurrency(libraryCurrency);
  const currencies = CURRENCY_CODES.includes(currency as never) ? CURRENCY_CODES : [currency, ...CURRENCY_CODES];
  const columnMapping = await askColumnMapping<LibraryColumnField>(data, {
    fields: LIBRARY_COLUMN_FIELDS.map(field => ({ field, label: labels[field] ?? String(i18n.t(`dialogs:columnMapping.fields.${field}`)) })),
    initialMapping: recalledLibraryMapping(data.headers) ?? detectLibraryMapping(data.headers),
    requiredFields: ['code', 'description'],
    introduction: `${i18n.t('common:workspace.pricing.library')} — ${data.sourceName}`,
    requiredHint: `${i18n.t('dialogs:columnMapping.fields.code')} + ${i18n.t('dialogs:columnMapping.fields.description')}`,
    extra: mapping => (
      <div className="cmd-extra">
        <label>
          {uiText('pricing.listType', 'What is in this list?')}
          <select defaultValue={resourceType} onChange={e => { resourceType = e.target.value as ResourceType; }}>
            {TYPES.map(type => <option key={type} value={type}>{i18n.t(`dialogs:resourceTypes.${type}`)}</option>)}
          </select>
        </label>
        {!mapping.includes('currency') && (
          <label>
            {uiText('pricing.listCurrency', 'Currency of the prices')}
            <select defaultValue={currency} onChange={e => { currency = e.target.value; }}>
              {currencies.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
        )}
      </div>
    ),
  });
  return columnMapping && { columnMapping, resourceType, currency };
}
