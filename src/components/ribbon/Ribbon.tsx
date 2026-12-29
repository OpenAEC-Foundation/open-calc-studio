import { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import RibbonTab from "./RibbonTab";
import HomeTab from "./HomeTab";
import RapportageTab from "./RapportageTab";
import OfferteTab from "./OfferteTab";
import SpreadsheetTab from "./SpreadsheetTab";
import TekstopmaakTab, { isOpmaakbareRegel } from "./TekstopmaakTab";
import { useAppStore } from "@/state/appStore";
import { uiText } from "@/i18n/uiText";
import { RIBBON_TABS, CONTEXT_TABS, EXPERIMENTAL_TABS, SHOW_RIBBON_TAB_EVENT, experimentalTabsHidden, isRibbonTab, type RibbonTabId } from "./ribbonCommands";
import { requestFind } from "@/components/grid/findRequest";
import "./Ribbon.css";

/**
 * Pas het lint in de breedte: past het niet, dan krijgen de groepen van rechts
 * naar links kleine knoppen onder elkaar (`data-compact`, zie Ribbon.css) tot
 * het wel past, en daarna gaat de witruimte eraf (`data-tight`). Er verdwijnt
 * niets; wat dan nog te breed is, schuif je opzij.
 */
export function fitRibbon(panel: HTMLElement): void {
  const groups = [...panel.querySelectorAll<HTMLElement>('.ribbon-group')];
  const row = panel.querySelector<HTMLElement>('.ribbon-groups');
  for (const group of groups) delete group.dataset.compact;
  delete row?.dataset.tight;
  for (const group of groups.reverse()) {
    if (panel.scrollWidth <= panel.clientWidth) return;
    const parts = [...(group.querySelector('.ribbon-group-content')?.children ?? [])];
    // Eén knop, of al een volle kolom van drie: klein maken levert niets op.
    if (parts.length < 2 || parts.some((part) => part.matches('.ribbon-btn-stack') && part.childElementCount > 2)) continue;
    group.dataset.compact = '';
  }
  if (row && panel.scrollWidth > panel.clientWidth) row.dataset.tight = '';
}

interface RibbonProps {
  onFileTabClick?: () => void;
}

// De tabbladen staan in ribbonCommands.ts, samen met de knoppen die de help kan aanwijzen (#148).
const ALL_TABS = RIBBON_TABS;
/** Contextueel (Tekstopmaak) verschijnt alleen als de cursor op een tekst- of witregel staat. */
const BASE_TABS = (experimentalTabsHidden()
  ? ALL_TABS.filter((t) => !EXPERIMENTAL_TABS.includes(t))
  : ALL_TABS
).filter((t) => !CONTEXT_TABS.includes(t));
type TabId = RibbonTabId;

/** Het tabblad dat wegschuift is een nieuwe kopie: die moet even smal zijn als wat er stond. */
const fitPanel = (panel: HTMLDivElement | null) => { if (panel) fitRibbon(panel); };

const findShortcut = () =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.userAgent) ? "⌘F" : "Ctrl+F";

export default function Ribbon({ onFileTabClick }: RibbonProps) {
  const { t, i18n } = useTranslation("ribbon");
  const [activeTab, setActiveTab] = useState<TabId>("home");

  // Contextueel tabblad: verschijnt zodra de cursor op een tekst- of witregel
  // staat, zoals de tabelhulpmiddelen in Office.
  const items = useAppStore((s) => s.items);
  const activeItemId = useAppStore((s) => s.activeItemId);
  // Wijst de help een knop van Tekstopmaak aan terwijl de cursor niet op een
  // tekstregel staat, dan blijft het tabblad (met uitgeschakelde knoppen en de
  // uitleg in Selectie) staan tot je een ander tabblad of een andere rij kiest.
  const [helpTextTab, setHelpTextTab] = useState<{ itemId: unknown } | null>(null);
  const toonTekstopmaak = isOpmaakbareRegel(
    activeItemId ? items.find((i) => i.id === activeItemId) : undefined
  ) || (helpTextTab !== null && helpTextTab.itemId === activeItemId && activeTab === 'tekstopmaak');
  const TABS = toonTekstopmaak
    ? ([...BASE_TABS, "tekstopmaak"] as readonly TabId[])
    : BASE_TABS;

  // Verlaat je de tekstregel terwijl dat tabblad openstaat, dan valt het lint
  // terug op Start — anders blijft er een leeg lint staan zonder actieve tab.
  useEffect(() => {
    if (!toonTekstopmaak && activeTab === 'tekstopmaak') setActiveTab('home');
  }, [toonTekstopmaak, activeTab]);
  const [prevTab, setPrevTab] = useState<TabId | null>(null);
  const [animating, setAnimating] = useState(false);
  const [direction, setDirection] = useState<"left" | "right">("right");
  const tabsRef = useRef<HTMLDivElement>(null);
  const borderRef = useRef<HTMLDivElement>(null);
  const gapRef = useRef<HTMLDivElement>(null);

  const updateHighlight = useCallback(() => {
    const tabsEl = tabsRef.current;
    const borderEl = borderRef.current;
    const gapEl = gapRef.current;
    if (!tabsEl || !borderEl || !gapEl) return;

    const activeEl = tabsEl.querySelector(".ribbon-tab.active") as HTMLElement | null;
    if (!activeEl) {
      borderEl.style.opacity = "0";
      gapEl.style.opacity = "0";
      return;
    }

    const tabsRect = tabsEl.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    const left = activeRect.left - tabsRect.left;
    const top = activeRect.top - tabsRect.top;
    const width = activeRect.width;
    const height = activeRect.height;

    borderEl.style.opacity = "1";
    borderEl.style.left = `${left}px`;
    borderEl.style.top = `${top}px`;
    borderEl.style.width = `${width}px`;
    borderEl.style.height = `${height + 1}px`;

    gapEl.style.opacity = "1";
    gapEl.style.left = `${left + 1}px`;
    gapEl.style.width = `${width - 2}px`;
  }, []);

  const switchTab = useCallback((newTab: TabId) => {
    if (newTab === activeTab) return;
    setHelpTextTab(null);
    // Volgorde uit ALL_TABS (vast, zelfde volgorde als op het scherm): de
    // gememoriseerde TABS kon verouderd zijn zodra Tekstopmaak verscheen, en
    // dan schoof het lint de verkeerde kant op (knownbug 196).
    const oldIndex = ALL_TABS.indexOf(activeTab);
    const newIndex = ALL_TABS.indexOf(newTab);
    setDirection(newIndex > oldIndex ? "right" : "left");
    setPrevTab(activeTab);
    setActiveTab(newTab);
    setAnimating(true);
    // Ribbon tabs only swap the command groups; the content view is driven by
    // the workspace navigation on the left (WorkspaceNavigation).
  }, [activeTab]);

  useEffect(() => {
    updateHighlight();
    requestAnimationFrame(updateHighlight);
  }, [activeTab, i18n.language, updateHighlight]);

  useEffect(() => {
    window.addEventListener("resize", updateHighlight);
    return () => window.removeEventListener("resize", updateHighlight);
  }, [updateHighlight]);

  // Past het lint niet in het venster (bv. een laptop met 150% schaal), dan
  // kun je het opzij schuiven met de pijltjes of het muiswiel. Anders vielen
  // de groepen rechts weg en waren hun knoppen onbereikbaar.
  const [panelEl, setPanelEl] = useState<HTMLDivElement | null>(null);
  const [scrollable, setScrollable] = useState({ left: false, right: false });
  const updateScrollable = useCallback(() => {
    if (!panelEl) return;
    const { scrollLeft, scrollWidth, clientWidth } = panelEl;
    // In rechts-naar-links-talen (ar, he, fa, ur) begint scrollLeft op 0 en wordt hij negatief naar links.
    const rtl = getComputedStyle(panelEl).direction === 'rtl';
    const pos = Math.abs(scrollLeft), max = scrollWidth - clientWidth;
    const atStart = pos <= 1, atEnd = pos >= max - 1;
    const left = rtl ? !atEnd : !atStart, right = rtl ? !atStart : !atEnd;
    setScrollable(s => (s.left === left && s.right === right ? s : { left, right }));
  }, [panelEl]);

  // Voor het tekenen, zodat je het lint niet ziet verspringen.
  useLayoutEffect(() => {
    if (!panelEl) return;
    // Ook als de inhoud breder wordt (andere taal, een groep erbij): die wordt mee bekeken.
    const fit = () => { fitRibbon(panelEl); updateScrollable(); };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(panelEl);
    if (panelEl.firstElementChild) observer.observe(panelEl.firstElementChild);
    return () => observer.disconnect();
    // De taal erbij: korter wordende woorden veranderen de breedte van de inhoud niet.
  }, [panelEl, updateScrollable, i18n.language]);

  const scrollRibbon = (direction: -1 | 1) => {
    panelEl?.scrollBy({ left: direction * panelEl.clientWidth * 0.75, behavior: 'smooth' });
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    // deltaMode 1 = regels i.p.v. pixels (o.a. Linux); reken om naar pixels.
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    el.scrollLeft += getComputedStyle(el).direction === 'rtl' ? -delta : delta;
  };

  // De help (Bestand > Help) vraagt om een tabblad om er een knop op aan te
  // wijzen: meteen wisselen, zonder schuifanimatie, zodat de knop direct op
  // zijn plek staat.
  useEffect(() => {
    const onShowTab = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: unknown }>).detail?.tab;
      if (!isRibbonTab(tab)) return;
      if (EXPERIMENTAL_TABS.includes(tab) && experimentalTabsHidden()) return;
      setHelpTextTab(tab === 'tekstopmaak' ? { itemId: useAppStore.getState().activeItemId } : null);
      setAnimating(false);
      setPrevTab(null);
      setActiveTab(tab);
    };
    window.addEventListener(SHOW_RIBBON_TAB_EVENT, onShowTab);
    return () => window.removeEventListener(SHOW_RIBBON_TAB_EVENT, onShowTab);
  }, []);

  useEffect(() => {
    if (!animating) return;
    const timer = setTimeout(() => {
      setAnimating(false);
      setPrevTab(null);
    }, 250);
    return () => clearTimeout(timer);
  }, [animating]);

  const renderContent = (tab: TabId) => {
    switch (tab) {
      case "home": return <HomeTab />;
      case "rapportage": return <RapportageTab />;
      case "offerte": return <OfferteTab />;
      case "spreadsheet": return <SpreadsheetTab />;
      case "tekstopmaak": return <TekstopmaakTab />;
    }
  };

  return (
    <div className="ribbon-container">
      <div className="ribbon-tabs" ref={tabsRef} role="tablist">
        <RibbonTab label={t("tabs.file")} isFileTab onClick={() => onFileTabClick?.()} />
        {TABS.map((tab) => (
          <RibbonTab
            key={tab}
            label={t(`tabs.${tab}`)}
            isActive={activeTab === tab}
            onClick={() => switchTab(tab)}
          />
        ))}
        {/* Zoeken in de begroting, altijd in beeld (#190); opent het venster van Ctrl+F. */}
        <button
          type="button"
          className="ribbon-find-btn"
          onClick={requestFind}
          aria-label={t("find.label")}
          title={`${t("find.label")} (${findShortcut()})`}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="6.5" cy="6.5" r="4.5" /><path d="m10 10 4.5 4.5" />
          </svg>
        </button>
        <div className="ribbon-tab-border" ref={borderRef} />
        <div className="ribbon-tab-gap" ref={gapRef} />
      </div>

      <div className="ribbon-content-wrapper">
        {animating && prevTab && (
          <div
            className={`ribbon-content-panel ribbon-panel-exit-${direction}`}
            key={`prev-${prevTab}`}
            ref={fitPanel}
          >
            {renderContent(prevTab)}
          </div>
        )}
        <div
          className={`ribbon-content-panel${animating ? ` ribbon-panel-enter-${direction}` : ""}`}
          key={`active-${activeTab}`}
          ref={setPanelEl}
          onScroll={updateScrollable}
          onWheel={handleWheel}
        >
          {renderContent(activeTab)}
        </div>
        {scrollable.left && (
          <button className="ribbon-scroll-btn ribbon-scroll-left" tabIndex={-1} onClick={() => scrollRibbon(-1)}
            aria-label={uiText("ribbon.scrollLeft", "Scroll ribbon left")} title={uiText("ribbon.scrollLeft", "Scroll ribbon left")}>
            <svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M8 2 2 8l6 6" /></svg>
          </button>
        )}
        {scrollable.right && (
          <button className="ribbon-scroll-btn ribbon-scroll-right" tabIndex={-1} onClick={() => scrollRibbon(1)}
            aria-label={uiText("ribbon.scrollRight", "Scroll ribbon right")} title={uiText("ribbon.scrollRight", "Scroll ribbon right")}>
            <svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m2 2 6 6-6 6" /></svg>
          </button>
        )}
      </div>
    </div>
  );
}
