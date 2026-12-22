import React, { useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SidePanelContext } from '@/components/layout/sidePanelSlot';
import { localStore } from '@/utils/browserStorage';
import { formatDecimals, formatNumberForEdit, getNumberLocale, parseLocaleNumber } from '@/utils/formatting';
import { isFrozen, milestonesTotal, milestoneTerm, parsePercent, termMilestones, type ChapterProgress } from '@/services/execution/executionStatement';
import type { PaymentCertificate } from '@/services/execution/paymentCertificate';
import { paymentCertificateLines } from '@/services/print/paymentCertificateHtml';
import type { ExecutionData, ExecutionTerm, PaymentMilestone } from '@/types/costModel';
import { Field } from './Field';
import { MoreButton } from './MoreButton';
import { parseAmount } from './parseAmount';

/**
 * What the client pays for one term (issue #46), next to its table. The
 * amount to pay stands on top and stays in view; under it, each behind a
 * heading that folds, what it is made of: the milestones, the variation
 * orders, and the calculation with the lines of the payment certificate.
 *
 * The client pays by the state of the work, or in fixed parts of the contract
 * sum: milestones (issue #142). There is no choice to make for it: the heading
 * Milestones is always there, and a first milestone is what starts paying in
 * parts; a line under the list goes back. A milestone is ticked in the term it was
 * reached in. It may belong to a chapter of the estimate; its details then say
 * how far that chapter is, and ticking stays with the user.
 *
 * The panel stands where Properties is in the other views, folds to the same
 * bar, and stays the way you left it, its headings too.
 */

const PANEL_KEY = 'ocs-term-panel-open';
const WIDTH_KEY = 'ocs-term-panel-width';
const SECTIONS_KEY = 'ocs-term-panel-sections';
/** Below this width of the window the table needs the room, so the panel starts folded until you choose. */
const AUTO_OPEN_MIN_WIDTH = 1500;
const clampWidth = (width: number) => Math.round(Math.max(350, Math.min(640, width)));

function startsOpen(): boolean {
  const saved = localStore.getItem(PANEL_KEY);
  return saved === '1' || saved === '0' ? saved === '1' : Math.min(window.innerWidth, window.screen?.availWidth || Infinity) >= AUTO_OPEN_MIN_WIDTH;
}

/** The headings of the panel. */
type SectionId = 'milestones' | 'orders' | 'calculation';
/** The headings you opened or folded yourself; the others stand as the way of paying asks. */
function savedSections(): Partial<Record<SectionId, boolean>> {
  try {
    const saved: unknown = JSON.parse(localStore.getItem(SECTIONS_KEY) ?? '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch { return {}; }
}

/** A part of the panel: a heading that folds, with what the part comes to on the same line. */
const Section: React.FC<{ id: SectionId; name: string; what?: string; total?: string; open: boolean; onToggle: (id: SectionId) => void; children: React.ReactNode }> = ({ id, name, what, total, open, onToggle, children }) => (
  <section className="exec-section" data-section={id}>
    <button type="button" className="panel-section-header exec-section-head" aria-expanded={open} onClick={() => onToggle(id)}>
      <svg className={`panel-section-chevron${open ? ' open' : ''}`} width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="2,3 5,7 8,3" /></svg>
      <span className="exec-section-name">{name}</span>
      {what && <span className="exec-section-what">{what}</span>}
      {total && <span className="exec-section-total">{total}</span>}
    </button>
    {open && <div className="exec-section-body">{children}</div>}
  </section>
);

const percentText = (percent: number) => `${formatDecimals(percent, 0, 2) || '0'}%`;
const shareText = (share: number | null) => `${formatDecimals((share ?? 0) * 100, 0, 1) || '0'}%`;
/** Two decimals at most: a share that comes from an amount is stored in full. */
const percentField = (percent: number) => (percent === 0 ? '' : formatNumberForEdit(Math.round(percent * 100) / 100));

const chapterName = (chapter: ChapterProgress) => [chapter.code, chapter.description].filter(Boolean).join(' ');

/** The double arrow of the side panels of the app. */
const CollapseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M5.22 4.22a.75.75 0 011.06 0l2.78 2.78a.75.75 0 010 1.06l-2.78 2.78a.75.75 0 11-1.06-1.06L7.94 8 5.22 5.28a.75.75 0 010-1.06z" />
    <path d="M9.22 4.22a.75.75 0 011.06 0l2.78 2.78a.75.75 0 010 1.06l-2.78 2.78a.75.75 0 11-1.06-1.06L11.94 8 9.22 5.28a.75.75 0 010-1.06z" />
  </svg>
);

export const TermPanel: React.FC<{
  execution: ExecutionData;
  term: ExecutionTerm;
  /** "Termijn 2", and its period and name. */
  title: string;
  subtitle: string;
  numbers: readonly number[];
  certificate: PaymentCertificate;
  chapters: readonly ChapterProgress[];
  /** The contract sum of this term, which the milestones are parts of. */
  contractSum: number;
  /** How far the work is up to this term, 1 = all of it; null when nothing is budgeted. */
  workShare: number | null;
  /** No sum was agreed in the project data: the contract sum is the total of the estimate. */
  estimated: boolean;
  /** The variation orders that count in this term, together. */
  agreed: number;
  /** The list of variation orders; null when a term that is closed has none. */
  orders: React.ReactNode;
  /** Goes up each time the orders are asked for elsewhere on screen: they then come into view. */
  showOrders: number;
  /** Next to milestones: the extra work that is paid by what the table says, by name; empty without any. */
  paidByTable: string;
  /** Why the term cannot be locked or opened again now; empty when it can. */
  blocked: string;
  money: (value: number) => string;
  onMilestones: (milestones: PaymentMilestone[]) => void;
  onReach: (milestoneId: string, reached: boolean) => void;
  onPayBy: (by: 'work' | 'milestones') => void;
  onOpenCertificate: () => void;
  onLock: () => void;
  onUnlock: () => void;
}> = ({ execution, term, title, subtitle, numbers, certificate, chapters, contractSum, workShare, estimated, agreed, orders, showOrders, paidByTable, blocked, money, onMilestones, onReach, onPayBy, onOpenCertificate, onLock, onUnlock }) => {
  const { t } = useTranslation();
  const { t: tr } = useTranslation('report');
  const frozen = isFrozen(execution, term.id);
  const byMilestones = !!termMilestones(execution, term.id);
  // A locked term shows the schedule it kept.
  const milestones = (term.locked ? term.locked.milestones : execution.milestones) ?? [];
  const at = execution.terms.indexOf(term);

  const listRef = useRef<HTMLUListElement>(null);
  /** Set by what adds a milestone: its name gets the focus. */
  const focusNew = useRef(false);
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    const names = listRef.current?.querySelectorAll<HTMLInputElement>('.exec-item-name');
    names?.[names.length - 1]?.focus();
  }, [milestones.length]);
  const slot = useContext(SidePanelContext);
  const [open, setOpen] = useState(startsOpen);
  const [width, setWidth] = useState(() => clampWidth(Number(localStore.getItem(WIDTH_KEY)) || 380));
  const onWidth = slot?.onWidth;
  useEffect(() => { onWidth?.(open ? width : 0); return () => onWidth?.(0); }, [onWidth, open, width]);
  /** Folding swaps the button for the bar and back: the focus goes along. */
  const toggleRef = useRef<HTMLButtonElement>(null);
  const focusToggle = useRef(false);
  useEffect(() => {
    if (!focusToggle.current) return;
    focusToggle.current = false;
    toggleRef.current?.focus();
  }, [open]);
  const [sections, setSections] = useState(savedSections);
  const isOpen = (id: SectionId) => sections[id] ?? (id === 'milestones' ? byMilestones : id === 'calculation' && !byMilestones);
  const setSection = (id: SectionId, next: boolean) => {
    const all = { ...sections, [id]: next };
    localStore.setItem(SECTIONS_KEY, JSON.stringify(all));
    setSections(all);
  };
  const toggleSection = (id: SectionId) => setSection(id, !isOpen(id));
  const scrollRef = useRef<HTMLDivElement>(null);
  /** The orders are asked for: open what hides them, and then bring them into view. */
  const seenOrders = useRef(showOrders);
  const [toOrders, setToOrders] = useState(0);
  useEffect(() => {
    if (seenOrders.current === showOrders) return;
    seenOrders.current = showOrders;
    localStore.setItem(PANEL_KEY, '1');
    setOpen(true);
    setSection('orders', true);
    setToOrders(showOrders);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only when asked for
  }, [showOrders]);
  useEffect(() => {
    if (!toOrders) return;
    const heading = scrollRef.current?.querySelector<HTMLElement>('[data-section="orders"] > button');
    heading?.scrollIntoView?.({ block: 'start' });
    heading?.focus();
  }, [toOrders]);
  const addRef = useRef<HTMLButtonElement>(null);
  const startResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const box = e.currentTarget.parentElement!.getBoundingClientRect();
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    let next = width;
    const move = (ev: MouseEvent) => { next = clampWidth(rtl ? ev.clientX - box.left : box.right - ev.clientX); setWidth(next); };
    const stop = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', stop);
      localStore.setItem(WIDTH_KEY, String(next));
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', stop);
  };
  /** The milestone whose details are folded out: the chapter it belongs to, and removing it. */
  const [openId, setOpenId] = useState<string | null>(null);

  const change = (id: string, patch: Partial<PaymentMilestone>) => onMilestones(milestones.map(milestone => (milestone.id === id ? { ...milestone, ...patch } : milestone)));
  const link = (id: string, chapterId: string) => onMilestones(milestones.map(milestone => {
    if (milestone.id !== id) return milestone;
    const { chapterId: _before, ...rest } = milestone;
    return chapterId ? { ...rest, chapterId } : rest;
  }));
  const add = () => {
    focusNew.current = true;
    onMilestones([...milestones, { id: crypto.randomUUID(), description: '', percent: 0 }]);
  };
  const payBy = (by: 'work' | 'milestones') => {
    // Without parts there is nothing to pay in: the first one comes along.
    if (by === 'milestones') { focusNew.current = milestones.length === 0; setSection('milestones', true); }
    onPayBy(by);
  };

  const left = 100 - milestonesTotal(milestones);
  const leftAmount = contractSum * left / 100;
  const isWhole = contractSum !== 0 ? Math.abs(leftAmount) < 0.005 : left === 0;
  // What is to pay stands on top; the calculation ends in the same amount.
  const lines = paymentCertificateLines(certificate, { t: tr, intlLocale: getNumberLocale() });
  const sumAfter = tr('certificate.contractSumAfter');
  const withVat = certificate.vat !== 0;
  const payable = lines[lines.length - 1];
  // What the contract still holds after this term; more work than the contract has nothing left.
  const leftToBill = certificate.contractSumAfter - certificate.valueToDate;
  const overSum = leftToBill < -0.005;
  const reachedNow = contractSum * milestonesTotal(milestones.filter(milestone => milestoneTerm(execution, milestone.id) === term.id)) / 100;
  const name = tr('views.termijnstaat');
  const openPanel = (next: boolean) => { localStore.setItem(PANEL_KEY, next ? '1' : '0'); focusToggle.current = true; setOpen(next); };
  const place = (panel: React.ReactElement) => (!slot ? panel : slot.element && createPortal(panel, slot.element));
  if (!open) {
    return place(
      <button ref={toggleRef} type="button" className="right-panel-collapsed-tab exec-panel-tab" aria-expanded={false} title={name} onClick={() => openPanel(true)}>
        <span>{name}</span>
      </button>,
    );
  }

  return place(
    <aside className="right-panel exec-panel" style={{ width }} aria-label={name} data-help-topic={byMilestones ? 'execution-milestones' : 'execution-certificate'}>
      <div className="right-panel-resize" onMouseDown={startResize} />
      <div className="right-panel-toolbar">
        <span className="right-panel-title">{name}</span>
        <button ref={toggleRef} type="button" className="right-panel-close-btn" aria-expanded aria-label={t('collapse')} title={t('collapse')} onClick={() => openPanel(false)}><CollapseIcon /></button>
      </div>
      <div className="exec-answer">
        <p className="exec-panel-term"><strong>{title}</strong>{subtitle && <span title={subtitle}>{subtitle}</span>}</p>
        <p className="exec-panel-pay"><span>{payable.label}</span><strong>{money(payable.amount)}</strong></p>
        {withVat && <p className="exec-panel-excl"><span>{tr('certificate.payableExcl')}</span><span>{money(certificate.payableExclVat)}</span></p>}
        {certificate.contractSumAfter > 0 && (overSum
          ? <p className="exec-panel-excl exec-over" role="status" title={t('execution.overContract', { percent: shareText(workShare) })}><span>{t('execution.overSum')}</span><span>{money(-leftToBill)}</span></p>
          : <p className="exec-panel-excl"><span>{t('execution.leftToBill')}</span><span>{money(Math.max(0, leftToBill))}</span></p>)}
        {workShare !== null && <p className="exec-panel-excl"><span>{t('execution.workDone')}</span><span>{shareText(workShare)}</span></p>}
        <div className="exec-panel-actions">
          <button type="button" className="oa-button oa-button--compact" onClick={onOpenCertificate}>{t('execution.openCertificate')}</button>
          <button type="button" className="oa-button oa-button--compact" disabled={!!blocked} title={blocked || (term.locked ? undefined : t('execution.lockHelp'))} onClick={term.locked ? onUnlock : onLock}>
            {t(term.locked ? 'execution.unlock' : 'execution.lock')}
          </button>
        </div>
      </div>
      <div ref={scrollRef} className="right-panel-body exec-panel-body">
        {!byMilestones && !frozen && (
          <Section id="milestones" name={t('execution.milestones')} what={t('execution.notUsed')} open={isOpen('milestones')} onToggle={toggleSection}>
            <div className="exec-list">
              <div className="exec-list-add">
                <button type="button" className={`oa-button oa-button--quiet oa-button--compact exec-milestones-start${milestones.length > 0 ? '' : ' exec-add'}`} title={`${t('execution.howPaid')} ${t('execution.payInParts')}`} onClick={() => payBy('milestones')}>
                  {t(milestones.length > 0 ? 'execution.milestonesUse' : 'execution.milestoneAdd')}
                </button>
              </div>
            </div>
          </Section>
        )}
        {byMilestones && (
          <Section id="milestones" name={t('execution.milestones')} what={t('execution.thisTerm')} total={money(reachedNow)} open={isOpen('milestones')} onToggle={toggleSection}>
            <div className="exec-list exec-milestones">
              <div className="exec-item-head exec-item--milestone" aria-hidden="true"><span>{t('execution.milestone')}</span><span>{t('execution.reachedIn')}</span><span>%</span><span>{tr('columns.amount')}</span></div>
              <ul ref={listRef}>
                {milestones.map((milestone, index) => {
                  const reachedAt = execution.terms.findIndex(candidate => candidate.id === milestoneTerm(execution, milestone.id));
                  // Settled on a term that can no longer change: it stays there, and so does its share.
                  const settled = frozen || (reachedAt >= 0 && isFrozen(execution, execution.terms[reachedAt].id));
                  const elsewhere = reachedAt >= 0 && reachedAt !== at;
                  const name = milestone.description.trim() || `${t('execution.milestone')} ${index + 1}`;
                  const chapter = chapters.find(candidate => candidate.id === milestone.chapterId);
                  const expanded = !settled && openId === milestone.id;
                  const reachedTerm = reachedAt >= 0 ? t('execution.term', { number: numbers[reachedAt] }) : '';
                  const tickLabel = elsewhere ? `${name}: ${reachedTerm}` : t('execution.milestoneReached', { milestone: name });
                  return (
                    <li key={milestone.id} className={expanded ? 'is-open' : undefined}>
                      <div className="exec-item exec-item--milestone">
                        {settled ? <span /> : <MoreButton open={expanded} name={name} onClick={() => setOpenId(expanded ? null : milestone.id)} />}
                        <input type="checkbox" aria-label={tickLabel} title={tickLabel}
                          checked={reachedAt >= 0 && reachedAt <= at} disabled={settled || elsewhere} onChange={(e) => onReach(milestone.id, e.target.checked)} />
                        <Field className="exec-quantity exec-item-name" value={milestone.description} label={`${t('execution.milestone')} ${index + 1}`} placeholder={t('execution.milestone')} disabled={settled}
                          onCommit={(text) => { change(milestone.id, { description: text.trim() }); return true; }} />
                        <span className="exec-item-term">{reachedTerm}</span>
                        <Field className="exec-quantity" value={percentField(milestone.percent)} label={`%: ${name}`} placeholder="%" disabled={settled}
                          onCommit={(text) => {
                            const percent = text.trim() ? parsePercent(text, parseLocaleNumber) : 0;
                            if (percent === null || percent < 0 || percent > 100) return false;
                            change(milestone.id, { percent });
                            return true;
                          }} />
                        <Field className="exec-quantity" value={milestone.percent === 0 ? '' : formatDecimals(contractSum * milestone.percent / 100, 2, 2)} label={`${tr('columns.amount')}: ${name}`}
                          placeholder={tr('columns.amount')} disabled={settled || contractSum <= 0}
                          onCommit={(text) => {
                            const amount = text.trim() ? parseAmount(text) : 0;
                            if (amount === null || amount < 0 || amount > contractSum) return false;
                            change(milestone.id, { percent: amount / contractSum * 100 });
                            return true;
                          }} />
                      </div>
                      {expanded && (
                        <div className="exec-item-details">
                          {chapters.length > 0 && !elsewhere && (
                            <>
                              <span aria-hidden="true">{t('execution.milestoneChapter')}</span>
                              <select className="oa-field oa-field--compact" aria-describedby={chapter ? `${milestone.id}-chapter` : undefined} aria-label={`${t('execution.milestoneChapter')}: ${name}`} title={t('execution.milestoneChapterHint')} value={chapter?.id ?? ''} onChange={(e) => link(milestone.id, e.target.value)}>
                                <option value="">{t('execution.milestoneNoChapter')}</option>
                                {chapters.map(candidate => <option key={candidate.id} value={candidate.id}>{chapterName(candidate)}</option>)}
                              </select>
                              {chapter && <p id={`${milestone.id}-chapter`} className="exec-item-hint">{t('execution.shareDone', { percent: shareText(chapter.share) })}</p>}
                            </>
                          )}
                          <button type="button" className="oa-button oa-button--quiet oa-button--compact exec-item-remove" onClick={() => { onMilestones(milestones.filter(other => other.id !== milestone.id)); addRef.current?.focus(); }}>{t('execution.milestoneRemove')}</button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className={`exec-item-sum${left < 0 && !isWhole ? ' exec-over' : isWhole ? '' : ' exec-item-sum--waiting'}`} role="status">
                <span>{isWhole ? tr('columns.total') : t(left < 0 ? 'execution.dividedOver' : 'execution.dividedLeft')}</span>
                <span>{percentText(isWhole ? 100 : Math.abs(left))}</span>
                <span>{money(isWhole ? contractSum : Math.abs(leftAmount))}</span>
              </p>
              {!frozen && (
                <div className="exec-list-add">
                  <button ref={addRef} type="button" className="oa-button oa-button--quiet oa-button--compact exec-add" onClick={add}>{t('execution.milestoneAdd')}</button>
                  <button type="button" className="oa-button oa-button--quiet oa-button--compact exec-milestones-stop" title={`${t('execution.howPaid')} ${t('execution.payByWork')}`} onClick={() => payBy('work')}>{t('execution.milestonesStop')}</button>
                </div>
              )}
              {paidByTable && <p className="exec-panel-note">{t('execution.tableShowsWorkExtra', { names: paidByTable })}</p>}
            </div>
          </Section>
        )}

        {orders && (
          <Section id="orders" name={t('execution.variations')} what={t('execution.agreed')} total={money(agreed)} open={isOpen('orders')} onToggle={toggleSection}>{orders}</Section>
        )}

        <Section id="calculation" name={t('execution.calculation')} open={isOpen('calculation')} onToggle={toggleSection}>
          <dl className="exec-panel-lines">
            {/* The sum after changes closes off its own lines, as the other results do. */}
            {lines.map((line, index) => (
              <div key={line.label} className={line.strong || line.label === sumAfter ? 'exec-panel-strong' : undefined} title={index === 0 && estimated && !term.locked ? t('execution.noAgreedSum') : undefined}><dt>{line.label}{line.share && <span>{line.share}</span>}</dt><dd>{money(line.amount)}</dd></div>
            ))}
          </dl>
        </Section>
      </div>
    </aside>,
  );
};
