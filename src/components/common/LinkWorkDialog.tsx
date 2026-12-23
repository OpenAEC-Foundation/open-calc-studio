import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { runCommand } from '@/commands/buttons';
import { sameValue } from '@/commands/sameValue';
import { filterWorks, projectWorks, type ProjectWork } from '@/services/ifcx/projectWorks';
import { itemLabel, modelObjectPath } from '@/services/ifc/sharedEstimate';
import { useAppStore, useAppStoreFields } from '@/state/appStore';
import Modal from './Modal';
import './ExcelCellPicker.css';
import './LinkWorkDialog.css';

/** Zoveel namen passen op een regel; de rest staat in de hovertekst. */
const NAMES = 8;
const some = (names: string[]) => names.slice(0, NAMES).join(', ') + (names.length > NAMES ? ', …' : '');

/** De bouwdelen die in de 3D-weergave geselecteerd zijn, met het pad waaronder een werk ze noemt. */
function useSelectedElements(): ReadonlySet<string> {
  const documentId = useAppStore((s) => s.activeDocumentId);
  const hasModel = useAppStore((s) => !!s.schedule.ifcTakeoff?.models.length);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!hasModel) return;
    let open = true;
    void import('@/services/ifc/ifcLiteWorkspace').then(({ getIfcSession }) => {
      const session = getIfcSession(documentId);
      if (!open || !session?.selected.length) return;
      const ids = new Set(session.selected);
      setSelected(new Set(session.model.elements.filter((element) => ids.has(element.expressId)).map((element) => modelObjectPath(session.model, element))));
    });
    return () => { open = false; };
  }, [documentId, hasModel]);
  return selected;
}

/** Kiest de werkzaamheid waar een post over gaat, of maakt een nieuwe (#249). */
export function LinkWorkDialog({ rowId, onClose }: { rowId: string; onClose: () => void }) {
  const { t } = useTranslation(['grid', 'dialogs']);
  const group = useId();
  const { items, schedule, documents, activeDocumentId } = useAppStoreFields('items', 'schedule', 'documents', 'activeDocumentId');
  const doc = documents.find((entry) => entry.id === activeDocumentId);
  const item = items.find((entry) => entry.id === rowId);
  const file = doc?.ifcxSource?.text;
  const works = useMemo(() => projectWorks(schedule, items, file), [schedule, items, file]);
  const selectedElements = useSelectedElements();

  const linked = item?.workReferences ?? [];
  const current = works.find((work) => (linked.length ? linked.length === 1 && work.id === linked[0].work : work.rowIds.includes(rowId)));
  const [workId, setWorkId] = useState(current?.id);
  /** De gekozen bouwdelen; `null` is het hele werk. */
  const [part, setPart] = useState<string[] | null>(linked.length === 1 ? linked[0].elements ?? null : null);
  const [search, setSearch] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  /** De naam van een nieuwe werkzaamheid; `null` zolang er een uit de lijst wordt gekozen. */
  const [name, setName] = useState<string | null>(null);

  const sourceOf = (work: ProjectWork) => (work.source === 'model' ? t('grid:work.fromModel') : work.source === 'file' && doc ? doc.fileName : 'Open Calc Studio');
  const shown = filterWorks(works, search, sourceOf, onlySelected ? selectedElements : undefined);
  const chosen = shown.find((work) => work.id === workId);
  const elements = part && chosen && part.length < chosen.elements.length ? part : undefined;
  const unchanged = !!chosen && chosen.id === current?.id && sameValue(elements, linked[0]?.elements);
  const ready = name !== null ? !!name.trim() : !!chosen && part?.length !== 0 && !unchanged;
  const replaced = linked.map((reference) => works.find((work) => work.id === reference.work)?.name ?? reference.work);

  const confirm = () => {
    if (!ready) return;
    void (name !== null
      ? runCommand('work.add', { name: name.trim(), rowId }, t('grid:work.title'))
      : runCommand('work.link', { rowId, workId: chosen!.id, elements }, t('grid:work.title')));
    onClose();
  };
  const rowName = (id: string) => { const row = items.find((entry) => entry.id === id); return (row && itemLabel(row)) || id; };

  const details = (work: ProjectWork): [string, string[]][] => [
    [t('grid:work.elements', { count: work.elements.length }), work.elements.map((element) => element.name)],
    [t('grid:work.planning'), work.tasks],
    [t('grid:work.items'), work.rowIds.map(rowName)],
  ];

  if (!item) return null;
  return (
    <Modal open onClose={onClose} title={`${t('grid:work.title')}: ${itemLabel(item)}`} className="link-work-dialog">
      {name === null ? (
        <>
          {works.length > 0 && (
            <div className="link-work-tools">
              <input type="text" autoFocus value={search} placeholder={t('grid:work.search')} aria-label={t('grid:work.search')} onChange={(event) => setSearch(event.target.value)} />
              {selectedElements.size > 0 && (
                <label><input type="checkbox" checked={onlySelected} onChange={(event) => setOnlySelected(event.target.checked)} />{t('grid:work.onlySelected', { count: selectedElements.size })}</label>
              )}
            </div>
          )}
          <div className="link-work-list" role="radiogroup" aria-label={t('grid:work.title')}>
            {shown.length === 0 && <p className="link-work-empty">{t(works.length === 0 ? 'grid:work.empty' : 'grid:work.noMatch')}</p>}
            {shown.map((work) => (
              <div key={work.id} className="link-work-row">
                <label>
                  <input type="radio" name={group} checked={work.id === workId} onChange={() => { setWorkId(work.id); setPart(null); }} />
                  <span>
                    <span className="link-work-name">{work.name}</span>
                    <span className="link-work-detail">{sourceOf(work)}</span>
                    {details(work).filter(([, names], index) => index === 0 || names.length > 0).map(([label, names]) => (
                      <span key={label} className="link-work-detail" title={names.length > NAMES ? names.join(', ') : undefined}>{names.length > 0 ? `${label}: ${some(names)}` : label}</span>
                    ))}
                  </span>
                </label>
                {work.id === workId && work.elements.length > 1 && (
                  <div className="link-work-part">
                    <label><input type="checkbox" checked={part !== null} onChange={(event) => setPart(event.target.checked ? [] : null)} />{t('grid:work.part')}</label>
                    {part && (
                      <div className="link-work-elements" role="group" aria-label={t('grid:work.part')}>
                        {work.elements.map((element) => (
                          <label key={element.id}>
                            <input type="checkbox" checked={part.includes(element.id)}
                              onChange={(event) => setPart(event.target.checked ? [...part, element.id] : part.filter((id) => id !== element.id))} />{element.name}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="link-work-new">
          <label htmlFor={`${group}-name`}>{t('grid:work.name')}</label>
          <input id={`${group}-name`} type="text" autoFocus value={name} onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); confirm(); } }} />
        </div>
      )}
      {replaced.length > 0 && ready && <p className="link-work-replaces">{t('grid:work.replaces', { names: replaced.join(', ') })}</p>}
      <div className="modal-footer">
        {name === null && <button type="button" className="modal-btn modal-btn-secondary link-work-add" onClick={() => setName(item.description)}>{t('grid:work.add')}</button>}
        <button type="button" className="modal-btn modal-btn-secondary" onClick={() => (name === null ? onClose() : setName(null))}>{t('dialogs:costItemPicker.cancel')}</button>
        <button type="button" className="modal-btn modal-btn-primary" disabled={!ready} onClick={confirm}>{t('dialogs:costItemPicker.link')}</button>
      </div>
    </Modal>
  );
}
