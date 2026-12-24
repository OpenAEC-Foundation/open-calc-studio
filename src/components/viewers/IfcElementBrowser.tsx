import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TakeoffModel } from '@/services/ifc/ifcTakeoff';
import { EMPTY_IFC_LINKS, filterIfcElements, UNLINKED_IFC_ELEMENTS, type IfcElementFilter, type IfcLinkedItem, type IfcLinks } from '@/services/ifc/elementFilter';

const PAGE_SIZE = 100;
const NO_FILTER: Required<IfcElementFilter> = { search: '', type: '', link: '' };
export function IfcElementBrowser({ model, selected, run, links = EMPTY_IFC_LINKS, onFilterChange, onOpenItem }: {
  model: TakeoffModel; selected: number[]; run: (action: string, params: Record<string, unknown>) => unknown;
  /** Rows that already use an element (#161): shown per element and as a filter. */
  links?: IfcLinks;
  onFilterChange?: (filter: Required<IfcElementFilter>) => void;
  onOpenItem?: (itemId: string) => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState(NO_FILTER);
  const [page, setPage] = useState(0);
  const { search, type, link } = filter;
  const filtered = useMemo(() => filterIfcElements(model.elements, search, { type, link }, links), [model.elements, search, type, link, links]);
  const unlinked = useMemo(() => filterIfcElements(model.elements, '', { link: UNLINKED_IFC_ELEMENTS }, links).length, [model.elements, links]);
  const types = useMemo(() => [...new Set(model.elements.map(element => element.type))].sort(), [model.elements]);
  const linkedItems = useMemo(() => {
    const byId = new Map<string, IfcLinkedItem>();
    for (const list of links.values()) for (const item of list) byId.set(item.itemId, item);
    return [...byId.values()].sort((a, b) => a.nr.localeCompare(b.nr, undefined, { numeric: true }) || a.description.localeCompare(b.description));
  }, [links]);
  const itemLabel = (item: IfcLinkedItem) => item.nr || item.description || t('ifc.itemWithoutNumber');
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1), start = currentPage * PAGE_SIZE;
  const filtering = !!(search || type || link);
  function changeFilter(next: Partial<IfcElementFilter>) {
    const merged = { ...filter, ...next };
    setFilter(merged);
    setPage(0);
    onFilterChange?.(merged);
  }
  return <div className="ifc-elements">
    <div className="ifc-element-filters">
      <input aria-label={t('workspace.ifc.search')} placeholder={t('workspace.ifc.searchHint')} value={search} onChange={event => changeFilter({ search: event.target.value })} />
      <select aria-label={t('ifc.filterType')} value={type} onChange={event => changeFilter({ type: event.target.value })}>
        <option value="">{t('ifc.allTypes')}</option>
        {types.map(value => <option key={value} value={value}>{value}</option>)}
      </select>
      <select aria-label={t('ifc.filterLink')} value={link} onChange={event => changeFilter({ link: event.target.value })}>
        <option value="">{t('ifc.allLinks')}</option>
        <option value={UNLINKED_IFC_ELEMENTS}>{t('ifc.unlinkedCount', { n: unlinked })}</option>
        {link && link !== UNLINKED_IFC_ELEMENTS && !linkedItems.some(item => item.itemId === link) && <option value={link}>{t('ifc.itemWithoutNumber')}</option>}
        {linkedItems.map(item => <option key={item.itemId} value={item.itemId}>{[item.nr, item.description].filter(Boolean).join(' · ') || t('ifc.itemWithoutNumber')}</option>)}
      </select>
      <button type="button" disabled={!filtering} onClick={() => changeFilter(NO_FILTER)}>{t('ifc.clearFilters')}</button>
    </div>
    <span>{model.fileName} · {t('workspace.ifc.selected', { count: selected.length })}</span>
    <div className="ifc-element-tools">
      {/* The link filter only lives here, so its result is selected by ID; search and type go through the command. */}
      <button disabled={!filtered.length} onClick={() => link
        ? run('select', { elementIds: filtered.map(element => element.expressId) })
        : run('selectFiltered', { search, type })}>{t('ifc.selectFiltered', { count: filtered.length })}</button>
      <button disabled={!selected.length} onClick={() => run('select', { elementIds: [] })}>{t('ifc.clearSelection')}</button>
    </div>
    <p role="status">{t('ifc.shown', { from: filtered.length ? start + 1 : 0, to: Math.min(start + PAGE_SIZE, filtered.length), count: filtered.length, total: model.elements.length })}</p>
    <div className="ifc-element-list">{filtered.slice(start, start + PAGE_SIZE).map(element => <div key={element.id} className="ifc-element-row">
      <label><input type="checkbox" checked={selectedSet.has(element.expressId)} onChange={() => run('select', { elementIds: selectedSet.has(element.expressId) ? selected.filter(id => id !== element.expressId) : [...selected, element.expressId] })} />{element.type} · {element.name}</label>
      {(links.get(element.expressId) ?? []).map(item => onOpenItem
        ? <button type="button" key={item.itemId} className="ifc-linked-item" title={t('ifc.goToItem', { item: [item.nr, item.description].filter(Boolean).join(' ') })} onClick={() => onOpenItem(item.itemId)}>{itemLabel(item)}</button>
        : <span key={item.itemId} className="ifc-linked-item" title={item.description}>{itemLabel(item)}</span>)}
    </div>)}</div>
    <div className="ifc-element-pages"><button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>{t('ifc.previousPage')}</button><span>{currentPage + 1} / {pages}</span><button disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>{t('ifc.nextPage')}</button></div>
  </div>;
}
